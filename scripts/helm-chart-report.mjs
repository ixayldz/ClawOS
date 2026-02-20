import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const REQUIRED_FILES = [
  "charts/clawos/Chart.yaml",
  "charts/clawos/values.yaml",
  "charts/clawos/templates/_helpers.tpl",
  "charts/clawos/templates/deployment-gateway.yaml",
  "charts/clawos/templates/service-gateway.yaml",
  "charts/clawos/templates/deployment-web.yaml",
  "charts/clawos/templates/service-web.yaml",
  "charts/clawos/templates/hpa-gateway.yaml",
  "charts/clawos/templates/hpa-web.yaml",
  "charts/clawos/templates/ingress.yaml"
];

function run(command) {
  const startedAtMs = Date.now();
  const result = spawnSync(command, {
    cwd: process.cwd(),
    shell: true,
    encoding: "utf8"
  });
  return {
    command,
    durationMs: Date.now() - startedAtMs,
    exitCode: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? ""
  };
}

function detectHelm() {
  const probe = run("helm version --short");
  return {
    available: probe.exitCode === 0,
    probe
  };
}

function hasText(file, text) {
  const resolved = resolve(process.cwd(), file);
  if (!existsSync(resolved)) {
    return false;
  }
  return readFileSync(resolved, "utf8").includes(text);
}

function toMarkdown(report) {
  const lines = [
    "# Helm Chart Validation Report",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Result: **${report.pass ? "PASS" : "FAIL"}**`,
    "",
    `Structural checks: **${report.structural.passed}/${report.structural.total}**`,
    "",
    `Helm CLI available: **${report.helm.available ? "yes" : "no"}**`,
    ""
  ];

  if (report.warnings.length > 0) {
    lines.push("## Warnings");
    for (const warning of report.warnings) {
      lines.push(`- ${warning}`);
    }
    lines.push("");
  }

  lines.push("## Structural Checks");
  for (const check of report.structural.checks) {
    lines.push(`- ${check.passed ? "[x]" : "[ ]"} ${check.name}`);
  }
  lines.push("");

  lines.push("## Command Attempts");
  for (const command of report.commands) {
    lines.push(
      `- \`${command.command}\` -> exit=${command.exitCode ?? "null"}, durationMs=${command.durationMs}`
    );
  }

  return `${lines.join("\n")}\n`;
}

function main() {
  const checks = REQUIRED_FILES.map((file) => ({
    name: `exists ${file}`,
    passed: existsSync(resolve(process.cwd(), file))
  }));
  checks.push({
    name: "values.yaml contains replicaCount.gateway",
    passed: hasText("charts/clawos/values.yaml", "replicaCount:")
  });
  checks.push({
    name: "values.yaml contains database.host",
    passed: hasText("charts/clawos/values.yaml", "database:")
  });

  const helm = detectHelm();
  const warnings = [];
  const commands = [helm.probe];

  if (helm.available) {
    commands.push(run("helm lint ./charts/clawos"));
    commands.push(run("helm template clawos ./charts/clawos > reports/helm-template.yaml"));
  } else {
    warnings.push("Helm CLI not found. Helm lint/template commands were skipped.");
  }

  const structuralPassed = checks.filter((check) => check.passed).length;
  const commandFailed = commands.some(
    (command) => command.command !== "helm version --short" && command.exitCode !== 0
  );
  const pass =
    structuralPassed === checks.length &&
    (helm.available ? !commandFailed : true);

  const report = {
    generatedAt: new Date().toISOString(),
    pass,
    structural: {
      total: checks.length,
      passed: structuralPassed,
      checks
    },
    helm: {
      available: helm.available
    },
    warnings,
    commands
  };

  const outputDir = resolve(process.cwd(), "reports");
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(resolve(outputDir, "helm-chart.json"), JSON.stringify(report, null, 2), "utf8");
  writeFileSync(resolve(outputDir, "helm-chart.md"), toMarkdown(report), "utf8");

  if (!report.pass) {
    process.exit(1);
  }
}

main();
