export interface SandboxLimits {
  timeoutMs?: number;
  maxMemoryMb?: number;
  maxCpuMs?: number;
}

export interface PermissionManifest {
  allowedTools: string[];
  domains?: string[];
  paths?: string[];
  limits?: SandboxLimits;
  networkPolicy?: {
    allowlist?: string[];
    denylist?: string[];
  };
}

export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResult {
  ok: boolean;
  output?: unknown;
  error?: string;
  durationMs: number;
  timedOut?: boolean;
}

export class PermissionDeniedError extends Error {
  constructor(toolName: string, reason: string) {
    super(`Tool '${toolName}' is not allowed: ${reason}`);
    this.name = "PermissionDeniedError";
  }
}

