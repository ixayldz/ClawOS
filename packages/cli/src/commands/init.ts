import { confirm, input } from "@inquirer/prompts";
import type { Command } from "commander";

import { saveConfig } from "../utils/config.js";
import { CliLogger } from "../utils/logger.js";

export interface InitOptions {
  cwd?: string;
  logger?: CliLogger;
}

export function registerInitCommand(program: Command, options: InitOptions = {}): void {
  const logger = options.logger ?? new CliLogger();

  program
    .command("init")
    .description("Run interactive setup wizard")
    .action(async () => {
      const gatewayUrl = await input({
        message: "Gateway URL",
        default: "http://localhost:18789",
        required: true
      });
      const jwtSecret = await input({
        message: "JWT secret",
        default: "change-me"
      });
      const csrfSecret = await input({
        message: "CSRF secret",
        default: "change-me"
      });
      const installSampleSkill = await confirm({
        message: "Install sample skill entry?",
        default: false
      });

      const config = await saveConfig(
        {
          gatewayUrl,
          jwtSecret,
          csrfSecret,
          skills: installSampleSkill ? ["sample-skill"] : []
        },
        options.cwd
      );

      logger.info(`Configuration saved: ${config.gatewayUrl}`);
    });
}
