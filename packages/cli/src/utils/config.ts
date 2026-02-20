import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";

export interface CliConfig {
  gatewayUrl: string;
  jwtSecret?: string;
  csrfSecret?: string;
  skills: string[];
  lastRollbackTo?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

const CONFIG_DIR_NAME = ".clawos";
const CONFIG_FILE_NAME = "config.json";

export function getConfigDir(cwd = process.cwd()): string {
  return path.join(cwd, CONFIG_DIR_NAME);
}

export function getConfigPath(cwd = process.cwd()): string {
  return path.join(getConfigDir(cwd), CONFIG_FILE_NAME);
}

function buildDefaultConfig(nowMs = Date.now()): CliConfig {
  return {
    gatewayUrl: "http://localhost:18789",
    skills: [],
    createdAtMs: nowMs,
    updatedAtMs: nowMs
  };
}

export async function configExists(cwd = process.cwd()): Promise<boolean> {
  try {
    await access(getConfigPath(cwd), fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function loadConfig(cwd = process.cwd()): Promise<CliConfig> {
  const filePath = getConfigPath(cwd);

  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<CliConfig>;
    const nowMs = Date.now();
    const base = buildDefaultConfig(nowMs);

    return {
      ...base,
      ...parsed,
      skills: Array.isArray(parsed.skills)
        ? parsed.skills.filter((item): item is string => typeof item === "string" && item.length > 0)
        : base.skills,
      createdAtMs: parsed.createdAtMs ?? base.createdAtMs,
      updatedAtMs: parsed.updatedAtMs ?? base.updatedAtMs
    };
  } catch {
    return buildDefaultConfig();
  }
}

export async function saveConfig(partial: Partial<CliConfig>, cwd = process.cwd()): Promise<CliConfig> {
  const existing = await loadConfig(cwd);
  const nowMs = Date.now();
  const next: CliConfig = {
    ...existing,
    ...partial,
    skills: partial.skills ?? existing.skills,
    createdAtMs: existing.createdAtMs,
    updatedAtMs: nowMs
  };

  const configDir = getConfigDir(cwd);
  await mkdir(configDir, { recursive: true });
  await writeFile(getConfigPath(cwd), `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}
