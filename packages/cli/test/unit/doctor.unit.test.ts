import { describe, expect, it } from "vitest";

import { isSupportedNodeVersion } from "../../src/commands/doctor.js";
import { addSkill, removeSkill } from "../../src/commands/skill.js";

describe("doctor helpers", () => {
  it("validates supported node versions", () => {
    expect(isSupportedNodeVersion("20.0.0")).toBe(true);
    expect(isSupportedNodeVersion("22.1.0")).toBe(true);
    expect(isSupportedNodeVersion("18.19.0")).toBe(false);
  });
});

describe("skill helpers", () => {
  it("adds unique skills", () => {
    expect(addSkill([], "skill-a")).toEqual(["skill-a"]);
    expect(addSkill(["skill-a"], "skill-a")).toEqual(["skill-a"]);
  });

  it("removes existing skills", () => {
    expect(removeSkill(["skill-a", "skill-b"], "skill-a")).toEqual(["skill-b"]);
  });
});
