import type {
  DeleteDlpRuleResponse,
  DlpRuleRecord,
  DlpScanResult,
  UpsertDlpRuleRequest
} from "@clawos/shared-types";

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function toRegExp(pattern: string): RegExp {
  return new RegExp(pattern, "giu");
}

function scanText(
  text: string,
  rule: DlpRuleRecord
): {
  matched: boolean;
  blocked: boolean;
  output: string;
} {
  let regex: RegExp;
  try {
    regex = toRegExp(rule.pattern);
  } catch {
    return {
      matched: false,
      blocked: false,
      output: text
    };
  }

  const matched = regex.test(text);
  if (!matched) {
    return {
      matched: false,
      blocked: false,
      output: text
    };
  }

  if (rule.action === "deny") {
    return {
      matched: true,
      blocked: true,
      output: text
    };
  }

  if (rule.action === "mask") {
    const replacement = rule.replaceWith ?? "[REDACTED]";
    return {
      matched: true,
      blocked: false,
      output: text.replace(toRegExp(rule.pattern), replacement)
    };
  }

  return {
    matched: true,
    blocked: false,
    output: text
  };
}

function sanitizeValue(
  value: unknown,
  rules: DlpRuleRecord[],
  matchedRules: Set<string>
): {
  blocked: boolean;
  value: unknown;
} {
  if (typeof value === "string") {
    let currentValue = value;
    for (const rule of rules) {
      const result = scanText(currentValue, rule);
      if (!result.matched) {
        continue;
      }

      matchedRules.add(rule.id);
      if (result.blocked) {
        return {
          blocked: true,
          value: currentValue
        };
      }
      currentValue = result.output;
    }

    return {
      blocked: false,
      value: currentValue
    };
  }

  if (Array.isArray(value)) {
    const next: unknown[] = [];
    for (const entry of value) {
      const sanitized = sanitizeValue(entry, rules, matchedRules);
      if (sanitized.blocked) {
        return {
          blocked: true,
          value
        };
      }
      next.push(sanitized.value);
    }
    return {
      blocked: false,
      value: next
    };
  }

  if (!value || typeof value !== "object") {
    return {
      blocked: false,
      value
    };
  }

  const next: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const sanitized = sanitizeValue(entry, rules, matchedRules);
    if (sanitized.blocked) {
      return {
        blocked: true,
        value
      };
    }
    next[key] = sanitized.value;
  }

  return {
    blocked: false,
    value: next
  };
}

export class InMemoryDlpRuleStore {
  private readonly rulesByWorkspace = new Map<string, Map<string, DlpRuleRecord>>();

  list(workspaceId: string): DlpRuleRecord[] {
    const workspaceRules = this.rulesByWorkspace.get(workspaceId);
    if (!workspaceRules) {
      return [];
    }

    return [...workspaceRules.values()].sort((a, b) => a.priority - b.priority);
  }

  upsert(
    workspaceId: string,
    input: UpsertDlpRuleRequest,
    ruleId?: string
  ): DlpRuleRecord {
    const now = Date.now();
    const workspaceRules = this.rulesByWorkspace.get(workspaceId) ?? new Map<string, DlpRuleRecord>();
    const id = ruleId ?? createId("dlprule");
    const existing = workspaceRules.get(id);
    const record: DlpRuleRecord = {
      id,
      workspaceId,
      name: input.name.trim(),
      enabled: input.enabled ?? true,
      priority: input.priority ?? existing?.priority ?? 100,
      action: input.action,
      pattern: input.pattern,
      ...(input.replaceWith ? { replaceWith: input.replaceWith } : {}),
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now
    };
    workspaceRules.set(id, record);
    this.rulesByWorkspace.set(workspaceId, workspaceRules);
    return record;
  }

  remove(workspaceId: string, ruleId: string): DeleteDlpRuleResponse {
    const workspaceRules = this.rulesByWorkspace.get(workspaceId);
    if (!workspaceRules) {
      return {
        removed: false
      };
    }

    return {
      removed: workspaceRules.delete(ruleId)
    };
  }

  scan(workspaceId: string, payload: unknown): DlpScanResult {
    const rules = this.list(workspaceId).filter((rule) => rule.enabled);
    if (rules.length === 0) {
      return {
        blocked: false,
        redactedOutput: payload,
        matchedRules: []
      };
    }

    const matchedRules = new Set<string>();
    const sanitized = sanitizeValue(payload, rules, matchedRules);
    return {
      blocked: sanitized.blocked,
      redactedOutput: sanitized.value,
      matchedRules: [...matchedRules]
    };
  }
}
