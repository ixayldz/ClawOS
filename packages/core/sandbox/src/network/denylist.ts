export function isDomainDenied(domain: string, denylist: string[] | undefined): boolean {
  if (!denylist || denylist.length === 0) {
    return false;
  }

  return denylist.some((entry) => {
    return domain === entry || domain.endsWith(`.${entry}`);
  });
}

