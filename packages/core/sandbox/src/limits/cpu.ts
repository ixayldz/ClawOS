export function normalizeCpuBudgetMs(value: number | undefined): number | undefined {
  if (!value || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }

  return Math.floor(value);
}

