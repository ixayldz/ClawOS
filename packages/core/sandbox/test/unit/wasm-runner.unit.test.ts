import { describe, expect, it, vi } from "vitest";

import { SandboxRunner } from "../../src/runner.js";

const RETURN_42_WASM_BASE64 = "AGFzbQEAAAABBQFgAAF/AwIBAAcHAQNydW4AAAoGAQQAQSoL";

describe("SandboxRunner wasm mode", () => {
  it("executes wasm.run module exports", async () => {
    const runner = new SandboxRunner(undefined, {
      isolationMode: "wasm",
      wasm: {
        fallbackToProcess: false
      }
    });

    const result = await runner.execute(
      {
        name: "wasm.run",
        input: {
          moduleBase64: RETURN_42_WASM_BASE64,
          functionName: "run"
        }
      },
      {
        allowedTools: ["wasm.run"],
        limits: {
          timeoutMs: 1500
        }
      }
    );

    expect(result.ok).toBe(true);
    expect(result.output).toMatchObject({
      functionName: "run",
      result: 42
    });
  });

  it("falls back to subprocess when wasm runtime is unavailable", async () => {
    vi.stubGlobal("WebAssembly", undefined);
    try {
      const runner = new SandboxRunner(undefined, {
        isolationMode: "wasm",
        wasm: {
          fallbackToProcess: true
        }
      });

      const result = await runner.execute(
        {
          name: "notes.echo",
          input: {
            text: "fallback-check"
          }
        },
        {
          allowedTools: ["notes.echo"]
        }
      );

      expect(result.ok).toBe(true);
      expect(result.output).toEqual({
        echo: "fallback-check"
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns unavailable error when fallback is disabled", async () => {
    vi.stubGlobal("WebAssembly", undefined);
    try {
      const runner = new SandboxRunner(undefined, {
        isolationMode: "wasm",
        wasm: {
          fallbackToProcess: false
        }
      });

      const result = await runner.execute(
        {
          name: "notes.echo",
          input: {
            text: "no-fallback"
          }
        },
        {
          allowedTools: ["notes.echo"]
        }
      );

      expect(result.ok).toBe(false);
      expect(result.error).toContain("__wasm_unavailable__:");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
