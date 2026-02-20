export interface SecretRef {
  ref: string;
}

export interface SecretRecord {
  value: string;
  createdAtMs: number;
  updatedAtMs: number;
  metadata?: Record<string, string>;
}

export type VaultSnapshot = Record<string, SecretRecord>;

export interface VaultStore {
  readAll(): Promise<VaultSnapshot>;
  writeAll(snapshot: VaultSnapshot): Promise<void>;
}
