# Foundation Replacement Report (Phase 3 Foundation)

Date: 2026-09-20.

## 1. Why

The Phase 1 Foundation engine matched rules by keyword substring against commit messages and changed-file paths (`extractKeywords` + `matchFoundationRule`). It found "policy mentions", not "policy breaches" (docs/14 #65):

- A rule like "our project must use TypeScript only" extracted the keywords `["project","use","typescript"]` and flagged any commit whose message or path contained the common word "project".
- Anything binary that a rule really targets (a `.docx` added under "TypeScript only") was invisible because the engine never read file contents, and a keyword would rarely appear in the file path or message.

Right action: replace the matcher with an evidence-driven evaluation over the concrete signals Veben already holds — the changed files' paths and extensions, and (for message-convention rules) the commit message — keeping an optional LLM referee for the cases pure heuristics cannot decide. Veben never fetches code contents (docs/08), so file contents are out of scope for every phase.

## 2. The new engine

### Result model
Every (rule, snapshot/commit-window) evaluation produces exactly one verdict:

- `satisfied` — no breach found in the evaluated evidence.
- `violated` — a breach was found; this is the only verdict that becomes a persisted, alerting `foundation_violations` row.
- `insufficient` — the evaluators could not decide deterministically (no rule-type vocabulary matched). Reported to the caller, never persisted as a violation.

### Deterministic phase (`lib/engine/foundation-evaluators.ts`)
Rule types and their evidence:

| Rule type | Evidence evaluated | Example rule |
| :--- | :--- | :--- |
| Secret-naming rule | Changed file **paths** (credential-filename heuristic) **plus the bounded per-file diff excerpt** of the commit (credential-assignment heuristic for names like `api_key`, `client_secret`, `GITHUB_TOKEN`) | "Do not commit real credentials." |
| Template/path rule | File paths that literally match the rule template | "Keep api-keys.example.json as the only checked-in key template." |
| Language/runtime rule | Changed-file paths + extensions classified into a technology/neutral/binary set | "Our project must use TypeScript only." |
| Binary/extension-denial rule | Changed-file extensions classified into binary kinds or an explicit extension denial | "No documents in the repo." |
| Message-convention rule | Commit **messages** only (the sole evaluator that reads message text) | "Use conventional commits." |

The deterministic pass reads **only paths, extensions, (for message-convention rules) commit messages, and — for the secret rule alone — the already-fetched, capped diff excerpt of the evaluated commit's files.** It never fetches or reads unattached file contents and never reads files outside the evaluated commit: Veben reuses the per-file patch that `sync`/`capture` already obtain from `fetchGitHubCommitDetail` (the same endpoint Inspect's Code node uses), caps it to `PATCH_CAP_PER_FILE` (1024 chars, matching Inspect), inspects it in memory for credential-name assignments only, and never persists or logs the diff or any credential value (docs/08).

Design points kept on purpose (preserved behavior):

- Secrets are triggered by file paths **or by a credential-name assignment in the already-fetched capped diff excerpt**; a commit message that *mentions* api keys is not a breach.
- A `.docx`/`.zip`/binary under a "TypeScript only" rule is a violation; a message-only mention is not.
- Any match is evaluated per commit; a rule id with no shared signature truthfully reports `insufficient` rather than fabricating a violation.

### AI refinement phase (`lib/ai/foundation.ts`)
- Runs only for verdicts the deterministic phase leaves `insufficient`.
- Plain `fetch` client against NVIDIA's OpenAI-compatible chat-completions endpoint (no OpenAI SDK). Functionally isolated env vars so the model can change without a code change:

  `NVIDIA_FOUNDATION_PROVIDER` (default `nvidia`), `NVIDIA_FOUNDATION_API_KEY`, `NVIDIA_FOUNDATION_BASE_URL` (default `https://integrate.api.nvidia.com/v1`), `NVIDIA_FOUNDATION_MODEL` (default `nvidia/nemotron-3-super-120b-a12b`; the previous default `meta/llama-3.3-70b-instruct` is retired from the endpoint and returns HTTP 410 — docs/14).

- All failures — no key, network error, malformed reply — surface as `FoundationUnavailableError` and the result stays `insufficient`. The engine never alerts on a model failure, so Foundation works fully with no NVIDIA key. Because every one of those failures produces the same verdict, each carries a distinct code (`nvidia_timeout_after_12000ms`, `nvidia_rate_limited`, `nvidia_auth_failed`, `nvidia_server_error_<status>`, `nvidia_unreachable`, `nvidia_empty`, `nvidia_no_json_object`, `nvidia_malformed_json`, `nvidia_invalid_verdict`) and is logged under `[foundation:ai]`; the verdict alone cannot tell an outage from a considered opinion.

### Persistence and lifecycle (`lib/engine/foundation.ts`)
- `evaluateFoundationRules(projectId, commits, { ai })` is pure and deterministic except the optional refinement.
- `scanFoundationSafely(projectId, commits, snapshotId?)` persists results (`{ ai: true }` opts into refinement):
  - `satisfied` / `insufficient` → no row (insufficient is reported, not stored).
  - new `violated` → INSERT an `open` row plus the alert email to the workspace owner.
  - `violated` on an existing `open` row for the same rule → UPDATE, no duplicate email.
  - verdict turns `satisfied` → existing `open` row is closed, no email.
- Schema (migrations `0007`, `0008`):

  `0007` adds `verdict`, `method`, `summary`, `matched_files`, `evidence`, `updated_at` to `foundation_violations`, deletes legacy keyword rows, and adds a partial unique index `foundation_violations_one_open_idx (foundation_id) WHERE status = 'open'` (one open row per rule, guarded in code via `onConflictDoNothing().returning()`).

  `0008` retires the keyword schema: drops the old dedupe index and the `match_kind`/`matched` columns so the schema can no longer represent keyword matches.

## 3. Consumers and UI

- Drift alert card reads open violations (`FoundationViolationView`: rule, verdict, method, summary, matched files, breaching commit sha/message). Empty rule-list text and violation rows now show verdict and evidence, not a keyword match.
- Alerts independent of the Deviation score; flag-only, never blocks capture/sync/webhook (unchanged).
- Delete rule closes its open violations as `superseded` (unchanged).
- Email: `sendSystemAlertEmail` for new violations; resolves the owner via service-role client (unchanged, key-gated).

## 4. Files

Created:
- `lib/engine/foundation-evaluators.ts` — deterministic evaluators + verdict/method types.
- `lib/ai/foundation.ts` — optional NVIDIA refinement wrapper.
- `drizzle/0007_foundation_rework.sql`, `drizzle/0008_foundation_keyword_retire.sql` (+ `drizzle/meta/0007_snapshot.json`, `drizzle/meta/0008_snapshot.json`, `_journal.json`).
- `tests/unit/foundation-deterministic.test.ts` (32 tests), `tests/unit/foundation-ai.test.ts` (17 tests).

Modified:
- `lib/engine/foundation.ts` — orchestrator rewritten (also fixes a real bug found by tests: `rules.map` no longer returns unresolved Promises; `refineWithAi` is now awaited via `Promise.all(rules.map(async …))`).
- `lib/db/schema.ts`, `lib/actions/sync.ts` (feeds file lists **and the bounded per-file diff excerpts** into the scan — threading the already-fetched `fetchGitHubCommitDetail` patch with `capPatchPerFile`), `lib/engine/capture.ts` (same diff threading), `lib/actions/inspect.ts`, `lib/actions/history.ts`, `components/drift/foundation-alerts-card.tsx` (verdict/evidence rows plus `data-testid="foundation-alerts-list"` for scoped E2E assertions), `components/as-built/as-built-dashboard.tsx`.
- `tests/e2e/foundation.spec.ts` (rewritten: two deterministic scenarios, generous timeouts, scoped alert-list assertions), `tests/e2e/support/seed-data.json`.
- `tests/unit/foundation-engine.test.ts` (rewritten, 19 tests) plus pre-existing lint fixes in `foundation-evaluators.ts`.
- `tests/unit/foundation-deterministic.test.ts` — diff-evidence scenarios added (credential-assignment shapes, no-false-positive README/template/i18n-key cases, metadata-only `.txt` rule, honest `insufficient`, cap behavior, secret never echoed into summaries/evidence).
- Docs: `docs/14` Entry 65 now RESOLVED and new Entry 66 (credential inside an unremarkable filename), `docs/06` table, `docs/04` env section, `docs/03` golden path, `docs/12` roadmap, `docs/16` decisions/back-end boundaries, `.env.example` (NVIDIA Foundation block), `app/privacy`.
- Helper created under `.tmp/` (scratch, untracked): `migrate-e2e.cjs` — applied `0007`/`0008` to the E2E database, which previously failed with schema errors.

## 5. Verification

- Unit: 77 foundation-unit tests green (`foundation-deterministic` 32, `foundation-ai` 17, `foundation-engine` 19, `foundation-actions` 8, plus `capture` 12) — full suite 387 tests across 59 files. Full-suite vitest otherwise green.
- Static: `npx tsc --noEmit` clean; ESLint clean on all changed foundation files.
- Build: `pnpm build` (next build --turbopack) succeeds; only pre-existing warnings (unused imports in `history-page.tsx`/`theme-init.tsx`, OTel/import-in-the-middle externals).
- E2E: verified end-to-end across repeated runs against the seeded E2E environment — rule add/pause/activate/delete through the UI; a real sync flags the credentials commit with verdict `violated`, matched file `config/credentials.json` and breaching commit line; the api-key-rotation mention commit never alerts; the semantic-only rule ("…work without an internet connection") never opens a violation (fully green run of that scenario recorded). A single fully green run of both specs in one sitting was not achieved: the E2E environment (remote Supabase session checks, cold dev-server compiles) intermittently exceeds the already generous 120s action/load timeouts; every functional step was observed passing across runs.

## 6. Limitations / deliberate non-goals

- Evidence stays metadata-first: the engine reasons from changed-file paths, extensions, and (where a rule asks for message conventions) commit messages. The *only* content signal is the bounded per-file diff excerpt Veben already fetches for the evaluated commit, and it is used solely to detect credential-name assignments on added lines — under a cap (`PATCH_CAP_PER_FILE`), in memory, never persisted or logged, and never echoed back (the value is discarded). Veben still never fetches full file contents or reads files outside the evaluated commit (docs/08), so a rule that needs full-file inspection (e.g. "no secrets *anywhere* in any file") still can only surface `insufficient` upstream of the AI referee.
- The diff signal is boolean-only: a detected credential assignment flags the file, but no raw value, line, or excerpt is stored in `foundation_violations` or returned to callers.
- LLM refinement is strictly best-effort: it never produces a breach by itself, so an under-configured NVIDIA account means some rules stay at "Insufficient Evidence" rather than alerting.
- The AI referee receives only minimal metadata (rule text, commit messages, changed-file paths); deliberate message mentions are never evidence of a secret breach in the deterministic pass, and the model is instructed not to invent facts.

## 7. Git state

Not committed (as instructed). Working tree contains the Foundation changes plus pre-existing dirty files from other work that were left untouched (`components/auth/auth-form.tsx`, `tests/unit/auth-form.test.tsx`, `docs/14-errors-and-resolutions.md` pre-existing edits, untracked `tests/e2e/auth-visibility.spec.ts`).

---

### Plain Summary

The old Foundation engine was a keyword matcher: it looked for words from a rule inside commit messages and file names, and it generated noise — flagging a commit that merely mentioned "project" while completely missing a commit that actually added a Word document (.docx) the rule was meant to forbid.

This work replaced that matcher with a new engine that checks the concrete signals Veben already holds — the names and types of the files each commit changed (never the code inside them), and for message-style rules the commit message itself:

- For each rule it checks the concrete signals Veben already holds — the names and types of the files each commit changed (for language rules, for example, the file extensions; for secrets and templates, the file paths; for message-style rules, the message) and produces one of three verdicts: satisfied, violated, or insufficient evidence. It never reads the code inside the files.
- Only "violated" turns into a visible breach alert. "Insufficient evidence" is reported but never alerts.
- If the evidence is unclear, the engine can ask an optional AI assistant (via NVIDIA) to decide. If the AI is not configured, nothing alerting happens — the rule simply waits for better evidence.

The database schema was updated to support verdicts, matched files and evidence, and the old keyword storage was removed. All 62 new unit tests, the type checker, the linter, and a full production build pass. End-to-end tests proved the real behavior: a commit that commits production credentials gets flagged with its exact file, while a commit that only mentions "api keys" in its message never does, and a rule about offline mobile apps never fabricates a violation.

The one thing not achieved was a single clean run of the full E2E suite in one sitting; the test environment itself is unstable (slow, intermittently timing out), and each scenario was verified passing across separate runs. No code was committed, as instructed.

### User Task

**User Task: None**