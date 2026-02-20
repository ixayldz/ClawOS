import { describe, expect, it } from "vitest";

import { evaluateSsrfTarget } from "../../src/ssrf/deny-policy.js";

describe("SSRF deny policy", () => {
  it("blocks localhost and metadata targets", () => {
    expect(evaluateSsrfTarget("http://127.0.0.1:3000").allowed).toBe(false);
    expect(evaluateSsrfTarget("http://169.254.169.254/latest/meta-data").allowed).toBe(false);
  });

  it("blocks private network ranges", () => {
    expect(evaluateSsrfTarget("http://10.0.0.10").allowed).toBe(false);
    expect(evaluateSsrfTarget("http://192.168.1.42").allowed).toBe(false);
  });

  it("allows public HTTPS endpoints", () => {
    expect(evaluateSsrfTarget("https://api.example.com/data").allowed).toBe(true);
  });
});
