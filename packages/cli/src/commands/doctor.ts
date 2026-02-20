import type { Command } from "commander";

import { configExists, loadConfig } from "../utils/config.js";
import { CliLogger } from "../utils/logger.js";

export interface DoctorCheck {
  name: string;
  ok: boolean;
  message: string;
}

export interface DoctorOptions {
  cwd?: string;
  logger?: CliLogger;
}

export function isSupportedNodeVersion(version = process.versions.node): boolean {
  const major = Number.parseInt(version.split(".")[0] ?? "0", 10);
  return Number.isFinite(major) && major >= 20;
}

export async function checkGatewayHealth(gatewayUrl: string): Promise<DoctorCheck> {
  const url = `${gatewayUrl.replace(/\/$/, "")}/api/v1/health`;

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(3_000)
    });
    if (!response.ok) {
      return {
        name: "gateway",
        ok: false,
        message: `Health endpoint returned status ${response.status}`
      };
    }

    return {
      name: "gateway",
      ok: true,
      message: `Gateway reachable at ${url}`
    };
  } catch (error) {
    return {
      name: "gateway",
      ok: false,
      message: error instanceof Error ? error.message : "Gateway health check failed"
    };
  }
}

export async function runDoctor(cwd = process.cwd()): Promise<DoctorCheck[]> {
  const hasConfig = await configExists(cwd);
  const config = await loadConfig(cwd);

  const checks: DoctorCheck[] = [
    {
      name: "node",
      ok: isSupportedNodeVersion(),
      message: `Detected Node.js ${process.versions.node}`
    },
    {
      name: "config",
      ok: hasConfig,
      message: hasConfig ? "CLI config found" : "CLI config missing, run `clawos init`"
    },
    await checkGatewayHealth(config.gatewayUrl)
  ];

  return checks;
}

export function registerDoctorCommand(program: Command, options: DoctorOptions = {}): void {
  const logger = options.logger ?? new CliLogger();

  program
    .command("doctor")
    .description("Run system health checks")
    .action(async () => {
      const checks = await runDoctor(options.cwd ?? process.cwd());
      let failed = false;

      for (const check of checks) {
        if (check.ok) {
          logger.info(`[ok] ${check.name}: ${check.message}`);
        } else {
          failed = true;
          logger.error(`[fail] ${check.name}: ${check.message}`);
        }
      }

      if (failed) {
        process.exitCode = 1;
      }
    });
}
