import type { PermissionManifest } from "../types.js";

export function parseManifest(manifest: PermissionManifest): PermissionManifest {
  if (!Array.isArray(manifest.allowedTools) || manifest.allowedTools.length === 0) {
    throw new Error("Permission manifest must include at least one allowed tool");
  }

  const dedupedTools = [...new Set(manifest.allowedTools)];

  return {
    allowedTools: dedupedTools,
    ...(manifest.domains ? { domains: [...new Set(manifest.domains)] } : {}),
    ...(manifest.paths ? { paths: [...new Set(manifest.paths)] } : {}),
    ...(manifest.limits
      ? {
          limits: {
            ...(manifest.limits.timeoutMs ? { timeoutMs: manifest.limits.timeoutMs } : {}),
            ...(manifest.limits.maxMemoryMb ? { maxMemoryMb: manifest.limits.maxMemoryMb } : {}),
            ...(manifest.limits.maxCpuMs ? { maxCpuMs: manifest.limits.maxCpuMs } : {})
          }
        }
      : {}),
    ...(manifest.networkPolicy
      ? {
          networkPolicy: {
            ...(manifest.networkPolicy.allowlist
              ? { allowlist: [...new Set(manifest.networkPolicy.allowlist)] }
              : {}),
            ...(manifest.networkPolicy.denylist
              ? { denylist: [...new Set(manifest.networkPolicy.denylist)] }
              : {})
          }
        }
      : {})
  };
}

