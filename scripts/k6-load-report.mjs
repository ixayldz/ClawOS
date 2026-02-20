import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

function run(command, env = process.env) {
  const startedAtMs = Date.now();
  const result = spawnSync(command, {
    cwd: process.cwd(),
    shell: true,
    encoding: "utf8",
    env
  });
  return {
    command,
    exitCode: result.status,
    durationMs: Date.now() - startedAtMs,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? ""
  };
}

function percentile(values, percentileValue) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((percentileValue / 100) * sorted.length) - 1;
  const index = Math.min(sorted.length - 1, Math.max(0, rank));
  return sorted[index] ?? 0;
}

function average(values) {
  if (values.length === 0) {
    return 0;
  }
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function toMarkdown(report) {
  const lines = [
    "# Load Test Report",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Mode: **${report.mode}**`,
    "",
    `Result: **${report.pass ? "PASS" : "FAIL"}**`,
    "",
    `P95 latency: **${report.metrics.p95Ms.toFixed(2)} ms** (target < 1500 ms)`,
    "",
    `Error rate: **${(report.metrics.errorRate * 100).toFixed(2)}%** (target < 1.00%)`,
    "",
    "| Metric | Value |",
    "|---|---:|",
    `| requests | ${report.metrics.requests} |`,
    `| success | ${report.metrics.success} |`,
    `| failed | ${report.metrics.failed} |`,
    `| avgMs | ${report.metrics.avgMs.toFixed(2)} |`,
    `| p95Ms | ${report.metrics.p95Ms.toFixed(2)} |`
  ];

  if (report.warnings.length > 0) {
    lines.push("", "## Warnings");
    for (const warning of report.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  lines.push("", "## Command Attempts");
  for (const attempt of report.attempts) {
    lines.push(
      `- \`${attempt.command}\` -> exit=${attempt.exitCode ?? "null"}, durationMs=${attempt.durationMs}`
    );
  }

  return `${lines.join("\n")}\n`;
}

async function runFallbackInjectProbe() {
  const buildAttempt = run("pnpm --filter @clawos/gateway build");
  if (buildAttempt.exitCode !== 0) {
    throw new Error("Gateway build failed for fallback load probe");
  }

  const appModuleUrl = pathToFileURL(
    resolve(process.cwd(), "packages/core/gateway/dist/app.js")
  ).href;
  const typesModuleUrl = pathToFileURL(
    resolve(process.cwd(), "packages/core/gateway/dist/types.js")
  ).href;

  const { createApp } = await import(appModuleUrl);
  const { buildConfig } = await import(typesModuleUrl);

  const config = buildConfig();
  config.logLevel = "silent";
  config.rateLimitPerMinute = 100000;
  config.allowedOrigins = ["http://localhost:3000"];
  config.wsAllowedOrigins = ["http://localhost:3000"];

  const app = await createApp(config);
  await app.ready();

  const token = app.jwt.sign({
    sub: "load-user",
    role: "admin",
    workspaceId: "load-workspace"
  });

  const totalRequests = Number.parseInt(process.env.LOAD_TOTAL_REQUESTS ?? "300", 10);
  const concurrency = Number.parseInt(process.env.LOAD_CONCURRENCY ?? "30", 10);

  const latencies = [];
  let success = 0;
  let failed = 0;

  for (let index = 0; index < totalRequests; index += concurrency) {
    const batchSize = Math.min(concurrency, totalRequests - index);
    const batch = Array.from({ length: batchSize }, (_, batchIndex) => index + batchIndex);

    const batchResult = await Promise.all(
      batch.map(async (requestIndex) => {
        const startedAtMs = Date.now();
        const response = await app.inject({
          method: "POST",
          url: "/api/v1/messages",
          headers: {
            authorization: `Bearer ${token}`,
            "x-csrf-token": config.csrfSecret
          },
          payload: {
            channel: "webchat",
            content: `load-request-${requestIndex}`
          }
        });
        const latencyMs = Date.now() - startedAtMs;
        return {
          latencyMs,
          statusCode: response.statusCode
        };
      })
    );

    for (const result of batchResult) {
      latencies.push(result.latencyMs);
      if (result.statusCode === 202) {
        success += 1;
      } else {
        failed += 1;
      }
    }
  }

  await app.close();

  const p95Ms = percentile(latencies, 95);
  const avgMs = average(latencies);
  const requests = success + failed;
  const errorRate = requests === 0 ? 1 : failed / requests;

  return {
    mode: "fallback_inject",
    metrics: {
      requests,
      success,
      failed,
      avgMs,
      p95Ms,
      errorRate
    },
    attempts: [buildAttempt]
  };
}

async function runK6(summaryPath) {
  const attempts = [];
  const probe = run("k6 version");
  attempts.push(probe);
  if (probe.exitCode !== 0) {
    return {
      available: false,
      attempts
    };
  }

  const runAttempt = run(
    `k6 run --summary-export "${summaryPath}" packages/load/k6/gateway-latency.js`,
    process.env
  );
  attempts.push(runAttempt);
  if (runAttempt.exitCode !== 0 || !existsSync(summaryPath)) {
    return {
      available: true,
      success: false,
      attempts
    };
  }

  const parsed = JSON.parse(readFileSync(summaryPath, "utf8"));
  const durationMetrics = parsed?.metrics?.http_req_duration?.values ?? {};
  const failedMetrics = parsed?.metrics?.http_req_failed?.values ?? {};
  const p95Ms = Number(durationMetrics["p(95)"] ?? 0);
  const avgMs = Number(durationMetrics.avg ?? 0);
  const requests = Number(parsed?.metrics?.http_reqs?.values?.count ?? 0);
  const errorRate = Number(failedMetrics.rate ?? 1);
  const failed = Math.round(requests * errorRate);
  const success = Math.max(0, requests - failed);

  return {
    available: true,
    success: true,
    attempts,
    report: {
      mode: "k6",
      metrics: {
        requests,
        success,
        failed,
        avgMs,
        p95Ms,
        errorRate
      }
    }
  };
}

async function main() {
  const outputDir = resolve(process.cwd(), "reports");
  mkdirSync(outputDir, { recursive: true });
  const summaryPath = resolve(outputDir, "k6-summary.json");

  const warnings = [];
  const k6Result = await runK6(summaryPath);

  let mode = "k6";
  let metrics;
  let attempts = [];

  if (k6Result.available && k6Result.success && k6Result.report) {
    metrics = k6Result.report.metrics;
    attempts = k6Result.attempts;
  } else {
    if (!k6Result.available) {
      warnings.push("k6 binary not found. Fallback in-process load probe was used.");
    } else {
      warnings.push("k6 execution failed. Fallback in-process load probe was used.");
    }
    const fallback = await runFallbackInjectProbe();
    mode = fallback.mode;
    metrics = fallback.metrics;
    attempts = [...k6Result.attempts, ...fallback.attempts];
  }

  const pass = metrics.p95Ms < 1500 && metrics.errorRate < 0.01;
  const report = {
    generatedAt: new Date().toISOString(),
    mode,
    pass,
    metrics,
    warnings,
    attempts
  };

  writeFileSync(resolve(outputDir, "load-test.json"), JSON.stringify(report, null, 2), "utf8");
  writeFileSync(resolve(outputDir, "load-test.md"), toMarkdown(report), "utf8");

  if (!pass) {
    process.exit(1);
  }
}

await main();
