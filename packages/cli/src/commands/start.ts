import { spawn } from "node:child_process";
import type { Command } from "commander";

import { CliLogger } from "../utils/logger.js";

export interface StartOptions {
  cwd?: string;
  logger?: CliLogger;
}

export async function startGateway(command: string, cwd = process.cwd()): Promise<number | null> {
  const child = spawn(command, {
    cwd,
    stdio: "inherit",
    shell: true
  });

  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => resolve(code));
  });
}

export function registerStartCommand(program: Command, options: StartOptions = {}): void {
  const logger = options.logger ?? new CliLogger();

  program
    .command("start")
    .description("Start gateway service")
    .option(
      "--command <command>",
      "Custom start command",
      "pnpm --filter @clawos/gateway start"
    )
    .action(async (cmdOptions: { command: string }) => {
      logger.info(`Starting gateway with command: ${cmdOptions.command}`);
      const code = await startGateway(cmdOptions.command, options.cwd ?? process.cwd());
      if (code && code !== 0) {
        process.exitCode = code;
      }
    });
}
