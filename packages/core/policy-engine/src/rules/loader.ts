import { defaultPolicyRules } from "./defaults.js";
import type { PolicyRule } from "../types.js";

export class PolicyRuleLoader {
  constructor(private readonly customRules: PolicyRule[] = []) {}

  load(): PolicyRule[] {
    return [...defaultPolicyRules, ...this.customRules].sort((left, right) => {
      return left.priority - right.priority;
    });
  }
}

