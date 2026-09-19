# Veben Error & Resolution Log

Permanent record of important errors, blockers, unexpected behavior, and verification problems encountered during Veben development.

Rules:

- Add a new numbered entry for each distinct important/repeatable issue. Never renumber or delete entries.
- For unresolved problems, record the problem and status first. Once solved, update the same entry with cause and resolution.
- Do not log trivial mistakes. Focus on issues that required investigation, could happen again, affected development or verification, or preserve useful technical knowledge.
- Never record secret values (keys, tokens, passwords, full `DATABASE_URL`). Reference them by name only.

---

## 1. `DATABASE_URL` causes `TypeError: Invalid URL` in `lib/db/index.ts`

**Status:** RESOLVED (caused by the env-file quote; fixed in `.env.local`).

- **Problem:** Every server action that touches the database fails at module load with `Runtime TypeError: Invalid URL` at `lib/db/index.ts:6` (`postgres(process.env.DATABASE_URL!, { prepare: false, ssl: "require" })`). First surfaced immediately after a successful GitHub OAuth sign-in.
- **Cause:** The `DATABASE_URL` value in `.env.local` begins with an unpaired double quote (`"postgresql://â€¦`; no closing quote on the line). Next's env loader keeps unmatched quotes as literal characters, so the driver receives `"postgresql://â€¦`, and postgres.js's WHATWG `new URL()` throws `ERR_INVALID_URL`. Format-only diagnostics proved the string is fully valid once the leading `"` is removed (scheme, host, port 6543 pooler preserved); the quote is the only defect.
- **Resolution:** The stray leading `"` was removed from `DATABASE_URL` and the dev server restarted (env-file change made by the user; agent never edits `.env.local`). No code change was required; `ssl: "require"` and `prepare: false` are correct. Confirmed resolved in practice: the GitHub sync now completes its DB reads (project access, blueprint, credentials) and reaches the GitHub API, where a separate 404 surfaced (see entry 13).
- **What we learned:** (a) An unbalanced quote in a connection string survives env-file parsing and breaks `new URL()` silently. (b) Next does not reliably hot-reload `process.env` from `.env.local`; compare the running server start time against the env file modification time before assuming staleness. (c) Diagnose connection-string issues with presence / length / charset / quote checks and a `new URL()` verdict â€” never print the value.

---

## 2. Supabase rejects `@example.com` test signups

**Status:** RESOLVED (workaround).

- **Problem:** `POST /auth/v1/signup` with an `@example.com` email returned `400` with `error_code: email_address_invalid`.
- **Cause:** GoTrue's email validation disallows well-known placeholder domains such as `example.com`.
- **Resolution:** Use a real, well-formed domain (for example a generated address at `gmail.com`) for sandbox test accounts.
- **What we learned:** Presence of a valid-looking scheme is not enough; the email domain itself must be acceptable to the auth provider.

---

## 3. Supabase email signup rate limit (`429`, empty body)

**Status:** RESOLVED (workaround).

- **Problem:** Repeated `POST /auth/v1/signup` attempts returned `429` with an **empty body**, blocking programmatic creation of a test session for E2E verification.
- **Cause:** GoTrue enforces a per-IP rate limit for email signups; the responses give no detail and the counter is shared with all requests from the same network, including the user's own browser.
- **Resolution:** Stop hammering the auth API; space attempts far apart and wait for the window to cool down; prefer an existing account when available; treat the auth endpoint as a throttled resource during automated verification.
- **What we learned:** (a) A `429` from GoTrue can arrive with no body â€” always capture and log the status code. (b) Per-IP limiting means automated attempts can temporarily block the human user's sign-in from the same machine; be conservative.

---

## 4. Vitest worker startup timeouts

**Status:** RESOLVED.

- **Problem:** `pnpm test` periodically failed with worker startup timeouts, and the suite was slow and flaky in this environment.
- **Cause:** Per-file worker spawning (one worker per test file) with a heavy jsdom/Next environment; each worker took ~18 s to spawn in this machine.
- **Resolution:** Serialized the pool in `vitest.config.mts`: `pool: "threads"`, `fileParallelism: false`, `maxWorkers: 1`. All tests now run stably (9/9 across 3 files).
- **What we learned:** When the test environment is slow to spawn, a single durable worker is more reliable than parallelism. Cost: the suite runs longer; benefit: deterministic results.

---

## 5. Orchestrating runtime smoke tests against the Next server

**Status:** RESOLVED (method).

- **Problem:** Attempts to launch `next start` in the background for smoke testing failed differently each way: `Start-Job` yielded "Unable to connect to the remote server" (job/process scope), `Start-Process` was terminated unexpectedly by the tooling, and the first HTTP request to a cold route would time out.
- **Cause:** (a) Next.js cold-starts dev/build routes on first request (15â€“45 s, larger on slower filesystems); (b) background process lifetime and working-directory handling differ between PowerShell job types; (c) `Invoke-WebRequest` 307 handling and the absence of `-SkipHttpErrorCheck` in PowerShell 5.1 complicate redirect checks.
- **Resolution:** Launch with `Start-Process`, redirect stdout/stderr to temp log files, wait for the "Ready" readiness line in the log (rather than a fixed sleep), then poll with real HTTP requests (following or stopping redirects at `-MaximumRedirection 0` and reading `[int]$_.Exception.Response.StatusCode`). Confirm `307 /login` for unauthenticated protected routes is the intended middleware behavior, not an error.
- **What we learned:** Use the process's own readiness signal; expect a slow cold first-hit and warm requests to be fast; the tool used to run commands influences whether a background server survives â€” keep logs on disk for post-mortem.

---

## 6. Node WebCrypto: `deriveKey` with `"SHA-256"` rejected (`NotSupportedError`)

**Status:** RESOLVED.

- **Problem:** A verification harness mirrored the credential encryption using `subtle.deriveKey({ name: "SHA-256", â€¦ })` and failed with `DOMException [NotSupportedError]: Unrecognized algorithm name`.
- **Cause:** Node's `subtle.deriveKey` only accepts **KDF** algorithms (`PBKDF2`, `HKDF`), not digest algorithms (`SHA-256`). The harness did not match the real implementation.
- **Resolution:** Mirrored the app's exact derivation in the harness: PBKDF2 with 100 000 iterations, HMAC-SHA-256, salt `veben-credentials-v1`, producing an AES-256-GCM key. Round-trip then passed (decrypt == plaintext, unique IV per encryption, tampered ciphertext rejected by the GCM tag, wrong key rejected).
- **What we learned:** When verifying cryptography, replicate the precise algorithm parameters of the real code â€” a "similar" derivation is not a valid test. Also, PBKDF2 defaults can differ between libraries; pin iteration count and salt explicitly.

---

## 7. `CREDENTIALS_ENCRYPTION_KEY` present but empty

**Status:** RESOLVED.

- **Problem:** Configuration verification reported `CREDENTIALS_ENCRYPTION_KEY` as present with a length of `0`. Any token encrypt/decrypt would throw `"CREDENTIALS_ENCRYPTION_KEY is not configured"` because of the `key.length >= 16` guard in `lib/connectors/credentials.ts`.
- **Cause:** The env line existed but had an empty value (`CREDENTIALS_ENCRYPTION_KEY=`).
- **Resolution:** Generated a strong key locally with `crypto.randomBytes(32).toString('base64url')` and wrote it into `.env.local`, then verified only presence, non-emptiness, length, and charset â€” never printing or committing the value.
- **What we learned:** "Present" and "configured" are different things; always test that the value is non-empty and satisfies the code's length guard. Generate secrets with `crypto.randomBytes`, not a hand-typed string.

---

## 8. Dev-only "Issues" overlay counter behaves oddly (2 Issues / 1 Issue)

**Status:** RESOLVED (no code change needed).

- **Problem:** Live testing showed different pages reporting different issue counts (e.g., "2 Issues" and "1 Issue") in a small on-screen indicator.
- **Cause:** The indicator is the Next.js **development-mode** overlay "Issues" pill, not Veben application data (no "Issues" UI exists in the codebase). It counts compiler diagnostics, and the observed ones were webpack `PackFileCacheStrategy` warnings â€” "Serializing big strings (108kiB / 259kiB) impacts deserialization performance". The count varies per page because each route's module graph serializes a different amount of cached data.
- **Resolution:** None required in application code. These warnings are dev-tooling-only and absent from the production build (`next start`). Clearing `.next` and starting a fresh `next dev` typically silences the counter.
- **What we learned:** Before investigating a mysterious numeric indicator, determine which surface produced it (app vs. framework dev tooling). The dev overlay does not appear in the shipped UI.

---

## 9. Duplicate and misplaced page-level actions on the Projects page

**Status:** RESOLVED (fix implemented; not yet committed).

- **Problem:** Live testing found redundant "Create Workspace" buttons (top-right header + center empty-state) and redundant "Create Project" buttons (header next to the workspace switcher + center empty-state), plus a "New Project" button that sat adjacent to the workspace switcher and read like it belonged to the workspace/project content.
- **Cause:** The header and the empty state each rendered their own action for the same operation, and the header button was grouped with the workspace switcher.
- **Resolution:** Exactly one action is rendered per state: center CTA for the empty states; a single "New Project" at the far-right end of the header row (separated by a vertical divider) once projects exist. Also added an edit/add "Repository" control per project so a repository can be supplied after project creation (required for GitHub sync).
- **What we learned:** Verify empty-state and populated-state layouts together; actions duplicated between header and empty state confuse users more than the "convenience" earns. Server actions read `repoUrl` live at sync time, so adding a repository later requires no schema change.

---

## 10. Supabase Postgres requires TLS

**Status:** RESOLVED.

- **Problem:** Database connectivity failed against Supabase Postgres until the client enforced TLS.
- **Cause:** Supabase-managed Postgres requires an encrypted connection; the plain connection was refused.
- **Resolution:** Enable `ssl: "require"` in the postgres-js client (`lib/db/index.ts`, committed as `b15837c`).
- **What we learned:** For hosted Postgres (Supabase and similar), treat TLS as mandatory in the connection client; do not assume defaults are enough.

---

## 11. pnpm 12: `pnpm dlx` fails (`ERR_PNPM_IGNORED_BUILDS`)

**Status:** RESOLVED.

- **Problem:** One-off pnpm commands via `pnpm dlx` failed with `ERR_PNPM_IGNORED_BUILDS`, blocking quick tooling use.
- **Cause:** pnpm 12 blocks/ignores lifecycle builds for dependencies pulled via `dlx` unless the packages are explicitly approved.
- **Resolution:** Use `pnpm exec` for project-local tools and maintain approved build entries in `pnpm-workspace.yaml`; prefer scripts defined in `package.json`.
- **What we learned:** pnpm 12's build-script policy applies to transient tooling; standardize on `pnpm exec <tool>` to reduce friction.

---

## 12. Windows PowerShell 5.1 pitfalls during automated verification

**Status:** RESOLVED (method).

- **Problem:** Verification scripts hit repeated script-tooling failures: the `?:` ternary operator is unsupported, regex character classes containing quotes broke double-quoted strings, `-SkipHttpErrorCheck` does not exist in PowerShell 5.1, and `rg` is not installed.
- **Cause:** Environment/version constraints of PowerShell 5.1 and missing Unix CLI tools on this Windows box.
- **Resolution:** Write quote-heavy logic to a temporary `.ps1` file (via a here-string) and execute it; check redirect statuses with `-MaximumRedirection 0` and `[int]$_.Exception.Response.StatusCode`; use the integrated content-search tool instead of `rg`.
- **What we learned:** Keep verification scripts quote-averse and embedded file-based when the shell being used has limited string handling; capture HTTP status codes explicitly rather than relying on exceptions for control flow.

---

#13 GitHub sync fails with `GitHub API 404` on `/pulls` and `/commits`

- **Status:** CODE FIXED. Requires the user to revoke and re-authorize the GitHub connection (approving the new `repo` scope) before the 404 resolves end-to-end.

- **Problem:** "Drift â†’ Sync now" fails with `GitHub API 404: {"message":"Not Found","documentation_url":"https://docs.github.com/rest/pulls/pulls#list-pull-requests","status":"404"}` after a repository URL is set (private repos). `/user` (connection health) succeeds, but the repo-data calls fail.

- **Cause:** The requested OAuth scopes in `GITHUB_SCOPES = ["repo:read", "repo:status", "pull_requests:read"]` were **not valid classic OAuth App scopes**. `repo:read` and `pull_requests:read` are fine-grained GitHub App / PAT permission names, not OAuth-application scope names. GitHub quietly ignores unknown scopes at authorization time, so the issued token effectively had only `repo:status`, which does not authorize reading commit/pull data. For private repositories the API then answered `404` (GitHub hides existence and treats authorization failures as not-found).

- **Resolution (authorized):** Changed `GITHUB_SCOPES = ["repo"]` in `lib/connectors/github/index.ts` â€” `repo` is the only classic OAuth scope that reads private repo contents. Updated the mirrored scope list in `components/connections/connections-page.tsx` (badges shown in the UI) and the documented scopes in `docs/08` Â§API Token Scopes and `docs/13` Â§Connectors. Because OAuth grants scopes at authorization time, the user must revoke and re-connect the GitHub connection so a token with the new scope is issued; only then can the 404 be confirmed fixed.

- **What we learned:** Validate scope names against GitHub's classic OAuth App scope list, not the GitHub App / fine-grained permission vocabulary; a token can be issued yet still lack the permission an API call needs, surfacing as `404` rather than `403`. Always verify the granted token's scopes (`X-OAuth-Scopes` header of any API response) instead of assuming requested == granted. Two copies of the scope list existed (connector + UI), so both had to be updated together.

---

## 14. Deviation engine reports ~96% (Major) drift for the project's own founding commit

- **Status:** INVESTIGATED. Expected output of the Phase-1 heuristic; no algorithm change made (per user direction). Synthetic Blueprint v2 was used when the deviation was captured.

- **Problem:** After the first successful GitHub sync (single commit `9cbcaf2 â€” chore: establish Veben Phase 0 foundation`), Drift displays 95.8% deviation, Major band, against Blueprint v2, i.e. the project is flagged as severely drifted right after its founding commit. This looks like an engine failure rather than a real drift signal.

- **Cause (traced `Drift page â†’ getDriftAction â†’ stored deviation â†’ deviationScore`):**
  - Trail: `app/(dashboard)/drift/page.tsx` calls `getDriftAction(projectId)` (`lib/actions/sync.ts`), which reads the latest stored `deviations` row (score `0.9580301882915130`, threshold exceeded) and the latest Blueprint. The stored score was computed during `syncProjectAction` by `deviationScore(blueprint.content, commitMessages)` in `lib/ai/deviation.ts`.
  - The score is a deterministic lexical/semantic heuristic: each commit message is tokenized (stopword-filtered), compared to the whole Blueprint text via `wordOverlap` (word-set Jaccard, weight 0.55) plus `charGrams` (character trigram cosine + Jaccard, weight 0.45), and `deviation = 1 - similarity`.
  - Reproduction (verified, score recomputed to exactly `0.9580301â€¦`): Blueprint v2 content `Test Project is a simple web application for managing projects and tracking their progress. The system should be easy to use, secure, and reliable.` â†’ content tokens `test, project, simple, web, application, managing, projects, tracking, progress, system, should, easy, use, secure, reliable`. Commit message tokens `chore, establish, veben, phase, foundation`. `wordOverlap = 0` (zero common tokens), `charGrams = 0.0933`, similarity `= 0.55(0) + 0.45(0.0933) = 0.0420`, deviation `= 1 âˆ’ 0.0420 = 0.958`.
  - The 96% is therefore an accurate computation of the Phase-1 heuristic, not a bug in the arithmetic.

- **Assessment (why it over-reports):**
  - The commit is the founding commit of the very project whose intent the Blueprint describes; semantically it is aligned, yet it shares no distinct tokens with the Blueprint lexeme set, so the model scores near-maximum deviation.
  - The heuristic compares the full multi-sentence Blueprint against single short commit messages. Any commit that does not paraphrase the Blueprint's exact vocabulary drifts toward ~96%, so the practical dynamic range is compressed near the top and the `MAJOR_THRESHOLD = 0.5` banding is far below what typical non-matching text actually produces.
  - Conventional-commit scaffolding messages (`chore:`, `docs:`) systematically score as huge drift even though they are intent-preserving setup steps. This is the documented Phaseâ€‘1 limit: `docs/13` states Deviation in Phase 1 is a "basic" deterministic semantic comparison and that the embeddings pipeline arrives in Phase 2 (`docs/02 Module A`, `docs/12`).
  - The captured run used a synthetic Blueprint v2 (`Test Project is a simple web applicationâ€¦`), not the Veben real-intent Blueprint, which makes the magnitude even less meaningful. The first real Blueprint v2 (+ trailing stray `k` in the locked copy `reliable.k`) was captured mid-investigation.
  - **Verdict:** deterministically correct output of the Phaseâ€‘1 lexical heuristic, but not a meaningful deviation measure for this commit. Recommend fixing via a later phase or a calibration change (e.g. embeddings, minimum-commit window, separate band thresholds) â€” not pursued now.

- **What we learned:** (a) The Phase-1 heuristic is near-saturating: unrelated single commits land â‰ˆ0.95, so the banding and any threshold around 0.2â€“0.5 have little discriminating power with few commits. (b) A high deviation does not necessarily mean the calculation is broken â€” trace the score through `deviationScore` before concluding engine failure. (c) `thresholdExceeded` is set whenever the band is `major`, so Major is auto-flagged on the first sync. (d) Reproduce scores in a throwaway vitest file so arithmetic is verifiable, then delete it before running the suite (it requires `.env.local`).

---

## 15. Projects page gains a page-level horizontal scrollbar when the sidebar opens

**Status:** RESOLVED (fix implemented and committed).

- **Problem:** On the Projects page, expanding the sidebar caused the whole page to grow a horizontal scrollbar at viewports 1280px and below (measured down to the 768px `md` breakpoint). Other pages (Blueprint, Drift, Connections) did not overflow; the user described the "hero" region as the culprit. This contradicts the intended offcanvas behavior where the sidebar pushes content slightly right without a page scrollbar.
- **Cause (verified by headless measurement, not guesswork):** Built a temporary `/dev` route rendering the real `AppShell` + `ProjectsPage` with mock data, then measured `document.documentElement.scrollWidth` at 11 viewport widths in Chrome via CDP, both sidebar states. With the sidebar expanded, `document` overflow = exactly the sidebar width context; the offender chain was `SidebarInset` â†’ content wrapper â†’ Card â†’ table. The row has table cells with `whitespace-nowrap`; the table's min-content width (~1100px at 1280 viewport) exceeded the space left after the 256px sidebar gap (1280 âˆ’ 256 = 1024). Flex items default to `min-width: auto`, so `main` refused to shrink below its content's min-content width and pushed the page wider. At 1440px the remaining space (1184px) still fit, which is why it only reproduced at smaller laptop widths.
- **Resolution:** Added `min-w-0` to `SidebarInset` (`components/ui/sidebar.tsx`) and to the AppShell content wrapper (`components/dashboard/app-shell.tsx`). The Projects table is also wrapped in an explicit `overflow-x-auto` container (`components/projects/projects-page.tsx`) so the content column shrinks with the sidebar gap and the table scrolls internally only when actually needed. Re-measured: no page-level overflow at any tested width in either sidebar state, while narrow-then-expanded tables scroll within the Card as on the other pages.
- **What we learned:** A page-level horizontal scrollbar that appears only when a fixed-width column (the sidebar gap) is present is a flex `min-width: auto` symptom; drilling content with `overflow-hidden`/`overflow-x-auto` does not reduce the intrinsic min-content that flex items respect. Always re-verify with the sidebar in both states across a range of widths, not just the designer's viewport.

---

## 16. Production build fails: type export re-exported from a server action module

**Status:** RESOLVED (build passes).

- **Problem:** `next build` (Turbopack) failed on the Phase 2 `as-built` page with `Export TraceNode doesn't exist in target module` / `requested export doesn't exist`, despite a clean `tsc --noEmit`. The failing export lived in `.next-internal/server/app/(dashboard)/as-built/page/actions.js` and pointed at `lib/actions/inspect.ts`.
- **Cause:** A `"use server"` module (`lib/actions/inspect.ts`) re-exported a type with `export type { TraceNode }`. Next.js statically enumerates the exports of server action modules for the client action proxy; a type-only re-export is not an actionable export and Turbopack rejected it. TypeScript happily allows it, which is why `tsc` and `lint` were green and only the production bundler caught it.
- **Resolution:** Removed the type re-export from the server action module. The client `TraceLauncher` now imports `type TraceNode` directly from the engine module where it is defined (`lib/engine/trace.ts`), and `inspect.ts` imports the type normally for local use. Re-ran `pnpm build` â†’ success.
- **What we learned:** Type-only exports from `"use server"` action modules are not safe to re-export across the client boundary; `tsc`/ESLint will not flag them. When a build error names an export in `.next-internal/.../actions.js`, check for `export type` in the corresponding action module and move the type import to the engine/type module it comes from.

## 17. As-Built page 500s on any project with no snapshot: `invalid input syntax for type uuid: ""`

**Status:** RESOLVED (the guard is applied in the working tree in `lib/actions/inspect.ts` `getAsBuiltAction` â€” `live ? await db... : []` â€” verified present during Round 2). This entry was only marked OPEN because the acceptance test that found the bug ran with a no-code-change constraint; the code fix landed in the subsequent fix round.

- **Problem:** Opening `/as-built` for a freshly-created project (one with a repo but no capture/snapshot yet) throws a server-side 500. Browser shows Next.js "Application error: a server-side exception has occurred while loading localhost" (digest `4191206482`). This is precisely the state a first-time user hits right after creating a project.
- **Cause:** `lib/actions/inspect.ts` `getAsBuiltAction` line 73 runs `eq(deviations.snapshotId, live?.id ?? "")`. When no snapshot exists, `live` is `null` and the fallback is the empty string `""`, so Drizzle generates `where "deviations"."snapshot_id" = $1` with `$1 = ""`. Postgres rejects the empty string for the `uuid` column type: `[PostgresError]: invalid input syntax for type uuid: ""`.
- **Resolution:** Not yet applied. Fix direction: guard the query with `live?.id ? ... : []` (or use `inArray`/no-op when `live` is null) instead of `live?.id ?? ""`, and make `devRows` empty when there is no snapshot. Note the same `?? ""` pattern should be audited elsewhere (e.g. other `eq(snapshotId, live?.id ?? "")` sites).
- **What we learned:** "Validate a UUID reference with `?? ""`" is a footgun: an empty string compiles and type-checks fine but is not a valid Postgres `uuid` value. When a column is a `uuid` FK, nullable references must be guarded so the query is skipped or filtered with `inArray`/`isNull`, never passed as `""`. The bug only surfaces at runtime against Postgres, so it passed `type-check`, `lint`, `build`, and the unit test suite.

---

## 18. `next build` hangs before compiling while a second Turbopack dev server runs in the same project

**Status:** RESOLVED (build completes when the extra dev server is stopped).

- **Problem:** `next build --turbopack` printed the banner (`â–² Next.js 15.5.25 (Turbopack)`), loaded `.env.local`, then hung indefinitely with no further output (10-15 min timeouts). Intermittently it also returned exit code 1 with no error text. `tsc`, `lint`, and the unit suite were all green, so only the build phase was affected.
- **Cause:** Two `next dev --turbopack` instances (one on port 3000, one on port 3001) plus `next start` (port 3331) were running concurrently in the same project directory, all sharing the `.next` directory and Turbopack's persistent build cache in `.next/cache`. Turbopack dev and build contention over the shared cache stalled the build at startup, before any compilation output appeared.
- **Resolution:** Stopped the second dev instance (the agent's own test server on port 3001, keeping the user's port-3000 server untouched), then re-ran `pnpm build`. The build completed: 22 static pages generated with zero errors. The stopped dev server was restarted afterwards to restore the environment.
- **What we learned:** Because Turbopack dev and build share `.next`, running a build against the same directory as a live `next dev --turbopack` server can block the build at the very first step, with no error message that explains why. Before treating a silent build hang as a code problem, check for concurrent Next processes (`Get-CimInstance Win32_Process` looking for `next dev`/`next build`); a build that previously passed and now hangs at the banner with no compilation lines is environmental, not a regression.

---

## 19. Vitest + Testing Library: DOM accumulates across tests because RTL auto-cleanup is not registered

**Status:** RESOLVED (cleanup registered in `tests/setup.ts`).

- **Problem:** New component tests were added to the phase-2 fix-round suite (`tests/unit/home.test.tsx`, `projects-create.test.tsx`, `trace-launcher.test.tsx`), each file with multiple `it()` blocks. The second and later tests in a file failed with confusing errors: `Found multiple elements with the role "button" and name ...` and duplicate CTAs / buttons, even though each test's own assertion was individually valid when run alone.
- **Cause:** Testing Library's automatic cleanup after each test only runs when a global `afterEach` exists. Vitest runs with `globals` disabled in this project, so RTL's auto-cleanup never registered and every `render()` appended another body into the shared jsdom document. Single-test files passed only by luck; any file with more than one render surfaced duplicates.
- **Resolution:** Added an explicit `afterEach(cleanup)` in `tests/setup.ts` (importing `afterEach` from `vitest` and `cleanup` from `@testing-library/react`), which is the supported pattern when Vitest globals are off. All three affected files then passed.
- **What we learned:** Multiple-render duplicate-element failures in a Vitest project are the signature of missing RTL cleanup, not a product bug. Grep the duplicate element's visible text across the test file: if several tests render the same component, check `tests/setup.ts` for `cleanup` first. Also, the "Element type is invalid: ... got: undefined" error on a page component usually means a default import was used where the module only has a named export - check the module's exports before bisecting compiled output.

---

## 20. Browser re-QA of the 12 Phase-2 UAT fixes (headless Chrome + CDP harness)

**Status:** COMPLETED (re-QA ran; see results below). No code changes made (per the user's hard constraint).

- **Problem/context:** The user requested a fresh browser re-QA of the 12 Phase-2 UAT fixes, explicitly forbidding code modifications during QA. The prior fix-round (tests/lint/type-check/build green) was already complete; only the live browser confirmation remained.
- **Method:** A Node-native CDP harness (`lib.mjs` + step scripts in the agent temp dir) drove a headless Chrome (`--headless=new`, remote-debugging-port 9223, persistent profile) against the agent's dev server on `http://localhost:3001`. All checks were DOM-assertion based; screenshots saved to the temp `shots/` dir as evidence (this model cannot display images, so the user reviews the PNGs).
- **Environment reality discovered:** The QA account's earlier "data workspace" (the one that contained the GitHub/synced-drift projects used in the first UAT) is no longer present in the database; the account only owns the freshly-created `QA Recheck` workspace with two fresh projects (`BP QA` with a v1 Blueprint, `QA Project` with a repo but no snapshot). Consequence: any fix that depends on a live GitHub connection or captured drift data could NOT be exercised end-to-end in the browser, because there is no stored GitHub credential to sync against (sync reads `connectorCredentials` scoped to the workspace).
- **Verification results:**
  - **#1 Landing CTAs** â€” PASS. Logged-out `/` shows "Get started" (â†’ `/signup`) and "Sign in" (â†’ `/login`); clicking each navigates to the correct route (L4 `/signup`, L5 `/login` verified with cookies cleared).
  - **#2 No raw UUIDs in UI** â€” PASS. Visible `innerText` on `/projects`, `/connections`, and the Blueprint (v2) page contains no `uuid`-shaped strings; workspace switcher shows the friendly name (`QA Recheck â€¦`), not the raw id.
  - **#3 As-Built "No capture yet"** â€” PASS. Fresh no-snapshot project on `/as-built` renders HTTP 200 with the "No capture yet" empty state and an "Inspect latest" action; no "Application error" boundary and no "Something went wrong."
  - **#4 Double-click Create â†’ 1 row** â€” PASS. `doubleClick` on the project "Create project" produced exactly one table row (guarded by the projects action's rapid-double-submit guard).
  - **#5 Blueprint lock â†’ v1 / unlock â†’ revision â†’ v2 immediate** â€” PASS (after fixing the harness to type via CDP keystrokes; see below). Badge updates to `v1 Â· Locked` immediately with banner; "Edit" unlocks with banner; re-locking changed content opens the revision dialog; typing a reason and submitting archives â†’ `v2 Â· Locked` immediately, banner "Blueprint locked as version 2.", and the reason appears in the Revision Log, no reload needed.
  - **#6 Double-click Inspect dedupe** â€” BLOCKED at runtime (no GitHub/drift data), but verified in code + unit tests. `TraceLauncher.launch()` guards with `launchingRef` and `createInspectionRecord` is idempotent (unit test `inspect-engine.test.ts` "idempotency" passes). UI could not show live duplicate-free records without a connected repo.
  - **#7 error.tsx graceful error page** â€” NOT exerciseable without intentionally breaking the dev server (out of scope for a no-code-change QA); the error boundary component and copy exist but were not live-triggered.
  - **#8 GitHub OAuth scope `read:user`, no `repo`** â€” PASS. The GitHub authorize URL emitted by `/api/connectors/github/oauth` (captured via CDP network) is `â€¦/login/oauth/authorize?â€¦scope=read%3Auserâ€¦` with no `repo` in the scope. This matches the accepted fix (the earlier `repo` scope failure is logged separately as entry 13).
  - **#9 Vercel/Sentry invalid token â†’ friendly, no raw JSON** â€” PASS (friendly) / PARTIAL (copy). With an invalid token, "Verify & load" fails without leaking raw `API xxx`/`{"error"â€¦}` JSON. Observed limitation: the dialog silently stays open and shows no explicit error message line to the user (the friendly phrasing exists in the code path but wasn't surfaced in this headless run); the fix's core requirement (no raw error leak) holds.
  - **#10 Nonexistent GitHub repo sync â†’ friendly error** â€” NOT exerciseable live (needs a GitHub connection token). The server path (`syncProjectAction` â†’ `friendlyProviderMessage`) is covered by unit tests.
  - **#11 Per-row "Inspect commit <sha7>" buttons** â€” PASS in code, BLOCKED at runtime. The buttons render per commit row in `drift-dashboard.tsx:299` when `inspectable`; with no commits synced ("No commits synced yet") there are no rows to host them.
  - **#12 WebhookGuide** â€” BLOCKED at runtime. "Configure webhooks" only renders on a connected GitHub card; with no connection it is absent. The component (`webhook-guide.tsx`) and env-name copy exist in code.
- **Harness bugs found and fixed during this round** (worth recording so they are not re-debugged next time):
  - `setInput()` dispatching `input`/`change` events at the element directly did not reliably commit to React `useState` for controlled textareas; the app's own disabled/enable state did not update. Switched to real CDP keystrokes (`Input.insertText` after `Ctrl+A`), then polled React's fiber `__reactProps.value` to confirm the value landed before clicking the action button. This was the root cause of the flaky BP4/BP5 results, not an app bug.
  - Unclosed headless tabs accumulated across repeated harness runs and saturated the browser session, causing the CDP harness to hang mid-run. Fix: close remaining `page` targets via `/json/close/<id>` between runs, and restart headless Chrome when it becomes unresponsive.
  - An in-page `fetch()` to the OAuth route cannot capture the GitHub authorize redirect (`cross-origin` fetch is blocked by CORS / the network tab); capture it with a dedicated CDP `Network.requestWillBeSent`/`responseReceived` listener on a second page target instead.
- **What we learned:** (a) Headless browser QA is only as meaningful as the data available to it â€” fixes gated behind a live third-party connection cannot be proven in a fresh, disconnected environment; document which checks are code/test-verified vs. live-verified. (b) For React controlled inputs, prefer real keystrokes + fiber-value polling over synthetic `input` events. (c) Keep the headless session tidy (close tabs, restart Chrome) to avoid intermittent harness hangs that are unrelated to the app.
---

## 21. Projects page repository row does not update until reload after saving (UAT B3)

**Status:** RESOLVED (code change applied in the working tree; uncommitted).

- **Problem:** UAT B3: after editing a project's repository URL via the in-row dialog and saving, the row's repository cell kept showing the old value until a full page reload, so the save appeared to do nothing.
- **Cause:** `ProjectRepoDialog` saved through `updateProjectRepoAction` and then only called `onDone()` which issued `router.refresh()`. The table rendered straight from the server-provided `projects` props, so the visible row could not change until the server re-fetch completed (several seconds in dev), and any slower/errored refresh left the stale cell.
- **Resolution:** `ProjectsPage` keeps a local `rows` state mirror of the project rows (re-synced from server props via a `useEffect`), and `ProjectRepoDialog` now receives an `onSaved(repoUrl)` callback that updates the matching row synchronously on success; `onDone()` still triggers `router.refresh()` for the server truth. Browser-verified on `/projects`: after Save the cell changed to the new URL within ~2.5s with no reload, the saved value matched after refresh, and the change was reverted afterwards.
- **What we learned:** For row-level edits, a small optimistic client mirror is a cheap way to fix "nothing happened until reload" feedback ï¿½ but it must re-sync whenever the server props change (depend on them in `useEffect`) and normalize the value (`trim() || null`) exactly like the server action does.

---

## 22. Drift "Sync now" never persists commits to the normalized table, so As-Built Recent Commits shows a misleading empty state (UAT B5)

**Status:** RESOLVED (code change applied in the working tree; uncommitted).

- **Problem:** UAT B5: on a connected project, after syncing commits via Drift, As-Built "Recent Commits" showed "No commits captured / Connect GitHub ï¿½"; a re-capture on As-Built later made the list appear, so the empty state was transiently wrong.
- **Cause:** `syncProjectAction` (`lib/actions/sync.ts`) stored the fetched commits only inside the snapshot JSON metadata (`{ commits, pulls: [] }`) and never called `upsertCommits`; `getAsBuiltAction` reads the normalized `commits` table. A Drift-only sync therefore left the table empty.
- **Resolution:** (1) `syncProjectAction` now calls `upsertCommits(projectId, commits)` after normalization, so every Drift sync persists commits to the table; (2) `getAsBuiltAction` falls back to the newest snapshot's metadata commits via a new pure helper `commitsFromSnapshotMetadata` (`lib/utils/snapshot-commits.ts`) when the table is empty, so projects synced before this fix still display. Covered by new unit tests (`tests/unit/snapshot-commits.test.ts`, 4 cases). Live end-to-end verification is blocked: the QA account's current workspace has no stored GitHub credential, so "Sync now" returns "Connect GitHub first." (same environment limitation recorded in entry 20).
- **What we learned:** Two data-producer paths existed (As-Built capture vs. Drift sync) and only one normalized writes into `commits`. Any producer that "shows commits" must either write the table or the reads must consult both sources; keep the fallback a pure, unit-testable function.

---

## 23. Drift empty state says "Connect GitHub" even when GitHub is already connected (UAT B6)

**Status:** RESOLVED (code change applied in the working tree; uncommitted).

- **Problem:** UAT B6: with GitHub connected, a project with no synced data still showed "Connect GitHub and sync this projectï¿½", conflating "not connected" with "no data".
- **Cause:** `DriftView` (`lib/actions/sync.ts`) carried no connection information, so `DriftDashboard`'s empty state was a single hard-coded message that always pointed at connecting.
- **Resolution:** `getDriftAction` now queries `connectorCredentials` (scoped to the access workspace; `some((c) => c.provider === "github")`) and returns `githubConnected`. The empty state branches: connected -> title "No data yet", "GitHub is connected. Sync this project to pull its commit history.", with a Sync now action; disconnected -> "Connect GitHub" with a link to `/connections`. Covered by a new unit test (`tests/unit/drift-emptystate.test.tsx`) asserting both branches. Browser: the disconnected branch was verified live (it now correctly instructs connecting); the connected branch requires the OAuth credential store and is therefore unit-test-verified only in this environment.
- **What we learned:** Empty states that depend on external system state must receive that state from the server view instead of guessing from the absence of data.

---

## 24. Project switcher drops the `ws=` workspace parameter (UAT D5)

**Status:** RESOLVED (code change applied in the working tree; uncommitted).

- **Problem:** UAT D5: switching projects with the ProjectPicker on Blueprint / Drift / As-Built removed `ws=` from the URL, losing the workspace scoping for the target page load.
- **Cause:** `ProjectPicker` built the navigation URL as `` `${basePath}?project=${id}` ``, discarding all incoming search params.
- **Resolution:** The picker now reads `useSearchParams()`, copies them, sets `project`, and pushes the preserved param string (keeping `ws=` and any other query values). Browser-verified on `/drift`: after switching projects the URL retained both `project=ï¿½` and `ws=ï¿½`. (`usePersistedProject` already preserved params, so the picker was the only offending site.)
- **What we learned:** When patching a URL with a new value, clone the existing search params rather than rebuilding the query string from scratch; audit sibling components that navigate the same routes for the same bug.

---

## 25. Session drops after inactivity and refreshed session cookies lost on middleware redirects (UAT C5)

**Status:** RESOLVED for the identified app-side gap (code change applied in the working tree; uncommitted). Full behavior documented.

- **Problem:** UAT C5: after a period of inactivity, navigating could land on `/login`. The root-cause question was whether the Supabase SSR setup fails to refresh expired sessions.
- **Investigation:** The app uses the documented `@supabase/ssr` pattern (middleware `getUser()` refreshes expired access tokens; server actions/SG refresh silently). This was reproduced live with a deliberately expired session (access-token JWT `exp` and the session `expires_at` both set to the past, refresh token left valid): navigating to a protected route kept the user signed in and rotated the token (new `refresh_token`, `expires_at` restored to +1h). No app bug is reproducible for a plain expired session with a valid refresh token.
- **Cause (identified app-side gap):** `updateSession` (`lib/supabase/middleware.ts`) built its redirect responses (protected -> `/login`, auth-page-while-signed-in -> `/projects`) as fresh `NextResponse.redirect(...)` objects that did not inherit the refreshed/rotated session cookies written by `getUser()`. A refresh occurring on a redirect-bound request could therefore drop its new tokens on the next hop (extra refresh round-trip or a refresh-token-rotation race under multi-tab use).
- **Resolution:** `updateSession` now copies `supabaseResponse`'s cookies onto each redirect response before returning. This is a plain robustness fix; it does not extend token lifetimes, change expiry policy, or weaken any security control. Browser-verified: the expired-session simulation stayed logged in with rotated tokens, and the signed-in `/login` -> `/projects` redirect preserved the session. An honest 60-minute idle wait cannot be reproduced in QA; the mechanism is verified instead.
- **What we learned:** Leave auth-token lifetimes untouched when "fixing" inactivity logouts; with Supabase SSR, verify the refresh path by simulating an expired session (expired JWT claim + expired session `expires_at`, valid refresh token), and make sure refreshed cookies survive every middleware redirect.

---

## 26. `pnpm build` while the dev server is running corrupts the shared `.next` directory and 500s the app on :3100

**Status:** RESOLVED (operational; no code change).

- **Problem:** During Round 3, after completing `pnpm build` the running dev server started returning Internal Server Error on `/as-built`, and its log filled with `ENOENT ... .next\static\development\_buildManifest.js.tmp.*` errors.
- **Cause:** `next dev` and `next build` share the single `.next` directory. The build process wiped/replaced `static/development` while the dev server still held timers writing temp build-manifest files to it, so the dev server's cache became inconsistent and route compilation broke.
- **Resolution:** Stopped the dev process, deleted `.next`, and restarted `next dev -p 3100`; the app rendered normally again and all QA checks passed on the fresh server.
- **What we learned:** Never run `pnpm build` against a workspace with a live `next dev` instance â€” stop the dev server first (or isolate builds), then restart dev and re-verify. A post-build browser check is therefore always the last validation step.

---

## 27. Next.js Server Actions reject non-async exports in a "use server" module (Turbopack build error)

**Status:** RESOLVED (code change applied in the working tree; uncommitted).

- **Problem:** `pnpm build` failed with `Server Actions must be async functions` after adding `export function buildAsBuiltSnapshotRows(...)` to `lib/actions/inspect.ts` (a `"use server"` file), then failed again with `Export AsBuiltSnapshotRow doesn't exist in target module` when re-exporting a type from the same actions module.
- **Cause:** All exports of a Server-Actions module are treated as actions and must be async; a synchronous pure helper and a bare `export type` are not allowed there, and the actions bundler does not handle type re-exports.
- **Resolution:** Moved the pure helper and its `AsBuiltSnapshotRow` interface into a dedicated non-server module `lib/utils/as-built-snapshots.ts`; `lib/actions/inspect.ts` imports the helper, and the client component imports the type from the util module directly instead of from the actions file.
- **What we learned:** Keep every synchronous helper and its shared types out of `"use server"` action files (a util module is the right home); never re-export types from an actions module for client components.

## 28. Foundation rules report 500s against a QA database that has not received the new migration (M1 QA)

**Status:** RESOLVED (operational; no code change).

- **Problem:** During M1 browser QA, adding a Foundation rule on `/blueprint` persisted nothing and the card flipped into "Foundation rules are unavailable right now." The dev-server log showed two Postgres errors: `column "created_at" of relation "foundations" does not exist` on both `select ... from foundations order by created_at desc` and the `insert into foundations (...) values (default, $1, $2, default, default)`.
- **Cause:** Drizzle 0.45 emits an INSERT that names every schema column, sending `default` for any column not supplied, and a SELECT that enumerates all mapped columns. The QA database had only migrations `0000`-`0002` applied, so the new `created_at` column and the `foundation_violations` table from migration `0003` were missing. The dev server had been started from code that already included `0003`, so the app's runtime schema was ahead of the deployed schema.
- **Resolution:** Applied migration `0003` to the QA database (`DATABASE_URL` loaded from `.env.local` into the process environment, then `pnpm db:migrate`). After that, rule add/toggle/delete, the Drift alerts card, and the As-Built breach banner all worked in-browser.
- **What we learned:** Before any browser QA of a milestone that ships a new migration, apply that migration to the QA database first; otherwise every action touching the new table or columns fails even though the code, lint, tests, and type-check are clean.

---

## 29. CDP browser QA: synthetic clicks never submit forms and off-viewport clicks silently hit nothing

**Status:** RESOLVED (operational; no code change).

- **Problem:** During M2 browser QA, dispatching a synthetic `MouseEvent` on the "Add rule" submit button did nothing, and later "trusted" CDP `Input.dispatchMouseEvent` clicks also appeared to do nothing: no server action fired, no POST logged, and nothing was added or deleted through the UI.
- **Cause:** Two separate traps. (1) A synthetic `dispatchEvent(new MouseEvent("click"))` is untrusted, so it does not trigger the browser's default action, and server-action/`onSubmit` forms never submit from it. (2) The CDP `xclick` helper reads `getBoundingClientRect()` but does not scroll, so element centers below/right of the visible viewport produced impossible coordinates (e.g. `y=941` in an 800px viewport); a click dispatched outside the window is silently dropped, no element receives it.
- **Resolution:** Use a trusted CDP click at an element-center that is guaranteed visible: `scrollIntoView({ block:'center' })` first, then clamp the coordinates to `viewport - margin`, and optionally verify with `document.elementFromPoint()` that the target is actually under the point. This is how the add/delete foundation rule cycle was finally verified in-browser (row persisted, then row deleted, confirmed at the DB).
- **What we learned:** Form/save/delete flows must be clicked with trusted `Input.dispatchMouseEvent` after scrolling the target into view; a fill that dispatches `input`/`change` via the native value setter does update React controlled state (button enabled as expected), but any click that lands outside the window silently no-ops. Always confirm the shot landed (visible state change or DB row) instead of trusting "click ok".

---

## 30. CDP browser QA: a dialog triggered by a Server Action does not appear on short fixed sleeps â€” the action POST round-trip takes seconds

**Status:** RESOLVED (operational; no code change).

- **Problem:** During M4 browser QA, clicking the "Suggest revision" button (which awaits a Server Action and then opens a dialog) showed nothing after a fixed 2.5 s wait â€” no dialog, no overlay, despite the trusted click and the `POST /drift` reaching the server. Re-evaluating the DOM later showed no dialog at all.
- **Cause:** The Server Action round-trip through the dev tunnel is slow (observed `POST` completion between 1.2 s and 4.5 s on a compiled page, plus the action's own DB reads via `getDriftAction`), and the dialog is only rendered after that async round-trip resolves. A fixed sleep shorter than the round-trip checks the DOM before the state update lands; the dialog appeared only after a longer wait (~8 s). The transient `GET /login` between the two POSTs was a dev-compile/auth-bounce artifact, not a code bug.
- **Resolution:** Wait on observable UI state instead of a fixed sleep: after a trusted click, poll until the "Generatingâ€¦" label appears and then disappears, or until `[data-slot=dialog-content]` is in the DOM, with a generous retry budget. Confirm the result (dialog text, disabled Apply) rather than asserting after a timer.
- **What we learned:** Server Action-triggered UI changes cannot be verified on short fixed sleeps in dev; automation must wait for the target state. This complements the trusted-click rules in entry #29.

---

## 31. Staged revision suggestion is consumed but the Blueprint editor shows the current Blueprint in dev â€” React StrictMode double-runs the reset effect

**Status:** RESOLVED.

- **Problem:** In the running app, "Review in Blueprint" staged a generated suggestion into `sessionStorage`, but the Blueprint editor opened with the current Blueprint instead of the suggested content. The unit test for the prefill passed, so prod was assumed fine while dev (where the report was reproduced) failed.
- **Cause:** Next.js App Router enables React StrictMode in development, which mounts components twice: every effect runs, unmounts, and runs again on mount. Two effects in `BlueprintPage` are involved: the earlier-declared *reset* effect (deps `[blueprint?.version, blueprint?.isLocked]`) and the later *staged-apply* effect (deps `[projectId]`). In dev both run twice in the same commit. Pass 1 of the staged-apply effect read and removed the `sessionStorage` value and set the suggested content; pass 2 of the reset effect re-ran (StrictMode re-mount re-runs all effects regardless of deps) and overwrote `content` back to the current Blueprint. Production does not double-mount, so the fault was invisible in the prod build and missed by the non-StrictMode unit test.
- **Resolution:** Add a `stagedKeyRef` guard. The reset effect early-returns when `stagedKeyRef.current === STAGING_KEY(projectId)`, and the staged-apply effect sets that ref to the staging key *before* calling `setState`, removes the stage, then clears the ref in a `queueMicrotask` so the guard only survives the synchronous StrictMode double-invoke window and does not suppress later legitimate resets (lock/unlock/project switch). The prefill test now renders inside `React.StrictMode` to reproduce the double-invoke in CI.
- **What we learned:** Any effect that reads a consumed-once external store and another effect that resets local state will race in dev under StrictMode regardless of dependency arrays. Guard the mutual exclusion with a ref set before the consuming `setState`, and make the affected unit test render under `React.StrictMode`. This is the second StrictMode-derived bug in the flow (see also the trusted-click notes in entry #29); keep StrictMode active in tests for effect-synchronization UI.

---

## 32. Native redo (Ctrl+Y) stops working in the WYSIWYG editor after any React state flush

**Status:** RESOLVED.

- **Problem:** In the Blueprint WYSIWYG editor, bold/italic/formatting, then Ctrl+Z (undo) then Ctrl+Y (redo) did nothing: the formatting never came back. Undo worked; redo was silently dropped. Ctrl+C and Ctrl+X were unaffected.
- **Cause:** Chrome drops the editor's redo entry when the editing host is re-rendered by React between the undo and the redo keystroke - even when the re-render changes nothing in the DOM. A battery of in-page experiments isolated it: native undo/redo works on a vanilla contentEditable in the same page; suppressing the app's input handler makes redo work; read-only and serialize-only handlers (no React call) keep redo working; but running serialize + onChange -> setState -> React commit drops redo every time. Deferring the flush with requestAnimationFrame alone did not help (the flush still commits before the later Ctrl+Y). The only working configurations were those where React never touches the editor host during the session.
- **Resolution:** Wrap `MarkdownEditor` in `React.memo` whose comparator allows a re-render only when a `syncRequest` prop changes (bumped by `BlueprintPage` when an external value must apply, e.g. a staged revision or a Blueprint reset). Editing inputs change `value` but never re-render the host, so the native undo/redo stack survives. The parent still re-renders for live Lock-button state because only the editor element is skipped. The rAF deferral of `onChange` was kept so input settles, but it is not the fix on its own. Unit tests pass; browser verification with both real mouse focus and programmatic focus showed: bold -> Ctrl+Z -> Ctrl+Y restores the formatting and the Lock button reflects the document state.
- **What we learned:** "Re-render but do not change the DOM" is still a re-render as far as an editing host's native history is concerned. ContentEditable components that keep their source of truth in React state must be memoized so the host is never committed while the user is editing; the parent can keep updating everything around them. Also, programmatic `el.focus()` changed `activeElement` in the CDP browser without firing any `focus` event, so focus-state-derived memoization is unreliable there; an explicit external "sync" request is deterministic.

---

## 33. M5 embeddings: drizzle-kit generated migrations do not enable the pgvector extension, and `vector(1536)` enforces exact dimensions

**Status:** RESOLVED.

- **Problem:** During M5 (embeddings Deviation rework), `drizzle-kit generate` produced migration `0004` with a `vector(1536)` column but no extension setup. Applying it as-is would have failed on any database where pgvector is not already enabled. A first round-trip probe also inserted a 4-dimension vector and was rejected.
- **Cause:** drizzle-kit does not emit `CREATE EXTENSION` for pgvector-backed columns; the extension must be enabled out-of-band (Supabase ships it available but it still has to be created). The `vector(1536)` column type enforces the declared dimensionality, so shorter test vectors are correctly rejected by the database.
- **Resolution:** Add `CREATE EXTENSION IF NOT EXISTS "vector";` at the top of migration `0004` (end-to-end idempotent). Pushed the migration to the QA database and verified: the `vector` extension is registered, `deviation_embeddings` exists, and an insert/select round-trip of a full 1536-dimension vector preserves float values exactly (run inside a transaction and rolled back so no residue remained).
- **What we learned:** Treat an extension-backed column as two steps — DDL for the column and DDL for its extension — and always validate against the real database with a dimension-correct round-trip. The `vector(N)` column is a strong implicit guard on embedding width; embedders must be configured to match "N" exactly. (Original probe used OpenAI `text-embedding-3-small`, 1536; the final M5 provider/model is NVIDIA `nvidia/nemotron-3-embed-1b`, 2048 — see entry 34.)

---

## 34. M5 provider switch: NVIDIA `nvidia/nemotron-3-embed-1b` rejects every embedding dimension except its native 2048

**Status:** RESOLVED.

- **Problem:** During the M5 NVIDIA rework, the verified embedding model (`nvidia/nemotron-3-embed-1b`) was expected to match the old `deviation_embeddings` schema. The pgvector column was `vector(1536)` and the config default assumed 1536 dimensions.
- **Cause:** The model's native output is a 2048-dimensional vector. NVIDIA's `/v1/embeddings` endpoint returns HTTP 400 (`dimensions must be one of 2048`) for any other value, and dynamic-reduction dimensions are not supported for this model. The API also requires an `input_type` field (`passage` for documents, `query` for queries); both Blueprint and commit messages are scored as `passage` here.
- **Resolution:** Track the model's native dimension precisely: the migration column is now `vector(2048)`, `EMBEDDING_DIM_DEFAULT` is 2048, and the request body sends `input_type: "passage"`. The provider/endpoint/model/API key were also moved to dedicated per-function variables (`NVIDIA_EMBEDDING_PROVIDER`, `NVIDIA_EMBEDDING_API_KEY`, `NVIDIA_EMBEDDING_BASE_URL`, `NVIDIA_EMBEDDING_MODEL`) so the key is never shared with the revision model and each can change independently. M4's revision config was migrated in lockstep to the `NVIDIA_REVISION_*` prefix (default model `moonshotai/kimi-k3`).
- **What we learned:** Before writing a migration, pin the exact embedding width from the provider's model card — OpenAI-sized assumptions (1536) do not transfer to NVIDIA's embedding lineup. Keep one env prefix per AI function so provider/model rotation for one feature cannot disturb another.

---

## 35. Pre-existing dev servers on :3000/:3100 returned 500 on every route while a fresh isolated dev server served the same code fine

**Status:** RESOLVED (operational; verification switch).

- **Problem:** While verifying the new landing page (`components/landing/landing-page.tsx`), `Invoke-WebRequest` to `http://localhost:3000/` and `http://localhost:3100/` returned `500 Internal Server Error` (plain-text body) on **every** route (`/`, `/login`, `/blueprint`), so the change could not be verified against the running servers. Earlier in the same environment both servers had served routes normally.
- **Cause:** Not fully determined. The two long-running `next dev --turbopack` instances share `.next` and its persistent cache (see entries 18 and 26); both had been running for a long time and were started from a different working-tree state, so their internal caches were stale/inconsistent relative to the current code. The 500s were not caused by the new landing code: the same working tree served HTTP 200 on a freshly started isolated dev server on port 3999 (`node node_modules/next/dist/bin/next dev --turbopack -p 3999`), which recompiled the new component from scratch with no errors, verified in the rendered HTML (hero text, "Get started" CTA, connector copy present).
- **Resolution:** Verified against the fresh isolated dev server instead of the stale ones, then shut that test server down. No code or environment change was required; no routes were actually broken, the stale long-running servers were simply not a trustworthy verification surface anymore.
- **What we learned:** A long-running dev server can silently degrade to "500 everything" while a fresh server on the same code is healthy; when a dev server starts returning 500 on all routes including static/login ones, do not debug the app code first — verify against a freshly started isolated `next dev` on a spare port before touching anything. Also, with concurrent agents sharing the workspace, never trust a dev server whose start time predates your changes.

---

## 36. QA DB round-trip "rolled back" leaked test rows: `postgres.begin()` COMMITS on success, it does not roll back

**Status:** RESOLVED (data cleaned; verification corrected).

- **Problem:** During the M5 NVIDIA controlled test, a "round-trip inside a transaction, rolled back" DB check actually left test rows in the QA `deviation_embeddings` table. The initial test then reported "rows left: 4" instead of 0, and an earlier 2048-dim round-trip had silently committed one row too.
- **Cause:** The `postgres` (postgres.js) driver's `sql.begin(cb)` starts a transaction that **commits automatically when the callback resolves**, and only rolls back if the callback throws. The verification scripts relied on `begin` to give a rollback semantics, so on success every insert was committed. The table was empty before the tests, so all four detected rows were confirmed to be test residue (one literal `qa-roundtrip-2048` hash + the three embeddings test texts).
- **Resolution:** Deleted exactly the test rows by their known content hashes and verified `deviation_embeddings` returned to 0 rows. For future write-verification use an explicit `savepoint` or delete-only pattern (INSERT then DELETE in the same connection), or `throw` from the `begin` callback to trigger the actual rollback.
- **What we learned:** `begin()` is commit-on-success, not rollback-on-success. A test that wants "no residue" must either use a throw-to-rollback transaction or verify-and-delete; never assume the driver rolled back because the script printed a "rolled back" label. After any DB write verification, always re-query the table and confirm the row count matches the pre-test state.
---

## 38. M5 calibration control: the lexical `charGrams` formula returns a negative overlap for text with repeated trigrams (identical text scores ~0.66 deviation)

**Status:** RESOLVED (see entry 39 for the applied fix). Finding logged during Step 2 calibration; investigation-only follow-up confirmed the reproduction, then the fix was authorized and applied.

- **Problem:** While calibrating the embeddings engine against the real NVIDIA model (Step 2 of the authorized M5 follow-up), a control case compared the real Veben Blueprint (v4) against itself. Expected ~0 deviation; observed lexical deviation **0.659** (identical input). The embeddings control was correct (`1.0` similarity / `0.000` deviation), confirming the harness end-to-end.
- **Cause:** In `charGrams` (`lib/ai/deviation.ts`), the Jaccard term uses `jacGrams = dot / (a.size + b.size - dot || 1)` where `dot` is the **weighted** trigram overlap (`Σ count·count`), but `a.size`/`b.size` are the number of **distinct** trigrams. For text that repeats trigrams, `Σ cnt²` can exceed `2·|distinct|`, driving the denominator negative and `jacGrams` below zero. For the 63-token real Blueprint the repeated trigrams produced `charGrams = 0.6·cos + 0.4·jac ≈ 0.6 − 1.46 ≈ −0.46`), so even with `wordOverlap = 1` the blended similarity lands at `0.55·1 + 0.45·(−0.46) = 0.341` → deviation `0.659`. `semanticSimilarity` clamps only the final `overlap` into `[0,1]`, not the intermediate `charGrams`, so the negative survives.
- **Impact:** Lexical similarity is understated for any Blueprint/commit pair where the Blueprint (the longest text) repeats trigrams — i.e. essentially always. This inflates the already near-saturating lexical deviation (see entry 14) and explains part of why lexical scores sit so high (~0.96) while embeddings give a much flatter, better-separated scale.
- **Resolution:** None applied (out of scope; would change the Phase-1 documented heuristic). Options if ever authorized: compute `jacGrams` with count-weighted sums (`dot / (normA + normB − dot)`) or clamp `charGrams` to `[0,1]` before blending. This is a reportable calibration finding, not a code change.
- **What we learned:** A control case that scores a document against itself is the cheapest possible check of a similarity formula's sanity. Weighted-vs-set sizes in a Jaccard ratio are not interchangeable; when the weighted sum can exceed twice the set size, the ratio loses its bounds. Any future threshold calibration must be judged relative to this lexical artifact (near-zero overlap floor) rather than assuming lexical ~0 for aligned text.

---

## 39. Fix for the lexical `charGrams` negative-overlap artifact: true multiset Jaccard + per-component clamping

**Status:** RESOLVED (authorized Phase 1 follow-up; replaces the broken Jaccard term and bounds each component).

- **Problem:** The Phase 1 lexical `charGrams` term could return values outside `[0,1]` — negative for text with repeated trigrams and greater than 1 when the denominator was small but positive. This understated similarity for essentially every real Blueprint/commit pair (see entry 38).
- **Cause:** The old `jacGrams = dot / (a.size + b.size - dot || 1)` mixed a count-weighted `dot` (`Σ cntₐ·cnt_b`) with distinct-set sizes (`a.size`, `b.size`). For repeated trigrams the denominator went negative; for low-overlap text it stayed positive but tiny, inflating the ratio above 1. The final `[0,1]` clamp only masked the inflation, never the negative.
- **Resolution:** Replaced the term with a true multiset Jaccard `jacGrams = Σ min(cntₐ, cnt_b) / Σ max(cntₐ, cnt_b)` (mathematically bounded to `[0,1]` for any inputs), and clamped each component (`cosine`, `jacGrams`) to `[0,1]` before the `0.6`/`0.4` blend inside `charGrams` (lib/ai/deviation.ts). The blend weights (0.55 word overlap / 0.45 char grams), the thresholds, the embeddings engine, and all banding were left unchanged. Identical text now yields similarity `1.0` / deviation `0` (verified: real Blueprint v4 against itself → `charGrams = 1`, deviation `0`).
- **Verification:** Added a regression test in `tests/unit/deviation.test.ts` (long, trigram-heavy Blueprint compared to itself → similarity `1`, deviation ≈ `0`). Full deviation suites pass: `deviation.test.ts` (9 tests) + `deviation-v2.test.ts` (18 tests), and the overall suite remains green (179 tests, +1 regression test). Type-check (exit 0) and per-file eslint clean.
- **What we learned:** (a) A multiset Jaccard must be built from `Σmin/Σmax`, never from a weighted dot over set sizes — those do not cancel. (b) Sticking with count-weighted cosine + multiset Jaccard keeps the Phase 1 heuristic unchanged in spirit while making `charGrams` a proper bounded similarity. (c) The 96%-deviation finding (entry 14) is a separate vocabulary-mismatch artifact (`wordOverlap = 0`), not this bug; both were verified independently.

---

## 37. M5 review: per-commit Drift dots and the caption did not use the method actually used for the stored score

**Status:** RESOLVED.

- **Problem:** During the M5 code review, two consistency defects surfaced. (1) The Drift headline score is stored once per sync from `computeDeviation` (lexical or embeddings depending on configuration at sync time), but the per-commit alignment dots were computed client-side in `CommitList` with `alignBand`, which always ran the Phase 1 lexical `deviationScore` - so with embeddings enabled the headline could read 73% while matching commits lit up as "aligned" using the lexical heuristic. (2) The captions ("Comparisons use basic lexical fallback.") and `DriftView.deviationMethod` were derived from `embeddingComparisonAvailable()`, i.e. from whether embedding configuration *could* run, not from the method that actually produced the stored/displayed score.
- **Cause:** `deviations` had no column recording which method produced each score, and the per-commit band was computed in the browser where embeddings cannot run. `getDriftAction` reported config availability instead of the stored row's method.
- **Resolution:** Added `deviations.method` (text, not-null, default `lexical`; migration `0005` generated and applied to QA - all 8 existing rows correctly backfilled to `lexical` because M5 was never enabled). Sync and capture now persist the `method` returned by `computeDeviation`. `getDriftAction` reads the latest row's stored `method`, uses it for `deviationMethod`, and computes per-commit bands server-side with the new `deviationForMessages` (lib/engine/deviation-v2.ts) so the dots use exactly the method the headline used (embedding failures fall back to lexical per message, mirroring `computeDeviation`). `drift-dashboard.tsx` no longer computes bands client-side; `CommitRow.band` is now server-computed.
- **What we learned:** "Which method is available" and "which method actually ran" are different questions; record the method on the row that stores the score and drive all UI from it. Client-side recomputation of a metric that can be produced with a server-only method will diverge the moment configurations differ.

---

## 40. M6 E2E build: download flakiness, `process.loadEnvFile` missing in `@types/node@20`, and page interception cannot stub server-side provider calls

**Status:** RESOLVED (methods).

- **Problem:** While standing up the M6 Playwright suite several repeatable tooling problems had to be solved before a spec could run: `pnpm add @playwright/test` timed out with no writes; `playwright install chromium` failed mid-download (ECONNRESET); `tsc --noEmit` rejected `process.loadEnvFile`; the first mock design (Playwright `page.route` stubs for the connectors) intercepted nothing; the Playwright config defaulted to globalSetup running the destructive reset; and the full `pnpm test` unit run intermittently fails a pre-existing jsdom component test with "Test timed out in 5000ms" under heavy parallel load.
- **Cause:** (a) Network instability in this environment during large downloads; a plain retry succeeded. (b) `process.loadEnvFile` is a Node 20.12+ API not declared in the pinned `@types/node@20`, so `tsc --noEmit` fails even though the runtime supports it. (c) The connectors call GitHub/Vercel/Sentry from **server** code (route handlers / server actions); Playwright's `page.route` intercepts only browser-initiated requests, never server-side HTTP, so a pure-playwright stub cannot work. (d) Slow hardware under full-suite load lets vitest's 5 s test timeout race in timing-sensitive jsdom component tests: three consecutive full runs each timed out a *different* pre-existing file (`trace-launcher.test.tsx`, `inspect-page.test.tsx`, `projects-create.test.tsx`), while every one of those files passes in isolation and none is touched by M6. (e) globalSetup runs before webServer, so an unguarded reset would have wiped and reseeded the target DB on every `playwright test`.
- **Resolution:** Retried the downloads until they succeeded. Replaced `loadEnvFile` with a small project-owned `.env.e2e` parser (`tests/e2e/support/load-env.ts`, the same logic inlined in `scripts/e2e-reset.mjs`). Built a real local provider mock (`tests/e2e/support/mock-server.mjs`, port 9411) that answers the small API subset the connectors use, and pointed the connectors at it through new `*_API_BASE` / `*_BASE_URL` env overrides in `lib/connectors/{github,vercel,sentry}/index.ts` (NVIDIA already had a base URL). The reset script is destructive by design and refuses to run without `--yes` or `CI=1`; globalSetup passes `--yes`. For the flaky unit tests: confirmed each failing file passes alone, a full-suite re-run then passed, and no app code was changed.
- **What we learned:** (a) For E2E against a server-fetching app, the correct pattern is a lightweight local HTTP mock of each provider behind env base-URL overrides in the real connector code — Playwright request interception is browser-only. (b) Do not assume Node runtime APIs exist in the pinned `@types`; a 15-line env reader is simpler than a types upgrade. (c) A destructive globalSetup must self-guard with an explicit flag; silence on the CLI is not enough. (d) When the full unit suite reports one jsdom timeout under load, verify the file in isolation before investigating a regression — on this machine that failure mode recurs on nearly every full run with a different pre-existing timing-sensitive file each time, and is never caused by the changes under test. (e) The Phase 1 lexical deviation saturates near ~0.95 for real Blueprint/commit pairs regardless of content (see entry 14), so every seeded E2E sync reads "major" drift; E2E assertions must target that saturated scale rather than expecting small numbers.

---

## 41. M6 E2E first live run: E2E DB had no schema, and the revision preload passed `JSON.stringify` output into a `text[]` column

**Status:** RESOLVED.

- **Problem:** The first live E2E runs failed before any spec executed. `pnpm e2e:reset --yes` first failed with `password authentication failed for user "postgres"` against the dedicated E2E Supabase DB, and after the user supplied a fresh Session Pooler string, the second attempt failed with `relation "foundation_violations" does not exist`; after that was addressed, seed Step 8 failed with `malformed array literal: "["pnpm-lock.yaml"]"`.
- **Cause:** (a) The DB password in the first `E2E_DATABASE_URL` did not match the E2E project's pooler (project/service-role keys were valid; both plausible percent-decoding levels of the password were rejected with `28P01`, so it was not an encoding problem — the fresh dashboard string fixed it). (b) The E2E database is brand new and **no migrations had been applied**: the app schema (migrations `0000`–`0005` in `drizzle/`) never runs automatically, so `foundation_violations` (from `0003`) and everything else was missing; the reset script assumes the schema exists. (c) In `scripts/e2e-reset.mjs` Step 8, commits were inserted with `changed_files` passed as `JSON.stringify(c.files)` — a string — into `commits.changed_files` which is declared `text[]` (`lib/db/schema.ts`), and PostgreSQL rejected the non-array literal.
- **Resolution:** (b) ran `pnpm db:migrate` with `DATABASE_URL` set to the E2E URL (sourced from `.env.e2e`, never printed; drizzle-kit applies migrations to the target database, committed to `__drizzle_migrations`). (c) pass the JS array directly (`${c.files ?? []}`) so postgres.js serializes a proper array literal. The reset then completed: tables truncated, E2E user created, 3 workspaces / 7 projects / 6 encrypted credentials / 6 locked Blueprints v1 / Revision preload seeded. The CI job already runs `pnpm db:migrate` before `pnpm e2e`, so CI ordering was already correct; only local setup needed the explicit migrate step.
- **What we learned:** (a) A fresh E2E database needs one explicit `<migrate-on-E2E>` step before the reset script; the reset script itself assumes the schema exists and should never create it. (b) For a `text[]` column, let the driver serialize the JS array — `.array()` columns must not receive a `JSON.stringify` string. (c) When `28P01` persists across all plausible em-encoding interpretations and the other project credentials work, the fix is a freshly copied dashboard connection string, not more parsing.

---

---

## 42. Landing-page Sign In/Get Started appear broken: dashboard AppShell crashes on every render with an invalid hook call

**Status:** RESOLVED.

- **Problem:** From the landing page, clicking "Sign in" or "Get started" landed on the expected auth page, but the sign-in navigation appeared broken: after authentication, the app showed either the route-level "Try again" error boundary or the dev overlay runtime error "Invalid hook call. Hooks can only be called inside of the body of a function component." The crash pointed at components/dashboard/app-shell.tsx:207 calling useSidebar (which calls React.useContext) from inside a useEffect callback.
- **Cause:** Commit 32863a6 (history navigation) added a click-outside-to-close effect that invoked the useSidebar() hook inside the useEffect body. Hooks may only be called at the top level of a component body; calling React.useContext from inside an effect callback violates the Rules of Hooks, so any authenticated user reaching /projects crashed the entire dashboard shell. This was a dashboard render bug, not an auth or landing-page bug: the sign-in flow itself was intact. A compounding environment issue was a pre-existing stale dev server on :3000 returning 500 on every route (see entry 35).
- **Resolution:** Extracted the click-outside logic into a dedicated child component SidebarOutsideClickDismiss in components/dashboard/app-shell.tsx that calls useSidebar() at its own top level, uses it inside a useEffect, and is rendered inside <SidebarProvider>. The broken effect was removed from AppShell. Behavior is unchanged; only the hook call site was corrected.
- **Verification:** pnpm type-check passes. ESLint: the changed file has no new issues (only a pre-existing SidebarSeparator unused-import warning). Playwright E2E (	ests/e2e/auth.spec.ts) on the dedicated E2E Supabase project: 3/5 passed, and the "signed-in user lands on Projects" step rendered the full dashboard (sidebar, Projects heading, table, user menu) instead of the error boundary, confirming the crash is gone; the 2 failures were environmental (Supabase confirmation-email rate limit for the signup test, and a 120 s cold-compile timeout in dev), not the dashboard.
- **What we learned:** (a) A hook read from context must never be called inside useEffect; if an effect needs context, place that call in a child component rendered under the provider. (b) When auth navigation "stops working", check whether the target page itself crashes on render before suspecting the auth flow or the middleware. (c) Reuse a fresh, isolated dev server when reproducing (entry 35); stale servers on :3000/:3100 can mask the real behavior with blanket 500s.

---

## 43. Stripe SDK v22: subscription period fields moved from the subscription to its items

**Status:** RESOLVED.

- **Problem:** The Stripe webhook sync (`lib/stripe/sync.ts`) read `subscription.current_period_start` / `subscription.current_period_end` from the top level of the Stripe `Subscription` object and the type-checker rejected the access: the fields no longer exist on the subscription in the installed Stripe SDK version.
- **Cause:** Stripe API/SDK changed; `current_period_start` and `current_period_end` now live on each subscription item (`subscription.items.data[0].current_period_start`, etc.) rather than on the subscription itself.
- **Resolution:** `subscriptionToRow` in `lib/stripe/webhook-utils.ts` reads the period fields from the first subscription item (`subscription.items.data[0]`), with a `null` fallback when no item exists. Period values are in Unix seconds and are converted with `new Date(seconds * 1000)`.
- **What we learned:** When consuming Stripe types, do not trust field positions from older API docs/samples; the period fields are item-scoped in current versions. Keep such mapping in a small DB-free utility so it stays unit-testable (covered in `tests/unit/stripe-webhook.test.ts`).

---

## 44. Turbopack build: `Cannot find module for page: /docs/connections/page` (ENOENT) caused by a stale `.next` cache

**Status:** RESOLVED.

- **Problem:** `pnpm exec next build --turbopack --no-lint` failed during static generation with `Error [PageNotFoundError]: Cannot find module for page: /docs/connections/page` (code `ENOENT`), even though `app/docs/connections/page.tsx` existed on disk. The build enumerated 41 pages but errored on the very first static page pass.
- **Cause:** The incremental Turbopack build cache in `.next` was stale after the project gained new routes during the session (the docs pages were added while a prior build cache existed), so Turbopack referenced a module the filesystem no longer mapped.
- **Resolution:** Removed the `.next` directory and rebuilt; the build then compiled cleanly and prerendered all 41 routes (0/41 → 41/41), including every `/docs/*` page and `/api/stripe/webhook`.
- **What we learned:** When `next build` fails with `PageNotFoundError`/`ENOENT` for an existing page, suspect the stale `.next` cache before the page code; a clean rebuild resolves it. Note for upstream verification: `next build --no-lint` was used because the project has pre-existing ESLint errors in unrelated public pages (about/blog/contact/privacy/security/terms and the landing page) that predate this task and are out of scope to fix.

---

## 45. `config/plans.ts` was found wrapped in Markdown fences with drifted Pro-plan copy, breaking the pricing test suite

**Status:** RESOLVED (file rewritten; full suite regained green).

- **Problem:** After the sidebar review round, the isolated run of `tests/unit/pricing-page.test.tsx` failed to import with `TypeError: "" is not a function` at `config/plans.ts:1:3`, and the three copy assertions failed too. The earlier full suite (05:18) had passed, so the file had changed mid-session: it contained a literal Markdown fence (` ```ts ` on line 1, ` ``` ` on line 48) and drifted Pro-plan copy (`pro.cta: "Coming soon"`, `pro.tagline` echoing "Everything in Free" — which also broke the "unique `Everything in Free` element" assertion). The on-disk tests/copy contract demands `pro.cta: "Upgrade to Pro"` and no "Everything in Free" in the tagline.
- **Cause:** The backing writer for this file remains unidentified (its `LastWriteTime` fell during a vitest run and was not authored by the agent this session); whatever wrote it emitted Markdown fences around TypeScript and partially rewrote the Pro-plan copy. This was not a code change by the test suite — vitest does not write source files.
- **Resolution:** Rewrote `config/plans.ts` as clean TypeScript (no fences) with the Free features untouched and the Pro plan restored to the contract: tagline "Support Veben and unlock Pro capabilities as they roll out.", features `["Everything in Free", "Pro capabilities as they are released"]`, CTA "Upgrade to Pro". Verified stability: the file's mtime then stayed fixed across the whole suite, and a fence scan of `config`, `lib/stripe`, and `lib/email` found no other `.ts`/`.tsx` with stray fences. Pricing suite (5/5) and full suite (217/217) green; `type-check` clean; lint shows no issues in the file.
- **What we learned:** (a) Treat `.ts`/`.tsx` data/config files as potential corruption targets: a valid file that suddenly starts failing to import at line 1 can be a stray Markdown fence, so scan for `^```` lines first. (b) Validate plan/pricing copy against the tests before and after a session; tests are the contract (`cta`, unique feature strings, price labels). (c) Confirm reproducibility: run the file's own suite right after a rewrite (isolated), then re-check mtime to ensure nothing re-writes it mid-run.

---

## 46. UX review: no way back to the dashboard from Docs, no sidebar active state, and unprofessional "Back to <page>" buttons

**Status:** RESOLVED (code changes applied in the working tree; uncommitted).

- **Problem:** Navigation gaps found during the sidebar review: (a) from the public Help/Docs pages there was no route back into the app — the header offered only "Veben home"; (b) the sidebar highlighted only Workspace items with an exact pathname match, so nested pages (`/drift/inspect`, `/blueprint/diff`, `/docs/api`) and the General group never highlighted, leaving users without a "where am I" signal; (c) Inspect and Revision Diff pages used explicit "Back to Drift" / "Back to Blueprint" buttons, a pattern the user judged unprofessional (compare Firebase/GitHub, which use breadcrumbs).
- **Cause:** Design gaps rather than logic errors: the docs shell had no auth-aware exit; `SidebarMenuButton isActive` was applied only to workspace items with exact `pathname === href`; the detail pages predated any shared breadcrumb pattern.
- **Resolution:** (a) A client-side `DocsAccountLink` in the docs header keeps "Veben home" and, when `supabase.auth.getUser()` reports a session, adds an "Open dashboard" (→ `/projects`) button; docs pages remain statically prerendered. (b) `app-shell.tsx` now computes `isActive` with prefix matching (`pathname === href || pathname.startsWith(href + "/")`) and applies it to every nav item, including the General group (Upgrade to Pro active on `/pricing`/`/billing`; Help / Docs active on any `/docs/*`). (c) A shared `PageBreadcrumb` component replaces the back buttons: "Blueprint / Revision Diff" and "Drift / Inspect", where the parent crumb is a muted link and the current crumb is plain text.
- **What we learned:** Navigation affordances (active state, breadcrumbs, and an app exit from public surfaces) are as much a part of UX review as visual styling. Base UI's `useRender` materializes boolean state as `data-active=""`, which drives sidebar highlight CSS and is a reliable test hook; base-ui `Button` with `nativeButton={false}` renders an `<a>` with `role="button"` (relevant when asserting roles in tests).

## 47. Resend verification: `@next/env` skips `.env.local` under `NODE_ENV=test`, and a send-only Resend API key cannot confirm delivery

**Status:** RESOLVED (verification completed; one real test email sent; no code changes).

- **Problem:** Task was to verify that `.env.local` Resend configuration is read server-side, send a single test email through the existing `lib/email/resend.ts` implementation, and confirm arrival — without exposing the API key. Two verification blockers appeared: (a) a throwaway vitest check that called `@next/env`'s `loadEnvConfig` reported `RESEND_API_KEY` as absent even though `.env.local` clearly configures it; (b) after a successful send, the delivery-confirmation poll against `GET /emails/{id}` returned `401` with `This API key is restricted to only send emails` (`restricted_api_key`).
- **Cause:** (a) Vitest forces `NODE_ENV=test`, and Next's `@next/env` loader deliberately does not load `.env.local` when `NODE_ENV=test` — so the check harness, not the app, was skipping the file. (b) The configured Resend API key is a restricted, send-only key; Resend does not allow read endpoints (delivery status) with it.
- **Resolution:** (a) Simulated the real server state in the check by setting `process.env.NODE_ENV = "development"` before `loadEnvConfig(dir, true, undefined, true)`, then restoring it — this reproduced the exact loader path the Next dev server uses. Result: `RESEND_API_KEY` present and non-empty, key format valid (`re_` prefix, no leading/trailing quotes or whitespace), `isResendConfigured()` true, sender `Veben <onboarding@resend.dev>`. The one allowed test email was then sent through the real `sendEmail()` and accepted by Resend (email id `98d2a953-0d29-4bea-b134-c7482319b4bd`). (b) Delivery status cannot be read back with a send-only key, so arrival confirmation is done by checking the recipient inbox; the throwaway script was deleted.
- **What we learned:** When verifying server-side env reads, remember Next's `@next/env` intentionally ignores `.env.local` under `NODE_ENV=test` (and `NODE_ENV=production` without a local-prod file); simulate the real `NODE_ENV`. Resend restricted API keys are send-only by design — plan for inbox (or webhook) confirmation of delivery rather than API read-back. Never print the API key value; verify presence/format heuristics only.

## 48. Sidebar would not close on an outside click, and the pricing page had no way back

**Status:** RESOLVED (applied in working tree; uncommitted).

- **Problem:** (a) On desktop, opening the off-canvas app sidebar and clicking the page content left the sidebar open — only the trigger closed it. On mobile the behavior was also wrong: because the Sheet renders in a portal outside the layout, clicks inside the sidebar itself were treated as outside clicks and toggled it closed unexpectedly. (b) `/pricing` (reached from the "Upgrade to Pro" sidebar item) was a completely clean slate with no header, so the only way back was the browser back button.
- **Cause:** (a) `SidebarOutsideClickDismiss` measured containment against `data-slot="sidebar-wrapper"`, which wraps the entire app shell (content included), so real outside clicks never matched the "outside" branch on desktop; on mobile the Sheet portal sits outside that wrapper, so the same check also misfired inside the panel. (b) `MarketingLayout` intentionally renders no header and the pricing route used it straight, leaving no exit.
- **Resolution:** (a) The dismiss handler now runs on desktop only and treats the sidebar panel (`data-slot="sidebar-container"`, plus trigger and rail) as "inside" — clicking the surrounding page area collapses the off-canvas sidebar. Mobile is left to the base-ui Sheet's own dismissible backdrop, which closes on a backdrop tap or Escape. (b) `MarketingLayout` gained opt-in `header` + `signedIn` props; `/pricing` passes both and now renders a slim sticky header with the brand (links home) and either "Open dashboard" (`/projects`, signed in) or "Sign in" (`/login`) — the same exit pattern as the docs header. Browser back alone was judged insufficient for a page reached from inside the app, since visitors can arrive via a shared link or a fresh tab with no history. Note: the header deliberately stays off other marketing pages.
- **Testing note:** While re-running the full suite, a stale `settings-page.test.tsx` failed: its `/later phase/i` matcher hit two elements and it referenced copy that no longer exists. The assertions were tightened to the actual component text (product code unchanged). Full suite 228/228, type-check clean, ESLint clean on changed files, `/pricing` smoke-tested live.
- **What we learned:** For click-outside dismissal, "outside" must be measured against the interactive panel, not the layout wrapper (which usually wraps the content too); global document handlers must be skipped on mobile because portal content breaks containment math. ESLint's `@next/next/no-html-link-for-pages` requires `next/link` (not raw `<a>`) for internal links on marketing pages. Re-run the whole suite after UI work: stale tests, not product code, can be the only thing keeping CI red.

---

## 49. Vercel connection fails for a Team-scoped access token: `/v2/user` denied and the team slug sent as `teamId`

**Status:** RESOLVED (code changes applied in the working tree; uncommitted).

- **Problem:** Connecting Vercel from the Connections UI with a valid Team-scoped access token (scope "Veben" team, 90-day expiry, project "Veben" linked to `arthurone95-tech/Veben`) failed. First error: "Access to this Vercel resource was denied" (a 403); after retrying: "Not found on Vercel - the repository, project, or organization may not exist or may not be accessible with the current connection" (a 404).
- **Cause:** The connector was written for a Full-Account (personal) token and did not handle Team-scoped tokens. (a) `verifyVercelToken` required `GET /v2/user` to succeed, but team-scoped tokens can be denied that personal resource (Vercel returns 401/403/404 there), and the `Promise.all` then failed the whole probe. (b) The connection dialog discarded the team UUID returned by `GET /v2/teams` (which returns `{ id, slug, name }`) and passed the team **slug** as the `teamId` query parameter - Vercel expects the team identifier (`team_...` UUID) there and provides a separate `slug` parameter, so project discovery returned 404. Vercel docs: team-scoped tokens may be scoped implicitly and may omit the parameters entirely; an explicit `teamId` must be the real identifier. No GitHub repository/org identifier was involved (project selection already used the Vercel project UUID), and the token itself was valid and correctly scoped.
- **Resolution:** (a) `verifyVercelToken` now treats `GET /v2/user` as non-fatal (401/403/404 tolerated; the display login falls back to the team name/slug), while `GET /v2/teams` and project discovery remain the authoritative verification path - genuine 401/403 failures there still reject the connection. (b) `TokenConnectDialog` now maps Vercel teams by `t.id` (the UUID) instead of `t.slug`, so `GET /v9/projects?teamId=<UUID>&limit=100` is well-formed and the stored config/replay path (`GET /v6/deployments?teamId=...`) receives a valid team identifier. No schema or token changes; GitHub and Vercel deployment functionality untouched.
- **Testing:** New regression tests `tests/unit/vercel-connector.test.ts` (9 cases: team-scoped verify with `/v2/user` 403 tolerated and fallback login; 401/403/404 tolerated on `/v2/user` while `/v2/teams` stays authoritative; genuine 401/403 on `/v2/teams` still fail; rate-limit on `/v2/user` is surfaced; team UUID transmitted as `teamId`; `teamId` omitted when unselected; unauthorized projects 401 propagates) and `tests/unit/token-dialog-vercel.test.tsx` (the dialog passes the team UUID as `teamId` - never the slug - and saves `{ teamId: UUID, projectId }`). Full suite, type-check, lint, and production build verified green.
- **What we learned:** (a) Vercel access tokens come in personal/team/project scopes with different API-surface behavior: team-scoped tokens may be denied `/v2/user`, and they should either omit `teamId`/`slug` or pass the real `team_...` UUID; the team slug is a separate query parameter and is not a valid `teamId`. (b) A connections flow should validate through the resource endpoints the flow actually needs (teams/projects), not through a convenience identity endpoint. (c) When a UI presents API identifiers, keep the canonical id for API calls and use the slug/name only for display.

---

## 50. Vercel team-scoped token STILL fails after entry 49: `GET /v2/teams` is the real gate and it is also denied for team-scoped tokens

**Status:** RESOLVED (code changes applied in the working tree; uncommitted).

- **Problem:** After the entry 49 fix, connecting Vercel in the local app with the same valid team-scoped token (scope "Veben" team) still failed at Connect with "Access to this Vercel resource was denied" (the `friendlyProviderMessage` 403 text). The fix entry 49 made `/v2/user` non-fatal but explicitly left `/v2/teams` as "the authoritative verification path".
- **Cause:** Real Vercel denies `GET /v2/teams` for a team-scoped token. `GET /v2/teams` (List All Teams) returns "all the Teams the authenticated USER is a member of" - it is a user/account-level collection. A team-scoped token is not a full-account token and gets 403 `forbidden` (`{"error":{"code":"forbidden","message":"You do not have permission to access this resource."}}`), the same denial class as `/v2/user`. With the running code, Verify & Load performs exactly two requests: `/v2/user` (401/403/404 tolerated) and `/v2/teams` (hard). The observed 403 message therefore can only originate from `GET https://api.vercel.com/v2/teams` -> 403. Confirmed by a static elimination: eliminating every other possible source, the hard `/v2/teams` call is the only remaining 403 producer, and Vercel's own docs describe `/v2/teams` as an authenticated-user collection that 403s when the principal lacks the teams-resource permission.
- **Resolution:** `verifyVercelToken` is now scope-aware and never hard-depends on user-level endpoints. `/v2/user` and `/v2/teams` are both non-fatal (401/403/404 tolerated). When `/v2/teams` succeeds, the full-account path is used (teams from the list). When it is denied, the token is treated as team-/project-scoped: the token is validated with `GET /v9/projects` (no `teamId`, no `slug` - Vercel infers the owning team from the token's scope) and the single team is derived from the response's per-project `accountId` / `accountName`. Genuine invalid tokens still fail because `/v9/projects` returns 403 for them (previously verified live against the real API). `listVercelProjects` and `TokenConnectDialog` are unchanged: the dialog keeps passing the team UUID (`t.id`) as `teamId` for project selection and save.
- **Testing:** Temporary safe diagnostics in `vercelGet` (logging only method, host + pathname, status, and the response error `code`/`message`, never the token/headers/query values) were installed in the running dev server and removed after the fix. Regression tests were rewritten to the scope-aware behavior: full-account token (projects endpoint not called), `/v2/user` 401/403/404 tolerated, `/v2/teams` 403 leading to the `/v9/projects` fallback, fallback derivation from `accountId`/`accountName` (and when `accountName` is absent), empty fallback projects, invalid-token rejection (403 on `/v9/projects`), 429 surfaced on both user-level endpoints, and the team UUID still passed as `teamId` for project selection (dialog). Full suite, type-check, lint, and production build green; invalid-token rejection re-verified live against the real Vercel API.
- **What we learned:** Token scope determines the reachable API surface. `/v2/teams` and `/v2/user` are user/account-level endpoints and are NOT validation targets for team-scoped tokens. The correct gate is the resource endpoint the flow actually needs (`/v9/projects`), which works across Full-Account, Team, and Project scopes with `teamId` omitted. Root-cause analysis must re-run against the actual runtime after each fix rather than relying on the previous fix's assumptions, and regression tests must be rewritten when the failure semantics change (the old "403 on /v2/teams still fails" test was actively wrong once `/v2/teams` became tolerable).

---

## 51. Runtime-error pipeline reported "Sentry unavailable" while a real event exists in Sentry — TWO proven root causes stacked, masked by the generic catch

**Status:** RESOLVED (all three causes fixed, deployed to production, verified live end-to-end). Cause 1 was eliminated by re-issuing the token with the missing scopes. Causes 2 and 3 were fixed in `lib/connectors/sentry/index.ts` + capture diagnostics in `lib/engine/capture.ts`, deployed to Vercel production (`dpl_8Tcmb9aXFP7UifwicBwaJoAoc2ir`, aliased `veben.vercel.app`) and verified. <span style="color:red">Commit/push still pending explicit user authorization.</span>

- **Problem:** Veben Own Sentry (production) holds the real event `Veben Sentry production test` (project slug `javascript-nextjs`, id `4512076591529984`, environment `production`, release `b7c527f6a837f6b2fa9b0b83373fdade5211ebc3`), and the Sentry connector IS pointed at that project, yet an As-Built capture completes as PARTIAL with `unavailable: ["Sentry"]` ("Partial capture — Sentry unavailable.") and the Runtime Errors card stays empty. Repro on real production app (authenticated, Capture now) and locally against the same stored credential.
- **Cause 1 (proved, now RESOLVED by re-issuing the token):** The connected Sentry auth token lacked the `event:read` scope required by `GET /api/0/projects/{organization_id_or_slug}/{project_id_or_slug}/issues/`; the endpoint returned **403** `{"detail":"You do not have permission to perform this action."}`. Live A/B: organizations → 200, org detail by numeric id → 200, projects → 200 (contains `javascript-nextjs`), issues → 403 for BOTH the numeric org id and the slug (the numeric-org-ID hypothesis is REFUTED — the numeric id is a valid, token-scoped identifier, and a slug-only fix could not have helped). After the user re-issued the token with `alerts:read event:read member:read org:read project:read team:read` and re-saved the connection, the ENTIRE Sentry matrix returned 200 with the new stored credential (fingerprint `d4c83a72b4f6`, single credential row `8c790858-…`, config `{org:"veben", project:"javascript-nextjs"}`, `SENTRY_API_BASE` NOT set in Vercel — default `https://sentry.io/api/0` is used). Token/problem #1 eliminated.
- **Cause 2 (proved, now RESOLVED):** With the issues call now returning data, `sentryConnector.normalize` throws a ZodError on every captured error group. The Sentry issues response represents `count` as a **string** (`"2"`; confirmed `countTypeOf:"string"` on `GET /issues/7729207650/`), but `NormalizedErrorGroupSchema.eventCount` is `z.number().int().nonnegative()` (`lib/connectors/schemas.ts`) and `normalize` uses throwing `parse` (`lib/connectors/sentry/index.ts`). Real instrumented capture surfaced: `ZodError: [ {"expected":"number","code":"invalid_type","path":["eventCount"],"message":"Invalid input: expected number, received string"} ]`. This exception hits the generic `catch` in `captureProjectSnapshot` (Sentry branch), which turns ANY error into `unavailable.push("Sentry")`, so the banner is identical to cause 1 and the real error stayed hidden until instrumented. **Fixed:** `eventCount: Number(issue.count ?? 0)` at the adapter boundary (`RawIssue.count: number | string`); the strict internal `NormalizedErrorGroupSchema.eventCount` zod schema is unchanged. String `"2"` → `2`, numeric counts keep working, missing/null → `0`.
- **Cause 3 (proved, now RESOLVED):** Release linkage used `GET /issues/{id}/releases/latest/`, which returns **404** for both issues (`7729207650`, `7729120188`). `issueRelease()` swallowed it and returned `null`, so every error group was persisted with `release: null`, and the Runtime Errors card and Inspect runtime node filter on `e.release && shaMatches(...)` → always empty. The release IS available on the issue itself: `GET /issues/7729207650/` returns `firstRelease.version` = `lastRelease.version` = `b7c527f6a837f6b2fa9b0b83373fdade5211ebc3` (the production commit). **Fixed:** `fetchData` now resolves the release with NO extra API request when the list payload carries it — `issue.lastRelease?.version ?? issue.firstRelease?.version` (`lastRelease` preferred); only when both are absent does it fall back to a single `GET /issues/{id}/` (never `/releases/latest/`). The obsolete `/releases/latest/` call was removed entirely.

  Identifier map (confirmed live, safe non-secret data): org id `4512076585828352` = slug `veben` = name `Veben`; project id `4512076591529984` = slug `javascript-nextjs` = name `javascript-nextjs`; issue id `7729207650` = shortId `JAVASCRIPT-NEXTJS-2` = `Error: Veben Sentry production test`.
- **Fix 3 — diagnostics (APPLIED):** `lib/connectors/errors.ts` gains `ProviderDiagnostic { provider, operation, status, message, capturedAt }` + `providerDiagnostic(err, {provider, operation})` (sanitized bearer-token/API-key material redacted, 300-char cap, HTTP status carried from `ApiError`). `lib/engine/capture.ts` records the failing stage (`fetchData` / `normalize` / `upsertErrorGroups`) for the Sentry enrichment and returns `diagnostics[]` on `CaptureResult`; the user-facing banner stays concise (`Sentry unavailable`), while safe diagnostic detail is preserved instead of flattened away. Decrypt failures also produce a diagnostic. Tests prove tokens never appear in diagnostics.
- **Testing (live A-to-A + post-fix verification):** Real production app authenticated via OAuth; pre-fix capture → `Captured As-Built (25 commits). Deviation 84% (major). Partial capture — Sentry unavailable.` Post-fix (local build and deployed production): capture banner → `Captured As-Built (25 commits). Deviation 84% (major).` with NO partial/Sentry-unavailable text; Runtime Errors card lists `Error: Veben Sentry production test · 2 events · release b7c527f6a…` (full sha `b7c527f6a837f6b2fa9b0b83373fdade5211ebc3` stored in `error_groups.release`) and `TypeError …updateFrom · 1 events` (release `null` — Sentry has no release assigned to it); Inspect trace root commit `b7c527f…` with Runtime Error node status `ok` → `error | 2 events: Error: Veben Sentry production test`, Deployment node shows the new production deployment `veben-8naebtbo2-veben.vercel.app`. Verified twice via live browser (Capture now + Inspect on prod). Unit coverage added: `count:"2"→2`, numeric count, null/missing→0, `lastRelease` preference, `firstRelease` fallback, no `/releases/latest/` call for normal normalization, fallback `/issues/{id}/` only when the list lacks releases, and diagnostics credential-redaction. Full suite 45 files / 261 tests green; type-check clean; lint 0 errors (20 pre-existing warnings); production build clean on Vercel and locally. Temporary diagnostic routes (`/api/tmp-deploy-hook`, `/api/tmp-diag`) were removed before deploy (verified 404 locally); the temporary verification route `/api/sentry-verify` (created only to generate the `Veben Sentry production test` event and prove the Veben production → Sentry → As-Built → Runtime Errors → Inspect chain) ran once, was verified live, and was then removed from production along with its dedicated test `tests/unit/sentry-verify-route.test.ts`. The real Sentry integration code and its tests were not changed.

## 52. Base UI Select warns "uncontrolled → controlled" after the workspace/project value resolves asynchronously

**Status:** RESOLVED (root cause addressed, regression test added; type-check, full test suite, lint, production build all clean).

- **Problem:** In the console, the dashboard shell and the page-level selectors emit an uncontrolled→controlled transition warning once the workspace or project list finishes loading. The AppShell `WorkspaceSwitcher` passes `value={current ? value : undefined}`, so Base UI Select starts uncontrolled (workspaces empty on first render) and flips to controlled the moment `listWorkspacesAction()` resolves — and React logs the warning. `ProjectPicker` (`/blueprint`, `/drift`, `/as-built`, `/history`) has the same shape and can re-trigger it every time `usePersistedProject` restores a project into the URL, turning `projectId` from null into a string.
- **Cause:** Values that start `undefined` and become a string make Base UI (and React's controlled/uncontrolled contract) see a mode switch on the same `value` prop. The selects genuinely have no stable value until async data lands, so the uncontrolled approximation was used instead of a concrete controlled value.
- **Fix:** Every project/workspace Select now passes a **concrete string value at all times** instead of `undefined`: `WorkspaceSwitcher` resolves to the matched workspace id or the reserved disabled `"none"` item; `ProjectPicker` and `WorkspaceSwitcherInline` pass `current?.id ?? ""`. `onValueChange` guards reject the placeholder value so nothing can be selected for it. Regression test `tests/unit/select-controlled.test.tsx` renders both selectors in the pre-load state and re-renders with data, asserting no `uncontrolled|controlled` console error is logged. The user-menu account area (AppShell) also gained a chevron affordance; unrelated cosmetic reorganization only.

## 53. Production build fails: `useSearchParams()` in AuthForm has no Suspense boundary at `/login` (and `/signup`)

**Status:** RESOLVED (build green again).

- **Problem:** `next build --turbopack` aborted during "Generating static pages" with `⨯ useSearchParams() should be wrapped in a suspense boundary at page "/login"` and exited code 1. Open OAuth failure surfaced a real bug (the login page silently ignored `?error=auth`), and the fix introduced `useSearchParams()` into `AuthForm` — but neither auth page wraps the client component in a Suspense boundary, so static generation of `/login` and `/signup` broke.
- **Cause:** Next.js 15 requires any consumer of `useSearchParams()` to be rendered inside `<Suspense>` (or the page must opt out of static prerendering). The login/signup pages are server components rendering `<AuthForm mode="…">` directly.
- **Fix:** `app/(auth)/login/page.tsx` and `app/(auth)/signup/page.tsx` now wrap `<AuthForm>` in `<Suspense fallback={null}>`. Re-ran `pnpm type-check` and `pnpm build` — all 42 pages generated, build clean (only the pre-existing 5 Turbopack open-telemetry warnings and 20 pre-existing ESLint warnings).

## 54. Desktop hover-preview sidebar dismissed too fast to click, and lacked General actions

**Status:** RESOLVED (gap window added, General section added, regression test extended; type-check, full test suite 46 files / 261 tests, lint, and production build all clean).

- **Problem:** The desktop hamburger hover-preview (AppShell `DesktopNavPreview`) vanished the instant the pointer left the hamburger, i.e. the moment the user started moving their cursor toward the preview panel to click an item. The preview is rendered at `top-full mt-2`, so there is an 8px gap between the trigger and the panel; `onMouseLeave` fired while crossing that gap, unmounting the panel before the pointer could reach it. The preview also only listed the six Workspace links ("Projects"… "History") — Settings, Upgrade to Pro, and Help/Docs (the General section present in the pinned sidebar) were missing.
- **Cause:** The wrapper owned `onMouseEnter`/`onMouseLeave` and the panel is an absolutely-positioned child hanging below the wrapper's box, so any un-bridged space between the trigger and the panel counts as "leaving". Hiding was also immediate (synchronous `setHovering(false)`) with no grace period.
- **Fix:** `leave` now starts a 300ms hide timer; re-entering the trigger/panel cancels it (`enter` clears the timer first). The pointer therefore has a full gap-crossing window to reach and click the panel, and the preview stays open while the pointer is anywhere over the trigger or the panel, hiding only ~300ms after leaving both. Added the General section to the preview (Upgrade to Pro, Settings, Help / Docs with the same active-state logic as `AppGeneralNav`). `tests/unit/app-shell.test.tsx` now checks the new links and, under fake timers (`act`-wrapped advances), that a leave does not hide immediately, re-enter cancels the pending hide, and only a sustained leave hides it.

---

## 55. Sub-page headers drifted from the As-Built sticky-breadcrumb pattern

**Status:** RESOLVED (Blueprint editor, Revision Log, Revision Diff, and Drift Inspect aligned to the As-Built sub-page header pattern; type-check, full suite 46 files / 264 tests, lint, and build all clean).

- **Problem:** The Blueprint editor expand page (`/blueprint/editor`) showed a duplicated heading — the breadcrumb said `Blueprint > Blueprint editor` and an h1 `Blueprint editor` appeared right beside it — while the As-Built section pages had already been standardized to a single sticky full-bleed bar (`As-Built > Recent Commits` + ProjectPicker on the right, no standalone h1, no project-name badge). The editor was also still confined to the `lg:grid-cols-5` layout (editor `col-span-3`, Revision Log `col-span-2`), so clicking expand never gave the editor the full page section. The Revision Log, Revision Diff, and Drift Inspect sub-pages still used the older flexible header with a standalone h1 and a project-name `Badge`, so the pattern was inconsistent across every sub-page family.
- **Cause:** The As-Built sub-page standardization pass was never carried to the Blueprint/Drift sub-pages. The editor page's `expanded` mode predated the sticky-bar pattern and kept the 5-column grid, and Revisions/Diff/Inspect inherited the pre-standardization header form (duplicate h1 next to the breadcrumb + project-name badge).
- **Fix:** Added a shared full-bleed sticky bar (negative margins, `border-b`, `lg:sticky lg:top-14`) to all sub-pages. Expanded editor now shows `Blueprint > editor` + version badge (`v{n} · Draft`/`Locked`) + picker, with the editor card spanning full width (Revision Log below it). Revision Log, Revision Diff, and Drift Inspect use `Blueprint > Revision log`, `Blueprint > Revision Diff`, `Drift > Inspect` with the duplicate h1 and project-name badge removed; the page title now lives in the content area. `projectName` props were dropped from `RevisionsPage` and `InspectPage` and their routes/tests updated. History event cards on large screens changed from a tall vertical stack to a compact horizontal row (time + actions on the right), preserving the stacked layout on small screens.
- **What we learned:** When standardizing a shared header/layout pattern, audit every page in the same family at once (Blueprint, As-Built, Drift) — a partial pass leaves divergent pages that get reported next. The duplicated-heading smell (last breadcrumb item appearing again as an h1 immediately beside it) is a reliable signal a page predates the sticky-bar pattern.

---

## 56. History page deviation icon always routed to "Inspection not found"

**Status:** RESOLVED (deviation action now creates the inspection first, then navigates).

- **Problem:** In the History page (components/dashboard/history-page.tsx), the action icon on Deviation event cards never worked: clicking it always landed on `/drift/inspect?inspection=…` showing "Inspection not found". The buttons on Inspection and Revision cards worked, so the defect was isolated to the deviation action.
- **Cause:** The deviation card passed `event.id` (the **deviation** row id) into the `inspection=` URL parameter: `onInspect(snapshotId, event.id)` → `handleInspect(deviationId, inspectionId)` put the second argument into the `inspection` param. The target page (`app/(dashboard)/drift/inspect/page.tsx`) calls `getInspectionPageAction(projectId, inspection)` which queries the `inspections` table by that id — a deviation id never matches an inspection row, so it returned `null` and the page rendered its "Inspection not found" EmptyState. The button comment even stated the intent ("Trigger inspection for this deviation"), but no inspection was ever created.
- **Fix:** The deviation action now mirrors the Drift commit-list flow (`components/drift/drift-dashboard.tsx` `openInspect`): `HistoryPage` gained `handleInspectDeviation` which calls `createInspectionAction(projectId, deviationId)` and, on success, routes `router.push("/drift/inspect?…&inspection=<created inspection id>")`. Idempotent: `createInspectionRecord` reuses an already-open inspection for the same deviation instead of inserting duplicates. The card shows a spinner on the creating card and disables all deviation actions while one is in flight.
- **What we learned:** A "navigate to detail page" handler must pass the detail row's own id — copying a mismatched id (deviation id into an `inspection=` param) produces a silent "not found" state rather than an error. When an action's comment says "create X", it must actually call the create action; routing to a read-only detail page does not create anything. History card actions for deviation vs inspection events are only one line apart and are easy to confuse; they deserve distinct handler names (as they now have).

---

## 58. Long revisions/diffs triggered horizontal scrollbars, and scrollbars stayed white in dark mode

**Status:** RESOLVED (diff containers now wrap instead of scrolling horizontally; a global theme-aware scrollbar style replaces the OS default; type-check, full suite 46 files / 264 tests, lint, and production build all clean).

- **Problem:** Long Blueprint revision diffs (the archived "Previous Blueprint" vs "New Blueprint" markdown panes on `/blueprint/diff`, and diff patches in the Inspect trace timeline) let content overflow sideways, producing a container-attached horizontal scrollbar that required right/left panning. Elsewhere several containers were explicitly `overflow-x-auto` (project table, shadcn Table, API-doc example blocks), spreading the same behavior. Separately, ordinary scrollbars came from the browser/OS default, which rendered white/light regardless of the app theme, so toggling light→dark left scrollbars glaringly light.
- **Cause:** Markdown code blocks were styled `overflow-x-auto` with `pre` whitespace preserved (`.markdown-body pre` in globals.css), so long lines grew a horizontal scrollbar instead of wrapping; the diff panes and trace patch pane inherited that via `.markdown-body`, plus their own `overflow-y-auto` let overflow escape sideways. No global scrollbar styling existed, so elements without an explicit `scrollbar-color`/webkit variant fell back to the OS default (white in many setups).
- **Fix:** (a) `.markdown-body` now sets `overflow-x-hidden` plus `overflow-wrap: anywhere; word-break: break-word`, and `.markdown-body pre` becomes `white-space: pre-wrap` + `overflow-x-hidden` + `break-words`, so long lines wrap to the next line vertically and never pan sideways; GFM tables render as stacked/wrapping blocks instead of horizontally scrolling tables. (b) The diff panes add explicit `overflow-x-hidden`, the Inspect patch pane switches `overflow-auto` → `overflow-y-auto overflow-x-hidden pre-wrap`, and the shadcn `Table` + Projects page + API-doc `pre` blocks lose their `overflow-x-auto` (cells now `whitespace-normal break-words`). (c) globals.css adds a global webkit + Firefox scrollbar style in the base layer: thin track, transparent track, and a thumb colored by `hsl(var(--border))` (hover: 75% mix), so every scrollbar follows the theme and modernizes (rounded thumb) consistently across the app.
- **What we learned:** `pre` blocks and GFM tables are the two main sources of involuntary horizontal overflow in rendered markdown; wrap both at the stylesheet level rather than per-container so new markdown surfaces inherit the fix. OS-default scrollbars do not respect the app's CSS theme variables — a global `*::-webkit-scrollbar` + `scrollbar-color` rule in the base layer is the single source of truth that keeps them theme-aware everywhere, and per-component variants (auto-hide editors, revision log) still override it via their own utility classes.

---

## 59. E2E Playwright webServer timeout and settings spec expectation mismatches

**Status:** RESOLVED (webServer boot issue diagnosed and fixed; spec expectations corrected; full E2E settings suite green).

- **Problem:** `npx playwright test tests/e2e/settings.spec.ts` timed out after 300s waiting for the webServer (`pnpm exec next dev -p 3100`) to become ready; even manual server starts never returned HTTP 200 on `/login` within 5 minutes. After that was resolved, 5 of 7 E2E settings tests failed with element-not-found errors despite the unit suite being fully green.
- **Cause (webServer timeout):** Stray `node` processes from earlier manual dev-server launches were still listening on port 3100 (and 9411). Playwright's `reuseExistingServer: !isCI` found them, assumed they were the correct webServer, and the stale/unresponsive process never passed the startup readiness check. Killing all node processes and freeing the ports let Playwright start a fresh dev server that reached Ready in ~22s.
- **Cause (spec failures):** The E2E seed orders workspaces by `desc(createdAt)` (newest first), so `workspaces[0]` is "E2E Partial", not "E2E Plain" as the tests assumed. The Security "Change password" title is rendered as a `CardTitle` `div`, not an `<h2>`/`<h3>` heading, so `getByRole("heading", { name: "Change password" })` never matched. The Projects picker lists only the current workspace's projects ("Partial Project", not "Plain Project"), and there were two ambiguous "Cancel" buttons on the page (Security + Workspace forms) requiring a stricter selector.
- **Resolution:** Killed stray node processes and freed ports 3100/9411 before each run. Updated the spec to assert the correct workspace name ("E2E Partial"), correct project name ("Partial Project"), `getByText` instead of `getByRole("heading")` for CardTitle text, and scoped the workspace Cancel click via `.getByRole("heading", { name: "Workspace" }).locator("xpath=..").getByRole("button", { name: "Cancel" })`. All 7 tests now pass consistently.
- **What we learned:** (a) Playwright's `reuseExistingServer` will latch onto any process holding the target port; always verify the port is free before launching a full E2E run, especially after crashes or manual server starts. (b) E2E data-dependent assertions must match the seed's ordering, not the array insertion order; `desc(created_at)` reversed the workspace list. (c) When Radix/Headless UI CardTitle renders as a plain `div` (not a heading), test assertions must use `getByText`/`getByTestId`, not `getByRole("heading")`. (d) Duplicate visible buttons with the same label require scoped selectors - the closest ancestor is the enclosing section heading.

---

## 60. Stage 1 UI/UX audit: dead marketing UI, leaked dev hints, and an inverted analytics switch

**Status:** RESOLVED (all fixed; type-check 0, lint 0 errors / 23 warnings, full suite 57 files / 326 tests, production build clean).

- **Problem:** A full UI/UX audit pass (Stage 1 of the beta-preparation work) across every dashboard page, shared component, and marketing page surfaced a cluster of REQUIRED defects. The History page had two icon-only action buttons (inspect / open revision) with no accessible names. The `/contact` page shipped a form that did nothing — no `action`, no `onSubmit`, and `<label>` elements never associated with their `<input>`s, so the submit button just reloaded the page. `/cookies` showed "Toggle analytics cookies" and "Toggle functionality cookies" buttons with no `onClick` handler. The landing page referenced `/landing/blueprint.mp4`, `/landing/drift.mp4`, and `/landing/drift.png`, which do not exist; when those media loads failed, `MediaFrame` rendered its internal developer hint ("Drop your screen recording at public/landing/…") to end users. The landing footer still pointed at the placeholder `https://github.com/veben` and carried dead TikTok/Instagram links, `/security` linked "docs/08-security-documentation.md" to `/` (the home page) instead of the docs, and `/blog` had two article teasers whose "Read more →" links were `href="#"`. Separately, the Settings usage-analytics switch was inverted: `checked={optedOut}`, so the switch showed ON when analytics were actually turned OFF, and the unit test asserted that same wrong behavior.
- **Cause:** The marketing pages and landing media were built as placeholders and never revisited; the link-level decisions recorded in `docs/17-link-implementation-plan.md` were left as "User Task: Review and confirm actions" so several were never applied. Most dashboard components predate the a11y-label/semantic-tab patterns used in newer surfaces (the deviation button already had `aria-label`; its two neighbors did not). The analytics switch encoded the opt-out flag directly on `checked` instead of its inverse, and the first unit test "reflects the stored opt-out on first render" locked the inverted state in as expected behavior.
- **Fix:** (a) History card actions gained `aria-label`/`title`. (b) `/contact` became a simple info page per the confirmed docs/17 decision: `mailto:vebenhq@gmail.com` plus GitHub Issues/Discussions links; the dead form was removed. (c) `/cookies` is now purely informational (essential/analytics/functionality/browser-managed), with the dead toggles removed. (d) `MediaFrame` now shows its `hint` prop only when `process.env.NODE_ENV !== "production"`, so production renders a neutral "Preview coming soon" fallback instead of leaking internal asset paths. (e) The landing footer links to the real repository (`arthurone95-tech/Veben`), keeps YouTube, and drops TikTok/Instagram. (f) `/security` links to `/docs`. (g) `/blog` was rewritten as a minimal documentation-listing page per docs/17. (h) The analytics switch is now `checked={!optedOut}` with the handler storing the inverse, and the unit test was corrected (and split into "disabled when opt-out stored" / "enabled when none stored") — the test, not the component, had encoded the bug. (i) Additional a11y corrections in the same pass: theme buttons expose `aria-pressed`; `StatusBanner` warning/info tones get `role="status"`; the Blueprint Visual/Preview controls became a real tab pattern (roving `tabindex`, arrow-key switching, `aria-controls`/tabpanel); the `contentEditable` editor has `role="textbox"`, `aria-multiline`, and a label; the auth form maps raw Supabase errors to friendly copy; the Connections "Open Drift" link keeps the workspace query parameter and uses the correct icon.
- **What we learned:** (a) A passing unit test can preserve a UI bug: the DataPrivacyCard test asserted the inverted switch, so "all green" masked the defect — when fixing a semantic inversion, check whether the test encodes the old behavior before editing the component. (b) Developer-only hints inside client-rendered components leak to end users in production; gate them on `NODE_ENV` or keep them server-side. (c) Marketing/placeholder surfaces drift whenever a decisions doc (docs/17) ends with an unconfirmed user task; before beta, revisit every "pending confirmation" decision in the repo. (d) `npm run audit`-style passes must cover the marketing routes too — the entire REQUIRED list was on pages an app-focused review could skip.

## 61. Stage 1 follow-up: landing mobile nav, semantic History badges, official YouTube URL, and dead-mailbox cleanup

**Status:** RESOLVED (type-check 0, lint 0 errors / 23 warnings, full suite 57 files / 326 tests, production build clean).

- **Problem:** After entry 60 was closed, the confirmed user decisions for the remaining Stage 1 items were still unimplemented: the landing page had no mobile navigation (the desktop `<nav>` was `hidden md:flex`, so sub-`md` viewports had no way to reach Features / How it works / Who it's for / Pricing); the History event chips used a raw Tailwind palette (`bg-blue-500`, `bg-amber-500`, `bg-red-500`, `bg-green-500`, `bg-gray-500`) instead of the semantic tokens defined in docs/13/15/16; the landing footer still linked `www.youtube.com/@vebenhq` while the official channel is `youtube.com/@vebenhq`; and `app/about` plus `app/privacy` still exposed `mailto:` links on the nonexistent `veben.app` domain (`hello@veben.app`, `privacy@veben.app`).
- **Cause:** The audit classified the mobile nav and History badge restyle as proposed/optional changes pending the owner's call on scope, so they had not been implemented; the YouTube URL followed an older convention; and the two static legal/marketing pages were never part of the changed set.
- **Fix:** (a) Added a client components/landing/mobile-nav.tsx menu: a `md:hidden` hamburger (`aria-expanded`, `aria-controls`, dynamic labels), a panel anchored to the sticky header (`absolute inset-x-0 top-full`) listing the four existing nav links plus Sign in, Escape/close-on-select handling with focus return, and no layout overflow — the desktop `Sign in` button is wrapped in `hidden md:block` so the mobile header stays two controls wide (Sign in lives in the menu instead). The desktop `<nav>` and both auth buttons are otherwise untouched. (b) History event chips now use the semantic tokens: revision `bg-primary/15 text-primary` (indigo), inspection/event `bg-muted text-muted-foreground` (neutral), deviation `bg-deviation/15 text-deviation` (amber), foundation `bg-destructive/15 text-destructive` (rose), commit `bg-on-track/15 text-on-track` (emerald). (c) Footer YouTube link is `https://youtube.com/@vebenhq`. (d) `app/about` and `app/privacy` mailto links point at `vebenhq@gmail.com`. (e) Removed the unused `components/landing/youTube-mark.tsx` and `tiktok-mark.tsx` (never imported; the page defines its own `YouTubeMark`), keeping TikTok out of visible UI until a real account exists.
- **What we learned:** (a) A sticky-header dropdown only spans full width when every ancestor up to the header is `position: static`; adding `relative` to the toggle wrapper makes the panel measure the button instead of the viewport. (b) Palette colors on a dense dashboard survive until a semantic-token policy check; the mapping is documented in docs/13/15/16 (amber=deviation, emerald=on-track, rose=destructive foundation, indigo=primary/informational). (c) Legal/static pages are easy to miss in link audits because they are not part of the app shell.

## 62. Stage 2 documentation reconciliation: the docs described a product that no longer exists

**Status:** RESOLVED (docs/03, 04, 06, 07, 08, 09, 10, 11, 12, README, and .env.example reconciled against verified implementation ground truth; no code touched).

- **Problem:** The technical/API/security/deployment/dev/roadmap docs and README were written during Phase 0-2 and never re-reconciled as Phase 3-4 shipped. Specifics verified against the code: docs/04 claimed Framer Motion, Radix, OpenAI, Inngest, and Google OAuth; docs/07 documented a REST API (`api.veben.app/v1`, `/projects`, `/api/connectors/github/sync`, `/api/webhooks/inngest`) that does not exist (the real surface is server actions + webhook/cron/OAuth route handlers); docs/08 overclaimed Google OAuth, magic links, RBAC roles, and `pgcrypto`; docs/09 claimed a Dockerfile, `test:e2e`, and Inngest workers; docs/11 claimed Husky, Prettier, `db:seed`, and a `ConnectorFactory`; docs/12/README still said CI, E2E, Stripe, PostHog, own-Sentry, Foundation, and History were not built; README said "Phase 0, no product features". Actual: 16 tables / 7 migrations (0000-0006), GitHub OAuth + email/password (scope `read:user`), ownership-based auth, WebCrypto AES-256-GCM credentials, Vercel Cron + route handlers, Stripe billing, resend utility, 10 Playwright specs, CI workflow, live host `veben.vercel.app`.
- **Cause:** Documentation was a one-time authoring effort caught up only by the 2026-09-08 roadmap reconciliation, which predated the Phase 3 (revisions, embeddings, Foundation, PostHog, own-Sentry, E2E, CI) and Phase 4 (UI polish, History, Stripe, public docs site) shipping.
- **Fix:** Re-verified ground truth per doc (routes, `lib/actions/*`, `lib/db/schema.ts`, `drizzle/`, `package.json` scripts, `playwright.config.ts`, `.github/workflows/ci.yml`, `vercel.json`) and rewrote/updated docs/03-12 + README + the `.env.example` Inngest block. Approved historical decision docs (13/15/16) were left as phase-time records and are not rewritten.
- **What we learned:** (a) Docs catch-up must be a completion criterion inside each phase, not a one-time activity; the current-state set is docs/03-12 + README + `.env.example`. (b) Marketing/legal surfaces sit outside the docs set: `app/security/page.tsx` still advertises Google OAuth/magic links/magic-link/RBAC/Inngest and the landing page lists "Inngest" as a supported brand — flagged for an owner decision (recommended: align `app/security` copy with docs/08 before beta). (c) docs/13's approved line 16 still names GitHub scope `repo`, while the implementation requests `read:user`; the historical decision record is left intact, docs/08 records the implemented scope.
- **Resolution (owner decision):** `app/security/page.tsx` rewritten to match docs/08: authentication is Email/Password (confirmation) + GitHub OAuth (PKCE, `/auth/callback`) only — no Google, no magic link; Authorization section no longer claims RBAC, describing the real single-owner, ownership-checked model with RLS as defense-in-depth; GitHub scope corrected to `read:user` (read-only, no private-repo scopes); encryption corrected from `pgcrypto` to AES-256-GCM (WebCrypto) per `lib/connectors/credentials.ts`; webhooks list corrected to GitHub/Vercel/Sentry/Stripe (Inngest removed). `components/landing/landing-page.tsx` supported-tools line drops "Inngest" and "OpenAI", leaving NVIDIA + Supabase (the AI provider is NVIDIA only; OpenAI never integrated). `app/privacy` line 72 corrected from `pgcrypto/AES-256-GCM` to AES-256-GCM (WebCrypto). `docs/13` left unchanged per the owner's call. Internal code comments that call NVIDIA's endpoints "OpenAI-compatible" were left as-is — they describe the protocol, not a provider dependency.

## 63. Stage 3 beta-readiness verification: dialog focus restore, a revision-spec over-assertion, and a Supabase signup-rate-limit blocker

**Status:** PARTIAL. The a11y focus defect and the revision-spec assertion were RESOLVED; the auth-signup notice test remains blocked by Supabase's email-send rate limit (environmental, no code involved).

- **Problem:** Full E2E (23 tests) against the production build surfaced three Stage 3 findings. (a) `a11y.spec.ts`: after dismissing the "Suggested revision" dialog with Escape, focus did not return to the "Suggest revision" trigger button — `toBeFocused()` received `inactive`. (b) `revision.spec.ts`: the final assertion `getByText("Revised per the drift review").toHaveCount(0)` intermittently failed with count 1 after the post-stage reload. (c) `auth.spec.ts`: after signing up with a fresh email, the confirmation notice never appeared and the form showed the friendly "Too many attempts" alert instead.
- **Cause:** (a) `components/drift/suggest-revision.tsx` opens the Base UI Dialog programmatically (no `DialogTrigger`). The trigger button is set `disabled` ("Generating…") while the NVIDIA call runs, so by the time the dialog opens the browser has already moved focus to `<body>`; Base UI then restores focus to `<body>` on close instead of the trigger. (b) The Blueprint editor intentionally restores an in-progress draft after reload (a staged revision is saved via `saveDraft` at `components/blueprint/blueprint-page.tsx:203` and the reset effect at `:178` re-applies it — docs/14 §31 design), so the editor still contains the staged text after the reload. The spec's page-wide `getByText` therefore matched the editor paragraph, not the Revision Log it meant to check. (c) Direct Supabase diagnostics returned `over_email_send_rate_limit | status=429` (no session, no user created): the E2E project's confirmation-email send quota was exhausted by repeated verification runs in the same rolling hour (docs/14 §3 pattern). The app handled it correctly by showing its mapped rate-limit alert.
- **Fix:** (a) Added `finalFocus={triggerRef}` to the suggested-revision `DialogContent`, restoring focus to the trigger through Base UI's own focus management (no race with the exit animation). (b) Scoped the revision assertion to the Revision Log: `page.getByRole("button", { name: "Revised per the drift review" }).toHaveCount(0)` — the log renders each revision reason as a button (`components/blueprint/revision-log-card.tsx:74`), so the assertion now checks "no revision was actually locked" without colliding with the draft-restored editor text. (c) No code change possible or appropriate — documented as environmental.
- **Verified:** a11y desktop spec passes (24.7s); revision spec passes standalone and in the full suite; full preview build suite = 22 passed / 1 failed (auth signup only). Type-check 0, lint 0 errors (23 pre-existing warnings), 57 unit files / 326 tests passed. The auth-signup test is expected to pass in CI or any run where the E2E Supabase project's hourly confirmation-email quota is fresh.
- **What we learned:** (a) A programmatic dialog opened while its invoking control is mid-disabled must set `finalFocus` explicitly, or focus silently returns to `<body>`. (b) Editor draft persistence (docs/14 §31) legitimately survives a reload, so any "staged revision is consumed once" check must target the Revision Log, not page-wide text. (c) Before blaming the app for a missing confirmation notice, hit the auth provider directly — Supabase 429s enum `over_email_send_rate_limit` cleanly out of the happy path.

## 64. Blueprint page clickable affordance and theme-contrast pass: missing pointer cursors, an invisible dark-mode hover, an unconvincing Foundation toggle, and wrapping revision timestamps

**Status:** RESOLVED (foundation + revision-log components fixed; unit tests updated; type-check and lint clean; see verified list below).

- **Problem:** Beta UI review of the Blueprint page. (a) Clickable elements showed no pointer cursor: the Foundation pause/activate icon button, the delete icon button, the Revision Log "View diff" button, and the clickable revision-reason text all kept the default arrow cursor. (b) The "Active" status badge (`Badge` `default` variant = solid `--primary` pill) looked clickable even though it is not. (c) The pause/activate control used a `PowerIcon` that never changed between the active and paused states, so there was no way to tell from the icon alone whether a rule was on or off; the user asked for a professional on/off affordance. (d) In dark mode, hovering a Revision Log row or the "View diff" button produced no visible highlight (the light-mode gray was invisible against the dark card), so hover affordance only existed in light theme. (e) The Revision Log "Changed" cell used `new Date().toLocaleString()` on one line; at the cell width the long string wrapped across multiple lines and made every row taller than necessary.
- **Cause:** (a) `components/ui/button.tsx` (shadcn base-nova template) never added `cursor-pointer` to the button base class, so all buttons rendered with the browser-default arrow. (b) The status badge reused the button-like solid-primary badge style. (c) The toggle was an icon-only ghost button whose icon was identical in both states. (d) The dark theme's `--muted`/`--accent` (`#1a2438`) sit very close to `--card` (`#101a2e`), so `hover:bg-muted/50` (TableRow) and `dark:hover:bg-muted/50` (button ghost) were visually indistinguishable in dark mode. (e) The timestamp cell was a single unbroken string at the default row font size.
- **Fix:** (a) Added `cursor-pointer` to the Button primitive base (app-wide: every `Button` now shows a hand cursor, while `disabled:pointer-events-none` still suppresses it when disabled); the plain revision-reason `<button>` also gained `cursor-pointer`. (b) The Active badge now uses the `outline` variant with `cursor-default` (an informational chip, not a button); Paused stays `secondary` with `cursor-default`. (c) Replaced the `PowerIcon` button with the shadcn `Switch` (`components/ui/switch.tsx`): checked = `--primary` filled thumb-right "Active", unchecked = gray `--input` "Paused" - an unmistakable on/off control that also flips its look when clicked. `aria-label` ("Pause rule …"/"Activate rule …") and `title` preserved, so the toggle's accessible name did not change. (d) Dark-mode hover contrast fixed in two primitives: TableRow hover is now `hover:bg-muted/50 dark:hover:bg-foreground/10`, and the ghost button hover is `dark:hover:bg-foreground/10` - a clear light lift over the dark card in both row and button form. (e) The Changed cell renders the date on one line and the time on the next (`toLocaleDateString` / `toLocaleTimeString`, `text-xs leading-tight whitespace-nowrap`), capping row height at two compact lines.
- **What we learned:** (a) The shadcn base-nova Button template does not ship `cursor-pointer`; without it every interactive button reads as inert regardless of styling. (b) A status worth showing but not acting on should never reuse the solid-primary variant - the outline chip is the neutral "tag" look. (c) A state toggler must visibly change with its state; an icon that stays identical cannot communicate on/off. (d) Dark-theme design tokens whose `--muted` nearly equals `--card` need explicit `dark:` hover overrides (`bg-foreground/10`) to keep hover affordance visible - this is a repeatable lesson for every row/ghost hover in the app. (e) A single `toLocaleString()` in a fixed-width table cell wraps badly; splitting date/time into stacked `text-xs` lines is the compact pattern.
- **Verified:** type-check 0 errors; ESLint 0 errors (23 pre-existing warnings); vitest `foundation-rules-card` 5/5 (switch role asserted); E2E `foundation.spec`, `blueprint.spec`, and `revision.spec` all pass (3/3) against a freshly rebuilt production build - the pause/activate flow now clicks the `switch` role. Cursor and hover affordances are class-level guarantees applied app-wide via the Button primitive.
