import { defineConfig } from "@playwright/test";

const baseUrl = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:19879";

export default defineConfig({
  testDir: "./test/playwright",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  timeout: 45_000,
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/playwright-results.json" }]
  ],
  use: {
    baseURL: baseUrl
  },
  webServer: {
    command: "pnpm start",
    url: `${baseUrl}/api/v1/health`,
    reuseExistingServer: !process.env.CI,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 120_000,
    env: {
      ...process.env,
      NODE_ENV: process.env.NODE_ENV ?? "test",
      PORT: "19879",
      LOG_LEVEL: "silent",
      PUBLIC_URL: baseUrl,
      JWT_SECRET: process.env.JWT_SECRET ?? "playwright-jwt-secret",
      CSRF_SECRET: process.env.CSRF_SECRET ?? "playwright-csrf-secret",
      RATE_LIMIT_PER_MINUTE: process.env.RATE_LIMIT_PER_MINUTE ?? "1000",
      VAULT_MASTER_KEY: process.env.VAULT_MASTER_KEY ?? "playwright-vault-master-key",
      VAULT_DATA_FILE: process.env.VAULT_DATA_FILE ?? "./data/playwright.vault.enc.json",
      SQLITE_FILE: process.env.SQLITE_FILE ?? "./data/playwright.db",
      APPROVAL_TTL_MINUTES: process.env.APPROVAL_TTL_MINUTES ?? "1"
    }
  }
});
