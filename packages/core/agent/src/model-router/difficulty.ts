export function calculateDifficultyScore(content: string): number {
  const lengthScore = Math.min(1, content.length / 500);
  const hasCodeLikeSignal = /```|function|class|SELECT|INSERT|DELETE/i.test(content) ? 0.2 : 0;
  const hasSecuritySignal = /security|policy|auth|token|secret/i.test(content) ? 0.2 : 0;
  return Math.max(0, Math.min(1, lengthScore + hasCodeLikeSignal + hasSecuritySignal));
}
