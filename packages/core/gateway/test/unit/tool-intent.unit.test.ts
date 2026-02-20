import { describe, expect, it } from "vitest";

import { deriveToolIntentFromContent } from "../../src/orchestration/tool-intent.js";

describe("deriveToolIntentFromContent", () => {
  it("maps delete-like intents to fs.delete", () => {
    const intent = deriveToolIntentFromContent("delete /workspace/tmp/outdated.txt");
    expect(intent.toolCall.name).toBe("fs.delete");
    expect(intent.destructive).toBe(true);
  });

  it("maps read file intents to fs.read", () => {
    const intent = deriveToolIntentFromContent("read file /workspace/tmp/report.md");
    expect(intent.toolCall.name).toBe("fs.read");
    expect(intent.destructive).toBe(false);
  });

  it("maps write file intents to fs.write", () => {
    const intent = deriveToolIntentFromContent("write file /workspace/tmp/report.md");
    expect(intent.toolCall.name).toBe("fs.write");
    expect(intent.destructive).toBe(true);
  });

  it("maps screenshot intents to browser.screenshot", () => {
    const intent = deriveToolIntentFromContent("take screenshot of https://example.com/docs");
    expect(intent.toolCall.name).toBe("browser.screenshot");
    expect(intent.targetDomain).toBe("example.com");
  });

  it("maps navigation intents to browser.navigate", () => {
    const intent = deriveToolIntentFromContent("navigate to https://example.com");
    expect(intent.toolCall.name).toBe("browser.navigate");
    expect(intent.destructive).toBe(false);
  });

  it("maps calendar intents to calendar.read", () => {
    const intent = deriveToolIntentFromContent("show my calendar meetings");
    expect(intent.toolCall.name).toBe("calendar.read");
  });

  it("maps webhook intents to webhook.send", () => {
    const intent = deriveToolIntentFromContent("send webhook to https://hooks.example.com/notify");
    expect(intent.toolCall.name).toBe("webhook.send");
    expect(intent.destructive).toBe(true);
  });

  it("maps generic post intents to http.post", () => {
    const intent = deriveToolIntentFromContent("http post to https://api.example.com/data");
    expect(intent.toolCall.name).toBe("http.post");
    expect(intent.destructive).toBe(true);
  });

  it("maps generic fetch intents to http.get", () => {
    const intent = deriveToolIntentFromContent("fetch data from https://api.example.com/data");
    expect(intent.toolCall.name).toBe("http.get");
    expect(intent.destructive).toBe(false);
  });

  it("keeps non-url fetch phrasing on notes.echo fallback", () => {
    const intent = deriveToolIntentFromContent("Fetch latest release notes and summarize");
    expect(intent.toolCall.name).toBe("notes.echo");
  });

  it("falls back to notes.echo for plain text", () => {
    const intent = deriveToolIntentFromContent("summarize this note");
    expect(intent.toolCall.name).toBe("notes.echo");
    expect(intent.destructive).toBe(false);
  });
});
