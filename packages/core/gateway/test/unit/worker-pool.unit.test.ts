import { describe, expect, it } from "vitest";

import { ExecutionQueueFullError, ExecutionWorkerPool } from "../../src/orchestration/worker-pool.js";

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });

  return {
    promise,
    resolve
  };
}

function waitForAsyncTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe("ExecutionWorkerPool", () => {
  it("executes queued tasks and tracks snapshot counters", async () => {
    const pool = new ExecutionWorkerPool({
      initialWorkers: 1,
      minWorkers: 1,
      maxWorkers: 1,
      maxQueueSize: 4,
      autoscalingEnabled: false
    });

    const first = pool.submit("trace-1", async () => "first");
    const second = pool.submit("trace-2", async () => "second");
    const third = pool.submit("trace-3", async () => "third");

    const results = await Promise.all([first, second, third]);
    expect(results).toEqual(["first", "second", "third"]);

    const snapshot = pool.snapshot();
    expect(snapshot.totalSubmitted).toBe(3);
    expect(snapshot.totalCompleted).toBe(3);
    expect(snapshot.totalRejected).toBe(0);
    expect(snapshot.queuedJobs).toBe(0);
  });

  it("scales up and down based on queue depth", async () => {
    const pool = new ExecutionWorkerPool({
      initialWorkers: 1,
      minWorkers: 1,
      maxWorkers: 3,
      maxQueueSize: 10,
      autoscalingEnabled: true,
      scaleUpAtQueueDepth: 1,
      scaleDownAtQueueDepth: 0,
      scaleStep: 1,
      scaleCooldownMs: 0
    });
    const blocker = createDeferred();

    const first = pool.submit("trace-1", async () => {
      await blocker.promise;
      return "first";
    });
    const second = pool.submit("trace-2", async () => {
      await blocker.promise;
      return "second";
    });
    const third = pool.submit("trace-3", async () => {
      await blocker.promise;
      return "third";
    });

    await waitForAsyncTurn();
    expect(pool.snapshot().workers).toBe(3);
    expect(pool.snapshot().activeWorkers).toBe(3);

    blocker.resolve();
    await Promise.all([first, second, third]);
    await waitForAsyncTurn();

    const snapshot = pool.snapshot();
    expect(snapshot.workers).toBe(1);
    expect(snapshot.queuedJobs).toBe(0);
  });

  it("rejects when queue reaches max depth", async () => {
    const pool = new ExecutionWorkerPool({
      initialWorkers: 1,
      minWorkers: 1,
      maxWorkers: 1,
      maxQueueSize: 1,
      autoscalingEnabled: false
    });
    const blocker = createDeferred();

    const first = pool.submit("trace-1", async () => {
      await blocker.promise;
      return "first";
    });
    const second = pool.submit("trace-2", async () => "second");

    expect(() => pool.submit("trace-3", async () => "third")).toThrowError(ExecutionQueueFullError);

    blocker.resolve();
    await Promise.all([first, second]);
    expect(pool.snapshot().totalRejected).toBe(1);
  });

  it("waits for active jobs to finish on closeAndDrain", async () => {
    const pool = new ExecutionWorkerPool({
      initialWorkers: 1,
      minWorkers: 1,
      maxWorkers: 1,
      maxQueueSize: 4,
      autoscalingEnabled: false
    });
    const blocker = createDeferred();

    const activeJob = pool.submit("trace-1", async () => {
      await blocker.promise;
      return "done";
    });
    await waitForAsyncTurn();
    expect(pool.snapshot().activeWorkers).toBe(1);

    const closePromise = pool.closeAndDrain({
      timeoutMs: 2000,
      pollIntervalMs: 5
    });
    blocker.resolve();

    await closePromise;
    await expect(activeJob).resolves.toBe("done");
    expect(pool.snapshot().activeWorkers).toBe(0);
    expect(pool.snapshot().queuedJobs).toBe(0);
  });
});
