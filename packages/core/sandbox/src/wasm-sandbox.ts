import type { ToolCall, ToolResult } from "./types.js";

const WASM_UNAVAILABLE_PREFIX = "__wasm_unavailable__:";

export interface WasmSandboxOptions {
  fallbackToProcess?: boolean;
  maxModuleBytes?: number;
  imports?: WebAssembly.Imports;
}

export interface WasmSandboxLimits {
  timeoutMs: number;
  maxMemoryMb?: number;
  maxCpuMs?: number;
}

interface WasmRunInput {
  moduleBase64: string;
  functionName: string;
  args?: number[];
}

function formatUnavailable(reason: string, durationMs: number): ToolResult {
  return {
    ok: false,
    error: `${WASM_UNAVAILABLE_PREFIX}${reason}`,
    durationMs
  };
}

function parseRunInput(toolCall: ToolCall): WasmRunInput {
  if (toolCall.name !== "wasm.run") {
    throw new Error(`WASM isolation supports only wasm.run tool, received: ${toolCall.name}`);
  }

  const input = toolCall.input as Record<string, unknown>;
  if (typeof input.moduleBase64 !== "string" || input.moduleBase64.trim().length === 0) {
    throw new Error("moduleBase64 must be a non-empty base64 string");
  }

  const functionName =
    typeof input.functionName === "string" && input.functionName.trim().length > 0
      ? input.functionName.trim()
      : "run";

  let args: number[] | undefined;
  if (Array.isArray(input.args)) {
    const normalized: number[] = [];
    for (const raw of input.args) {
      if (typeof raw !== "number" || !Number.isFinite(raw)) {
        throw new Error("args must contain only finite numbers");
      }
      normalized.push(raw);
    }
    args = normalized;
  }

  return {
    moduleBase64: input.moduleBase64.trim(),
    functionName,
    ...(args ? { args } : {})
  };
}

function normalizeMaxModuleBytes(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 2 * 1024 * 1024;
  }
  return Math.max(1024, Math.floor(value));
}

function normalizeExportValue(value: unknown): unknown {
  if (
    value === null ||
    typeof value === "undefined" ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value ?? null;
  }

  if (typeof value === "bigint") {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }

  throw new Error("WASM export returned unsupported value type");
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("__timeout__"));
    }, timeoutMs);

    promise
      .then((value) => {
        clearTimeout(timeout);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timeout);
        reject(error);
      });
  });
}

export function isWasmUnavailableError(error: string | undefined): boolean {
  return Boolean(error?.startsWith(WASM_UNAVAILABLE_PREFIX));
}

export async function runToolInWasm(
  toolCall: ToolCall,
  limits: WasmSandboxLimits,
  options: WasmSandboxOptions = {}
): Promise<ToolResult> {
  const startedAtMs = Date.now();

  if (typeof WebAssembly === "undefined") {
    return formatUnavailable("WebAssembly runtime is unavailable in this environment", 0);
  }

  try {
    const input = parseRunInput(toolCall);
    const bytes = Buffer.from(input.moduleBase64, "base64");
    const maxModuleBytes = normalizeMaxModuleBytes(options.maxModuleBytes);
    if (bytes.length === 0) {
      throw new Error("moduleBase64 decoded to an empty module");
    }
    if (bytes.length > maxModuleBytes) {
      throw new Error(`WASM module exceeds max size (${maxModuleBytes} bytes)`);
    }

    const execution = (async () => {
      const module = await WebAssembly.compile(bytes);
      const instance = await WebAssembly.instantiate(module, options.imports ?? {});
      const exported = instance.exports[input.functionName];
      if (typeof exported !== "function") {
        throw new Error(`Exported function '${input.functionName}' was not found`);
      }

      const args = input.args ?? [];
      const output = (exported as (...params: number[]) => unknown)(...args);
      return normalizeExportValue(output);
    })();

    const result = await runWithTimeout(execution, limits.timeoutMs);
    return {
      ok: true,
      output: {
        functionName: input.functionName,
        result
      },
      durationMs: Date.now() - startedAtMs
    };
  } catch (error) {
    if (error instanceof Error && error.message === "__timeout__") {
      return {
        ok: false,
        error: "Sandbox wasm execution timed out",
        durationMs: Date.now() - startedAtMs,
        timedOut: true
      };
    }

    const message = error instanceof Error ? error.message : "WASM execution failed";
    return {
      ok: false,
      error: message,
      durationMs: Date.now() - startedAtMs
    };
  }
}
