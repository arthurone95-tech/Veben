import { defineConfig, devices } from "@playwright/test";
import { loadEnvFile } from "./tests/e2e/support/load-env";
import seed from "./tests/e2e/support/seed-data.json";

/**
 * Veben E2E (docs/16 §13, M6).
 *
 * Reads E2E_* configuration from `.env.e2e` (or the file named by
 * E2E_ENV_FILE). The app under test runs with:
 *   - base URLs pointed at the local provider mock (tests/e2e/support/mock-server.mjs)
 *   - DEVIATION_EMBEDDINGS_ENABLED=false so deviation is deterministic lexical
 *   - an explicit NVIDIA revision mock endpoint so suggestions are fixed
 *
 * The dedicated E2E database is reset + reseeded by tests/e2e/support/global-setup.ts
 * before every run. Live execution requires the user's E2E_* credentials
 * (User Task in the completion report) — the suite fails fast with a clear
 * message when they are missing.
 */

loadEnvFile();

const isCI = Boolean(process.env.CI);
const preview = process.env.E2E_PREVIEW === "1";
const baseUrl = "http://127.0.0.1:3100";
const mockPort = process.env.E2E_MOCK_PORT ?? "9411";
const mockUrl = `http://127.0.0.1:${mockPort}`;

function requiredEnv(key: string): string | undefined {
  const value = process.env[key];
  return value && value.trim().length > 0 ? value : undefined;
}

function appEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  const set = (key: string, value: string | undefined) => {
    if (value !== undefined) out[key] = value;
  };
  set("NEXT_PUBLIC_SUPABASE_URL", requiredEnv("E2E_SUPABASE_URL"));
  set("NEXT_PUBLIC_SUPABASE_ANON_KEY", requiredEnv("E2E_SUPABASE_ANON_KEY"));
  // Runtime queries use the transaction-mode pooler (6543) which safe-guards
  // against the session-mode 15-connection cap on Supabase. Migrations and the
  // E2E reset still use E2E_DATABASE_URL (session mode, 5432) directly.
  set("DATABASE_URL", requiredEnv("E2E_DATABASE_URL")?.replace(":5432", ":6543"));
  set("CREDENTIALS_ENCRYPTION_KEY", requiredEnv("E2E_CREDENTIALS_ENCRYPTION_KEY"));
  set("GITHUB_API_BASE", `${mockUrl}/github`);
  set("GITHUB_LOGIN_BASE", `${mockUrl}/github-login`);
  set("VERCEL_API_BASE", `${mockUrl}/vercel`);
  set("SENTRY_API_BASE", `${mockUrl}/sentry/api/0`);
  set("NVIDIA_REVISION_API_KEY", seed.nvidia.apiKey);
  set("NVIDIA_REVISION_BASE_URL", `${mockUrl}/nvidia/v1`);
  set("NVIDIA_REVISION_MODEL", seed.nvidia.model);
  set("DEVIATION_EMBEDDINGS_ENABLED", "false");
  return out;
}

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  workers: 1,
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  outputDir: "test-results",
  use: {
    baseURL: baseUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  globalSetup: "./tests/e2e/support/global-setup.ts",
  webServer: [
    {
      command: `node tests/e2e/support/mock-server.mjs --port ${mockPort}`,
      url: `${mockUrl}/health`,
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
    {
      command: preview
        ? "pnpm exec next build && pnpm exec next start -p 3100"
        : "pnpm exec next dev -p 3100",
      url: `${baseUrl}/login`,
      reuseExistingServer: !isCI,
      // The preview command runs a full production build before it can serve
      // /login, and that build takes longer than the dev-mode budget on this
      // machine (~3 min to compile plus a ~55s post-compile hook). A 300s cap
      // therefore failed the run with "Timed out waiting 300000ms from
      // config.webServer" before a single test executed.
      timeout: preview ? 900_000 : 300_000,
      env: appEnv(),
    },
  ],
  projects: [
    {
      name: "chromium",
      testMatch: /\.spec\.ts$/,
      testIgnore: /a11y-mobile\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium-mobile",
      testMatch: /a11y-mobile\.spec\.ts$/,
      use: { ...devices["Pixel 7"] },
    },
  ],
});