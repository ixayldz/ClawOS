#!/usr/bin/env node
import { Command } from "commander";

import { registerDoctorCommand } from "./commands/doctor.js";
import { registerInitCommand } from "./commands/init.js";
import { registerRollbackCommand } from "./commands/rollback.js";
import { registerSkillCommand } from "./commands/skill.js";
import { registerStartCommand } from "./commands/start.js";

export function buildProgram(): Command {
  const program = new Command();

  program
    .name("clawos")
    .description("ClawOS command line interface")
    .version("0.1.0");

  registerInitCommand(program);
  registerStartCommand(program);
  registerDoctorCommand(program);
  registerSkillCommand(program);
  registerRollbackCommand(program);

  return program;
}

async function main(): Promise<void> {
  const program = buildProgram();
  await program.parseAsync(process.argv);
}

void main();
