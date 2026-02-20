export type WalStatus = "pending" | "committed" | "rolled_back";

export interface WalEntry {
  id: string;
  traceId: string;
  operation: string;
  payload: unknown;
  status: WalStatus;
  createdAtMs: number;
  updatedAtMs: number;
  error?: string;
}

export interface CheckpointRecord {
  id: string;
  createdAtMs: number;
  state: Record<string, unknown>;
}

export interface DeadLetterRecord {
  id: string;
  traceId: string;
  operation: string;
  reason: string;
  payload: unknown;
  createdAtMs: number;
  replayCount: number;
}

export interface RecoveryStatus {
  pendingWalCount: number;
  deadLetterCount: number;
  lastCheckpointAtMs?: number;
  healthy: boolean;
  lastHeartbeatAtMs: number;
}
