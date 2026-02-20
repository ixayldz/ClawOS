import { spawn } from "node:child_process";

import { WORKER_SCRIPT } from "./process-sandbox.js";
import type { ToolCall, ToolResult } from "./types.js";

export interface ContainerSandboxOptions {
  image: string;
  runtime?: "runc" | "runsc";
  network?: "none" | "bridge";
  fallbackToProcess?: boolean;
  commandRunner?: ContainerCommandRunner;
}

export interface ContainerSandboxLimits {
  timeoutMs: number;
  maxMemoryMb?: number;
  maxCpuMs?: number;
}

export interface ContainerCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
}

export type ContainerCommandRunner = (input: {
  command: string;
  args: string[];
  timeoutMs: number;
}) => Promise<ContainerCommandResult>;

const CONTAINER_UNAVAILABLE_PREFIX = "__container_unavailable__:";

function normalizeImage(input: string): string {
  const image = input.trim();
  if (image.length === 0) {
    return "node:20-alpine";
  }
  return image;
}

function parseWorkerOutput(raw: string, stderr: string, fallbackDurationMs: number): ToolResult | null {
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as ToolResult;
  } catch {
    return {
      ok: false,
      error: `Invalid sandbox output: ${raw}`,
      durationMs: fallbackDurationMs
    };
  }
}

function formatUnavailableError(reason: string, fallbackDurationMs: number): ToolResult {
  return {
    ok: false,
    error: `${CONTAINER_UNAVAILABLE_PREFIX}${reason}`,
    durationMs: fallbackDurationMs
  };
}

function detectInfrastructureFailure(input: {
  stderr: string;
  exitCode: number | null;
}): string | null {
  const normalized = input.stderr.trim();
  if (input.exitCode === 125) {
    return normalized.length > 0 ? normalized : "Container runtime is unavailable";
  }
  if (normalized.length === 0) {
    return null;
  }

  const lower = normalized.toLowerCase();
  if (
    lower.includes("docker daemon") ||
    lower.includes("docker: not found") ||
    lower.includes("is the docker daemon running") ||
    lower.includes("unknown runtime specified")
  ) {
    return normalized;
  }

  return null;
}

function buildDockerArgs(
  toolCall: ToolCall,
  limits: ContainerSandboxLimits,
  options: ContainerSandboxOptions
): string[] {
  const payload = Buffer.from(
    JSON.stringify({
      toolCall,
      limits: {
        ...(limits.maxCpuMs ? { maxCpuMs: limits.maxCpuMs } : {})
      }
    }),
    "utf8"
  ).toString("base64");

  const network = options.network ?? "none";
  const runtime = options.runtime ?? "runsc";
  const args: string[] = [
    "run",
    "--rm",
    "--network",
    network,
    "--runtime",
    runtime
  ];
  if (limits.maxMemoryMb && Number.isFinite(limits.maxMemoryMb) && limits.maxMemoryMb > 0) {
    args.push("--memory", `${Math.max(16, Math.floor(limits.maxMemoryMb))}m`);
  }
  if (limits.maxCpuMs && Number.isFinite(limits.maxCpuMs) && limits.maxCpuMs > 0) {
    const cpuFraction = Math.max(0.1, Math.min(4, limits.maxCpuMs / 1000));
    args.push("--cpus", cpuFraction.toFixed(2));
  }

  args.push(normalizeImage(options.image), "node", "-e", WORKER_SCRIPT, payload);
  return args;
}

async function defaultCommandRunner(input: {
  command: string;
  args: string[];
  timeoutMs: number;
}): Promise<ContainerCommandResult> {
  return new Promise<ContainerCommandResult>((resolve) => {
    const child = spawn(input.command, input.args, {
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, input.timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (error) => {
      clearTimeout(timeout);
      resolve({
        stdout,
        stderr: error instanceof Error ? error.message : "unknown spawn error",
        exitCode: 125,
        timedOut: false
      });
    });

    child.on("close", (exitCode) => {
      clearTimeout(timeout);
      resolve({
        stdout,
        stderr,
        exitCode,
        timedOut
      });
    });
  });
}

export function isContainerUnavailableError(error: string | undefined): boolean {
  return Boolean(error?.startsWith(CONTAINER_UNAVAILABLE_PREFIX));
}

export async function runToolInContainer(
  toolCall: ToolCall,
  limits: ContainerSandboxLimits,
  options: ContainerSandboxOptions
): Promise<ToolResult> {
  const startedAtMs = Date.now();
  const runner = options.commandRunner ?? defaultCommandRunner;
  const args = buildDockerArgs(toolCall, limits, options);
  const result = await runner({
    command: "docker",
    args,
    timeoutMs: limits.timeoutMs
  });

  const elapsedMs = Date.now() - startedAtMs;
  if (result.timedOut) {
    return {
      ok: false,
      error: "Sandbox container execution timed out",
      durationMs: elapsedMs,
      timedOut: true
    };
  }

  const parsed = parseWorkerOutput(result.stdout, result.stderr, elapsedMs);
  if (parsed) {
    return parsed;
  }

  if (result.exitCode === 0) {
    return {
      ok: false,
      error: result.stderr || "Sandbox container returned no output",
      durationMs: elapsedMs
    };
  }

  const infraFailure = detectInfrastructureFailure({
    stderr: result.stderr,
    exitCode: result.exitCode
  });
  if (infraFailure) {
    return formatUnavailableError(infraFailure, elapsedMs);
  }

  return {
    ok: false,
    error: result.stderr || "Sandbox container execution failed",
    durationMs: elapsedMs
  };
}
