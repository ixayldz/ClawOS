type RestartHandler = () => void | Promise<void>;

interface WatchTarget {
  targetId: string;
  restart: RestartHandler;
  lastHeartbeatAtMs: number;
  restartCount: number;
  restarting: boolean;
}

export interface WatchdogOptions {
  staleAfterMs?: number;
  now?: () => number;
}

export class Watchdog {
  private healthy = true;
  private lastHeartbeatAtMs: number;
  private readonly staleAfterMs: number;
  private readonly now: () => number;
  private readonly targets = new Map<string, WatchTarget>();

  constructor(options: WatchdogOptions = {}) {
    this.now = options.now ?? Date.now;
    this.staleAfterMs = options.staleAfterMs ?? 30_000;
    this.lastHeartbeatAtMs = this.now();
  }

  registerTarget(targetId: string, restart: RestartHandler): void {
    if (targetId.trim().length === 0) {
      throw new Error("targetId must be a non-empty string");
    }

    const nowMs = this.now();
    this.targets.set(targetId, {
      targetId,
      restart,
      lastHeartbeatAtMs: nowMs,
      restartCount: 0,
      restarting: false
    });
    this.lastHeartbeatAtMs = Math.max(this.lastHeartbeatAtMs, nowMs);
  }

  beat(nowMs = this.now(), targetId?: string): void {
    this.lastHeartbeatAtMs = nowMs;

    if (targetId) {
      const target = this.targets.get(targetId);
      if (target) {
        this.targets.set(targetId, {
          ...target,
          lastHeartbeatAtMs: nowMs
        });
      }
    }

    this.healthy = this.getStaleTargetIds(nowMs).length === 0;
  }

  markUnhealthy(): void {
    this.healthy = false;
  }

  async inspect(nowMs = this.now()): Promise<void> {
    const staleTargetIds = this.getStaleTargetIds(nowMs);
    if (staleTargetIds.length === 0) {
      this.healthy = true;
      return;
    }

    this.healthy = false;
    for (const targetId of staleTargetIds) {
      const target = this.targets.get(targetId);
      if (!target || target.restarting) {
        continue;
      }

      this.targets.set(targetId, {
        ...target,
        restarting: true
      });

      try {
        await target.restart();
        const updated = this.targets.get(targetId);
        if (!updated) {
          continue;
        }

        this.targets.set(targetId, {
          ...updated,
          restartCount: updated.restartCount + 1,
          lastHeartbeatAtMs: nowMs,
          restarting: false
        });
      } catch {
        const updated = this.targets.get(targetId);
        if (!updated) {
          continue;
        }

        this.targets.set(targetId, {
          ...updated,
          restarting: false
        });
      }
    }

    this.lastHeartbeatAtMs = nowMs;
    this.healthy = this.getStaleTargetIds(nowMs).length === 0;
  }

  status() {
    const nowMs = this.now();
    const staleTargetIds = this.getStaleTargetIds(nowMs);

    return {
      healthy: this.healthy && staleTargetIds.length === 0,
      lastHeartbeatAtMs: this.lastHeartbeatAtMs,
      staleTargetIds,
      targets: [...this.targets.values()].map((target) => ({
        targetId: target.targetId,
        lastHeartbeatAtMs: target.lastHeartbeatAtMs,
        restartCount: target.restartCount,
        restarting: target.restarting
      }))
    };
  }

  private getStaleTargetIds(nowMs: number): string[] {
    return [...this.targets.values()]
      .filter((target) => nowMs - target.lastHeartbeatAtMs > this.staleAfterMs)
      .map((target) => target.targetId);
  }
}
