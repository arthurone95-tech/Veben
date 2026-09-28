# Foundation Resolution Architecture and Implementation Tasks

Branch: `feature/foundation-resolution`
Base: cleaned `main` at `e831f10`
Status: **design and task definition only. No implementation exists on this branch.**

This document defines the work required to make Veben Foundation violations resolve
correctly. It is written against the actual current source, verified by direct reads
on 2026-09-28. Every claim carries a `file.ts:line` reference.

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

Commit history is the right tool for **detection** and for **evidence**. It is the
wrong tool for **resolution**, because history is immutable and the repository is
not.

## 5.2 Two-stage model

```
DETECTION (existing, improved)
  commits -> evidence -> open violation, one row per rule

RESOLUTION (new)
  open violation -> candidate resolution from a new commit
                 -> verify the rule predicate against the CURRENT tree
                 -> if the predicate is false: close the cycle with proof
                 -> if the predicate is still true: stay open, record the attempt
                 -> if it cannot be decided: stay open, record why
```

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

Investigation and design only. No UI is implemented by this document.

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

---

# 17. Rollback strategy

| Level | Action | Effect |
| --- | --- | --- |
| Group A | Revert the Group A commits | No data impact, no migration |
| Group B behaviour | Disable the resolution pass by configuration | Violations stop resolving and stay open, which is the safe direction. Detection and alerting are unaffected. |
| Group B schema | Columns and the event table are additive and nullable, so they can be left in place unused | No destructive down-migration required |
| Group B status | Keep writing `resolved` in addition to `satisfied` during the transition | Readers can be reverted without a data migration |

Rollback never needs to delete rows. The design keeps history append-only, so
rolling back loses no evidence.

---

# 18. Phase boundaries

## Current phase — evidence integrity (Group A)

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

## Next milestone — resolution architecture (Group B)

Current-state verification, resolution lifecycle, cycle history, reopening,
resolution columns and event table, the resolution pass, the human resolution
action, and all UI.

Group B must not begin until Group A has shipped and the H scenario regression test
passes.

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
- No implementation in this document.

---

# 20. Implementation order

Each step is independently verifiable. Do not begin a step until the previous one
is verified.

| Step | Work | Gate |
| --- | --- | --- |
| 1 | Extend `CommitFileInfo` with `previousFilename` and `type`; validate the commit-detail response | Connector tests pass |
| 2 | Carry status and rename into `ScannableCommit` via one shared evidence module; remove the duplicated block in `lib/actions/sync.ts` | Both capture paths produce identical evidence |
| 3 | Skip `removed` files and follow renames in the add-intent evaluators | Deleting a file no longer produces a violation |
| 4 | Make an absent file list `insufficient`, and resolve the 5-versus-25 window | **Scenario H passes: window expiry no longer clears a violation** |
| 5 | Make detection evidence immutable; stop blanking `commitSha`; stop the all-commits fallback; fix the summary defect | Evidence regression tests pass |
| 6 | Surface scan failures; pause-park violations; fix the dangling FK; fix the empty state | Scan-failure and authorization tests pass |
| 7 | Group A verification: full suite, type-check, lint | All green, then merge to `main` |
| 8 | Additive schema migration plus backfill, including the `legacy_window_expiry` labelling | Migration applies cleanly and reversibly |
| 9 | Connector tree, ref and bounded content reads, with conditional requests, caching and rate-limit budgeting | Rate-limit and truncation tests pass |
| 10 | Current-state predicates per rule family | Per-family suites pass; ineligible families are provably ineligible |
| 11 | Resolution pass in shadow mode | Decisions logged and manually reviewed on real projects |
| 12 | Enable automatic resolution for path-based families | Scenarios A, C, D, E, F, G, I pass |
| 13 | Human resolution action for `message_rule` and AI rules | Scenarios L and M pass |
| 14 | UI: violations page, Drift card, As-Built, Blueprint badge, Inspect node, History events | All 15 scenarios pass, including N and O |

**Steps 1 through 7 are the current phase. Steps 8 through 14 are the next
milestone and are not authorized by this document.**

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
