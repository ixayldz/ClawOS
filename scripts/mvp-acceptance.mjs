import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const checks = [
  {
    id: "unit",
    name: "Unit tests",
    command: "pnpm test:unit"
  },
  {
    id: "integration",
    name: "Integration tests",
    command: "pnpm test:integration"
  },
  {
    id: "security",
    name: "Security tests",
    command: "pnpm test:security"
  },
  {
    id: "e2e",
    name: "E2E tests",
    command: "pnpm test:e2e"
  }
];

function runCheck(check) {
  const startedAt = new Date();
  const startedAtMs = Date.now();

  const result = spawnSync(check.command, {
    shell: true,
    stdio: "inherit",
    env: process.env
  });

  const finishedAt = new Date();
  const durationMs = Date.now() - startedAtMs;
  const status = result.status === 0 ? "passed" : "failed";

  return {
    ...check,
    status,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs,
    exitCode: result.status ?? 1
  };
}

function toMarkdownReport(report) {
  const lines = [
    "# MVP Acceptance Report",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Result: **${report.failed === 0 ? "PASS" : "FAIL"}**`,
    "",
    `Pass Rate: **${(report.passRate * 100).toFixed(2)}%** (${report.passed}/${report.total})`,
    "",
    "| Check | Status | Duration (ms) | Exit Code |",
    "|---|---|---:|---:|"
  ];

  for (const check of report.checks) {
    lines.push(`| ${check.name} | ${check.status} | ${check.durationMs} | ${check.exitCode} |`);
  }

  return `${lines.join("\n")}\n`;
}

function main() {
  const results = checks.map((check) => runCheck(check));
  const passed = results.filter((check) => check.status === "passed").length;
  const failed = results.length - passed;

  const report = {
    generatedAt: new Date().toISOString(),
    total: results.length,
    passed,
    failed,
    passRate: results.length === 0 ? 0 : passed / results.length,
    checks: results
  };

  const outputDir = resolve(process.cwd(), "reports");
  mkdirSync(outputDir, { recursive: true });

  writeFileSync(resolve(outputDir, "mvp-acceptance.json"), JSON.stringify(report, null, 2), "utf8");
  writeFileSync(resolve(outputDir, "mvp-acceptance.md"), toMarkdownReport(report), "utf8");

  if (failed > 0) {
    process.exit(1);
  }
}

main();
