import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { loadEnvFile } from "./load-env";

/**
 * Runs once before every E2E run. Fails fast (with a clear message) when the
 * E2E database credentials are not configured, then rebuilds the deterministic
 * seed via scripts/e2e-reset.mjs so every run starts from the same state.
 */
export default async function globalSetup(): Promise<void> {
  loadEnvFile();

  const required = [
    "E2E_SUPABASE_URL",
    "E2E_SUPABASE_ANON_KEY",
    "E2E_SUPABASE_SERVICE_ROLE_KEY",
    "E2E_DATABASE_URL",
    "E2E_CREDENTIALS_ENCRYPTION_KEY",
  ];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(
      [
        `E2E environment is not configured. Missing: ${missing.join(", ")}`,
        "Copy .env.example to .env.e2e and fill in the dedicated E2E Supabase",
        "project credentials (see docs/16 §14). The suite refuses to run against",
        "any other database.",
      ].join("\n"),
    );
  }

  execFileSync(process.execPath, [resolve(process.cwd(), "scripts", "e2e-reset.mjs"), "--yes"], {
    stdio: "inherit",
    windowsHide: true,
  });
}