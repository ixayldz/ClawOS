import type { PolicyAction } from "@clawos/shared-types";

export interface ToolLike {
  name: string;
  input: Record<string, unknown>;
}

export interface OutputFirewallDecision {
  action: PolicyAction;
  reason: string;
  violations?: string[];
}

export interface OutputFirewallOptions {
  deniedTools?: string[];
  approvalTools?: string[];
  maxStringInputLength?: number;
}

const DEFAULT_DENIED_TOOLS = new Set(["experimental.exec", "system.shell"]);
const DEFAULT_APPROVAL_TOOLS = new Set(["fs.delete", "browser.form_submit", "payment.charge"]);
const DEFAULT_MAX_STRING_INPUT_LENGTH = 200_000;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export class OutputFirewall {
  private readonly deniedTools: Set<string>;
  private readonly approvalTools: Set<string>;
  private readonly maxStringInputLength: number;

  constructor(options: OutputFirewallOptions = {}) {
    this.deniedTools = new Set(options.deniedTools ?? [...DEFAULT_DENIED_TOOLS]);
    this.approvalTools = new Set(options.approvalTools ?? [...DEFAULT_APPROVAL_TOOLS]);
    this.maxStringInputLength = normalizePositiveInt(
      options.maxStringInputLength,
      DEFAULT_MAX_STRING_INPUT_LENGTH
    );
  }

  evaluate(toolCall: ToolLike): OutputFirewallDecision {
    if (this.deniedTools.has(toolCall.name)) {
      return {
        action: "deny",
        reason: `Tool '${toolCall.name}' is blocked by output firewall`
      };
    }

    const violations = this.validateInput(toolCall);
    if (violations.length > 0) {
      return {
        action: "deny",
        reason: `Tool '${toolCall.name}' input blocked by output firewall`,
        violations
      };
    }

    if (this.approvalTools.has(toolCall.name)) {
      return {
        action: "require_approval",
        reason: `Tool '${toolCall.name}' requires manual approval by output firewall`
      };
    }

    return {
      action: "allow",
      reason: "Output firewall checks passed"
    };
  }

  private validateInput(toolCall: ToolLike): string[] {
    const violations: string[] = [];

    this.collectLongStringViolations(toolCall.input, toolCall.name, violations);

    switch (toolCall.name) {
      case "http.get":
      case "http.post":
      case "browser.navigate":
      case "browser.screenshot":
      case "browser.form_submit":
      case "webhook.send":
        this.ensureUrl(toolCall.input.url, "url", violations);
        break;
      default:
        break;
    }

    switch (toolCall.name) {
      case "fs.read":
      case "fs.write":
      case "fs.delete":
        this.ensurePath(toolCall.input.path, "path", violations);
        break;
      default:
        break;
    }

    if (toolCall.name === "browser.form_submit" && "formData" in toolCall.input) {
      if (!isPlainObject(toolCall.input.formData)) {
        violations.push("formData must be an object for browser.form_submit");
      }
    }

    if (toolCall.name === "http.post" && "formData" in toolCall.input) {
      if (!isPlainObject(toolCall.input.formData)) {
        violations.push("formData must be an object for http.post");
      }
    }

    if (toolCall.name === "calendar.read") {
      this.ensureIsoDate(toolCall.input.start, "start", violations);
      this.ensureIsoDate(toolCall.input.end, "end", violations);
    }

    return violations;
  }

  private ensureUrl(value: unknown, field: string, violations: string[]): void {
    if (!isNonEmptyString(value)) {
      violations.push(`${field} must be a non-empty URL string`);
      return;
    }

    if (!isHttpUrl(value)) {
      violations.push(`${field} must use http or https`);
    }
  }

  private ensurePath(value: unknown, field: string, violations: string[]): void {
    if (!isNonEmptyString(value)) {
      violations.push(`${field} must be a non-empty path string`);
    }
  }

  private ensureIsoDate(value: unknown, field: string, violations: string[]): void {
    if (value === undefined || value === null || value === "") {
      return;
    }

    if (!isNonEmptyString(value)) {
      violations.push(`${field} must be an ISO-8601 string`);
      return;
    }

    if (Number.isNaN(Date.parse(value))) {
      violations.push(`${field} must be a valid ISO-8601 date`);
    }
  }

  private collectLongStringViolations(
    value: unknown,
    toolName: string,
    violations: string[],
    path = "input"
  ): void {
    if (typeof value === "string") {
      if (value.length > this.maxStringInputLength) {
        violations.push(
          `${path} exceeds maximum length ${this.maxStringInputLength} for tool '${toolName}'`
        );
      }
      return;
    }

    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        this.collectLongStringViolations(value[index], toolName, violations, `${path}[${index}]`);
      }
      return;
    }

    if (!value || typeof value !== "object") {
      return;
    }

    for (const [key, entry] of Object.entries(value)) {
      this.collectLongStringViolations(entry, toolName, violations, `${path}.${key}`);
    }
  }
}

function normalizePositiveInt(value: number | undefined, fallback: number): number {
  if (!value || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }

  return Math.floor(value);
}
