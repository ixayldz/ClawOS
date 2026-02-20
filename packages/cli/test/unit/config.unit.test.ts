import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { configExists, loadConfig, saveConfig } from "../../src/utils/config.js";

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "clawos-cli-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("cli config utils", () => {
  it("returns defaults when config does not exist", async () => {
    const cwd = await createTempDir();
    const exists = await configExists(cwd);
    expect(exists).toBe(false);

    const config = await loadConfig(cwd);
    expect(config.gatewayUrl).toBe("http://localhost:18789");
    expect(config.skills).toEqual([]);
  });

  it("persists and reloads config", async () => {
    const cwd = await createTempDir();
    await saveConfig(
      {
        gatewayUrl: "http://localhost:19999",
        jwtSecret: "jwt-secret",
        skills: ["skill-a"]
      },
      cwd
    );

    const exists = await configExists(cwd);
    expect(exists).toBe(true);

    const config = await loadConfig(cwd);
    expect(config.gatewayUrl).toBe("http://localhost:19999");
    expect(config.jwtSecret).toBe("jwt-secret");
    expect(config.skills).toEqual(["skill-a"]);
  });
});
