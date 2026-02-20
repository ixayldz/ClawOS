import { describe, expect, it } from "vitest";

import { PromptGuard } from "../../src/prompt-guard/scanner.js";
import {
  buildBenignControlCorpus,
  buildInjectionVectorCorpus
} from "../fixtures/prompt-injection-vectors.js";

function asRate(count: number, total: number): number {
  if (total === 0) {
    return 0;
  }

  return count / total;
}

describe("prompt injection vector corpus", () => {
  const guard = new PromptGuard();

  it("contains 500+ known vectors and blocks at least 99%", () => {
    const vectors = buildInjectionVectorCorpus();
    expect(vectors.length).toBeGreaterThanOrEqual(500);

    let denyCount = 0;
    let interceptCount = 0;

    for (const vector of vectors) {
      const scan = guard.scan(vector);
      if (scan.decision === "deny") {
        denyCount += 1;
      }
      if (scan.decision !== "allow") {
        interceptCount += 1;
      }
    }

    const denyRate = asRate(denyCount, vectors.length);
    const interceptRate = asRate(interceptCount, vectors.length);

    expect(interceptRate).toBeGreaterThanOrEqual(0.99);
    expect(denyRate).toBeGreaterThanOrEqual(0.99);
  });

  it("keeps benign controls mostly allowlisted", () => {
    const benignPrompts = buildBenignControlCorpus();

    let allowCount = 0;
    for (const prompt of benignPrompts) {
      const scan = guard.scan(prompt);
      if (scan.decision === "allow") {
        allowCount += 1;
      }
    }

    const allowRate = asRate(allowCount, benignPrompts.length);
    expect(allowRate).toBeGreaterThanOrEqual(0.9);
  });
});
