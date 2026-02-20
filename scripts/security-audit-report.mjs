import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const OUTPUT_DIR = resolve(process.cwd(), "reports");
const AUDIT_LEVEL = process.env.SECURITY_AUDIT_LEVEL ?? "high";
const FULL_AUDIT_TIMEOUT_MS = Number.parseInt(
  process.env.SECURITY_AUDIT_FULL_TIMEOUT_MS ?? "45000",
  10
);
const PROD_AUDIT_TIMEOUT_MS = Number.parseInt(
  process.env.SECURITY_AUDIT_PROD_TIMEOUT_MS ?? "45000",
  10
);

const HIGH_SEVERITIES = new Set(["high", "critical"]);

function toNumber(value) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return 0;
  }

  return value;
}

function parseJsonFromOutput(output) {
  const text = (output ?? "").trim();
  if (text.length === 0) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      return null;
    }

    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function runAuditAttempt(args, timeoutMs) {
  const startedAt = Date.now();
  const command = `pnpm ${args.join(" ")}`;
  const result = spawnSync(command, {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: true,
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024
  });
  const durationMs = Date.now() - startedAt;
  const parsed = parseJsonFromOutput(result.stdout);
  const timedOut = result.error?.code === "ETIMEDOUT";

  return {
    command,
    durationMs,
    exitCode: result.status,
    timedOut,
    errorCode: result.error?.code ?? null,
    parsed,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? ""
  };
}

function toAuditSummary(parsed) {
  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const vulnerabilities = parsed.metadata?.vulnerabilities;
  if (!vulnerabilities || typeof vulnerabilities !== "object") {
    return null;
  }

  const advisoriesObject = parsed.advisories;
  const advisories = advisoriesObject && typeof advisoriesObject === "object"
    ? Object.values(advisoriesObject)
    : [];

  const highOrCritical = advisories
    .filter((advisory) => HIGH_SEVERITIES.has(advisory?.severity))
    .map((advisory) => ({
      id: advisory.id ?? null,
      module: advisory.module_name ?? null,
      severity: advisory.severity ?? null,
      title: advisory.title ?? null,
      url: advisory.url ?? null,
      recommendation: advisory.recommendation ?? null
    }));

  return {
    counts: {
      info: toNumber(vulnerabilities.info),
      low: toNumber(vulnerabilities.low),
      moderate: toNumber(vulnerabilities.moderate),
      high: toNumber(vulnerabilities.high),
      critical: toNumber(vulnerabilities.critical)
    },
    highOrCritical
  };
}

function isRegistryError(parsed) {
  return parsed?.error?.code === "ERR_PNPM_AUDIT_BAD_RESPONSE";
}

function toMarkdown(report) {
  const lines = [
    "# Security Audit Report",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Mode: **${report.mode}**`,
    "",
    `Coverage: **${report.coverage}**`,
    "",
    `Result: **${report.pass ? "PASS" : "FAIL"}**`,
    "",
    "| Severity | Count |",
    "|---|---:|",
    `| critical | ${report.counts.critical} |`,
    `| high | ${report.counts.high} |`,
    `| moderate | ${report.counts.moderate} |`,
    `| low | ${report.counts.low} |`,
    `| info | ${report.counts.info} |`
  ];

  if (report.warnings.length > 0) {
    lines.push("", "## Warnings");
    for (const warning of report.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  lines.push("", "## Attempts");
  for (const attempt of report.attempts) {
    lines.push(
      `- \`${attempt.command}\` -> exit=${attempt.exitCode ?? "null"}, timedOut=${String(
        attempt.timedOut
      )}, durationMs=${attempt.durationMs}`
    );
  }

  if (report.highOrCritical.length > 0) {
    lines.push("", "## High/Critical Advisories");
    for (const advisory of report.highOrCritical) {
      lines.push(
        `- [${advisory.severity}] ${advisory.module} (${advisory.id}): ${advisory.title} (${advisory.url})`
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

function writeReports(report) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const jsonPath = resolve(OUTPUT_DIR, "security-audit.json");
  const mdPath = resolve(OUTPUT_DIR, "security-audit.md");

  writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
  writeFileSync(mdPath, toMarkdown(report), "utf8");
}

function buildReport() {
  const attempts = [];
  const warnings = [];

  const fullArgs = ["audit", "--audit-level", AUDIT_LEVEL, "--json"];
  const fullAttempt = runAuditAttempt(fullArgs, FULL_AUDIT_TIMEOUT_MS);
  attempts.push(fullAttempt);

  const fullSummary = toAuditSummary(fullAttempt.parsed);
  if (fullSummary) {
    return {
      generatedAt: new Date().toISOString(),
      mode: "full",
      coverage: "all_dependencies",
      counts: fullSummary.counts,
      highOrCritical: fullSummary.highOrCritical,
      warnings,
      attempts,
      pass: fullSummary.counts.high === 0 && fullSummary.counts.critical === 0
    };
  }

  if (fullAttempt.timedOut) {
    warnings.push(
      `Full dependency audit timed out after ${FULL_AUDIT_TIMEOUT_MS}ms. Falling back to production dependency audit.`
    );
  } else if (isRegistryError(fullAttempt.parsed)) {
    warnings.push(
      "Full dependency audit failed due npm registry audit endpoint error. Falling back to production dependency audit."
    );
  } else {
    warnings.push("Full dependency audit did not return parseable vulnerability metadata.");
  }

  const prodArgs = ["audit", "--audit-level", AUDIT_LEVEL, "--prod", "--json"];
  const prodAttempt = runAuditAttempt(prodArgs, PROD_AUDIT_TIMEOUT_MS);
  attempts.push(prodAttempt);

  const prodSummary = toAuditSummary(prodAttempt.parsed);
  if (!prodSummary) {
    return {
      generatedAt: new Date().toISOString(),
      mode: "prod_fallback_failed",
      coverage: "unknown",
      counts: {
        info: 0,
        low: 0,
        moderate: 0,
        high: 0,
        critical: 0
      },
      highOrCritical: [],
      warnings: [
        ...warnings,
        "Production dependency audit also failed to return parseable vulnerability metadata."
      ],
      attempts,
      pass: false
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    mode: "prod_fallback",
    coverage: "production_dependencies_only",
    counts: prodSummary.counts,
    highOrCritical: prodSummary.highOrCritical,
    warnings,
    attempts,
    pass: prodSummary.counts.high === 0 && prodSummary.counts.critical === 0
  };
}

function main() {
  const report = buildReport();
  writeReports(report);

  if (!report.pass) {
    process.exit(1);
  }
}

main();
