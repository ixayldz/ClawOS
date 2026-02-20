import { access, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SandboxRunner } from "../../src/runner.js";

describe("SandboxRunner", () => {
  const runner = new SandboxRunner();

  it("executes notes.echo in subprocess", async () => {
    const result = await runner.execute(
      {
        name: "notes.echo",
        input: {
          text: "hello"
        }
      },
      {
        allowedTools: ["notes.echo"],
        limits: {
          timeoutMs: 2000
        }
      }
    );

    expect(result.ok).toBe(true);
    expect(result.output).toEqual({
      echo: "hello"
    });
  });

  it("supports fs.write -> fs.read -> fs.delete flow", async () => {
    const workspaceDir = await mkdtemp(join(tmpdir(), "clawos-sandbox-"));
    const filePath = join(workspaceDir, "notes", "todo.txt");

    const writeResult = await runner.execute(
      {
        name: "fs.write",
        input: {
          path: filePath,
          content: "pay invoices"
        }
      },
      {
        allowedTools: ["fs.write"],
        paths: [workspaceDir]
      }
    );

    expect(writeResult.ok).toBe(true);
    expect(writeResult.output).toMatchObject({
      path: filePath,
      append: false
    });

    const readResult = await runner.execute(
      {
        name: "fs.read",
        input: {
          path: filePath
        }
      },
      {
        allowedTools: ["fs.read"],
        paths: [workspaceDir]
      }
    );

    expect(readResult.ok).toBe(true);
    expect(readResult.output).toMatchObject({
      path: filePath,
      content: "pay invoices"
    });

    const deleteResult = await runner.execute(
      {
        name: "fs.delete",
        input: {
          path: filePath
        }
      },
      {
        allowedTools: ["fs.delete"],
        paths: [workspaceDir]
      }
    );

    expect(deleteResult.ok).toBe(true);
    expect(deleteResult.output).toEqual({
      deleted: filePath
    });
    await expect(access(filePath)).rejects.toThrow();
  });

  it("filters calendar events by range", async () => {
    const result = await runner.execute(
      {
        name: "calendar.read",
        input: {
          start: "2026-02-19T00:00:00.000Z",
          end: "2026-02-19T23:59:59.000Z",
          events: [
            {
              id: "evt-1",
              title: "Daily standup",
              start: "2026-02-19T09:30:00.000Z",
              end: "2026-02-19T10:00:00.000Z"
            },
            {
              id: "evt-2",
              title: "Out of range",
              start: "2026-02-20T12:00:00.000Z",
              end: "2026-02-20T13:00:00.000Z"
            }
          ]
        }
      },
      {
        allowedTools: ["calendar.read"]
      }
    );

    expect(result.ok).toBe(true);
    expect(result.output).toMatchObject({
      count: 1
    });
  });

  it("marks long-running tools as timeout when timeoutMs is exceeded", async () => {
    const result = await runner.execute(
      {
        name: "notes.echo",
        input: {
          text: "slow",
          delayMs: 120
        }
      },
      {
        allowedTools: ["notes.echo"],
        limits: {
          timeoutMs: 30
        }
      }
    );

    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
  });

  it("enforces cpu budget limits", async () => {
    const result = await runner.execute(
      {
        name: "notes.echo",
        input: {
          text: "cpu-check",
          delayMs: 20
        }
      },
      {
        allowedTools: ["notes.echo"],
        limits: {
          timeoutMs: 2000,
          maxCpuMs: 1
        }
      }
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("CPU budget");
  });

  it("rejects disallowed tool calls", async () => {
    await expect(
      runner.execute(
        {
          name: "fs.delete",
          input: {
            path: "/tmp/unsafe.txt"
          }
        },
        {
          allowedTools: ["notes.echo"]
        }
      )
    ).rejects.toThrow("not allowed");
  });
});
