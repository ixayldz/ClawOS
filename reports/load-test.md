# Load Test Report

Generated: 2026-02-20T15:43:33.926Z

Mode: **fallback_inject**

Result: **PASS**

P95 latency: **1263.00 ms** (target < 1500 ms)

Error rate: **0.00%** (target < 1.00%)

| Metric | Value |
|---|---:|
| requests | 300 |
| success | 300 |
| failed | 0 |
| avgMs | 744.61 |
| p95Ms | 1263.00 |

## Warnings
- k6 binary not found. Fallback in-process load probe was used.

## Command Attempts
- `k6 version` -> exit=1, durationMs=21
- `pnpm --filter @clawos/gateway build` -> exit=0, durationMs=2748
