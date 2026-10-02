import path from "path";
import { defineConfig } from "vitest/config";

/**
 * Live Foundation lifecycle config.
 *
 * Separate from `vitest.config.mts` on purpose: the lifecycle spec creates real
 * branches in a real repository and writes to the live database. Its glob is
 * `*.live.spec.ts`, which the unit config's `*.test.ts` include cannot match -
 * the two globs differ, and a file named `*.live.test.ts` would match the unit
 * one and run as part of `pnpm test`.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/live/**/*.live.spec.ts"],
    pool: "threads",
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
    },
  },
});