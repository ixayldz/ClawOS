import { describe, expect, it } from "vitest";

import { ModelRouter } from "../../src/model-router/router.js";

describe("ModelRouter", () => {
  it("compresses long context and returns compression metadata", () => {
    const router = new ModelRouter({
      compressionThresholdChars: 40,
      compressedMaxChars: 30
    });

    const decision = router.pick("this is a very long content ".repeat(10));

    expect(decision.compressed).toBe(true);
    expect(decision.compressedChars).toBeLessThanOrEqual(30 + 32);
    expect(decision.originalChars).toBeGreaterThan(decision.compressedChars);
    expect(decision.compressedContent).toContain("[context compressed]");
  });
});
