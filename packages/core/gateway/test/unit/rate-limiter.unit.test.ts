import { describe, expect, it } from "vitest";

import { InMemoryTokenBucketLimiter } from "../../src/rate-limiter/limiter.js";

describe("InMemoryTokenBucketLimiter", () => {
  it("consumes tokens until empty", () => {
    const limiter = new InMemoryTokenBucketLimiter({
      capacity: 2,
      refillPerMinute: 2
    });

    expect(limiter.consume("user:1", 0)).toBe(true);
    expect(limiter.consume("user:1", 0)).toBe(true);
    expect(limiter.consume("user:1", 0)).toBe(false);
  });

  it("refills tokens over time", () => {
    const limiter = new InMemoryTokenBucketLimiter({
      capacity: 2,
      refillPerMinute: 2
    });

    expect(limiter.consume("user:1", 0)).toBe(true);
    expect(limiter.consume("user:1", 0)).toBe(true);
    expect(limiter.consume("user:1", 0)).toBe(false);

    // 30 seconds gives one token when refillPerMinute = 2
    expect(limiter.consume("user:1", 30000)).toBe(true);
  });

  it("calculates retry-after seconds when throttled", () => {
    const limiter = new InMemoryTokenBucketLimiter({
      capacity: 1,
      refillPerMinute: 1
    });

    expect(limiter.consume("user:1:channel:webchat", 0)).toBe(true);
    expect(limiter.consume("user:1:channel:webchat", 0)).toBe(false);

    const retryAfter = limiter.retryAfterSeconds("user:1:channel:webchat", 0);
    expect(retryAfter).toBeGreaterThanOrEqual(60);
  });
});
