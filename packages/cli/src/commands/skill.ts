import type { Command } from "commander";

import { loadConfig, saveConfig } from "../utils/config.js";
import { CliLogger } from "../utils/logger.js";

export interface SkillOptions {
  cwd?: string;
  logger?: CliLogger;
}

export function addSkill(skills: string[], skillName: string): string[] {
  const normalized = skillName.trim();
  if (!normalized) {
    return skills;
  }

  if (skills.includes(normalized)) {
    return skills;
  }

  return [...skills, normalized];
}

export function removeSkill(skills: string[], skillName: string): string[] {
  return skills.filter((skill) => skill !== skillName);
}

export function registerSkillCommand(program: Command, options: SkillOptions = {}): void {
  const logger = options.logger ?? new CliLogger();
  const skill = program.command("skill").description("Manage installed skills");

  skill
    .command("install")
    .argument("<name>", "Skill name")
    .description("Install a skill")
    .action(async (name: string) => {
      const config = await loadConfig(options.cwd);
      const nextSkills = addSkill(config.skills, name);
      await saveConfig({ skills: nextSkills }, options.cwd);
      logger.info(`Skill installed: ${name}`);
    });

  skill
    .command("remove")
    .argument("<name>", "Skill name")
    .description("Remove a skill")
    .action(async (name: string) => {
      const config = await loadConfig(options.cwd);
      const nextSkills = removeSkill(config.skills, name);
      await saveConfig({ skills: nextSkills }, options.cwd);
      logger.info(`Skill removed: ${name}`);
    });

  skill
    .command("list")
    .description("List installed skills")
    .action(async () => {
      const config = await loadConfig(options.cwd);
      if (config.skills.length === 0) {
        logger.info("No skills installed.");
        return;
      }

      logger.info(config.skills.join("\n"));
    });
}
