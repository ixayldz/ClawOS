import { randomBytes } from "node:crypto";

export function createSecretRef(): string {
  return `sec_${randomBytes(12).toString("hex")}`;
}
