import type { AuditRecord } from "./types.js";

export function toJsonl(records: AuditRecord[]): string {
  return records.map((record) => JSON.stringify(record)).join("\n");
}
