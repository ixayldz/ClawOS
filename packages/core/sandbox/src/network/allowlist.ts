export function isDomainAllowlisted(domain: string, allowlist: string[] | undefined): boolean {
  if (!allowlist || allowlist.length === 0) {
    return true;
  }

  return allowlist.some((entry) => {
    return domain === entry || domain.endsWith(`.${entry}`);
  });
}

