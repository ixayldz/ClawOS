import { describe, expect, it } from "vitest";

import { AuditLogger } from "../../src/logger.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("AuditLogger", () => {
  it("logs records with default redaction enabled", () => {
    const logger = new AuditLogger();
    logger.log({
      traceId: "t-1",
      action: "message.process",
      status: "success",
      input: {
        userEmail: "person@example.com",
        apiToken: "1234567890123456789012345678901234567890"
      }
    });

    const records = logger.list();
    expect(records).toHaveLength(1);
    expect(records[0]?.traceId).toBe("t-1");
    expect(records[0]?.redactionApplied).toBe(true);
    expect(JSON.stringify(records[0]?.input)).not.toContain("person@example.com");
    expect(JSON.stringify(records[0]?.input)).not.toContain(
      "1234567890123456789012345678901234567890"
    );
  });

  it("exports jsonl", () => {
    const logger = new AuditLogger();
    logger.log({
      traceId: "t-1",
      action: "message.process",
      status: "success"
    });
    logger.log({
      traceId: "t-2",
      action: "message.process",
      status: "denied"
    });

    const exportData = logger.exportJsonl();
    expect(exportData).toContain("\"traceId\":\"t-1\"");
    expect(exportData).toContain("\"traceId\":\"t-2\"");
  });

  it("prunes records older than retention period", () => {
    let now = 1_000;
    const logger = new AuditLogger({
      retentionDays: 1,
      now: () => now
    });

    logger.log({
      traceId: "old",
      action: "message.process",
      status: "success"
    });

    now += DAY_MS + 1;

    logger.log({
      traceId: "new",
      action: "message.process",
      status: "success"
    });

    const records = logger.list();
    expect(records).toHaveLength(1);
    expect(records[0]?.traceId).toBe("new");
  });

  it("stores immutable records", () => {
    const logger = new AuditLogger();
    const record = logger.log({
      traceId: "t-immutable",
      action: "message.process",
      status: "success"
    });

    expect(Object.isFrozen(record)).toBe(true);
  });

  it("stores workspace id and supports workspace filtering", () => {
    const logger = new AuditLogger();
    logger.log({
      traceId: "w-1",
      workspaceId: "workspace-a",
      action: "message.process",
      status: "success"
    });
    logger.log({
      traceId: "w-2",
      workspaceId: "workspace-b",
      action: "message.process",
      status: "success"
    });

    const records = logger.list({
      workspaceId: "workspace-a"
    });
    expect(records).toHaveLength(1);
    expect(records[0]?.workspaceId).toBe("workspace-a");
  });

  it("supports unlimited retention policy", () => {
    let now = 1_000;
    const logger = new AuditLogger({
      retentionDays: "unlimited",
      now: () => now
    });

    logger.log({
      traceId: "old",
      action: "message.process",
      status: "success"
    });

    now += DAY_MS * 365;

    logger.log({
      traceId: "new",
      action: "message.process",
      status: "success"
    });

    const records = logger.list();
    expect(records).toHaveLength(2);
  });
});
