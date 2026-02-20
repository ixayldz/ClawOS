import type { PolicyRequest } from "../types.js";

export const DEFAULT_APPROVAL_THRESHOLD = 0.75;

export function calculateRiskScore(request: PolicyRequest): number {
  let score = 0.1;

  if (request.destructive) {
    score += 0.45;
  }

  if (request.toolName.startsWith("payment.")) {
    score += 0.4;
  }

  if (request.toolName === "browser.form_submit") {
    score += 0.25;
  }

  if ((request.signals?.injectionScore ?? 0) > 0.5) {
    score += 0.35;
  }

  if ((request.signals?.budgetUsagePercent ?? 0) > 100) {
    score += 0.2;
  }

  if (request.role === "owner") {
    score -= 0.1;
  }

  if (request.role === "operator") {
    score += 0.05;
  }

  return Math.max(0, Math.min(1, score));
}

