import { describe, expect, it } from "vitest";

import { SandboxRunner } from "../../src/runner.js";

describe("SandboxRunner container mode", () => {
  it("falls back to subprocess when container runtime is unavailable", async () => {
    const runner = new SandboxRunner(undefined, {
      isolationMode: "container",
      container: {
        image: "node:20-alpine",
        fallbackToProcess: true,
        commandRunner: async () => ({
          stdout: "",
          stderr: "docker: not found",
          exitCode: 125,
          timedOut: false
        })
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
  });

  it("returns container availability error when fallback is disabled", async () => {
    const runner = new SandboxRunner(undefined, {
      isolationMode: "container",
      container: {
        image: "node:20-alpine",
        fallbackToProcess: false,
        commandRunner: async () => ({
          stdout: "",
          stderr: "docker: not found",
          exitCode: 125,
          timedOut: false
        })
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
    expect(result.error).toContain("__container_unavailable__:");
  });
});
