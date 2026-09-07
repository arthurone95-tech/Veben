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
- **Cause:** The `DATABASE_URL` value in `.env.local` begins with an unpaired double quote (`"postgresql://…`; no closing quote on the line). Next's env loader keeps unmatched quotes as literal characters, so the driver receives `"postgresql://…`, and postgres.js's WHATWG `new URL()` throws `ERR_INVALID_URL`. Format-only diagnostics proved the string is fully valid once the leading `"` is removed (scheme, host, port 6543 pooler preserved); the quote is the only defect.
- **Resolution:** The stray leading `"` was removed from `DATABASE_URL` and the dev server restarted (env-file change made by the user; agent never edits `.env.local`). No code change was required; `ssl: "require"` and `prepare: false` are correct. Confirmed resolved in practice: the GitHub sync now completes its DB reads (project access, blueprint, credentials) and reaches the GitHub API, where a separate 404 surfaced (see entry 13).
- **What we learned:** (a) An unbalanced quote in a connection string survives env-file parsing and breaks `new URL()` silently. (b) Next does not reliably hot-reload `process.env` from `.env.local`; compare the running server start time against the env file modification time before assuming staleness. (c) Diagnose connection-string issues with presence / length / charset / quote checks and a `new URL()` verdict — never print the value.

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
- **What we learned:** (a) A `429` from GoTrue can arrive with no body — always capture and log the status code. (b) Per-IP limiting means automated attempts can temporarily block the human user's sign-in from the same machine; be conservative.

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
- **Cause:** (a) Next.js cold-starts dev/build routes on first request (15–45 s, larger on slower filesystems); (b) background process lifetime and working-directory handling differ between PowerShell job types; (c) `Invoke-WebRequest` 307 handling and the absence of `-SkipHttpErrorCheck` in PowerShell 5.1 complicate redirect checks.
- **Resolution:** Launch with `Start-Process`, redirect stdout/stderr to temp log files, wait for the "Ready" readiness line in the log (rather than a fixed sleep), then poll with real HTTP requests (following or stopping redirects at `-MaximumRedirection 0` and reading `[int]$_.Exception.Response.StatusCode`). Confirm `307 /login` for unauthenticated protected routes is the intended middleware behavior, not an error.
- **What we learned:** Use the process's own readiness signal; expect a slow cold first-hit and warm requests to be fast; the tool used to run commands influences whether a background server survives — keep logs on disk for post-mortem.

---

## 6. Node WebCrypto: `deriveKey` with `"SHA-256"` rejected (`NotSupportedError`)

**Status:** RESOLVED.

- **Problem:** A verification harness mirrored the credential encryption using `subtle.deriveKey({ name: "SHA-256", … })` and failed with `DOMException [NotSupportedError]: Unrecognized algorithm name`.
- **Cause:** Node's `subtle.deriveKey` only accepts **KDF** algorithms (`PBKDF2`, `HKDF`), not digest algorithms (`SHA-256`). The harness did not match the real implementation.
- **Resolution:** Mirrored the app's exact derivation in the harness: PBKDF2 with 100 000 iterations, HMAC-SHA-256, salt `veben-credentials-v1`, producing an AES-256-GCM key. Round-trip then passed (decrypt == plaintext, unique IV per encryption, tampered ciphertext rejected by the GCM tag, wrong key rejected).
- **What we learned:** When verifying cryptography, replicate the precise algorithm parameters of the real code — a "similar" derivation is not a valid test. Also, PBKDF2 defaults can differ between libraries; pin iteration count and salt explicitly.

---

## 7. `CREDENTIALS_ENCRYPTION_KEY` present but empty

**Status:** RESOLVED.

- **Problem:** Configuration verification reported `CREDENTIALS_ENCRYPTION_KEY` as present with a length of `0`. Any token encrypt/decrypt would throw `"CREDENTIALS_ENCRYPTION_KEY is not configured"` because of the `key.length >= 16` guard in `lib/connectors/credentials.ts`.
- **Cause:** The env line existed but had an empty value (`CREDENTIALS_ENCRYPTION_KEY=`).
- **Resolution:** Generated a strong key locally with `crypto.randomBytes(32).toString('base64url')` and wrote it into `.env.local`, then verified only presence, non-emptiness, length, and charset — never printing or committing the value.
- **What we learned:** "Present" and "configured" are different things; always test that the value is non-empty and satisfies the code's length guard. Generate secrets with `crypto.randomBytes`, not a hand-typed string.

---

## 8. Dev-only "Issues" overlay counter behaves oddly (2 Issues / 1 Issue)

**Status:** RESOLVED (no code change needed).

- **Problem:** Live testing showed different pages reporting different issue counts (e.g., "2 Issues" and "1 Issue") in a small on-screen indicator.
- **Cause:** The indicator is the Next.js **development-mode** overlay "Issues" pill, not Veben application data (no "Issues" UI exists in the codebase). It counts compiler diagnostics, and the observed ones were webpack `PackFileCacheStrategy` warnings — "Serializing big strings (108kiB / 259kiB) impacts deserialization performance". The count varies per page because each route's module graph serializes a different amount of cached data.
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

- **Problem:** "Drift → Sync now" fails with `GitHub API 404: {"message":"Not Found","documentation_url":"https://docs.github.com/rest/pulls/pulls#list-pull-requests","status":"404"}` after a repository URL is set (private repos). `/user` (connection health) succeeds, but the repo-data calls fail.

- **Cause:** The requested OAuth scopes in `GITHUB_SCOPES = ["repo:read", "repo:status", "pull_requests:read"]` were **not valid classic OAuth App scopes**. `repo:read` and `pull_requests:read` are fine-grained GitHub App / PAT permission names, not OAuth-application scope names. GitHub quietly ignores unknown scopes at authorization time, so the issued token effectively had only `repo:status`, which does not authorize reading commit/pull data. For private repositories the API then answered `404` (GitHub hides existence and treats authorization failures as not-found).

- **Resolution (authorized):** Changed `GITHUB_SCOPES = ["repo"]` in `lib/connectors/github/index.ts` — `repo` is the only classic OAuth scope that reads private repo contents. Updated the mirrored scope list in `components/connections/connections-page.tsx` (badges shown in the UI) and the documented scopes in `docs/08` §API Token Scopes and `docs/13` §Connectors. Because OAuth grants scopes at authorization time, the user must revoke and re-connect the GitHub connection so a token with the new scope is issued; only then can the 404 be confirmed fixed.

- **What we learned:** Validate scope names against GitHub's classic OAuth App scope list, not the GitHub App / fine-grained permission vocabulary; a token can be issued yet still lack the permission an API call needs, surfacing as `404` rather than `403`. Always verify the granted token's scopes (`X-OAuth-Scopes` header of any API response) instead of assuming requested == granted. Two copies of the scope list existed (connector + UI), so both had to be updated together.

---

## 14. Deviation engine reports ~96% (Major) drift for the project's own founding commit

- **Status:** INVESTIGATED. Expected output of the Phase-1 heuristic; no algorithm change made (per user direction). Synthetic Blueprint v2 was used when the deviation was captured.

- **Problem:** After the first successful GitHub sync (single commit `9cbcaf2 — chore: establish Veben Phase 0 foundation`), Drift displays 95.8% deviation, Major band, against Blueprint v2, i.e. the project is flagged as severely drifted right after its founding commit. This looks like an engine failure rather than a real drift signal.

- **Cause (traced `Drift page → getDriftAction → stored deviation → deviationScore`):**
  - Trail: `app/(dashboard)/drift/page.tsx` calls `getDriftAction(projectId)` (`lib/actions/sync.ts`), which reads the latest stored `deviations` row (score `0.9580301882915130`, threshold exceeded) and the latest Blueprint. The stored score was computed during `syncProjectAction` by `deviationScore(blueprint.content, commitMessages)` in `lib/ai/deviation.ts`.
  - The score is a deterministic lexical/semantic heuristic: each commit message is tokenized (stopword-filtered), compared to the whole Blueprint text via `wordOverlap` (word-set Jaccard, weight 0.55) plus `charGrams` (character trigram cosine + Jaccard, weight 0.45), and `deviation = 1 - similarity`.
  - Reproduction (verified, score recomputed to exactly `0.9580301…`): Blueprint v2 content `Test Project is a simple web application for managing projects and tracking their progress. The system should be easy to use, secure, and reliable.` → content tokens `test, project, simple, web, application, managing, projects, tracking, progress, system, should, easy, use, secure, reliable`. Commit message tokens `chore, establish, veben, phase, foundation`. `wordOverlap = 0` (zero common tokens), `charGrams = 0.0933`, similarity `= 0.55(0) + 0.45(0.0933) = 0.0420`, deviation `= 1 − 0.0420 = 0.958`.
  - The 96% is therefore an accurate computation of the Phase-1 heuristic, not a bug in the arithmetic.

- **Assessment (why it over-reports):**
  - The commit is the founding commit of the very project whose intent the Blueprint describes; semantically it is aligned, yet it shares no distinct tokens with the Blueprint lexeme set, so the model scores near-maximum deviation.
  - The heuristic compares the full multi-sentence Blueprint against single short commit messages. Any commit that does not paraphrase the Blueprint's exact vocabulary drifts toward ~96%, so the practical dynamic range is compressed near the top and the `MAJOR_THRESHOLD = 0.5` banding is far below what typical non-matching text actually produces.
  - Conventional-commit scaffolding messages (`chore:`, `docs:`) systematically score as huge drift even though they are intent-preserving setup steps. This is the documented Phase‑1 limit: `docs/13` states Deviation in Phase 1 is a "basic" deterministic semantic comparison and that the embeddings pipeline arrives in Phase 2 (`docs/02 Module A`, `docs/12`).
  - The captured run used a synthetic Blueprint v2 (`Test Project is a simple web application…`), not the Veben real-intent Blueprint, which makes the magnitude even less meaningful. The first real Blueprint v2 (+ trailing stray `k` in the locked copy `reliable.k`) was captured mid-investigation.
  - **Verdict:** deterministically correct output of the Phase‑1 lexical heuristic, but not a meaningful deviation measure for this commit. Recommend fixing via a later phase or a calibration change (e.g. embeddings, minimum-commit window, separate band thresholds) — not pursued now.

- **What we learned:** (a) The Phase-1 heuristic is near-saturating: unrelated single commits land ≈0.95, so the banding and any threshold around 0.2–0.5 have little discriminating power with few commits. (b) A high deviation does not necessarily mean the calculation is broken — trace the score through `deviationScore` before concluding engine failure. (c) `thresholdExceeded` is set whenever the band is `major`, so Major is auto-flagged on the first sync. (d) Reproduce scores in a throwaway vitest file so arithmetic is verifiable, then delete it before running the suite (it requires `.env.local`).

---

## 15. Projects page gains a page-level horizontal scrollbar when the sidebar opens

**Status:** RESOLVED (fix implemented and committed).

- **Problem:** On the Projects page, expanding the sidebar caused the whole page to grow a horizontal scrollbar at viewports 1280px and below (measured down to the 768px `md` breakpoint). Other pages (Blueprint, Drift, Connections) did not overflow; the user described the "hero" region as the culprit. This contradicts the intended offcanvas behavior where the sidebar pushes content slightly right without a page scrollbar.
- **Cause (verified by headless measurement, not guesswork):** Built a temporary `/dev` route rendering the real `AppShell` + `ProjectsPage` with mock data, then measured `document.documentElement.scrollWidth` at 11 viewport widths in Chrome via CDP, both sidebar states. With the sidebar expanded, `document` overflow = exactly the sidebar width context; the offender chain was `SidebarInset` → content wrapper → Card → table. The row has table cells with `whitespace-nowrap`; the table's min-content width (~1100px at 1280 viewport) exceeded the space left after the 256px sidebar gap (1280 − 256 = 1024). Flex items default to `min-width: auto`, so `main` refused to shrink below its content's min-content width and pushed the page wider. At 1440px the remaining space (1184px) still fit, which is why it only reproduced at smaller laptop widths.
- **Resolution:** Added `min-w-0` to `SidebarInset` (`components/ui/sidebar.tsx`) and to the AppShell content wrapper (`components/dashboard/app-shell.tsx`). The Projects table is also wrapped in an explicit `overflow-x-auto` container (`components/projects/projects-page.tsx`) so the content column shrinks with the sidebar gap and the table scrolls internally only when actually needed. Re-measured: no page-level overflow at any tested width in either sidebar state, while narrow-then-expanded tables scroll within the Card as on the other pages.
- **What we learned:** A page-level horizontal scrollbar that appears only when a fixed-width column (the sidebar gap) is present is a flex `min-width: auto` symptom; drilling content with `overflow-hidden`/`overflow-x-auto` does not reduce the intrinsic min-content that flex items respect. Always re-verify with the sidebar in both states across a range of widths, not just the designer's viewport.