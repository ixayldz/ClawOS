import { describe, expect, it } from "vitest";

import { Watchdog } from "../../src/watchdog.js";

describe("Watchdog", () => {
  it("restarts stale targets on inspect", async () => {
    let now = 0;
    let restartCount = 0;
    const watchdog = new Watchdog({
      staleAfterMs: 100,
      now: () => now
    });

    watchdog.registerTarget("gateway", () => {
      restartCount += 1;
    });
    watchdog.beat(now, "gateway");

    now = 200;
    await watchdog.inspect(now);

    const status = watchdog.status();
    expect(restartCount).toBe(1);
    expect(status.healthy).toBe(true);
    expect(status.staleTargetIds).toHaveLength(0);
    expect(status.targets[0]?.restartCount).toBe(1);
  });

  it("keeps system unhealthy when restart fails", async () => {
    let now = 0;
    const watchdog = new Watchdog({
      staleAfterMs: 100,
      now: () => now
    });

    watchdog.registerTarget("worker", () => {
      throw new Error("restart failed");
    });
    watchdog.beat(now, "worker");

    now = 200;
    await watchdog.inspect(now);

    const status = watchdog.status();
    expect(status.healthy).toBe(false);
    expect(status.staleTargetIds).toContain("worker");
    expect(status.targets[0]?.restartCount).toBe(0);
  });
});
