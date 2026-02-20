import { describe, expect, it } from "vitest";

import { createDelegationPlan } from "../../src/delegation.js";

describe("createDelegationPlan", () => {
  it("splits tasks, builds hierarchy and assigns parallel groups", () => {
    const plan = createDelegationPlan("fetch docs; summarize and then draft email");

    const workers = plan.tasks.filter((task) => task.role === "worker");
    const coordinators = plan.tasks.filter((task) => task.role === "coordinator");

    expect(workers.length).toBeGreaterThan(1);
    expect(coordinators.length).toBeGreaterThan(0);
    expect(plan.hierarchy.coordinatorCount).toBe(coordinators.length);
    expect(plan.hierarchy.workerCount).toBe(workers.length);
    expect(plan.hierarchy.rootTaskIds.length).toBeGreaterThan(0);
    expect(plan.hierarchy.maxDepthObserved).toBeGreaterThan(0);

    const parallelGroups = workers
      .map((task) => task.parallelGroup)
      .filter((value): value is string => typeof value === "string");
    expect(parallelGroups.length).toBeGreaterThan(0);
  });

  it("applies depth limit and loop protection", () => {
    const plan = createDelegationPlan("repeat and then repeat and then repeat", {
      maxDepth: 1
    });

    expect(plan.reachedDepthLimit).toBe(true);
    expect(plan.droppedLoops).toBeGreaterThan(0);
    expect(plan.hierarchy.maxDepthObserved).toBeGreaterThanOrEqual(1);
  });
});
