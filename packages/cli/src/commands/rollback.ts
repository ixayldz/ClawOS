import { confirm } from "@inquirer/prompts";
import type { Command } from "commander";

import { saveConfig } from "../utils/config.js";
import { CliLogger } from "../utils/logger.js";

export interface RollbackOptions {
  cwd?: string;
  logger?: CliLogger;
}

export function registerRollbackCommand(program: Command, options: RollbackOptions = {}): void {
  const logger = options.logger ?? new CliLogger();

  program
    .command("rollback")
    .description("Rollback to a previous version")
    .requiredOption("--to <version>", "Target version")
    .option("--yes", "Skip confirmation", false)
    .action(async (cmdOptions: { to: string; yes?: boolean }) => {
      const shouldProceed =
        cmdOptions.yes === true
          ? true
          : await confirm({
              message: `Rollback to ${cmdOptions.to}?`,
              default: false
            });

      if (!shouldProceed) {
        logger.warn("Rollback cancelled.");
        return;
      }

      await saveConfig(
        {
          lastRollbackTo: cmdOptions.to
        },
        options.cwd
      );

      logger.info(`Rollback recorded for version ${cmdOptions.to}`);
      logger.info("Run your deployment rollback pipeline to complete this action.");
    });
}
