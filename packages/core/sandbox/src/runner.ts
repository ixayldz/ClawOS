import { normalizeCpuBudgetMs } from "./limits/cpu.js";
import { normalizeMemoryMb } from "./limits/memory.js";
import { normalizeTimeoutMs } from "./limits/timeout.js";
import { ManifestEnforcer } from "./manifest/enforcer.js";
import { parseManifest } from "./manifest/parser.js";
import { isContainerUnavailableError, runToolInContainer } from "./container-sandbox.js";
import { runToolInSubprocess } from "./process-sandbox.js";
import { isWasmUnavailableError, runToolInWasm } from "./wasm-sandbox.js";
import { PermissionDeniedError } from "./types.js";
import type { PermissionManifest, ToolCall, ToolResult } from "./types.js";

export interface SandboxRunnerOptions {
  isolationMode?: "process" | "container" | "wasm";
  container?: {
    image: string;
    runtime?: "runc" | "runsc";
    network?: "none" | "bridge";
    fallbackToProcess?: boolean;
    commandRunner?: Parameters<typeof runToolInContainer>[2]["commandRunner"];
  };
  wasm?: {
    fallbackToProcess?: boolean;
    maxModuleBytes?: number;
    imports?: WebAssembly.Imports;
  };
}

export class SandboxRunner {
  private readonly isolationMode: "process" | "container" | "wasm";
  private readonly containerOptions?: SandboxRunnerOptions["container"];
  private readonly wasmOptions?: SandboxRunnerOptions["wasm"];

  constructor(
    private readonly enforcer = new ManifestEnforcer(),
    options: SandboxRunnerOptions = {}
  ) {
    this.isolationMode = options.isolationMode ?? "process";
    this.containerOptions = options.container;
    this.wasmOptions = options.wasm;
  }

  async execute(toolCall: ToolCall, manifestInput: PermissionManifest): Promise<ToolResult> {
    const manifest = parseManifest(manifestInput);
    const enforcement = this.enforcer.check(toolCall, manifest);

    if (!enforcement.allowed) {
      throw new PermissionDeniedError(toolCall.name, enforcement.reason ?? "Unknown permission error");
    }

    const timeoutMs = normalizeTimeoutMs(manifest.limits?.timeoutMs);
    const maxCpuMs = normalizeCpuBudgetMs(manifest.limits?.maxCpuMs);
    const maxMemoryMb = normalizeMemoryMb(manifest.limits?.maxMemoryMb);

    if (this.isolationMode === "container" && this.containerOptions) {
      const containerResult = await runToolInContainer(
        toolCall,
        {
          timeoutMs,
          ...(maxCpuMs ? { maxCpuMs } : {}),
          ...(maxMemoryMb ? { maxMemoryMb } : {})
        },
        {
          image: this.containerOptions.image,
          ...(this.containerOptions.runtime
            ? { runtime: this.containerOptions.runtime }
            : {}),
          ...(this.containerOptions.network
            ? { network: this.containerOptions.network }
            : {}),
          ...(typeof this.containerOptions.fallbackToProcess === "boolean"
            ? { fallbackToProcess: this.containerOptions.fallbackToProcess }
            : {}),
          ...(this.containerOptions.commandRunner
            ? { commandRunner: this.containerOptions.commandRunner }
            : {})
        }
      );
      const fallbackEnabled = this.containerOptions.fallbackToProcess !== false;
      if (
        fallbackEnabled &&
        !containerResult.ok &&
        isContainerUnavailableError(containerResult.error)
      ) {
        return runToolInSubprocess(toolCall, {
          timeoutMs,
          ...(maxCpuMs ? { maxCpuMs } : {}),
          ...(maxMemoryMb ? { maxMemoryMb } : {})
        });
      }
      return containerResult;
    }
    if (this.isolationMode === "wasm") {
      const wasmResult = await runToolInWasm(
        toolCall,
        {
          timeoutMs,
          ...(maxCpuMs ? { maxCpuMs } : {}),
          ...(maxMemoryMb ? { maxMemoryMb } : {})
        },
        {
          ...(typeof this.wasmOptions?.fallbackToProcess === "boolean"
            ? { fallbackToProcess: this.wasmOptions.fallbackToProcess }
            : {}),
          ...(typeof this.wasmOptions?.maxModuleBytes === "number"
            ? { maxModuleBytes: this.wasmOptions.maxModuleBytes }
            : {}),
          ...(this.wasmOptions?.imports ? { imports: this.wasmOptions.imports } : {})
        }
      );
      const fallbackEnabled = this.wasmOptions?.fallbackToProcess !== false;
      if (fallbackEnabled && !wasmResult.ok && isWasmUnavailableError(wasmResult.error)) {
        return runToolInSubprocess(toolCall, {
          timeoutMs,
          ...(maxCpuMs ? { maxCpuMs } : {}),
          ...(maxMemoryMb ? { maxMemoryMb } : {})
        });
      }
      return wasmResult;
    }

    return runToolInSubprocess(toolCall, {
      timeoutMs,
      ...(maxCpuMs ? { maxCpuMs } : {}),
      ...(maxMemoryMb ? { maxMemoryMb } : {})
    });
  }
}
