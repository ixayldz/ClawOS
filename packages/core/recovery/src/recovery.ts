import { InMemoryCheckpointStore } from "./checkpoint.js";
import { InMemoryDeadLetterQueue } from "./dead-letter.js";
import type { DeadLetterRecord, RecoveryStatus, WalEntry } from "./types.js";
import { InMemoryWal } from "./wal.js";
import { Watchdog } from "./watchdog.js";
import type { CheckpointStore } from "./checkpoint.js";
import type { DeadLetterQueue } from "./dead-letter.js";
import type { WalStore } from "./wal.js";

interface CloseableStore {
  close?: () => Promise<void>;
}

export class RecoveryService {
  constructor(
    private readonly wal: WalStore & CloseableStore = new InMemoryWal(),
    private readonly checkpoints: CheckpointStore & CloseableStore = new InMemoryCheckpointStore(),
    private readonly deadLetters: DeadLetterQueue & CloseableStore = new InMemoryDeadLetterQueue(),
    private readonly watchdog = new Watchdog()
  ) {}

  async beginOperation(traceId: string, operation: string, payload: unknown): Promise<WalEntry> {
    this.watchdog.beat();
    return this.wal.begin(traceId, operation, payload);
  }

  async commitOperation(walId: string): Promise<WalEntry | null> {
    this.watchdog.beat();
    return this.wal.commit(walId);
  }

  async failOperation(
    walId: string,
    traceId: string,
    operation: string,
    reason: string,
    payload: unknown
  ): Promise<void> {
    await this.wal.rollback(walId, reason);
    await this.deadLetters.enqueue(traceId, operation, reason, payload);
    this.watchdog.markUnhealthy();
  }

  async createCheckpoint(state: Record<string, unknown>) {
    return this.checkpoints.save(state);
  }

  async status(): Promise<RecoveryStatus> {
    const watchdogStatus = this.watchdog.status();
    const [lastCheckpoint, pendingWal, deadLetters] = await Promise.all([
      this.checkpoints.latest(),
      this.wal.listPending(),
      this.deadLetters.list()
    ]);

    return {
      pendingWalCount: pendingWal.length,
      deadLetterCount: deadLetters.length,
      ...(lastCheckpoint ? { lastCheckpointAtMs: lastCheckpoint.createdAtMs } : {}),
      healthy: watchdogStatus.healthy,
      lastHeartbeatAtMs: watchdogStatus.lastHeartbeatAtMs
    };
  }

  async listDeadLetters(): Promise<DeadLetterRecord[]> {
    return this.deadLetters.list();
  }

  async replayDeadLetter(id: string): Promise<DeadLetterRecord | null> {
    this.watchdog.beat();
    return this.deadLetters.replay(id);
  }

  registerProcessTarget(targetId: string, restart: () => void | Promise<void>): void {
    this.watchdog.registerTarget(targetId, restart);
  }

  heartbeat(targetId?: string): void {
    this.watchdog.beat(Date.now(), targetId);
  }

  async inspectWatchdog(): Promise<RecoveryStatus> {
    await this.watchdog.inspect();
    return this.status();
  }

  async close(): Promise<void> {
    await this.wal.close?.();
    await this.checkpoints.close?.();
    await this.deadLetters.close?.();
  }
}
