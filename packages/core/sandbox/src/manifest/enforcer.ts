import { evaluateSsrfTarget } from "@clawos/security";

import { isDomainAllowlisted } from "../network/allowlist.js";
import { isDomainDenied } from "../network/denylist.js";
import type { PermissionManifest, ToolCall } from "../types.js";

export interface EnforceResult {
  allowed: boolean;
  reason?: string;
}

function toolMatches(allowedPattern: string, toolName: string): boolean {
  if (allowedPattern === "*") {
    return true;
  }

  if (allowedPattern.endsWith(".*")) {
    const prefix = allowedPattern.slice(0, -2);
    return toolName.startsWith(`${prefix}.`);
  }

  return allowedPattern === toolName;
}

function extractDomain(toolCall: ToolCall): string | null {
  const urlValue = toolCall.input.url;
  if (typeof urlValue !== "string") {
    return null;
  }

  try {
    return new URL(urlValue).hostname;
  } catch {
    return null;
  }
}

function extractUrl(toolCall: ToolCall): string | null {
  const urlValue = toolCall.input.url;
  if (typeof urlValue !== "string") {
    return null;
  }

  return urlValue;
}

function pathAllowed(toolCall: ToolCall, paths: string[] | undefined): boolean {
  if (!paths || paths.length === 0) {
    return true;
  }

  const pathValue = toolCall.input.path;
  if (typeof pathValue !== "string") {
    return true;
  }

  return paths.some((prefix) => pathValue.startsWith(prefix));
}

export class ManifestEnforcer {
  check(toolCall: ToolCall, manifest: PermissionManifest): EnforceResult {
    const toolAllowed = manifest.allowedTools.some((pattern) => toolMatches(pattern, toolCall.name));
    if (!toolAllowed) {
      return {
        allowed: false,
        reason: "Tool not declared in manifest.allowedTools"
      };
    }

    if (!pathAllowed(toolCall, manifest.paths)) {
      return {
        allowed: false,
        reason: "Path is outside allowed manifest scope"
      };
    }

    const domain = extractDomain(toolCall);
    const url = extractUrl(toolCall);
    if (url) {
      const ssrfDecision = evaluateSsrfTarget(url);
      if (!ssrfDecision.allowed) {
        return {
          allowed: false,
          reason: ssrfDecision.reason ?? "Blocked by SSRF deny policy"
        };
      }
    }

    if (domain) {
      const allowlist = manifest.networkPolicy?.allowlist ?? manifest.domains;
      const denylist = manifest.networkPolicy?.denylist;

      if (isDomainDenied(domain, denylist)) {
        return {
          allowed: false,
          reason: "Domain is explicitly denylisted"
        };
      }

      if (!isDomainAllowlisted(domain, allowlist)) {
        return {
          allowed: false,
          reason: "Domain is outside allowlist"
        };
      }
    }

    return {
      allowed: true
    };
  }
}
