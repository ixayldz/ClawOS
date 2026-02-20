import { describe, expect, it } from "vitest";

import { SignalAdapter } from "../../src/adapter.js";

describe("SignalAdapter", () => {
  it("sends messages using signal-cli command runner", async () => {
    let capturedCommand = "";
    let capturedArgs: string[] = [];
    const adapter = new SignalAdapter({
      senderNumber: "+15550000000",
      commandRunner: async ({ command, args }) => {
        capturedCommand = command;
        capturedArgs = args;
        return {
          exitCode: 0,
          stdout: "ok",
          stderr: ""
        };
      }
    });

    await adapter.connect();
    await adapter.sendMessage({
      channel: "signal",
      userId: "+15551111111",
      content: "hello signal"
    });

    expect(capturedCommand).toBe("signal-cli");
    expect(capturedArgs).toEqual([
      "-u",
      "+15550000000",
      "send",
      "-m",
      "hello signal",
      "+15551111111"
    ]);
  });

  it("normalizes inbound envelope and emits messages", async () => {
    const adapter = new SignalAdapter({
      senderNumber: "+15550000000"
    });
    await adapter.connect();

    let captured = "";
    adapter.onMessage((envelope) => {
      captured = envelope.content;
    });

    const envelope = await adapter.receiveEnvelope({
      envelope: {
        sourceNumber: "+15551111111",
        sourceName: "Alice",
        timestamp: 1_710_000_001,
        dataMessage: {
          message: "  inbound signal message ",
          groupInfo: {
            groupId: "group-1"
          }
        }
      }
    });

    expect(envelope?.channel).toBe("signal");
    expect(envelope?.userId).toBe("+15551111111");
    expect(envelope?.sessionId).toBe("group-1");
    expect(envelope?.content).toBe("inbound signal message");
    expect(captured).toBe("inbound signal message");
  });

  it("parses approval commands", async () => {
    const adapter = new SignalAdapter({
      senderNumber: "+15550000000"
    });
    await adapter.connect();

    const approved = adapter.parseApprovalCommand("/approve appr-1");
    const rejected = adapter.parseApprovalCommand("approval:rejected:appr-1");
    const invalid = adapter.parseApprovalCommand("hello");

    expect(approved).toEqual({
      approvalId: "appr-1",
      decision: "approved"
    });
    expect(rejected).toEqual({
      approvalId: "appr-1",
      decision: "rejected"
    });
    expect(invalid).toBeNull();
  });
});
