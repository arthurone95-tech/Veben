# Foundation Resolution Architecture and Implementation Tasks

Branch: `feature/foundation-resolution`
Base: cleaned `main` at `e831f10`
Status: **Steps 1-13 implemented. Step 12 is implemented but not enabled; step 13 is
implemented, verified and not enabled. Step 14 is built for the Foundation lifecycle
surface — violations page, lifecycle trail, resolution dialog, read-only Drift preview
and History rows. Still unbuilt: the As-Built cap disclosure, the Blueprint
parked-violation display, the Inspect Foundation node and the Project status decision
(§12.2).**

This document defines the work required to make Veben Foundation violations resolve
correctly. It is written against the actual current source, verified by direct reads
on 2026-09-28. Every claim carries a `file.ts:line` reference.

**How to read this document now.** It has two kinds of content and they are labelled:

- **§0 is the architecture as built.** It is authoritative. Where §0 and a later
  section disagree, §0 is right and the later section is a record of what was
  designed or diagnosed before the work was done. Those disagreements are listed in
  §0.6 rather than silently edited away, because the reason the architecture looks
  the way it does is usually in the design that turned out to be wrong.
- **§1-§20 are the original investigation and design**, preserved as written. They
  explain why each decision was made. Sections describing completed work carry a
  **Status** line stating what is now true; the diagnosis prose is left as written,
  because it describes the state the work started from and is still accurate about
  that state.

---

# 0. The architecture as built (authoritative)

This section records the system that steps 8 through 12 actually produced. It is the
answer to "what does Veben's Foundation resolution do now", written against the
source rather than against the design.

## 0.1 The governing principle, restated as implemented

A violation is a claim about the repository *now*, and every closure has to carry
evidence that survives being questioned later. Two consequences run through
everything below:

- **The current repository state is the only thing that can close a violation.** A
  commit that looks like a fix is a hint. A tree that no longer contains the
  offending file, at a commit the project actually ships, is proof.
- **Closure never destroys the breach record.** A resolved cycle stays readable with
  its detection evidence and its resolution proof side by side.

## 0.2 Default branch is resolved dynamically, never assumed

`resolveDefaultBranch` (`lib/connectors/github/current-state.ts`) reads
`default_branch` from `GET /repos/{owner}/{repo}` at pass time. The verification ref
is defined by the repository, not by anything Veben stores, and the ref is then
pinned to a commit and a tree so the decision can be re-derived later.

If GitHub does not report a default branch the helper **throws**, and the pass
returns `verify_failed` with no records. There is no fallback to a snapshot commit,
a stored branch name or a local branch. This replaced an earlier design that verified
against `snapshots.commitSha`, which was wrong for two reasons found on real data
(docs/14 entry 79): a snapshot has two producers with different meanings, and a
snapshot commit can be *behind* the branch the project ships. A clean tree that
predates the breach is true and useless.

The same applies to the test suite: `feature/foundation-resolution`,
`backup/pre-foundation-test-cleanup` and the string `headsha1` appear in no
verification request, asserted at the source level rather than only at runtime.

## 0.3 Ancestry is verified before any predicate runs

`compareCommitAncestry` asks GitHub `GET /repos/{o}/{r}/compare/{ancestor}...{descendant}`
and answers `descendant | same | not_descendant | unknown` - a relation, never a
boolean, so "GitHub would not tell us" cannot collapse into "yes".

The floor is applied in `decideOne` **before** any predicate is consulted. Only
`descendant` and `same` may proceed. `behind` and `diverged` are both
`not_descendant`; a refused comparison is `unknown`; a violation with no
`firstCommitSha` has no anchor to compare. All four are `cannot_decide` with
`evaluations: []` and `examinedCandidates: 0`, so no verdict is ever formed from a
state that cannot describe the breach.

A parked rule is decided before the walk is opened, so a project whose open breaches
are all paused spends no GitHub request at all.

## 0.4 Detection anchors are immutable; one row per breach cycle

- `first_commit_sha` is written on insert only, from the oldest commit in the
  examined window with `status: "added"` for a matched path. It is the ancestry floor
  (docs/14 entry 81.1).
- `detection_snapshot_id` is written on insert and absent from every update.
- `commit_sha` is **not** an alias of `first_commit_sha`. It holds the commit that
  triggered the current scan, which is a different fact, and the resolution UI joins
  on it. The design's retirement of `commit_sha` (§8.1) has not happened.
- `cycle` counts the highest existing cycle per rule, so a reopen is distinguishable
  from a first breach.
- **One open row per rule** is enforced by the existing partial unique index
  `foundation_violations_one_open_idx`, which is scoped to `where status = 'open'`.
  A resolved cycle therefore does not hold the rule's slot, which is what makes
  scenario F (breach, resolve, breach again) possible at all. The index is asserted in
  both the migration DDL and the declared schema, because a future `db:generate`
  emitting a second, differently-predicated index is the failure mode.
- Reopening creates a **new row** with the next cycle number. No prior cycle is
  mutated, and resolution never touches `cycle`.

## 0.5 `satisfied` is a detection state; `resolved` is proof-bearing

The design proposed retracting `satisfied` and relabelling legacy rows with
`legacy_window_expiry`. **This did not happen and should not be forced.** What the
code needs the distinction for:

| Value | Written by | Means |
| --- | --- | --- |
| `satisfied` | the detection path, when the evaluation window says the breach is no longer visible | an observation about a *window of commits*, carrying no proof |
| `resolved` | the resolution pass, with `resolution_evidence` | the current repository state was verified and does not contain the breach |

They are not the same claim, and merging them would recreate the exact defect the
whole system exists to remove: a row that looks resolved with no evidence behind it.
Seven read sites filter `status = 'open'`, and `resolved` is what they now miss;
that is the correct direction, because a resolved row genuinely needs different
treatment, and the historical-list query is step 14's work.

**As built in step 14:** the historical list now exists. The Foundation Violations
page reads closed cycles through `getFoundationClosedCyclesAction`, which returns
every non-open status rather than a second list of `satisfied` rows, and the unified
History feed replaced its `status = 'open'` filter with an allow-list of the four
statuses. The other `status = 'open'` read sites are unchanged, because their callers
genuinely want open work: alert counts, the As-Built banner and the Blueprint badge.

A resolution writes `status: "resolved"`, `verdict: "satisfied"`,
`resolved_by: "current_state"`, `resolution_method: "current_state"`, the verified
commit, a `resolution_evidence` proof, and a `resolution_note` reason.

## 0.6 Where this differs from the original design

Each row is a design position the implementation had to correct, with the reason.

| Design said | Built instead | Why |
| --- | --- | --- |
| Verify against `snapshots.commitSha` | Resolve `default_branch` from the repository, then pin to a commit and tree | A snapshot is a record of a capture, not a ref. Two producers write it, and it can be behind the shipped branch (docs/14 entry 79) |
| "Collects a candidate from the newest commits, verifies..." | The candidate is a *hint recorded on the result*; nothing reads it | Written as a pipeline, the hint becomes a gate, and a deletion commit would then resolve Test 12 with three files still present (docs/14 entry 78) |
| `path`/`full` are `off` with a note, because the modes were specified for the finished system | `path` and `full` write; the allowlist is closed and identical | A deliberately unimplemented accepted value is a contract. Refusing it cost a message; accepting it silently would cost a false belief |
| Verify the tree, then consult the ancestry floor | Ancestry floor first, predicates second | A safety check placed after the thing it guards is a comment (docs/14 entry 79) |
| Retire `commit_sha`; retire `satisfied` | Both retained, as distinct meanings | Each carries information the other does not. The resolution UI and the ancestry floor need different columns |
| Resolution "records why it stayed open" | The reason is on the in-memory record and the summary log line; no `resolution_attempted` event yet | Accepted as a Step 12 gap, deliberately deferred to the stage that adds refusals, human resolution and pauses together |
| A tree walk and a content reader as one interface | Separate bounded budgets, with content reads counted separately | Path families must not spend the content budget, and a secret rule must be able to report how many reads it actually made |

## 0.7 Resolution modes: `off | shadow | path | full`

`FOUNDATION_RESOLUTION_MODE`, parsed by `resolveResolutionMode`
(`lib/engine/foundation-resolution.ts`).

| Mode | Pass runs | Writes | Who decides |
| --- | --- | --- | --- |
| `off` (also unset, and any unrecognised value) | no | none | nobody |
| `shadow` | yes | **never** | the pass, for review only |
| `path` | yes | yes, during capture | the pass, for the deterministic families |
| `full` | yes | yes, during capture | **the same allowlist as `path`** |

`full` is **not** wider than `path`. `message_rule` and `ai_semantic` are
`requires_human` in both, because the pass cannot verify a commit message's intent
and cannot reach a model with a proof. §19's "no auto-resolution for `message_rule`
or AI rules under any circumstance" still holds, and there is no mode that overrides
it.

An unrecognised value is `off`, because an unknown setting is not permission to
change compliance state. With the mode off, the pass performs no `select` and no
`fetch` at all.

`runFoundationResolutionShadowAction` stays shadow-only even when the deployment is
configured for `path` or `full`, and says so. It has no credentials and cannot verify
repository state, so a write from there could not carry a proof.

## 0.8 The automatic resolution write

`runFoundationResolutionPass` is called from exactly one place:
`scanFoundationSafely` (`lib/engine/foundation.ts`), after detection and
persistence. It receives the **same** repository pass the detection half just read,
so the default branch is resolved and the branches listed once per capture and both
halves describe one repository in one moment (§5.2.2).
`lib/actions/sync.ts` supplies already-decrypted credentials; there is no second
credential lookup.

**Eligibility.** A write happens only when the mode is `path` or `full`, the family
is in the closed allowlist, the tree walk completed, the default branch resolved, the
verified commit is `descendant` or `same` of the anchor, and **every** predicate
intent is satisfied. Per-intent verdicts aggregate weakest-wins, because resolving
because the decidable half is clean is Test 12 in a new place.

Allowlist: `extension_denylist`, `binary_denylist`, `technology_denylist`,
`technology_allowlist`, `secret_denylist`. `secret_denylist` is included because
§5.4 requires content verification for it and the current-state reader does read
content for enumerated candidates - not because it is path-based.

**The transaction.** Per violation, one transaction:

```
update foundation_violations
   set <resolution columns only>
 where id = ? and status = 'open'
returning id
```

and the `foundation_violation_events` `resolved` row is inserted **only if that
returned a row**. The guard is what makes the write safe against a concurrent scan,
an operator or a rule pause having already closed the cycle; the `returning` is the
only evidence that this pass won the race, and a lost race is reported as an
`applyRefusal` rather than counted as a resolution. Reporting a transition that did
not occur is the same false-clean shape as §13 case 12.

The update names only `status`, `verdict`, `updated_at` and the `resolution_*`
columns. `tests/unit/foundation-resolution-writes.test.ts` asserts the **column
list** and the **bound values** separately, because a test that checked only values
would pass on an update that also rewrote `first_commit_sha`.

**The proof.** `resolution_evidence` holds the verified commit and tree, the merge
base, the ancestry relation, every predicate intent with its result, the
examined-path count, a bounded path sample, the content-read count, and the
human-readable reason. It never holds file content. The tree SHA is the
authoritative record of which state was examined, so a later re-derivation is a
check, not a guess.

**A stale trigger cannot block a resolution.** `resolution_snapshot_id` is preserved
when the trigger snapshot still exists and dropped to `null` when it was deleted;
the verified commit and tree remain authoritative. The trigger is when the attempt
happened; the tree is what was examined.

## 0.9 Conservative `cannot_decide`, and when the pass spends nothing

`cannot_decide` is a real answer, not a failure to answer, and it is preferred
whenever a verdict would otherwise be a guess:

- truncated or incomplete tree walk
- a candidate that could not be read, a 403, a 429, or a rate-limit refusal
- `not_descendant`, `diverged`, or `unknown` ancestry
- no `first_commit_sha` to compare against
- any single intent inconclusive, when another is violated or clean
- a violation whose rule row is gone - a pass cannot check a rule for "paused" if it
  cannot see the rule

`requires_human` is a separate outcome, not a flavour of `cannot_decide`: an
ineligible family is a *permanent* refusal and a truncated tree is a *temporary* one.
Collapsing them would record a permanent refusal as a retryable one.

`parked` is a third distinct outcome for a paused rule, checked before the shared
walk is opened, so a project whose open breaches are all paused opens no tree.

The pass emits exactly one structured `console.info` line per run, with counts and
identifiers only - no rule text, no paths - so a deployed run is observable without
a database write.

## 0.10 Repository content never goes to NVIDIA

The current-state pass calls three GitHub endpoints and nothing else. File contents
are read for enumerated candidates only, are used in memory, and are never
persisted, never logged and never sent to NVIDIA. `resolution_evidence` carries a
path, a count, a verdict and a reason - never content or a base64 blob. The secret
predicate is deterministic: credential *names* are matched, values never leave the
process. The model is used for detection on `insufficient`, exactly as the existing
deterministic-first discipline already requires, and is not consulted for resolution
at all. No new credential-detector vocabulary was added; the Test 9 decision stands.

## 0.11 Status of the work

| Step | Work | State |
| --- | --- | --- |
| 1-6 | Group A: honest detection evidence, rename/deletion handling, immutable detection record, surfaced scan failures | complete |
| 7 | Group A verification | complete: 70 files / 693 tests, lint 0 errors, build clean |
| 8 | Additive schema migration, backfill, `foundation_violation_events` | complete (`0009`, `0010`) |
| 9 | Connector tree, ref, bounded content reads, rate-limit budgeting | complete |
| 10 | Current-state predicates per family | complete, with two known gaps in secret detection (docs/14 entry 77) |
| 11 | Resolution pass, shadow only | complete; gate was met by the authorized real-project run in docs/14 entry 83 |
| 12 | Automatic resolution for the deterministic families | **complete and accepted. Implemented, verified, and not enabled** |
| 13 | Human resolution action for `message_rule` and AI rules; `reopened`, `superseded`, `resolution_attempted` events; dismiss a stale violation | **complete. Implemented, verified, and not reachable from the UI** |
| 14 | UI: violations page, lifecycle trail, resolution dialog, Drift card, History events | **complete for the Foundation lifecycle surface.** The As-Built cap disclosure, Blueprint parked-violation display, Inspect Foundation node and Project status decision are not built (§12.2) |
| 15 | Repository-wide detection, so a branch-only breach can be opened and later resolved; one shared repository pass per capture | **complete locally and verified live for detection. `tsc --noEmit` clean; 937 tests / 82 files; lint 0 errors / 25 warnings (all pre-existing); build compiled; `vitest run --config vitest.live.config.mts` 4/4 against the real repository. The live `would_resolve` path still needs a default-branch breach (docs/14 entry 94)** |

**Step 12 is enabled in local development only.** Every environment runs
`FOUNDATION_RESOLUTION_MODE=shadow` except a developer machine, whose gitignored
`.env.local` sets `path`. The write path exists, is fully tested, and the
deployed/production setting is unchanged at `shadow`. `.env.example` still
ships `off`, and no deployment configuration was touched. `shadow` remains the
intended rollback lever: switching back stops all writes without a deploy.

**The first authorized `path` run resolved nothing, and that was correct.** Against
the real `Test Project` (violation commits `077a8eb`, files since deleted from the
default branch) the pass reported `would_resolve: 0, cannot_decide: 2,
writesApplied: 0`, refusing both rows with *"the commit verified against does not
contain the commit that introduced the breach"*. `077a8ebe` and the verified
default-branch head `fae5b41e` are **diverged** (`ahead_by 9, behind_by 31`), so
the breach commit is not an ancestor of the tree being verified. Both rows remain
`open` at cycle 1, each with a `resolution_attempted` event recording the refusal.
The absence of a false resolution is the guarantee holding, not a failure; see
`docs/14` entry 88 for the product decision this exposes.

**Step 13's human resolution is now reachable.** Step 14 wired the server action to the
resolution dialog on the Foundation Violations page, so a person can resolve or dismiss
an eligible open violation. It is reachable only for `message_rule` and AI rules, and
only for open cycles.

**Automatic resolution still resolves nothing.** Step 14's UI is live while step 12's
write path remains disabled in `shadow`, so every closed cycle a real environment shows
today came from a person's decision. The page states which it was on each card rather
than presenting a clean-looking project it cannot prove.

Verification for step 12: `tsc --noEmit` clean; **743 tests / 72 files**; `eslint .`
0 errors with 23 warnings all confirmed pre-existing; `npm run build` compiled
successfully.

Verification for step 13: `tsc --noEmit` clean; **795 tests / 74 files**; `eslint .`
0 errors with the same 23 warnings; `npm run build` compiled successfully.

Verification for step 14: `tsc --noEmit` clean; **880 tests / 79 files**; `eslint .`
0 errors with the same 23 warnings; `npm run build` compiled successfully.

## 0.12 Known limitations, carried forward

Recorded rather than closed, so they are visible instead of rediscovered.

1. **No `resolution_attempted` event.** A `cannot_decide` leaves the row open, which
   is the invariant that matters, but its reason lives only in the pass result and
   the log line. It is deliberately deferred to step 13, which adds refusals, human
   resolution and pauses together. A partial event system now would be worse than
   none. **Closed by step 13** — see §0.13.2.
2. **No live-database `open -> resolved -> open` test.** The cycle is covered through
   the database mock, and the one-open partial index is asserted in DDL and schema,
   but no test has driven the full cycle through a real database. Producing
   production compliance writes to satisfy a test is not an acceptable trade.
3. **No step 12 scenario has run against a live repository.** That needs commits and
   production writes. The step 11 run (docs/14 entry 83) exercised the read path and
   the decision path on real data; the write path is exercised only by tests.
4. **No way to dismiss a stale or false open violation** (docs/14 entry 83.2). A
   violation anchored to a branch the project no longer ships can never resolve, and
   therefore holds the one-open slot forever, and therefore no new breach can start a
   cycle for that rule. Step 12 makes this more visible, not less: a project now has
   rows that resolve automatically next to rows that never will. **Closed by step 14** —
   the resolution dialog offers Dismiss for eligible open violations, and the card
   states that a dismissal recorded the detection as wrong without examining the
   repository. The underlying gap in automatic resolution remains: a violation anchored
   to a branch the project no longer ships still cannot resolve on its own.
5. **The 5-of-25 detail limit** (`FOUNDATION_DETAIL_COMMIT_LIMIT`) means a breach
   introduced by commit 6-25 yields a null anchor and is conservatively
   `cannot_decide`. Raising it is an API-cost decision, not a correctness one.
6. **A null anchor is not a failure.** A window with no per-file status, or a rename
   that changes a file's classification (`notes.txt` -> `tool.exe`), produces no
   anchor. The ancestry floor then refuses, which is correct.
7. **`latest_commit_sha` has a backfill and no writer.** It gates no decision.
8. **Secret-detection gaps from step 10** (docs/14 entry 77): commented credentials
   are not detected, the `hasPhrase` substring defect remains, and two path/root
   families are unreachable. Also, a confirmed credential hit can be reported
   `cannot_decide` when a *second* candidate hits the read cap, and the per-pass
   content budget of 20 reads is shared across open secret rules.
9. **`satisfied` is still written by the detection path**, and is still a *detection*
   state rather than a resolution. **Partly closed by step 14**: the historical surfaces
   now read it — the closed-cycle view includes it, and the History allow-list includes
   it — and it is labelled as a proofless close rather than a resolution. The open-only
   readers are deliberately unchanged, because a `satisfied` row with no proof is not
   something to report as current work.
10. **A rule pause still parks only the decision, not the row.** `parked` is a
    decision-layer outcome, not a `foundation_violations.status`, and no writer sets
    it. The park write on rule pause remains outstanding and was not part of step 13,
    so a violation of a paused rule is still reported by the seven `open` readers
    until someone resolves it by hand. This is step 6's remaining item.
11. **Human resolutions are undeduplicated across passes.** Each refused row gets one
    `resolution_attempted` event per enforcement pass, and nothing suppresses a repeat
    for a row that was refused last time as well. In `shadow` — the only mode any
    environment runs — nothing is written at all, so this cannot accumulate today.
12. **Step 15's resolution half has not run against a live repository.** The
    detection half has: `tests/live/foundation-lifecycle.live.test.ts` drives four
    captures against the real repository and confirms a clean baseline, a
    branch-only breach opening a cycle the commit window cannot see, that branch
    repaired, and a second branch opening an independent cycle (docs/14 entry 94).
    What that run also showed is that `would_resolve` is unreachable for a
    branch-only breach: such a commit is never in the commit window, so detection
    closes the cycle as `satisfied` before the pass can decide it. `would_resolve`
    still needs entry 83's shape - a breach on the default branch - which this
    branch has not run again.

## 0.13 Step 13 as built

Step 13 closed one cycle of a violation by human decision, and wrote the events that
make a cycle's history reconstructible. It changed no mode, enabled no resolution, and
added no UI. No migration was required: `status` and `resolution_method` are
unconstrained text, so `human` and `human_dismissed` were already storable.

### 0.13.1 A human resolution is a decision, not a verification

`resolveFoundationViolationAction` in `lib/actions/foundation.ts` closes one cycle.
It authenticates, reads the violation row, and authorizes with
`getProjectWithAccess(userId, row.projectId)`. The project comes from the row and
never from the caller, so there is no parameter to tamper with; the guarded update
re-states it again, so the write is scoped even if authorization were bypassed. The
reason is required, trimmed, and at least ten characters. An intent that is neither
`resolved` nor `dismissed` is refused before the row is read: a server action's
arguments arrive from the client, so the TypeScript union is not a runtime guarantee,
and folding an unknown value into `human` would record a method nobody chose.

Both decisions set `status = 'resolved'` on the same row. They differ only in
`resolution_method` — `human` for a fix, `human_dismissed` for a false positive — and
in the person's own words. A dismissal is a different claim about the same closure,
not a different state, so it does not use a second status.

`satisfied` is never used: it is the detection path's word for "the scan stopped
seeing it" and carries no proof. `verdict` is deliberately left alone, because a person
closing a cycle says nothing new about what the scan found.

### 0.13.2 A human resolution claims no repository verification

This is the guarantee the whole step exists to protect, and it is visible only in the
generated SQL, so it is asserted there in
`tests/unit/foundation-human-resolution.test.ts`:

- `resolution_commit_sha` and `resolution_snapshot_id` are **absent, not nulled**.
  Either would say "the tree at this commit was checked and the rule holds". Writing
  null would be a second, weaker statement of the same absence.
- No detection column is written, so a resolution cannot edit the breach record.
- The `resolved` event carries `commit_sha = null` and the reason, never the rule text
  or file paths, keeping the privacy contract in `lib/analytics/events.ts`.
- The `resolution_evidence` shape is `{ method, resolvedBy, reasonLength, decidedAt }`
  and carries no commit, tree, ref or path, so it cannot be mistaken for a proof.

`resolution_attempted` is now written for every `cannot_decide` and `requires_human`
in enforcement mode, which closes §0.12 item 1. It names the commit that was examined
when one was pinned, which is still never decisive. It is written once per refused
row per pass, after the resolutions rather than interleaved, so a refusal can never
delay or roll back a resolution that was already correct. A failure to write it is
caught and warned rather than thrown: a lost audit line must not discard a pass whose
real work succeeded. In `shadow`, which is the only mode any environment runs,
`applyResolutions` is never reached, so the pass still writes nothing at all.

### 0.13.3 Every cycle is announced, in the same transaction as the row

| Event | Written when | Written by |
| --- | --- | --- |
| `detected` | a new cycle's violation row is inserted | `lib/engine/foundation.ts` |
| `reopened` | a new cycle's number is greater than 1 | `lib/engine/foundation.ts` |
| `resolution_attempted` | a pass refused a row, in enforcement mode | `lib/engine/foundation-resolution.ts` |
| `resolved` | a human or a machine closed the cycle | `foundation-human-resolution.ts`, `foundation-resolution.ts` |
| `superseded` | a rule was deleted while rows were open | `deleteFoundationRuleAction` |

`reopened` is written before `detected`, so the cycle is declared open before it is
announced as a breach, and reading the log in order tells the whole story. A first
breach is never announced as a reopening, and a continuing breach updates the open row
without being announced, so the log cannot fill with detections that did not happen.

Each event is appended in the same transaction as the state change it announces, so a
cycle that exists always has its announcement and an announcement can never describe a
cycle that was rolled back. Rule deletion is the sharpest case: the supersede update,
one `superseded` event per open row, the detach of every remaining row, and the rule
deletion itself are one unit, because a rule deleted while its breaches stayed open
would leave rows that hold the one-open slot forever and can never be closed.

### 0.13.4 What step 13 did not do

- No UI. The action is unreachable from the product, so §0.12 item 4 is still open in
  practice and scenarios N and O are still step 14's.
- No pause park write (§0.12 item 10).
- No mode change. Automatic resolution remains off everywhere.
- No live-database run (§0.12 item 2); no database is reachable from the development
  environment.
- No new product analytics event. The lifecycle table is the audit record, and the
  structured pass log line still carries counts and identifiers only.

---

# 1. Objective

Make a Foundation violation an accurate statement about the repository, not a
permanent scar from a single historical commit.

Concretely, Veben must be able to answer three questions truthfully:

1. Is this rule currently being broken by the repository as it stands?
2. When was it broken, by which commit, and on what evidence?
3. Was a previous breach resolved, how do we know, and can we trust that record
   without destroying it?

Today the engine can answer none of these reliably. It evaluates a moving window
of recent commit diffs, has no access to the current repository state, and destroys
the breach record the moment it decides a rule is satisfied.

---

# 2. Current problem

## 2.1 The user-visible symptoms

- A violation stays open forever after the offending file is deleted, because the
  old commit is still inside the evaluation window and still "counts".
- A violation disappears on its own once five newer commits push the offending
  commit out of the diff-fetch window, **even if the offending file is still in the
  repository**. This is a silent false negative with no record of the closure.
- Removing a secret does not clear the violation, because the detection only reads
  added lines of old diffs.
- A brand new `.env` containing credentials is invisible if its commit falls
  outside the five-commit diff window.
- When a violation does clear, the stored evidence of the actual breach is
  overwritten, so nothing historical survives.
- The violations page tells the user "Every active Foundation rule currently holds
  for this project" in situations that include *no rules configured*, *access
  denied*, *never scanned*, and *the last scan failed*.

## 2.2 The three structural causes

1. **No current-state access.** No evaluator can see the repository. There is no
   tree listing, no ref resolution, no content read, at any revision.
2. **Evidence is discarded at the boundary.** File status, rename information and
   the diffs themselves are all dropped before evaluation.
3. **Persistence models a flag, not a lifecycle.** One mutable row per rule with a
   single `status` string, no resolution fields, no history, no cycles.

---

# 3. Confirmed root causes

All of the following were verified by reading the current source.

## 3.1 The repository current state is never fetched

`lib/connectors/github/index.ts` implements exactly four GitHub endpoints:

| Endpoint | Line |
| --- | --- |
| `GET /user` | `:76`, `:81` |
| `GET /repos/{owner}/{repo}/commits?per_page={n}` | `:90` |
| `GET /repos/{owner}/{repo}/pulls?state=all&per_page={n}` | `:91` |
| `GET /repos/{owner}/{repo}/commits/{sha}` | `:171` |

plus OAuth `authorize` and `access_token` (`:43`, `:54`).

A repository-wide search for `/git/trees`, `contents/`, `/blobs/` and
`raw.githubusercontent` returns **no matches**. There is **no** method to list a
tree, resolve a ref, read a blob, or fetch file contents at any revision.

There is also **no pagination** (single hardcoded `per_page=`, no `page`, no `Link`
parsing), **no caching** (no `revalidate`, no tags, no memo map anywhere in the
project), and **no rate-limit handling** (no `Retry-After`, no `x-ratelimit`, no
backoff; `lib/connectors/errors.ts:25-27` only regex-matches the error body text).

`evaluateRuleDeterministic(rule, commits)` at
`lib/engine/foundation-evaluators.ts:579` receives no database handle, no
repository, no ref and no network client. It cannot see current state even in
principle.

## 3.2 The 5-versus-25 evidence gap produces both false negatives and silent false closures

This is the single most damaging defect and it was previously only suspected. It is
now confirmed precisely.

**The window.** `lib/engine/capture.ts:110` fetches 25 commits.
`lib/engine/capture.ts:86` defines `const DETAIL_FETCH_LIMIT = 5;` and
`lib/engine/capture.ts:115` applies it as `commitRows.slice(0, DETAIL_FETCH_LIMIT)`.
Only those 5 commits receive a file list and a diff. Commits 6 through 25 keep
`changed_files: []` and `changedFileDiffs: null`.

`lib/actions/sync.ts:143` duplicates this logic as a bare literal
`commits.slice(0, 5)`, so the two numbers can drift independently.

**Why a missing file list means "satisfied" rather than "unknown".**
`lib/engine/foundation-evaluators.ts:471` reads
`const files = (commit.changedFiles ?? []).filter(Boolean)`. For an empty list every
file loop iterates zero times, so no evaluator can set `ambiguous` or `bad`:

| Intent | Empty-list verdict | Line |
| --- | --- | --- |
| `technology_allowlist` | `satisfied` — "no added file contradicts…" | `:501` |
| `technology_denylist` | `satisfied` — "no added file is written in a prohibited language" | `:513` |
| `binary_denylist` | `satisfied` — "no disallowed binary files were added" | `:525` |
| `extension_denylist` | `satisfied` — "no added file has a forbidden extension" | `:536` |
| `secret_denylist` | `satisfied` — "no committed file looks like a real credential" | `:552` |

Only `message_rule` (`:554-563`) still works, because the commit message is always
present.

**Consequence A — false negatives.** A credential committed in a `.env` outside the
five-commit window is never seen. `hasCredentialAssignmentInDiff`
(`:310-319`) requires examined content; with `changedFileDiffs[file]` absent,
`secretEvidenceForFile` is called with `null` (`:542`) and
`lib/engine/foundation-evaluators.ts:352-355` returns a clean result.

**Consequence B — silent false closures.** This is the confirmed Test 12 mechanism.
When a violating commit falls out of the five-commit window, its
`changedFiles` becomes `[]`, so it now evaluates `satisfied`. If no commit in the
window violates, the rule verdict becomes `satisfied`, and
`lib/engine/foundation.ts:228-233` transitions the row to `status: "satisfied"`.
The violation disappears even though the offending file is still in the repository.
No human is involved, no reason is recorded, and the transition is not reported
anywhere.

**Consequence C — stale evidence in the other direction.** `worstVerdict` at
`lib/engine/foundation-evaluators.ts:569-573` takes the maximum across intents
(`:614`) and then across commits (`:626`). An old commit still inside the window
still carries the `+` line that `hasCredentialAssignmentInDiff` matched, so
**removing a secret does not clear the violation.** The two failure directions are
inverted with respect to user expectation.

## 3.3 Evidence is discarded at the connector-to-engine boundary

`CommitFileInfo` (`lib/connectors/github/index.ts:153-160`) has exactly five
fields: `filename`, `status`, `additions`, `deletions`, `patch`.

The mapping at `lib/engine/capture.ts:123-125` and `lib/actions/sync.ts:151-154`
keeps only `filename` and a capped `patch`:

```ts
diffsBySha.set(r.sha, Object.fromEntries(r.info.map((f) => [f.filename, capPatchPerFile(f.patch)] as const)));
```

| Available from GitHub | Fate | Consequence |
| --- | --- | --- |
| `status` (`added`/`modified`/`removed`/`renamed`) | **discarded** | a deletion is scored exactly like an addition. This is the direct cause of Test 12: deleting a `.py` file made the TypeScript-only rule report "added files outside the allowed technology". |
| `additions`, `deletions` | **discarded** | no size or impact signal |
| `previous_filename` | **not in the type at all** | rename chains are unrepresentable; a rename reads as an unrelated add |
| `type` (file/dir/symlink) | **not in the type at all** | cannot distinguish a directory entry from a file |
| full `patch` | capped to **1024 characters** at `lib/engine/foundation-evaluators.ts:284-289` | a credential added late in a large file is truncated away before it is ever examined |

`ScannableCommit` (`lib/engine/foundation-evaluators.ts:35-46`) has only four
fields: `sha`, `message`, `changedFiles`, `changedFileDiffs`. The information
required to distinguish create from delete from rename simply cannot reach an
evaluator.

## 3.4 Diffs are never persisted, so nothing can be re-evaluated later

`diffsBySha` is a local `Map` (`lib/engine/capture.ts:108`). It is passed into
`scanFoundationSafely` and dropped when the function returns. The snapshot stores
only `commits: commitRows.slice(0, 25)` (`lib/engine/capture.ts:208-212`), and
`commits.changedFiles` is a `text[]` of paths only
(`lib/db/schema.ts:122`, written at `lib/db/upserts.ts:19`).

Therefore a re-scan, an Inspect run, or a future resolution pass **cannot recover
any diff**. The only other code that fetches a diff is `lib/engine/trace.ts:229`,
which builds a transient UI trace and discards it.

## 3.5 Resolution destroys the breach record

`persistResult` at `lib/engine/foundation.ts:178-236`. Note that `row` is
`result.evidence` (`:183`), not the database row, so `row.commitSha` is the **new**
scan's commit:

```ts
183:  const row = result.evidence;
...
227:  // satisfied
228:  if (open) {
229:    await db
230:      .update(foundationViolations)
231:      .set({ ...values, status: "satisfied", commitSha: row.commitSha })
232:      .where(eq(foundationViolations.id, open.id));
233:    return "closed";
234:  }
```

On the satisfied path this overwrites, in one statement:

- `status` → `"satisfied"`
- `verdict` → `"satisfied"` (from `values.verdict`, `:186`)
- `evidence` → the satisfying scan's evidence (`:189`), destroying the breach evidence
- `matchedFiles` → `null`, because a satisfied result has no matched files (`:190`)
- `commitSha` → `""`, because
  `lib/engine/foundation-evaluators.ts:650` computes
  `commits.find((c) => flagged.has(c.sha))?.sha ?? ""` and no commit is flagged

So the commit that caused the breach is permanently lost, the files that matched
are permanently lost, and the evidence object is replaced. The only surviving trace
of the breach is `created_at`.

`commitSha` is also overwritten on the repeated-violation path (`:203`), so the
original breaching commit is lost there too.

## 3.6 There is no resolution concept in the schema at all

`foundationViolations` (`lib/db/schema.ts:75-96`) columns: `id`, `projectId`,
`foundationId`, `snapshotId`, `commitSha`, `rule`, `status`, `verdict`, `method`,
`summary`, `matchedFiles`, `evidence`, `createdAt`, `updatedAt`.

Explicitly **not present**: `resolvedAt`, `resolutionCommitSha`,
`resolutionMethod`, `resolutionEvidence`, `detectedAt`, `statusHistory`, `cycle`.
There is no companion event table either. `status` is a single mutable scalar.

The complete writable status domain in the whole repository is three values:
`"open"` (`lib/engine/foundation.ts:215`), `"satisfied"`
(`lib/engine/foundation.ts:231`), `"superseded"`
(`lib/actions/foundation.ts:179`). The string `"closed"` exists only as a
function-local return token (`lib/engine/foundation.ts:182`, `:233`), never as a
database value, even though `lib/db/schema.ts:68-70` and
`docs/06-database-documentation.md:28` both advertise a
"open -> satisfied/closed/superseded" trail.

**No code path anywhere sets a violation to resolved. There is no user-facing
resolve, dismiss, waive, acknowledge or suppress control in any component or
route.**

## 3.7 The history is write-only

All seven read sites filter `status = 'open'`:

| Site | Line |
| --- | --- |
| Drift preview list | `lib/actions/sync.ts:321` |
| Drift total count | `lib/actions/sync.ts:330` |
| Violations page | `lib/actions/foundation.ts:76` |
| Blueprint rules badge | `lib/actions/foundation.ts:112` |
| As-Built breach count | `lib/actions/inspect.ts:103` |
| Project history | `lib/actions/history.ts:143` |
| Engine lookup | `lib/engine/foundation.ts:246` |

So a satisfied or superseded row is invisible everywhere, at once, with no
"recently resolved" list and no count of resolutions. This makes the dead branch at
`lib/actions/history.ts:229` (`row.status === "satisfied"`) unreachable, and makes
the history page permanently render "breached" (`lib/actions/history.ts:229`).

The History card pairs `createdAt` (first detection, `:230`) with the *most recent*
breaching `commitSha` (`:233`), so it can display "first detected 3 weeks ago"
beside "breached by commit abc1234 yesterday".

## 3.8 Additional confirmed defects to fix in the same area

- **Evidence truncation to three summaries.** `lib/engine/foundation-evaluators.ts:624`
  computes `commitParts[Math.min(commitParts.length - 1, 0)]`, which is always index
  `0`, so only the **first** intent's summary survives per commit; `:647` then keeps
  at most three summaries for the entire rule. A rule with four or more intents
  never persists the reasons for intents 2..n.
- **Satisfied results persist all 25 commits.** `:648` falls back to
  `commits.map(toEvidenceCommit)` when nothing was flagged, writing the entire
  commit window into `evidence.commits` on every satisfied scan.
- **Scan results are discarded.** Both call sites ignore the return value —
  `lib/engine/capture.ts:236` and `lib/actions/sync.ts:184`. A failed Foundation
  scan is indistinguishable in the UI from a clean one, and the violations page
  still reports full compliance.
- **`insufficient` never writes and never resolves.** `lib/engine/foundation.ts:195`
  returns early. Because `worstVerdict` promotes a single undecidable commit to
  rule level (`:626`), a rule with any ambiguous commit never persists a close.
  This is safe against false closure but means some violations can never clear.
- **`onConflictDoNothing()` has no conflict target.** `lib/engine/foundation.ts:222`
  swallows *any* unique violation and maps the empty result to `"none"`, which is
  indistinguishable from an `insufficient` verdict. A silently dropped write is
  reported as a successful clean scan.
- **Pausing a rule does not close its violation.** `toggleFoundationRuleAction`
  (`lib/actions/foundation.ts:150-164`) only flips `isActive`, and
  `evaluateFoundationRules` skips inactive rules (`lib/engine/foundation.ts:83`),
  so an open violation from a paused rule keeps alerting forever.
- **Deleting a rule can leave a dangling foreign key.**
  `lib/actions/foundation.ts:177-180` only touches `status = 'open'` rows before
  deleting the rule, so an already-`satisfied` row keeps a `foundationId` pointing
  at a deleted rule. The FK is nullable with no `ON DELETE` action
  (`drizzle/meta/0008_snapshot.json:743-755`).
- **Unmanaged index drift.** `drizzle/0003_mighty_mesmero.sql:19` created
  `foundation_violations_project_created_idx`, which is never dropped, and is
  absent from `lib/db/schema.ts` and from the `0008` snapshot.
- **Undisclosed count caps.** The As-Built banner caps at 50
  (`lib/actions/inspect.ts:106`) and the Blueprint badge at 100
  (`lib/actions/foundation.ts:115`), with no overflow disclosure, so both
  under-report silently.
- **Misleading empty state.**
  `components/foundation/foundation-violations-page.tsx:133-138` states
  "Every active Foundation rule currently holds for this project" for a project
  with zero rules, and also when `getFoundationViolationsPageAction` returns `[]`
  on an access failure (`lib/actions/foundation.ts:51`).
- **Inaccurate documentation in code.** `lib/actions/inspect.ts:61` describes
  `foundationBreaches` as "attached to the latest capture", but the query at
  `:100-105` applies no snapshot filter.
- **AI verdicts carry no usable evidence.** `lib/engine/foundation.ts:114-120`
  keeps the deterministic `base.evidence` while replacing the summary, so a
  persisted AI violation has `matchedFiles: null` and `commitSha: ""`. No
  resolution engine can act on such a row.
- **Credential evidence is added-lines-only.**
  `lib/engine/foundation-evaluators.ts:313` skips any line not starting with `+`,
  so a secret already present in the repository before the scanned window is
  never detected.

---

# 4. Current architecture

Full trace, in execution order.

```
GitHub REST
  lib/connectors/github/index.ts:26   githubGet  (bearer, no cache, no retry)
  :85  fetchData          per_page=25, one page, no pagination
  :96  normalize          Zod-validated -> NormalizedCommit{ changed_files: [] }
  :166 fetchGitHubCommitDetail -> CommitFileInfo[] (unvalidated cast)

Capture Now
  components/as-built/as-built-dashboard.tsx:79
  -> lib/actions/inspect.ts:167 captureAsBuiltAction
  -> lib/engine/capture.ts:88  captureProjectSnapshot
     :86  DETAIL_FETCH_LIMIT = 5
     :110 fetchData(perPage: 25)
     :115 slice(0, 5) -> fetchGitHubCommitDetail per commit
     :123-125  DISCARDS status / additions / deletions
     :125      capPatchPerFile -> 1024 chars
     :123-125  diffs live in a local Map, never persisted
     :208-212  snapshot metadata stores paths only
     :224      computeDeviation, persisted at :228
     :236      await scanFoundationSafely(...)   <- return value DISCARDED

Rule parsing
  lib/actions/foundation.ts:143      the only insert of a rule
  lib/db/schema.ts:55                foundations table (no Blueprint linkage)
  lib/engine/foundation-evaluators.ts:397  parseRuleIntents -> up to 6 kinds

Deterministic evaluation
  lib/engine/foundation.ts:73   evaluateFoundationRules
     :82  foundations WHERE projectId AND isActive, order by createdAt
     :90  evaluateRuleDeterministic
  lib/engine/foundation-evaluators.ts:579
     :612-617  per (intent, commit)
     :614  worstVerdict across intents
     :626  worstVerdict across commits
     :650  commitSha = first flagged commit, else ""

AI evaluation
  lib/engine/foundation.ts:92  only when verdict === "insufficient"
  lib/ai/foundation.ts:168     throws if no API key; swallowed at foundation.ts:121
  lib/ai/foundation.ts:80-107  prompt gets sha + message + paths only, never content

Persistence
  lib/engine/foundation.ts:178  persistResult
     :195  insufficient -> no write
     :203  violated + open  -> UPDATE in place, evidence overwritten
     :215  violated + none  -> INSERT open
     :231  satisfied + open  -> UPDATE to "satisfied", evidence destroyed
  lib/engine/foundation.ts:238  findOpenViolation
  lib/db/schema.ts:95           foundation_violations_one_open_idx

Consumers (all filter status = 'open')
  lib/actions/sync.ts:321,330        Drift card + total
  lib/actions/foundation.ts:76       Violations page
  lib/actions/foundation.ts:112      Blueprint badge
  lib/actions/inspect.ts:103         As-Built banner
  lib/actions/history.ts:143         History feed
```

**Current-state access: none. Tree listing: none. Content read: none. Diffs
persisted: none. Resolution fields: none. Resolution action: none.**

Foundation is fully independent of Deviation. `lib/engine/deviation-v2.ts:16-26`
imports only `deviation_embeddings`; `lib/engine/foundation.ts:28-39` imports no
Deviation symbols. Foundation also does not appear in the Inspect trace
(`lib/engine/trace.ts:20-29` does not import `foundationViolations`) or in project
status (`lib/actions/projects.ts:127-162`).

---

# 5. Proposed architecture

## 5.1 The governing principle

> A violation is resolved when the rule's predicate is **false against the current
> repository**, verified against evidence that can be re-checked later — never
> because a diff window moved.

Commit history is the right tool for the families no tree can decide —
`message_rule` and semantic rules — and for the evidence that records how a breach
arrived. It is the wrong tool for deciding whether a rule holds *now*, and it is the
wrong tool for **resolution**, because history is immutable and the repository is
not.

## 5.2 Two-stage model

```
DETECTION (repository-wide)
  every branch the project has -> branch state -> evidence -> open violation
  commit window                -> evidence -> for families no tree can decide

RESOLUTION (repository-wide)
  open violation -> candidate resolution from a new commit
                 -> verify the rule predicate against the CURRENT tree
                 -> if the predicate is false: close the cycle with proof
                 -> if the predicate is still true: stay open, record the attempt
                 -> if it cannot be decided: stay open, record why
```

### 5.2.1 Detection is repository-wide too (step 15)

The model above was drawn when detection still read the default branch's commit
window. That left the product worse than either design alone: **a breach that
existed only on an unmerged branch could never be opened**, because the window
comes from the default branch. Resolution would then correctly refuse to close a
violation detection had never been able to open, and the project was parked
permanently with both halves reporting success.

Detection now reads the same repository resolution does
(`lib/engine/foundation-detect-branches.ts`). It reuses `openRepositoryStatePass`
— the same branch discovery, bounded reads, budget and predicates — and converts
per-intent verdicts into the `RuleResult` shape persistence already consumes.

**Cycle semantics are unchanged by construction.** One rule produces one
`RuleResult`, never one per branch, per file or per commit, so the
one-open-violation-per-rule invariant and cycle numbering are untouched. Branches
appear in the *evidence*: a rule breached on three branches is one violation with
three pieces of supporting evidence.

**The asymmetry that makes this safe.** Detection reduces per branch
(`RepositoryStateReader.evaluateEachBranch`), *not* with the reader's merged
weakest-wins verdict that resolution uses. Applied to detection, weakest-wins
would swallow a breach that was actually found behind an unreadable branch.

| Repository read | Rule | Result |
| --- | --- | --- |
| any branch breached | any | `violated`, even if other branches were unreadable |
| every branch read, nothing found | any | `satisfied` — the only route to clean |
| listing partial, branch unreadable, budget spent, default branch missing | any | `insufficient`, which persists nothing |

`satisfied` is unreachable without the whole repository. That is what stops an
unreadable branch from reading as a compliant project.

**The commit window is still read**, and still decides the families no branch tree
can decide — `message_rule` and semantic rules judged by the optional model. Those
are properties of history and meaning, not of any branch's file list. The window
no longer stands in for the repository; it fills the gap the repository cannot.

The two halves are merged per rule with one-directional precedence:

- **any violation, from either source, is a violation**;
- **`satisfied` needs both halves** — a rule one source could not judge is never
  recorded as clean;
- **anything undecided stays undecided**.

The merge happens exactly once per scan. An earlier version merged in both
`detectRepositoryWide` and the caller, which evaluated the window twice over the
first merge's output; since the model is consulted for `insufficient` rules, which
evaluation answered last decided the row.

### 5.2.2 One capture, one repository pass

The two halves do not each open a pass. `scanFoundationSafely` opens **one** pass
(`lib/engine/foundation-shared-pass.ts`) and hands the same `RepositoryStateReader`
to detection and to resolution, so a capture resolves the default branch and lists
the branches exactly once.

Without that, a branch created or deleted between the two halves made them describe
repositories that never coexisted — and both still reported success, which is the
same failure shape as the default-branch-only gap in §5.2.1, one level down.

**What sharing costs.** The two halves genuinely do separate work on the same
branch: both may read candidate file content, and resolution compares ancestry once
per open violation. So the request terms that scale with work are counted **twice**
rather than halved, and the ceiling sits between the two extremes:

| | Requests |
| --- | --- |
| Two separate passes | `2 x (1 + pages + states + content + margin + rules)` |
| **One shared pass** | `1 + pages + states + 2 x content + 2 x rules + margin` |

The saving is the second default-branch resolve and the second listing. The cost is
that one allowance has to cover both halves, so a budget that would have sufficed
for each alone could run out across the pair — which resolves to `insufficient` /
`cannot_decide`, never to a clean verdict.

**Why the per-branch content allowance doubles.** The content-read counter lives on
the branch reader and is **shared across every rule** evaluated against that branch.
A single-half share lets detection spend it all and leaves resolution unable to
decide — `cannot_decide` on a branch that does hold a candidate file. Safe, and
quietly wrong about whether a project is repairable. Doubled once, because there
are two halves; not per rule, because the counter is already shared across rules and
that would be unbounded work wearing a budget's name.

`perRule` bounds both per-unit terms from one fact: the partial unique index allows
only one open violation per rule, so open violations eligible for resolution cannot
exceed the active rule count. No second query is needed to size a capture.

**When there is no shared pass.** Detection opens a pass of its own when invoked
standalone, and resolution does the same when the caller offers none — so each is
still runnable outside a capture. The scan opens one only when there are active
rules to detect; with none, it would spend GitHub requests to decide that there is
nothing to decide.

Cross-pass branch-listing caching remains deliberately **unimplemented**. A cached
listing must not outlive the moment it was true, and a single pass does not need it.

## 5.3 Rule classification drives everything

Every rule intent is mapped once, explicitly, to five properties. This table is the
contract for resolution eligibility and is the central design artifact.

| Rule family | Detection today | Evidence required | Current-state predicate | Auto-resolve? |
| --- | --- | --- | --- | --- |
| `extension_denylist` | path extension | path | no file in the repo has a denied extension | **Yes** |
| `binary_denylist` | path extension table | path | no file in the repo classifies as a denied binary kind | **Yes** |
| `technology_allowlist` | path extension table | path | every file in the repo classifies to an allowed technology | **Yes** |
| `technology_denylist` | path extension table | path | no file in the repo classifies to a denied technology | **Yes** |
| path / root restriction | path segment | path | no path in the repo matches the restricted prefix or root | **Yes** |
| `secret_denylist` | capped diff + name heuristics | examined content | for each candidate file, current content contains no credential assignment | **Conditional**, see 5.4 |
| `message_rule` | commit message | message | not expressible as repository state | **No** — requires human action |
| AI / semantic rule | model over shas, messages, paths | none that is verifiable | not expressable as a predicate | **No** — human only |

The last two rows are the reason this cannot be a purely automatic system. A
conventional-commit rule is about history, and an AI verdict has no verifiable
predicate at all. Both must require a human decision, recorded with a reason.

## 5.4 Secret rules need content verification, never path-only closure

A secret may be deleted, commented out, or moved. Path-only checking cannot
distinguish those. The rule must be:

1. Enumerate candidate files from the **current tree** using the same vocabulary
   used for detection (`.env*`, `*.pem`, `*.key`, secret-prefixed directories).
2. Read the current content of only those candidates, within a strict size limit.
3. Run the existing `hasCredentialAssignmentInDiff` logic over the current content.
4. Resolve only when every candidate is clean.

If any candidate cannot be read, the violation stays open and the reason is
recorded. Unreadable must never mean clean.

## 5.5 One open violation per rule, many historical cycles

The existing invariant `foundation_violations_one_open_idx` is correct and must be
preserved: **one open violation equals one Foundation rule, not one file.** Repeated
evidence for the same active rule must stay aggregated on that single row.

History is added as an append-only event log, so a rule that breaches, resolves and
breaches again produces distinct, distinguishable cycles without ever creating a
second open row.

```
open cycle 1  ->  resolved  ->  open cycle 2  ->  resolved
   (one row, mutated)      (event log append)   (one row, mutated)
```

## 5.6 Resolution requires a reason and a proof

A resolution is only valid when all of the following are recorded:

- which commit triggered the attempt
- which method produced the decision (`current_state` / `human`)
- the evidence that the current state was checked
- the full path set that was examined
- when it happened
- who or what decided

A resolution with no proof is not a resolution. This is the direct answer to the
Test 12 failure, where a deletion was treated as a resolution with nothing recorded.

## 5.7 Candidate resolution is a hint, never a decision

A new commit may suggest a resolution, but a commit is not proof. Deleting the
offending file, moving it, or adding an ignore rule are all "commits that look like
fixes" and only current-state verification distinguishes them. A commit that
removes a file while another copy remains **must not** resolve the violation.

## 5.8 Phase placement

The work splits into two clearly separated groups, and the first group is required
before the second can be trusted:

**Group A — evidence integrity (current phase).** Make detection honest:
preserve file status and rename data, eliminate the 5-versus-25 false-satisfy
mechanism, and stop destroying evidence. Without this, any resolution engine is
built on sand.

**Group B — resolution architecture (next milestone).** Schema, lifecycle,
current-state verification, reopening, and the UI surfaces. This document defines
it but does not authorize it.

---

# 6. Exact files expected to change

Group A, evidence integrity:

| File | Change |
| --- | --- |
| `lib/connectors/github/index.ts` | add `previousFilename` and `type` to `CommitFileInfo`; add tree-listing, ref-resolution and bounded content-read methods; add conditional requests and rate-limit handling |
| `lib/engine/capture.ts` | use the new `CommitFileInfo` fields; stop discarding status and rename; remove the hardcoded 5-commit detail limit in favour of a named, shared constant; surface the scan result instead of discarding it |
| `lib/actions/sync.ts` | delete the duplicated capture block and call the shared capture path; remove the bare `slice(0, 5)` literal; surface the scan result |
| `lib/engine/foundation-evaluators.ts` | accept per-file status; skip `removed` files for add-intent evaluators; follow `renamed` from `previousFilename`; fix the `Math.min(..., 0)` summary defect; stop persisting all 25 commits on satisfied; add a "evidence unavailable" verdict distinct from `satisfied`; add the current-state predicate registry |
| `lib/engine/foundation.ts` | stop overwriting breach evidence on close; stop blanking `commitSha`; stop treating an unreadable file list as clean; propagate scan failures to callers |
| `lib/actions/foundation.ts` | close or park open violations when a rule is paused; fix the dangling `foundationId` on rule deletion |
| `lib/db/schema.ts` | declare the unmanaged `foundation_violations_project_created_idx`, or drop it in a migration |
| `components/foundation/foundation-violations-page.tsx` | replace the false compliance empty state with distinct states for no rules, never scanned, scan failed, and genuinely clean |

Group B, resolution architecture:

| File | Change |
| --- | --- |
| `lib/db/schema.ts` | lifecycle columns, cycle/event table, resolution columns, adjusted indexes |
| `lib/engine/foundation.ts` | resolution pass, candidate resolution, current-state verification, cycle creation |
| `lib/engine/foundation-evaluators.ts` | current-state predicates for every intent |
| `lib/connectors/github/index.ts` | caching, conditional requests, rate-limit budgeting for the resolution pass |
| `lib/actions/foundation.ts` | list resolved violations, expose resolution history, human resolution action |
| `lib/actions/sync.ts` | schedule the resolution pass; stop the silent satisfied transition |
| `lib/actions/inspect.ts` | surface Foundation in the trace and the As-Built count |
| `lib/actions/history.ts` | emit resolution and reopening events; remove the dead satisfied branch |
| `components/foundation/foundation-violations-page.tsx` | show open, resolved and historical cycles |
| `components/drift/foundation-alerts-card.tsx` | show resolution state and a resolved count |
| `lib/engine/trace.ts` | add a Foundation node to the causal trace |

---

# 7. Exact files expected to be added

Group A:

- `lib/engine/foundation-evidence.ts` — shared evidence capture used by both
  capture paths, so the 5-versus-25 constant exists in exactly one place.
- `tests/unit/foundation-evidence.test.ts` — status, rename and window tests.

Group B:

- `lib/engine/foundation-current-state.ts` — tree retrieval, candidate enumeration,
  bounded content reads, per-intent current-state predicates.
- `lib/engine/foundation-resolution.ts` — candidate resolution, verification,
  cycle creation and reopening.
- `lib/actions/foundation-resolution.ts` — human resolution and waiver actions with
  a required reason, plus authorization.
- `tests/unit/foundation-current-state.test.ts`
- `tests/unit/foundation-resolution.test.ts`
- `tests/unit/foundation-resolution-action.test.ts`
- `tests/e2e/foundation-resolution.spec.ts`
- `drizzle/0009_foundation_resolution_lifecycle.sql` and its snapshot
- `drizzle/0010_foundation_violation_events.sql` and its snapshot

---

# 8. Database / schema changes

Group B. Group A requires **no migration**, except optionally dropping or adopting
the unmanaged index from `drizzle/0003_mighty_mesmero.sql:19`.

## 8.1 Violation cycles

Add to `foundation_violations`:

| Column | Type | Purpose |
| --- | --- | --- |
| `detected_at` | timestamp not null default now | explicit detection time; backfill from `created_at` |
| `first_commit_sha` | text | the commit that first breached, never overwritten |
| `latest_commit_sha` | text | the most recent breaching commit |
| `resolved_at` | timestamp | when the cycle was resolved |
| `resolved_by` | text | `current_state` or `user:<id>` |
| `resolution_commit_sha` | text | the commit that triggered the attempt |
| `resolution_method` | text | `current_state` or `human` |
| `resolution_evidence` | jsonb | the proof, including the examined path set |
| `resolution_note` | text | required human reason for a manual resolution |

`commit_sha` becomes the legacy alias of `first_commit_sha` and is retired rather
than silently reused, to avoid the current ambiguity of one column meaning both
"the breach" and "the fix".

**Status (docs/14 entry 81.1).** `first_commit_sha` is now written, from evidence and
only on insert. `commit_sha` is **not** yet retired and is not an alias of it: it still
holds the commit that triggered the current scan, which is a different fact, and the
resolution UI joins on it. The two columns are deliberately different values. The
retirement above has not happened, and `latest_commit_sha` is still unwritten. Until
both are settled, the table above describes the intended end state, not the schema.

The writer takes the anchor from `changedFileInfo` in the examined window: the oldest
commit with `status: "added"` for a matched path. Three consequences are deliberate
and are recorded as open limitations rather than as behaviour to rely on:

- A window with no per-file status, or a file that was only modified or renamed, yields
  `null`. A null anchor is not a failure; the ancestry floor refuses the violation, which
  is correct, and the violation stays open.
- A rule no deterministic evaluator covers is decided by the model, and the reduced
  evidence handed to the model carries no per-file status, so a `violated` AI verdict
  currently persists a null anchor. The column is written when the proof exists.
- A rename that changes a file's classification - `notes.txt` to `tool.exe` - can breach
  an extension rule without being an `added` event, and is not treated as an anchor.
  Whether such a rename introduces the breach is unanswered.
- An anchor can only come from a commit whose per-file status was fetched, and
  production fetches detail for the newest 5 of 25 commits
  (`FOUNDATION_DETAIL_COMMIT_LIMIT`). A breach introduced further back yields a null
  anchor and a conservative `cannot_decide`.
- A rule no deterministic evaluator covers gets a null anchor even when the model
  returns `violated`, so it is `cannot_decide` rather than `requires_human`.

**Status (docs/14 entry 82.1).** `cycle` is now written per rule, counting the highest
existing cycle, so a reopen is distinguishable from a first breach. `cycle` was the
one column migration 0009 did *not* backfill, which is why it was the visible one: all
seven of the real project's open violations read `cycle: 1`.

**Status (docs/14 entry 82.2).** `mergeEvidence` now holds `firstBreachCommitSha` the
way it already held `commitSha`. A repeat scan was overwriting the anchor inside the
evidence JSON while the column kept the original, leaving one row with two anchors.

**Status (docs/14 entry 82.3).** `detection_snapshot_id` is written on insert and
absent from the update. Migration 0009 backfilled it, so the missing writer was
invisible in exactly the way `first_commit_sha`'s was.

**Status (Step 12).** The append-only `foundation_violation_events` log from
migration 0010 now has its first writer: a successful automatic resolution appends a
`resolved` row inside the same transaction as the guarded violation update, carrying
the same proof the row does, the cycle, and the verified commit. `detected`,
`resolution_attempted`, `reopened` and `superseded` still have no writer, and
`resolution_attempted` is an accepted step 12 gap rather than an oversight (§0.12).

`latest_commit_sha` remains unwritten. It has a backfill, it gates no decision, and
resolution does not use it, so it stays a gap rather than becoming a field written
only by the newest stage.

## 8.2 Append-only cycle log

New table `foundation_violation_events`:

| Column | Type | Purpose |
| --- | --- | --- |
| `id` | uuid pk | |
| `violation_id` | uuid -> foundation_violations.id | |
| `project_id` | uuid -> projects.id | for direct project-scoped reads |
| `cycle` | integer not null | monotonic per violation, starting at 1 |
| `event` | text not null | `detected`, `resolution_attempted`, `resolved`, `reopened`, `superseded` |
| `commit_sha` | text | the commit involved |
| `method` | text | detection or resolution method |
| `evidence` | jsonb | event-specific proof |
| `note` | text | human note |
| `created_at` | timestamp not null default now | |

This is what makes `open -> resolved -> open again` non-destructive: the previous
cycle's detection evidence, resolution proof and reopen reason all remain readable.

## 8.3 Indexes

- Keep `foundation_violations_one_open_idx` unchanged. One open violation per rule
  is the correct invariant.
- Add `foundation_violations_project_status_idx` on `(project_id, status)` to serve
  the resolved and historical lists that do not exist today.
- Add `foundation_violation_events_violation_idx` on `(violation_id, created_at)`.
- Adopt or drop `foundation_violations_project_created_idx`.

## 8.4 Status domain

Extend the domain to `open`, `resolved`, `superseded`. Retire `satisfied` as a
terminal state; it is the current name for a resolution that carried no proof, and
keeping it would preserve the exact defect being fixed. Existing `satisfied` rows
migrate to `resolved` with `resolution_method = 'legacy_window_expiry'` so the
unverified closures remain honestly labelled rather than being presented as
verified resolutions.

> **Status — this section's conclusion was not adopted.** `satisfied` is **retained**
> and now means something different and narrower: a *detection* observation about a
> window of commits, with no proof attached. It is not a terminal state and it is not
> what a resolution writes. A resolution writes `resolved` with
> `resolution_evidence`. Keeping both is what keeps an unproven window-based closure
> distinguishable from a verified one, which is the whole point of the change. The
> `legacy_window_expiry` relabel was therefore not applied. The reasoning and the
> alternatives are in §0.5. `superseded` was unwritten until step 13, which writes it
> from `deleteFoundationRuleAction` in the same transaction as the supersede — see
> §0.13.3.

---

# 9. GitHub connector changes

## 9.1 Group A

Extend `CommitFileInfo` (`lib/connectors/github/index.ts:153-160`) with
`previousFilename` and `type`, mapped from GitHub's `previous_filename` and `type`.
Validate the commit-detail response with Zod as `normalize` already does at
`:149`, instead of the bare cast at `:171-172`.

## 9.2 Group B

Add three capabilities that do not exist today:

| Capability | Endpoint | Notes |
| --- | --- | --- |
| resolve a ref to a commit | `GET /repos/{o}/{r}/commits/{ref}` | the current head, whatever the branch |
| list the tree recursively | `GET /repos/{o}/{r}/git/trees/{sha}?recursive=1` | one call per verification pass |
| read a candidate file | `GET /repos/{o}/{r}/contents/{path}?ref={sha}` | only enumerated candidates, never bulk |

Supporting work:

- Conditional requests via `If-None-Match` on the tree sha, so an unchanged
  repository costs one 304 instead of a full tree walk.
- Rate-limit budgeting. Today there is none at all: no `Retry-After`, no
  `x-ratelimit` reading, no backoff, anywhere in the project. A resolution pass
  that walks a tree plus N content reads must not be able to exhaust the budget.
- Bounded and truncated tree handling. A very large repository returns
  `truncated: true`, which must be treated as **unknown**, never as clean.
- A shared, in-process short-lived cache keyed by `(repo, ref, treeSha)` so that
  N rules on one project pay for one tree walk, not N.
- A per-pass cap on content reads, after which the pass reports `inconclusive`
  rather than resolving.

## 9.3 Security constraints

- Never send file content to any third party, including NVIDIA. Content retrieval
  exists only to evaluate a rule locally.
- Never persist raw file content. Only the derived verdict and the examined path
  set may be stored.
- Redact any credential value that is encountered; store the key name and path
  only, never the value.
- Bound every content read and cap every prompt; the existing caps in
  `lib/ai/foundation.ts:80-107` are the model to follow.

> **Status.** All four hold. The resolution pass calls three GitHub endpoints and no
> model at all; content is read for enumerated candidates, used in memory, and never
> persisted, logged or sent anywhere. `resolution_evidence` stores a path, a count, a
> verdict and a reason - never content, never a base64 blob. The secret predicate
> matches credential *names* and never lets a value leave the process. A test asserts
> that `JSON.stringify` of a resolution record over `API_KEY=supersecretvalue` contains
> neither the value nor the summary. See §0.10.

---

# 10. Foundation engine changes

## 10.1 Group A — make detection honest

1. Carry `status`, `previousFilename` and `type` into `ScannableCommit`.
2. Add-intent evaluators must skip `removed` files. A deletion is not an addition.
3. `renamed` files must be evaluated under both their new path and, where relevant,
   their `previous_filename`, so a rename cannot launder a violation.
4. Replace the hardcoded `DETAIL_FETCH_LIMIT` with one shared, named constant used
   by both capture paths.
5. **Resolve the 5-versus-25 gap.** Two acceptable shapes, in preference order:
   - *Preferred:* narrow the evaluated window to the commits that actually carry
     evidence, and make an absent file list mean `insufficient` rather than
     `satisfied`. This removes the false closure at its source and costs nothing.
   - *Acceptable:* fetch details for every evaluated commit, accepting the higher
     API cost, and measure it first.
   What is **not** acceptable is leaving the mismatch in place, because the
   satisfied transition currently depends on it.
6. Introduce a distinct verdict for "evidence was not available" so it can never be
   persisted as `satisfied`.
7. Fix the `Math.min(..., 0)` summary defect at
   `lib/engine/foundation-evaluators.ts:624`.
8. Stop writing all 25 commits into evidence on the satisfied path (`:648`).
9. Give `onConflictDoNothing()` (`lib/engine/foundation.ts:222`) an explicit
   conflict target so a real conflict is reported instead of looking clean.

## 10.2 Group B — resolution

Add `evaluateCurrentState(rule, tree, contentReader)` returning
`satisfied | violated | inconclusive`, plus a resolver that, for each open
violation: collects a candidate from the newest commits, verifies the predicate
against the current tree, and either closes the cycle with proof or records why it
stayed open.

The resolver must refuse to resolve when the tree walk was truncated, when any
candidate could not be read, or when the rule family is `message_rule` or an AI
rule. Those become human decisions with a recorded reason.

### Status: implemented

`lib/engine/foundation-current-state.ts` provides the bounded current-state reader
and the per-family predicate registry. `lib/engine/foundation-resolution.ts` is the
pass, and it is called from exactly one place: `scanFoundationSafely`
(`lib/engine/foundation.ts`), after detection and persistence, so both halves see
one repository state in one moment (§5.2.2).

**Modes.** `FOUNDATION_RESOLUTION_MODE` is `off | shadow | path | full`. Unset or
unrecognised values are `off` rather than a default, because a misconfigured
deployment must not start writing. `shadow` decides and never writes. `path` and
`full` write the same closed allowlist: `extension_denylist`, `binary_denylist`,
`technology_denylist`, `technology_allowlist`, `secret_denylist`. `full` is **not**
wider than `path`; `message_rule` and `ai_semantic` stay human decisions in both.
`secret_denylist` is in the allowlist because its current-state check reads file
content for enumerated candidates, which is the content verification section 5.4
requires, not because it is path-based.

**The write.** One transaction per violation: a guarded
`update ... where id = ? and status = 'open'` with `.returning({ id })`, and the
`resolved` event inserted only if that update returned a row. The guard is what
makes the write safe against a concurrent scan, an operator, or a rule pause having
already closed the cycle; the `returning` is what lets the caller notice that it
lost that race, and a lost race is reported as a refusal rather than counted as a
resolution. The update names only `status`, `verdict`, `updated_at` and the
`resolution_*` columns. `tests/unit/foundation-resolution-writes.test.ts` asserts the
statement's column list, because a test that checked only values would pass on an
update that also rewrote the detection record.

**The proof.** `resolution_evidence` stores the verified commit and tree, the merge
base, ancestry relation, every predicate intent with its result, the examined-path
count, a bounded path sample, the content-read count, and the human-readable reason.
It never stores file content. The tree SHA is the authoritative record of *which*
state was examined, so it is a stronger statement than a path list: any later
re-derivation from that tree is a check, not a guess.

**`full` and the human path.** The shadow review action
(`runFoundationResolutionShadowAction`) stays shadow-only even when the deployment
is configured for `path` or `full`, and says so. It has no credentials and cannot
verify repository state, so a write from there could not carry a proof. Step 13 added
the writers that do not need one — a human resolution, a rule deletion's `superseded`
event, and `reopened` on a new cycle — each in the same transaction as its state
change; see §0.13.3. A rule pause is still unwritten and remains outstanding
(§0.12 item 10).

---

# 11. Persistence / lifecycle changes

## 11.1 Desired lifecycle

```
                detected
                  |
                  v
   (no row) --> open ------------------+
                  |                     |
      resolution_attempted          superseded (rule deleted)
                  |                     |
          predicate true /            v
          inconclusive            closed, history retained
                  |
          predicate false
                  |
                  v
               resolved ----------------+
                  |                     |
                  |  new breach found   |
                  +--------------------> open   (new cycle, previous cycle intact)
```

## 11.2 Invariants

- At most one `open` row per `foundationId`, enforced by the existing partial unique
  index. Never relaxed.
- A row's detection evidence is immutable once written. Updates may only add
  `latest_*` fields.
- Resolution writes only `resolved_at`, `resolved_by`, `resolution_*`. It never
  clears `first_commit_sha`, `detected_at` or the detection evidence.
- Every transition appends a `foundation_violation_events` row in the same
  transaction as the violation update.
- `insufficient` and `inconclusive` never transition a row.
- Reopening always increments `cycle` and never mutates a prior cycle.

**Status (Step 12).** The `open -> resolved` edge is implemented and enforces these
invariants; `resolution_attempted`, `reopened` and `superseded` are not yet written,
so an inconclusive attempt is currently visible only in the pass result and the
server log, not in the event log. That is a known gap, not a designed silence:
`resolution_attempted` is the event that would make a refusal reviewable later, and
it is left to the stage that adds refusals, human resolutions and pauses together.
An inconclusive row does stay open, which is the invariant that matters most.
- Pausing a rule parks its open violation without resolving it.
- Deleting a rule supersedes open rows, and sets `foundationId` to null on **all**
  its rows to close the dangling-reference hole.

## 11.3 Migration order

Because data cannot be back-filled truthfully, the migration must be additive and
non-destructive:

1. Add nullable columns and the event table.
2. Backfill `detected_at` from `created_at`.
3. Backfill `first_commit_sha` from `commit_sha`.
4. Relabel legacy `satisfied` rows as `resolved` with
   `resolution_method = 'legacy_window_expiry'`, and write a `resolved` event row
   for each so the label is explainable.
5. Do **not** attempt to reconstruct resolution proof that was never recorded.
   Absence of proof is recorded as absence, not invented.

---

# 12. UI changes

> **Status: the Foundation Violations page, the Drift card's read-only preview, the
> lifecycle trail, the resolution dialog and the History rows are built and verified
> (step 14).** The remaining rows below are still unbuilt and are recorded here so the
> gap stays visible: the As-Built cap disclosure, the Blueprint parked-violation
> display, the Inspect Foundation node, the Project status decision and the
> "Foundation clean" confirmation. `FOUNDATION_RESOLUTION_MODE` remains `shadow`, so
> the automatic path still resolves nothing in a live environment; the UI states
> that honestly rather than showing compliance it cannot prove.

## 12.1 What step 14 built

| Surface | Built in step 14 |
| --- | --- |
| Foundation Violations page | Open / Closed / All views. One card per breach cycle with detection and resolution in separate blocks, so a resolution never edits the record of what the scan found. Closed cycles include `resolved`, `superseded` and the proofless legacy `satisfied`, labelled Closed rather than Resolved for accuracy. Cycle numbers appear only from the second breach. Truncation at 100 closed cycles is disclosed. |
| Lifecycle trail | On-demand disclosure per cycle, reading `foundation_violation_events` oldest first. Nothing is queried until a reader opens it. The five event kinds stay distinct, so a refused attempt never reads as a resolution and a reopen never reads as a first detection. An unrecognised stored event renders as unrecognised. |
| Resolution dialog | Resolve and Dismiss, for `message_rule` and AI rules only. Requires a reason at the engine's own minimum length. States that no repository state was machine-verified, and an unrecognised close says so rather than guessing. |
| Drift Foundation alerts card | Unchanged as a read-only capped preview: no resolution control, no lifecycle control, 8-item cap and "See all" behaviour untouched. The only change is that the first breaching commit is now named separately from the newest commit still breaching, which previously read as the commit that introduced the breach. |
| History rows | The `status = 'open'` filter is replaced by an allow-list of the four statuses, so a closed cycle is no longer invisible. Titles and descriptions are decided by `resolutionMethod`, never by `verdict`. A superseded rule is not called a violation, and a proofless earlier close says no proof was recorded. |

## 12.2 Still unbuilt

| Surface | Required change |
| --- | --- |
| Foundation Violations page | Show open **and** resolved cycles with distinct sections. Replace the false compliance empty state with four honest states: no rules configured, never scanned, last scan failed, genuinely clean. Disclose count caps. |
| Drift Foundation alerts card | Show the resolution state of each violation and a resolved-since-last-visit count. Add a positive "Foundation clean" confirmation, which does not exist today, so a clean project is distinguishable from a misconfigured one. |
| As-Built banner | Disclose the 50 cap. Correct the inaccurate "attached to the latest capture" wording in `lib/actions/inspect.ts:61`. |
| Blueprint rules badge | Disclose the 100 cap. Show parked violations for paused rules. |
| Inspect | Add a Foundation node to the causal trace. Today `lib/engine/trace.ts:20-29` does not import `foundationViolations`, so a trace launched from a Foundation alert contains no indication that the commit breached a rule. |
| History | Emit `detected`, `resolution_attempted`, `resolved` and `reopened` events. Remove the dead `status === "satisfied"` branch at `lib/actions/history.ts:229`. Add a click-through affordance, which Foundation events currently lack entirely. |
| Project status | Decide whether open breaches belong in the projects list. Today `lib/actions/projects.ts:127-162` ignores them, so a project with 40 open breaches looks unflagged. |
| Resolution UI | Only for `message_rule` and AI rules. Require a reason. No bulk waive, no silent dismiss. |

---

# 13. Security requirements

The resolution engine is the highest-risk change in Veben, because it decides when
to stop warning. Each item below is a required test case, not a nicety.

| # | Attack / failure | Required behaviour |
| --- | --- | --- |
| 1 | Offending file deleted while another copy remains | Stay open. Current-state verification must consider the whole tree, not the deleted path. |
| 2 | Secret moved to a new file | Stay open. Candidate enumeration is tree-wide, not limited to previously matched paths. |
| 3 | Violation recreated in a different project or branch | Open a new cycle for the affected project only. Never resolve the original. |
| 4 | One commit adds and removes the same path | Trust the resulting tree state, not the diff narrative. |
| 5 | Offending content hidden beyond the 1024-char patch cap | Current-state reads are not subject to the diff cap. A cap must never read as clean. |
| 6 | Stale evidence from an old commit | Cycle-based history with explicit `resolved_at`; no silent reuse of old evidence. |
| 7 | Offending file renamed | Follow `previous_filename`; verify the new path and the old one. |
| 8 | Malicious resolution commit that only suppresses a rule | A commit is a hint. Resolution requires current-state verification, and `message_rule` and AI rules never auto-resolve. |
| 9 | AI-produced violation | Never auto-resolve. Requires a human with a recorded reason. |
| 10 | Verification call fails, is rate-limited, or the tree is truncated | Report `inconclusive`, keep the row open, record the reason. Never resolve on failure. |
| 11 | Secret value encountered during verification | Never store the value. Store the path and the key name only. |
| 12 | User without project access | Must not receive a "clean" answer. `lib/actions/foundation.ts:51` currently returns `[]` on an access failure, which the page renders as full compliance. |
| 13 | Paused rule with an open violation | Parked, not resolved, and still counted. |
| 14 | Verification disabled or unconfigured | Stay open. Absence of a verifier is not evidence of compliance. |

> **Status (steps 10-12).** All fourteen hold, and each is asserted rather than
> reasoned about. Cases 1, 2, 5, 10 and 14 through the decision layer; case 3 through
> the cycle and one-open-index assertions; case 7 through the rename tests; case 8 by
> the candidate hint being recorded and never read; cases 9 and the `message_rule`
> half of 8 by `requires_human`, asserted beside a decidable control on the same tree;
> case 11 by a `JSON.stringify` assertion over a real-looking secret; case 12 by the
> action returning `unauthorized` **before** any query. Case 13 is `parked` in the
> decision layer; the park write on rule pause is step 6's remaining item and is
> **still outstanding** — step 13 did not write it, because `parked` is a
> decision-layer outcome and no `foundation_violations.status` carries it
> (§0.12 item 10).

---

# 14. Testing strategy

## 14.1 Group A

- File status handling: `added`, `modified`, `removed`, `renamed` for every
  add-intent evaluator.
- `previous_filename` follow-through.
- The empty-file-list case must produce `insufficient`, never `satisfied`.
- Regression test for the silent closure: a violating commit pushed out of the
  window must not clear the row.
- The summary-truncation defect at
  `lib/engine/foundation-evaluators.ts:624`.
- Evidence immutability: closing a cycle must not alter the detection evidence.
- Scan-failure propagation from both capture paths.

## 14.2 Group B

- Current-state predicates, one suite per rule family, including the ineligible
  families.
- Resolution requires proof: assert that a resolution with no evidence is rejected.
- Cycle lifecycle: `open -> resolved -> open -> resolved` with every event row and
  every prior cycle intact.

**Status (Step 12).** `tests/unit/foundation-resolution.test.ts` covers the mode
gate, every allowlisted family's predicate, both ineligible families staying human,
the proof's contents and bounds, refusal reasons, and the mocked guarded write.
`tests/unit/foundation-resolution-writes.test.ts` covers the statement itself: the
guard's bound values, the exact column list, the event's bound values, and the
partial index that keeps a resolved cycle outside the one-open invariant.
`tests/unit/foundation-scan-resolution-integration.test.ts` covers the seam into the
scan: one call per capture, credentials and snapshot handed through, writes
reported, and a failing or skipped pass contained so a detected breach is still
reported. Not yet covered by an automated test: the `open -> resolved -> open` cycle
against a real database, and the human resolution, pause and delete paths.
- Aggregation: repeated evidence for one active rule stays on one row, and the
  open-row count never exceeds one per rule.
- Every one of the 14 security cases in section 13.
- Authorization: a user without access can neither resolve nor observe a clean state.
- Rate limiting and truncation always resolve to `inconclusive`.

## 14.3 Regression protection

The credential template and `.env` guards added for Test 9
(`tests/unit/foundation-deterministic.test.ts`) must continue to pass unchanged.
No further credential-detector vocabulary may be added by this work.

---

# 15. Verification scenarios

The Test 12 scenario is scenario D and must be the acceptance test for the whole
project.

| # | Scenario | Setup | Expected |
| --- | --- | --- | --- |
| A | Deletion resolves | TypeScript-only rule; add a `.py`; commit | Open, matched file recorded, first commit recorded |
| B | Secret removed | Credential denylist; commit a secret; then remove the line | Stays **open** until a later scan, because only added lines are examined today. After Group A this must still not resolve on the diff alone; only current-state verification may resolve it |
| C | Extension changed | Binary denylist; add `tool.exe`; later rename to `tool.txt` | Open, then resolved with recorded proof, because no denied file remains in the tree |
| D | **Test 12** | TypeScript-only rule; add 6 offending files; then delete 3 of them | Must **not** resolve. The 3 remaining files are still in the tree, and the deleting commit is not proof |
| E | Everything removed | As D, then delete all 6 | Resolves, with `resolved_at`, method and examined path set recorded |
| F | Recreated elsewhere | As E, then add a `.py` in a different directory | New cycle, `cycle` incremented, prior cycle still readable |
| G | Moved, not removed | As A, then move the `.py` to `tools/` | Stays **open** |
| H | Window expiry | Violating commit plus five newer unrelated commits | Stays **open**. This is the current silent-closure defect and must be fixed before resolution can be trusted |
| I | Renamed to dodge | `.exe` renamed to `.exe.txt`, content unchanged | Resolves, because the predicate is evaluated on the current path set |
| J | Truncated tree | Very large repository | `inconclusive`, never resolved |
| K | Verifier failure | Simulated 403 or rate limit | `inconclusive`, row stays open, reason recorded |
| L | Message rule | Conventional-commit rule; fixed by rewriting history | Human resolution with a required reason; never automatic |
| M | AI rule | AI violation | Human resolution with a required reason; never automatic |
| N | Access denied | User without project access | No compliance claim of any kind |
| O | Paused rule | Pause a rule with an open violation | Parked, still visible, not resolved |

**Status (Step 12).** A, C, D, E, F, G, I, J, K, L and M are covered at the decision
layer. Scenario D is the acceptance case and the six-files-delete-three setup is a
`would_stay_open` assertion: a delete is not proof, and three of the six remain. The
one-open partial index that scenario F depends on is asserted in both the migration
DDL and the declared schema. Scenarios B, H, N and O are group A and step 14 work and
are unchanged; N and O depend on a UI that step 13 deliberately did not build. The
step 13 gate, scenarios L and M, passes: both assert that a `message_rule` and an AI
rule are refused by the machine and left open, and that the refusal is announced with
a `resolution_attempted` event rather than left silent. No scenario has been run
against a live repository under step 12 or step 13, because that would require
commits and production writes.

---

# 16. Migration strategy

1. **Group A ships first, alone.** No migration. It is a correctness fix and it
   removes the false-closure mechanism the resolution engine would otherwise
   inherit.
2. **Group B step 1, additive schema.** New nullable columns and the event table.
   No behaviour change. Old rows keep working exactly as before.
3. **Group B step 2, backfill.** `detected_at` from `created_at`,
   `first_commit_sha` from `commit_sha`, and legacy `satisfied` rows relabelled
   `resolved` with `resolution_method = 'legacy_window_expiry'`.
4. **Group B step 3, shadow mode.** Run the resolution pass and log what it would
   have decided, without writing. Compare against manual review on real projects.
5. **Group B step 4, enforcement.** Enable automatic resolution, but only for the
   path-based families, and only with the verification pass succeeding.
6. **Group B step 5, human resolution.** Enable manual resolution for `message_rule`
   and AI rules.
7. Retire `satisfied` only after step 4 confirms nothing still writes it.

Every step is independently revertible by disabling the resolution pass, which is
the intended rollback lever.

**Status (Step 12).** Steps 1, 2 and 3 are done and applied. Step 4 is implemented
and gated behind configuration rather than applied: every environment runs
`FOUNDATION_RESOLUTION_MODE=shadow`, so the write path exists, is tested, and is
enabled nowhere. Enabling it is a separate configuration change on a deployment and
was not part of step 13. Step 5 has no writer, because the event log is only written by
a transition; step 13 added the writers for the transitions that need no proof
(`detected`, `reopened`, `superseded`, `resolution_attempted`, and a human
`resolved`) — see §0.13. Step 7 has not happened and is no longer wanted: `satisfied`
is retained as a detection state distinct from proof-bearing `resolved` (§0.5).

---

# 17. Rollback strategy

| Level | Action | Effect |
| --- | --- | --- |
| Group A | Revert the Group A commits | No data impact, no migration |
| Group B behaviour | Disable the resolution pass by configuration | Violations stop resolving and stay open, which is the safe direction. Detection and alerting are unaffected. |
| Group B schema | Columns and the event table are additive and nullable, so they can be left in place unused | No destructive down-migration required |
| Group B status | Keep writing `resolved` in addition to `satisfied` during the transition | Readers can be reverted without a data migration |
| Step 12 write path | Set `FOUNDATION_RESOLUTION_MODE=shadow` (or `off`) | Stops all automatic writes without a deploy. Verified as the local configuration, and as the safe default for an unrecognised value. |

Rollback never needs to delete rows. The design keeps history append-only, so
rolling back loses no evidence.

---

# 18. Phase boundaries

> **Status.** This section was written when Group A was the only authorized phase.
> Group A is complete, and Group B steps 8-13 are complete on this branch. Step 12 is
> implemented and enabled **only** in local development (`.env.local` = `path`);
> every deployed environment and `.env.example` still run `off`/`shadow`. Step 14 is
> built for the Foundation lifecycle surface only (§12.2 lists what is still unbuilt).
> The phase lists below are preserved as the phase record; §0 is the current position.

## Completed phase — evidence integrity (Group A)

In scope:

- Preserve `status`, `previous_filename` and `type` from `CommitFileInfo`.
- Delete `removed` files from add-intent evaluation; follow renames.
- Fix the 5-versus-25 evidence gap so an absent file list is never `satisfied`.
- Make detection evidence immutable; stop blanking `commitSha` on close.
- Fix the summary-truncation defect and the all-commits evidence fallback.
- Surface scan failures to the caller.
- Close or park open violations when a rule is paused.
- Fix the dangling `foundationId` on rule deletion.
- Replace the false compliance empty state.
- Adopt or drop the unmanaged index.

Out of scope for this phase: any resolution behaviour, any lifecycle change, any
new status value, any current-state repository read.

## Current milestone — resolution architecture (Group B, steps 8-13 done, step 14 partial)

Current-state verification, resolution lifecycle, cycle history, reopening,
resolution columns and event table, the resolution pass, the human resolution
action, and all UI.

Done: the additive schema (steps 8-9), the connector capabilities and bounded reads
(step 9), the per-family predicates (step 10), the shadow pass (step 11), automatic
resolution for the deterministic families (step 12), the human resolution action with
its four event writers (step 13), and the Foundation lifecycle UI: the violations page,
the lifecycle trail, the resolution dialog, the read-only Drift preview and the History
rows (step 14). See §0.11 and §12.1.

**Remaining, not built:** the As-Built cap disclosure, the Blueprint
parked-violation display, the Inspect Foundation node, the Project status decision and
the "Foundation clean" confirmation — all listed in §12.2. Group B did not begin until
Group A shipped and the H scenario regression test passed; both happened.

---

# 19. Explicit non-goals

- No change to Deviation, the Deviation score, the deviation bands, or embeddings.
- No change to Blueprint, revisions, or the WYSIWYG editor.
- No change to As-Built capture beyond surfacing Foundation state.
- No change to Inspect's existing Deviation trace semantics beyond adding a
  Foundation node.
- No new credential-detector vocabulary. The Test 9 decision stands: only
  `database_url` was added, and no speculative connection-variable names.
- No NVIDIA behaviour change beyond reusing the existing deterministic-first
  discipline.
- No Resend change beyond optionally notifying on resolution.
- No new project status or billing behaviour.
- No bulk waive, bulk dismiss, or silent acknowledgement.
- No auto-resolution for `message_rule` or AI rules under any circumstance.
- No resolution on a failed, truncated, rate-limited or absent verification.
- No destructive migration that deletes violation history.
- No raw repository content sent to NVIDIA, under any mode. The current-state pass
  calls three GitHub endpoints and nothing else, and the model is not consulted for
  resolution at all (§0.10).
- ~~No implementation in this document.~~ **Superseded.** Steps 1-12 are now
  implemented on `feature/foundation-resolution`. The line is kept because it records
  what the document originally was: a design, not a branch.

---

# 20. Implementation order

Each step is independently verifiable. Do not begin a step until the previous one
is verified. The **State** column records where each step stands as of step 12's
acceptance; §0.11 is the authoritative version. Gates are unchanged from the
original table.

| Step | Work | Gate | State |
| --- | --- | --- | --- |
| 1 | Extend `CommitFileInfo` with `previousFilename` and `type`; validate the commit-detail response | Connector tests pass | complete |
| 2 | Carry status and rename into `ScannableCommit` via one shared evidence module; remove the duplicated block in `lib/actions/sync.ts` | Both capture paths produce identical evidence | complete |
| 3 | Skip `removed` files and follow renames in the add-intent evaluators | Deleting a file no longer produces a violation | complete |
| 4 | Make an absent file list `insufficient`, and resolve the 5-versus-25 window | **Scenario H passes: window expiry no longer clears a violation** | complete |
| 5 | Make detection evidence immutable; stop blanking `commitSha`; stop the all-commits fallback; fix the summary defect | Evidence regression tests pass | complete |
| 6 | Surface scan failures; pause-park violations; fix the dangling FK; fix the empty state | Scan-failure and authorization tests pass | complete, except the pause park write, which remains outstanding (§0.12 item 10). The dismiss action landed in step 13 but has no UI |
| 7 | Group A verification: full suite, type-check, lint | All green, then merge to `main` | complete: 70 files / 693 tests, lint 0 errors, build clean |
| 8 | Additive schema migration plus backfill, including the `legacy_window_expiry` labelling | Migration applies cleanly and reversibly | complete (`0009`, `0010`). The `legacy_window_expiry` relabel was **not** applied and is no longer wanted; see §0.5 |
| 9 | Connector tree, ref and bounded content reads, with conditional requests, caching and rate-limit budgeting | Rate-limit and truncation tests pass | complete |
| 10 | Current-state predicates per rule family | Per-family suites pass; ineligible families are provably ineligible | complete, with two known secret-detection gaps (docs/14 entry 77) |
| 11 | Resolution pass in shadow mode | Decisions logged and manually reviewed on real projects | complete; gate met by the authorized real-project run in docs/14 entry 83 |
| 12 | Enable automatic resolution for path-based families | Scenarios A, C, D, E, F, G, I pass | **complete and accepted. Implemented, verified, not enabled** |
| 13 | Human resolution action for `message_rule` and AI rules; `reopened`, `superseded`, `resolution_attempted` events; dismiss a stale violation | Scenarios L and M pass | **complete. Implemented and verified, not enabled; UI wiring is step 14** |
| 14 | UI: violations page, Drift card, As-Built, Blueprint badge, Inspect node, History events | All 15 scenarios pass, including N and O | **partially complete.** The Foundation Violations page, the lifecycle trail, the resolution dialog, the read-only Drift preview and the History rows are built and verified. The As-Built cap disclosure, the Blueprint parked-violation display, the Inspect Foundation node and the Project status decision remain unbuilt — see §12.2 |

**Steps 1 through 13 are complete on `feature/foundation-resolution`, and step 14 is
built for the Foundation lifecycle surface only. Step 12 is implemented but disabled:
every environment runs `FOUNDATION_RESOLUTION_MODE=shadow`. Because of that, the
automatic resolution path resolves nothing live, so step 14's UI shows the state it
can actually prove and says so where it cannot. This document does not authorize the
remaining step 14 surfaces, and nothing has been merged or deployed.**

Step 12 verification: `tsc --noEmit` clean; 743 tests / 72 files; `eslint .` 0 errors
with 23 warnings all confirmed pre-existing; `npm run build` compiled successfully.
Two gaps were accepted rather than worked around, and are recorded in §0.12: no
`resolution_attempted` event, and no live-database `open -> resolved -> open` test.

Step 13 verification: `tsc --noEmit` clean; 795 tests / 74 files; `eslint .` 0 errors
with the same 23 warnings; `npm run build` compiled successfully. Of the two §0.12 gaps,
the `resolution_attempted` event is now closed — see §0.13. The live-database gap is
still open and is unchanged, because no database is reachable from the development
environment.

Step 14 verification: `tsc --noEmit` clean; 880 tests / 79 files, all passing; `eslint .`
0 errors with the same 23 pre-existing warnings; `npm run build` compiled successfully.
The live-database gap in §0.12 is still open, for the same reason. Scenarios N and O
are covered at the unit level, against projected action results and rendered output
rather than persisted rows, so they are not yet exercised against a real database.

---

# Appendix A — Test 12 findings, consolidated

The Test 12 investigation reconstructed a specific failure from persisted data.
The scenario was not named in the repository; it was identified from the violation
row and its evidence.

- Rule: *"The project must be written in TypeScript only."* — a
  `technology_allowlist` intent.
- Six offending files were matched, spanning `.exe`, `.py` and `.js`.
- A later commit, `62a85b8a` *"deleted 3 files evaluated by violation on
  typescript only"*, removed three of them.
- The violation remained `open` and was re-stamped with the deletion commit.

Root cause, now confirmed in source: `evaluateIntentForCommit` at
`lib/engine/foundation-evaluators.ts:473-502` iterates `commit.changedFiles` and
classifies each path, with no access to file status. The deletion commit still lists
the three deleted paths, so they are still scored as "added files outside the
allowed technology". The violation is self-perpetuating because the offending
commit stays inside the evaluation window and is never removed from it.

The correct behaviour requires a current-state question — *does a disallowed file
exist in the repository right now?* — which the engine cannot currently ask, because
`lib/connectors/github/index.ts` implements no tree or content endpoint and the
1024-character patch cap and five-commit window mean the diff is not a reliable
substitute.

Three distinct defects were entangled in this one scenario, and all three are real:

1. **Deletion is scored as addition**, because status is discarded at
   `lib/engine/capture.ts:123-125`.
2. **History is re-evaluated forever**, because the window is a moving snapshot of
   the newest commits rather than a scan that converges.
3. **Resolution never happens for the right reason.** The row only ever clears when
   the offending commit falls out of the five-commit detail window, at which point
   it clears by accident, with no proof, and with the breach evidence already
   destroyed by `lib/engine/foundation.ts:231`.

# Appendix B — Codebase conventions this design must respect

- Foundation is fully independent of Deviation
  (`lib/engine/deviation-v2.ts:16-26`, `lib/engine/foundation.ts:28-39`). This
  separation must be preserved.
- Foundation scanning must never block capture, sync, or webhook flows
  (`lib/engine/foundation.ts:126-132`). The resolution pass inherits this
  constraint.
- `inspections` already implements the resolution pattern this work should follow:
  `resolved`, `resolvedReason`, `resolvedAt` at `lib/db/schema.ts:194-196`, written
  at `lib/actions/inspect.ts:326-329`, with UI at
  `components/inspect/inspect-page.tsx:192-201`. Foundation should mirror it rather
  than invent a third pattern.
- Deterministic-first, AI only on `insufficient`
  (`lib/engine/foundation.ts:92-95`) is the established evaluation discipline.
- A `use server` file may only export async functions, which is why
  `DRIFT_VIOLATION_PREVIEW` at `lib/actions/sync.ts:48` is module-private. Any new
  shared constant must follow the same rule.
- Errors are surfaced honestly and never repackaged as a clean result
  (`lib/engine/foundation.ts:130-131`, docs/14 #67). The resolution pass must obey
  this without exception.
