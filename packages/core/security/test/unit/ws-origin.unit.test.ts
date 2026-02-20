import { describe, expect, it } from "vitest";

import { WsOriginValidator } from "../../src/websocket/origin-validator.js";

describe("WsOriginValidator", () => {
  const validator = new WsOriginValidator(["http://localhost:3000", "https://admin.example.com"]);

  it("allows configured origins", () => {
    expect(validator.isAllowed("http://localhost:3000")).toBe(true);
    expect(validator.isAllowed("https://admin.example.com")).toBe(true);
  });

  it("rejects unknown origins", () => {
    expect(validator.isAllowed("https://evil.example.com")).toBe(false);
  });

  it("rejects missing origin", () => {
    expect(validator.isAllowed(undefined)).toBe(false);
  });
});
