# Foundation Architecture and Implementation Tasks

**Status:** Architecture and implementation plan
**Scope:** Veben Phase 3 Foundation
**Purpose:** Authoritative technical direction for completing and validating the Foundation system

---

# 1. Foundation Purpose

## 1.1 What Foundation is

Foundation is Veben's **non-negotiable constraint layer**.

Foundation defines rules, boundaries, restrictions, invariants, requirements, and constraints that the implemented system must not violate.

Foundation answers:

> **"What must this implementation never violate?"**

Examples:

* API keys must never be committed to the repository.
* Authentication credentials must never be exposed to clients.
* Payment processing must remain server-side.
* Only authorized users may access private user information.
* Learners must not see another learner's private information.
* Instructors must not access information outside their permitted scope.
* Certain technologies may be mandatory.
* Certain technologies or architectural patterns may be prohibited.
* Certain business/domain rules must always be respected.
* Certain security or privacy boundaries must always remain intact.

Foundation is not intended to describe everything the product should contain.

It exists to protect the **non-negotiable boundaries of the system**.

---

# 2. Foundation vs Blueprint vs Deviation vs Inspect

These concepts must remain separate.

## 2.1 Blueprint

**Blueprint = What we intend to build.**

Blueprint describes the product's intended behavior, structure, purpose, capabilities, and requirements.

Example:

> "Veben is a web application that connects to GitHub and analyzes project implementation against the project's intended architecture."

Blueprint describes the desired system.

---

## 2.2 Foundation

**Foundation = What the implementation must never violate.**

Foundation describes constraints and boundaries.

Example:

> "API keys must never be committed to the repository."

or:

> "Payment processing must remain server-side."

Foundation protects the implementation.

Foundation must not become a second Blueprint.

---

## 2.3 Deviation

**Deviation = The difference between the Blueprint and the current As-Built implementation.**

Deviation answers:

> "How different is what was actually built from what was intended?"

Deviation is not Foundation.

A project can have:

* low Blueprint deviation but still violate a Foundation rule
* high Blueprint deviation without violating a Foundation rule

They are separate systems.

---

## 2.4 Inspect

**Inspect = Evidence and causal explanation.**

Inspect answers:

> "What happened, what changed, what evidence exists, and how does the evidence connect?"

Inspect should help trace:

**Intent → Reason/Evidence → Code → Deployment → Runtime Error**

Foundation can trigger an important problem, but Inspect remains the evidence/causal investigation system.

Foundation must not duplicate Inspect.

---

# 3. Foundation Architecture

Foundation uses a two-layer evaluation architecture.

```text
FOUNDATION
│
├── Layer 1: Deterministic Evidence
│
│   ├── Commit messages
│   ├── Changed file paths
│   ├── File extensions
│   ├── Capped commit diffs
│   ├── Deterministic evaluators
│   └── Satisfied / Violated / Insufficient Evidence
│
│                    │
│                    │ Insufficient Evidence
│                    ▼
│
└── Layer 2: Targeted Code Inspection
    │
    ├── Identify relevant implementation files
    ├── Retrieve only necessary source code
    ├── Inspect server/API code
    ├── Inspect authorization
    ├── Inspect database/RLS
    ├── Inspect data visibility
    ├── Inspect configuration
    ├── Inspect other relevant implementation
    │
    └── NVIDIA-supported semantic analysis
```

The architecture is intentionally **deterministic first**.

Foundation must not send every rule to an AI model unnecessarily.

---

# 4. Layer 1 — Deterministic Evidence

## 4.1 Purpose

Layer 1 is the fast, deterministic Foundation layer.

It should evaluate a Foundation rule using structured evidence that can be obtained without reading the entire repository.

Layer 1 must be:

* fast
* predictable
* reproducible
* explainable
* testable
* inexpensive
* independent of AI availability

---

# 4.2 Current Layer 1 implementation

The current Foundation implementation already contains the following architecture.

### Verdicts

Every Foundation evaluation has one of three possible results:

```text
satisfied
violated
insufficient
```

### Important rule

**Insufficient Evidence must never be treated as a violation.**

It must also never be silently presented as a confirmed success.

Insufficient Evidence means:

> "The available evidence is not enough to determine whether this rule is satisfied or violated."

---

# 4.3 Current evidence sources

Layer 1 currently works with:

### A. Commit messages

Foundation can use the commit message as evidence when a rule is related to commit-level behavior.

---

### B. Changed file paths

Foundation can inspect paths of files changed by a commit.

Example:

```text
src/server/payment.ts
src/client/payment.ts
app/api/checkout/route.ts
```

---

### C. File extensions

Foundation can evaluate rules involving known file types or extensions.

Example:

> "No `.txt` files may exist in the repository root."

---

### D. Capped GitHub commit diffs

Layer 1 can use already-fetched GitHub commit diffs.

Current implementation uses a maximum patch size of:

```text
1024 characters per file
```

The purpose is to provide useful evidence without downloading or storing entire files.

---

# 4.4 Current deterministic Foundation examples

The deterministic engine can evaluate certain classes of rules where the available evidence is sufficient.

Examples include:

* credential assignment patterns
* prohibited file types
* path-based constraints
* certain commit/message constraints
* certain technology constraints
* other explicitly supported deterministic rule types

Example:

Foundation rule:

> "API keys must never be committed to the repository."

Commit diff:

```text
+API_KEY=...
```

Layer 1 can identify this as a likely credential assignment and return:

```text
violated
```

It can identify the affected file and commit as evidence.

---

# 4.5 Previous implementation that must remain removed

The original Foundation engine used a simple keyword-substring matcher.

For example:

```text
"Our project must use TypeScript only."
```

could become keywords such as:

```text
project
use
typescript
```

A commit containing the word `project` could then incorrectly become a Foundation violation.

This produced false positives.

That implementation has been removed.

The obsolete keyword matcher must **not** be recreated or maintained as a parallel Foundation engine.

Foundation must not return to:

> "Keyword appears somewhere → violation."

Semantic meaning must matter.

---

# 4.6 Layer 1 evidence policy

Layer 1 must remain intentionally limited.

Current approved evidence:

* commit messages
* changed file paths
* file extensions
* capped diffs

Layer 1 must not:

* download the entire repository
* crawl every file
* read every source file
* fetch full files unnecessarily
* store entire repository contents
* store raw secrets
* log source code
* send the entire repository to NVIDIA

---

# 4.7 Layer 1 security boundaries

Layer 1 operates using the user's existing authorized repository connection.

This means:

* Veben uses only permissions granted by the user.
* Repository access is read-only.
* Foundation must never modify the user's repository.
* API credentials remain server-side.
* Connector credentials must remain encrypted.
* API keys must never use `NEXT_PUBLIC_` variables.
* Secrets must never be hardcoded.
* Foundation must not expose repository credentials to the browser.

Layer 1 does not require NVIDIA.

It can operate fully without an NVIDIA API key.

---

# 4.8 Layer 1 NVIDIA behavior

NVIDIA is not required for deterministic Layer 1 evaluation.

The intended behavior is:

```text
Deterministic evaluation
        ↓
Enough evidence?
   ┌────┴────┐
  YES       NO
   ↓         ↓
result    insufficient
             ↓
          Layer 2
```

Layer 1 should not call NVIDIA for a rule that can already be conclusively evaluated.

---

# 4.9 Layer 1 persistence

Only genuine violations should create persistent Foundation violation records.

Current behavior:

```text
Satisfied
    ↓
No violation row

Violated
    ↓
Persist violation

Insufficient
    ↓
No violation row
```

Insufficient Evidence must never create a false Foundation breach.

---

# 4.10 Layer 1 alerts

Foundation violations may surface through:

* Foundation UI
* Blueprint/Foundation indicators
* Drift
* As-Built
* Resend notification

Alerts must only occur for actual persisted violations.

An evaluation error must never be converted into:

> "0 violations"

if the engine actually failed to evaluate or persist the result.

Errors must be surfaced internally and safely.

---

# 4.11 Layer 1 error handling

Foundation must never silently convert infrastructure failures into successful evaluations.

Errors should distinguish at least:

```text
evaluate
persist
```

Failures must be:

* captured
* safely represented
* useful for debugging
* free of secret values
* bounded in length
* non-throwing where appropriate to the calling capture flow
* never presented as a clean Foundation result

Known protections include:

* bounded error messages
* bearer-token redaction
* per-rule persistence isolation
* no secret-value logging

---

# 4.12 Layer 1 remaining gaps

Layer 1 should be considered complete only when it has:

1. Deterministic evaluation for all currently approved Layer 1 rule categories.
2. Reliable `satisfied / violated / insufficient` behavior.
3. No keyword-only false-positive matching.
4. Commit message evidence.
5. Changed path evidence.
6. Extension evidence.
7. Capped diff evidence.
8. Correct violation persistence.
9. Correct duplicate handling.
10. Correct ownership/RLS behavior.
11. Correct Capture Now integration.
12. Correct Drift integration.
13. Correct Foundation UI behavior.
14. Correct Inspect linkage.
15. Correct Resend alert behavior.
16. Safe error handling.
17. No secret persistence.
18. No unnecessary repository reads.
19. No regression of Blueprint.
20. No regression of Deviation.
21. No regression of Embeddings.
22. No regression of existing History behavior.
23. No regression of existing connectors.

If a deterministic rule cannot be safely evaluated from Layer 1 evidence, it should produce:

```text
insufficient
```

and move toward Layer 2.

---

# 4.13 Layer 1 testing requirements

Layer 1 tests must cover:

### Positive violations

Examples:

* credential assignment in diff
* prohibited extension
* prohibited path
* supported technology violation

### Non-violations

Examples:

* normal commit
* unrelated file
* safe configuration
* allowed extension
* compliant implementation

### Insufficient evidence

Rules where Layer 1 cannot determine the answer must return:

```text
insufficient
```

not:

```text
violated
```

and not:

```text
satisfied
```

### Security

Tests must verify:

* secrets are not persisted
* secrets are not logged
* connector credentials remain server-side
* bounded evidence is respected
* diff caps remain enforced

### Integration

Test:

```text
GitHub
→ Capture
→ Foundation
→ Database
→ Drift/Foundation UI
→ Inspect
→ Resend
```

---

# 4.14 Layer 1 Definition of Done

Layer 1 is complete when:

* deterministic evaluation is reliable
* supported deterministic rules work
* false keyword matching is removed
* insufficient evidence is honest
* violations persist correctly
* duplicate violations are prevented
* alerts work
* errors are not silently hidden
* security boundaries are enforced
* tests pass
* type-check passes
* lint passes
* build passes
* relevant E2E tests pass in a stable environment
* Blueprint remains unchanged
* Deviation remains unchanged
* M5 Embeddings remains unchanged
* no unrelated Phase 4 functionality is introduced

Only after this point should Layer 2 implementation begin.

---

# 5. Layer 2 — Targeted Code Inspection

## 5.1 Purpose

Layer 2 exists because some Foundation rules cannot be reliably evaluated from commit metadata and diffs alone.

Examples:

> "Payment processing must remain server-side."

> "Users must never access another user's private information."

> "Only administrators may access private user content."

> "Authentication credentials must never be exposed to the client."

These rules may require understanding actual source-code behavior.

Layer 2 therefore provides **controlled source-code inspection**.

---

# 5.2 Layer 2 is not unrestricted repository crawling

Layer 2 must NOT simply:

> Download the whole repository and give everything to NVIDIA.

That is explicitly prohibited.

Instead:

```text
Foundation Rule
      ↓
Determine what evidence is missing
      ↓
Identify relevant implementation area
      ↓
Retrieve only relevant files/code
      ↓
Analyze
```

The principle is:

> **Minimum necessary source evidence.**

---

# 5.3 Repository access

Layer 2 uses the same user-authorized repository connection.

The user grants Veben read-only access.

Veben must clearly communicate that:

> Foundation requires read-only repository access to evaluate implementation constraints.

Veben must never require write access merely to inspect Foundation rules.

Veben must never modify:

* source files
* branches
* commits
* pull requests
* repository settings
* deployments

---

# 5.4 Relevant-file selection

Layer 2 should first determine which files are relevant to the Foundation rule.

For example:

### Rule

> "Payment processing must remain server-side."

Relevant candidates might include:

```text
app/api/payment/...
server/...
lib/payment/...
actions/payment/...
webhook handlers
```

Client UI files may be less relevant unless they expose payment credentials or sensitive operations.

---

### Rule

> "Private user information must not be accessible to other users."

Relevant candidates might include:

```text
API routes
server actions
database queries
RLS policies
authorization helpers
user profile components
```

Layer 2 should not read unrelated marketing pages simply because they exist in the repository.

---

# 5.5 Layer 2 evidence selection

Layer 2 may retrieve:

* relevant source files
* relevant server/API files
* authorization logic
* database queries
* RLS policies
* configuration relevant to the rule
* relevant tests
* relevant schemas
* relevant imports/dependencies
* other narrowly relevant implementation evidence

The exact retrieval strategy should be designed and validated during Layer 2 implementation.

---

# 5.6 Source-code handling

Source code retrieved for Foundation evaluation is sensitive project information.

Therefore:

### Veben must:

* process it server-side
* use encrypted connector credentials
* keep access read-only
* retrieve only necessary content
* keep evidence bounded
* avoid unnecessary persistence
* avoid unnecessary transmission
* avoid source-code logging
* avoid exposing source code in browser responses
* avoid exposing source code in email alerts
* avoid exposing source code to unrelated users/workspaces

---

# 5.7 Source-code storage

The default architecture should be:

> **Read → analyze → discard unless a specific bounded evidence record is explicitly required.**

Foundation should not become a repository mirror.

Full source files should not be stored in Foundation database tables.

If evidence needs to be persisted, prefer:

* file path
* commit SHA
* line/range reference
* short bounded excerpt where necessary
* evaluation summary
* evidence metadata

Do not store unnecessary source content.

---

# 5.8 Secret handling

Layer 2 may encounter secrets because it is inspecting source code.

Examples:

* API keys
* tokens
* passwords
* private credentials
* connection strings

Foundation must treat these as sensitive.

Rules:

1. Never expose discovered secrets to the browser.
2. Never put discovered secrets into Foundation alerts.
3. Never put discovered secrets into Resend emails.
4. Never include raw secrets in logs.
5. Never intentionally persist raw secrets.
6. Redact obvious secrets before sending evidence to NVIDIA where practical.
7. Prefer reporting:

> "A credential-like value was detected."

rather than displaying the credential.

Foundation may identify and help users fix security problems, but must not become another place where their secrets are exposed.

---

# 5.9 NVIDIA's role

NVIDIA is primarily part of **Layer 2**.

NVIDIA is not the Foundation system itself.

Foundation remains responsible for:

* selecting the rule
* selecting evidence
* controlling repository access
* controlling what gets sent to the model
* interpreting the model result
* enforcing the final Foundation workflow
* persistence
* alerts
* security boundaries

NVIDIA provides semantic reasoning support.

---

# 5.10 NVIDIA responsibilities

NVIDIA can help with:

### Natural-language interpretation

Understand that these can express the same requirement:

> "API keys must never be committed."

> "Never push credentials."

> "Don't store secret keys in Git."

> "Credentials cannot be checked into the repository."

---

### Imperfect wording

Users may write:

* grammatical mistakes
* spelling mistakes
* shorthand
* informal language
* different terminology
* incomplete sentences

Foundation should attempt to understand the intended constraint without requiring perfect English.

---

### Semantic code interpretation

NVIDIA can help reason about:

* whether payment logic is server-side
* whether authorization exists
* whether data is exposed to clients
* whether RLS appears to protect data
* whether sensitive operations are reachable from client code
* whether a technology constraint is actually respected
* relationships across relevant files

NVIDIA should receive only the evidence necessary for the specific evaluation.

---

# 5.11 NVIDIA configuration

Foundation AI configuration must remain independent from M4 and M5.

Use:

```env
NVIDIA_FOUNDATION_PROVIDER=nvidia
NVIDIA_FOUNDATION_API_KEY=
NVIDIA_FOUNDATION_MODEL=nvidia/nemotron-3-super-120b-a12b
```

The model must answer inside the 12s provider ceiling (`lib/ai/provider-timeout.ts`). `meta/llama-3.3-70b-instruct`, previously the default, is retired from the endpoint and returns HTTP 410; because every provider fault degrades to `insufficient`, a retired model does not look broken — it looks like the model had no opinion. That is what the `[foundation:ai]` cause codes exist to prevent (docs/14).

The same NVIDIA API key may initially be used for M4, M5, and Foundation.

However, the configuration must remain separate so the provider/model can be changed independently later.

Never use:

```text
NEXT_PUBLIC_NVIDIA_FOUNDATION_API_KEY
```

Never hardcode the key.

---

# 5.12 NVIDIA must not receive the whole repository

The model should receive a bounded evaluation package containing only what is relevant.

Conceptually:

```text
Foundation Rule
+
Relevant source evidence
+
Relevant metadata
+
Necessary context
```

Not:

```text
Entire repository
+
Every file
+
Every commit
+
Every secret
```

---

# 5.13 Layer 2 decision behavior

Layer 2 should still produce:

```text
satisfied
violated
insufficient
```

NVIDIA must not be forced to produce a confident answer when evidence remains inadequate.

If Layer 2 cannot determine the answer:

```text
insufficient
```

is the correct result.

The system must not invent certainty.

---

# 5.14 Layer 2 failure behavior

If NVIDIA is unavailable:

* Foundation must not crash.
* Layer 1 remains functional.
* Layer 2 may return `insufficient`.
* No false violation should be created.
* No false "satisfied" result should be created.

If source retrieval fails:

* do not treat the missing source as proof of compliance
* return insufficient or a controlled evaluation failure
* surface an appropriate diagnostic internally

---

# 5.15 Layer 2 security model

Layer 2 must enforce:

### Read-only

No repository modification.

### Server-side

Source retrieval and model calls happen server-side.

### Least evidence

Retrieve only necessary files.

### Least transmission

Send only necessary evidence to NVIDIA.

### Least persistence

Do not store full source files.

### Secret protection

Redact and never persist raw secrets.

### Workspace isolation

One user's project code must never become accessible to another user's project.

### Ownership

All Foundation evaluations must remain associated with the correct workspace/project/user.

### Auditability

The system should be able to explain:

* what rule was evaluated
* what evidence was selected
* which files were relevant
* what conclusion was reached
* whether deterministic or AI-supported evaluation was used

---

# 6. Layer 1 → Layer 2 Decision Flow

The intended complete flow is:

```text
Foundation Rule
      ↓
Normalize / understand rule
      ↓
Layer 1 deterministic evaluation
      ↓
Can Layer 1 determine the answer?
      │
      ├── YES → Satisfied
      │
      ├── YES → Violated
      │
      └── NO
           ↓
     Insufficient Evidence
           ↓
     Layer 2 activates
           ↓
     Identify relevant code
           ↓
     Retrieve minimal source evidence
           ↓
     Protect/redact sensitive data
           ↓
     NVIDIA semantic analysis
           ↓
     Foundation evaluation
           ↓
   ┌────────┼────────┐
   ↓        ↓        ↓
Satisfied Violated Insufficient
   ↓        ↓        ↓
 no row    row       no breach
           ↓
       Alert/Drift
           ↓
         Inspect
```

This should happen as one Foundation workflow.

The user should not need to manually understand or operate the two layers.

---

# 7. Foundation Security Model

Foundation is intended to inspect potentially sensitive source code.

Security is therefore part of the Foundation architecture, not an optional enhancement.

## 7.1 Access

* Read-only repository access.
* No write permission required.
* Existing connector authorization must be respected.

## 7.2 Credentials

* Server-side only.
* Encrypted at rest.
* Never exposed through `NEXT_PUBLIC_*`.
* Never hardcoded.
* Never logged.

## 7.3 Source code

* Read only when necessary.
* Never unnecessarily crawl the repository.
* Never mirror the repository.
* Never expose source code to other users.
* Never include raw source in email notifications.

## 7.4 AI transmission

Only relevant evidence should be sent to NVIDIA.

Before transmission:

* remove unnecessary content
* bound evidence size
* redact obvious secrets where practical
* never send unrelated repositories/files

## 7.5 Persistence

Default:

```text
Retrieve → Analyze → Discard
```

Persist only bounded evidence needed for auditability.

## 7.6 Secrets

Never persist:

* API keys
* passwords
* tokens
* private credentials
* authentication secrets

If a secret is detected, report the existence of the violation without exposing the value.

---

# 8. Implementation Tasks

These tasks define the intended implementation order.

Do not skip ahead.

---

## Task 1 — Finish and Verify Layer 1

### Objective

Make Layer 1 a complete, reliable deterministic Foundation layer.

### Work

Audit the current implementation against this document.

Verify:

* deterministic evaluators
* commit messages
* paths
* extensions
* capped diffs
* verdicts
* persistence
* duplicate handling
* ownership
* Capture Now
* Drift
* Foundation UI
* Inspect
* Resend
* error handling
* security

Identify any missing Layer 1 capability.

Do not redesign Layer 2 during this task.

### Output

A report showing:

* what Layer 1 already does
* what is missing
* what must be fixed
* why each fix is required

---

# Task 2 — Layer 1 Complete Validation

After Task 1 fixes:

Run complete Layer 1 verification.

Required:

* deterministic violation tests
* deterministic satisfaction tests
* insufficient evidence tests
* duplicate tests
* RLS/ownership tests
* Capture tests
* Drift tests
* Inspect integration tests
* Resend tests
* secret protection tests
* regression tests

Also run:

```text
pnpm type-check
pnpm lint
pnpm test
pnpm build
```

Run relevant E2E tests in a stable environment.

### Completion rule

Layer 1 must be explicitly marked:

> **COMPLETE**

before Layer 2 begins.

---

# Task 3 — Design Layer 2 Retrieval

Do not immediately implement code retrieval.

First design it.

Determine:

* how relevant files are identified
* how many files can be retrieved
* maximum file size
* maximum total evidence size
* how source ranges are selected
* how imports/dependencies are followed
* how server/client boundaries are identified
* how database/RLS evidence is identified
* how secrets are detected/redacted
* how evidence is represented
* how source evidence is discarded
* what bounded evidence is persisted
* how GitHub permissions are used
* how errors are handled
* how workspace isolation is guaranteed

Produce an architecture decision before implementation.

---

# Task 4 — Implement Targeted Code Inspection

Implement Layer 2 source inspection.

Requirements:

* read-only
* server-side
* relevant files only
* bounded retrieval
* no repository mirroring
* no unnecessary source storage
* no raw secrets
* no browser exposure
* no unrelated connector changes

The retrieval system should be reusable across different Foundation rule categories.

It should not be hardcoded solely around API keys.

---

# Task 5 — NVIDIA Integration

Integrate NVIDIA as the semantic reasoning support for Layer 2.

Requirements:

```env
NVIDIA_FOUNDATION_PROVIDER=nvidia
NVIDIA_FOUNDATION_API_KEY=
NVIDIA_FOUNDATION_MODEL=nvidia/nemotron-3-super-120b-a12b
```

NVIDIA should receive:

* Foundation rule
* relevant source evidence
* relevant metadata
* necessary context

NVIDIA should not receive:

* entire repository
* unrelated files
* unnecessary secrets
* raw connector credentials

Test:

* normal natural language
* alternative wording
* spelling mistakes
* shorthand
* semantically equivalent rules
* ambiguous rules
* insufficient evidence
* model failure
* malformed model response
* no API key

---

# Task 6 — Security and Privacy Validation

Perform a dedicated security review of Layer 2.

Verify:

* repository remains read-only
* credentials remain server-side
* no `NEXT_PUBLIC_` secrets
* source is not logged
* source is not unnecessarily persisted
* secrets are not persisted
* secrets are not sent unnecessarily to NVIDIA
* source cannot cross workspace boundaries
* email does not expose source
* browser does not receive unnecessary source
* evidence limits are enforced
* connector permissions are sufficient and not excessive

Document the results.

---

# Task 7 — Layer 2 Testing

Test realistic Foundation rules.

At minimum:

### Security

> API keys must never be committed.

### Authorization

> Only administrators may access private user content.

### Privacy

> Users must not access another user's private information.

### Architecture

> Payment processing must remain server-side.

### Technology

> The project must use TypeScript.

### Business/domain

Use at least one realistic domain-specific constraint.

For every test verify:

```text
Rule
→ Layer 1
→ Insufficient if necessary
→ Layer 2
→ Relevant files
→ NVIDIA when required
→ Final verdict
→ Persistence only when violated
→ Alert
→ Inspect evidence
```

---

# Task 8 — Full Foundation Validation

After both layers are implemented:

Perform complete Foundation validation.

Verify:

### Functional

* Layer 1 works.
* Layer 2 works.
* Layer 1 remains independent of AI.
* Layer 2 activates only when necessary.
* NVIDIA failures do not break Foundation.
* Insufficient Evidence remains honest.

### Security

* read-only access
* secret protection
* source isolation
* server-side processing
* bounded evidence
* no unnecessary persistence

### Integration

* GitHub
* Capture
* Foundation
* Drift
* Blueprint indicators
* Inspect
* Resend

### Regression

Verify no unintended changes to:

* Blueprint
* Deviation
* M5 Embeddings
* M4 Revision Suggestions
* History
* Sentry
* Vercel
* Billing
* Auth
* Landing page
* M6 architecture
* M7

---

# 9. Definition of Done — Layer 1

Layer 1 is DONE only when all of the following are true:

* [ ] Deterministic engine is complete.
* [ ] Keyword-substring false-positive engine is removed.
* [ ] Supported rule categories work.
* [ ] Commit evidence works.
* [ ] Path evidence works.
* [ ] Extension evidence works.
* [ ] Capped diff evidence works.
* [ ] Satisfied works.
* [ ] Violated works.
* [ ] Insufficient works.
* [ ] Insufficient does not create a violation.
* [ ] Violations persist correctly.
* [ ] Duplicate violations are prevented.
* [ ] RLS/ownership is correct.
* [ ] Capture integration works.
* [ ] Drift integration works.
* [ ] Foundation UI works.
* [ ] Inspect integration works.
* [ ] Resend alerts work.
* [ ] Persistence errors are not silently hidden.
* [ ] Secrets are protected.
* [ ] No unnecessary source is downloaded.
* [ ] Unit tests pass.
* [ ] Type-check passes.
* [ ] Lint passes.
* [ ] Build passes.
* [ ] Relevant E2E tests pass in a stable environment.
* [ ] No Blueprint regression.
* [ ] No Deviation regression.
* [ ] No Embeddings regression.

Only then:

> **Layer 1 = COMPLETE**

---

# 10. Definition of Done — Layer 2

Layer 2 is DONE only when all of the following are true:

* [ ] Relevant source files can be identified.
* [ ] Only necessary source is retrieved.
* [ ] Repository access remains read-only.
* [ ] Source retrieval happens server-side.
* [ ] Source is bounded.
* [ ] Full repository downloads are avoided.
* [ ] Full repository mirroring does not occur.
* [ ] Source is not unnecessarily persisted.
* [ ] Source is not logged.
* [ ] Secrets are protected.
* [ ] Secrets are not exposed to users.
* [ ] Secrets are not unnecessarily sent to NVIDIA.
* [ ] Workspace isolation is enforced.
* [ ] Relevant server/API code can be inspected.
* [ ] Authorization logic can be inspected.
* [ ] Database/RLS logic can be inspected where relevant.
* [ ] Data visibility logic can be inspected where relevant.
* [ ] Configuration can be inspected where relevant.
* [ ] NVIDIA can interpret relevant code.
* [ ] NVIDIA understands natural-language Foundation rules.
* [ ] Different wording can be understood.
* [ ] Reasonable spelling/typing mistakes can be handled.
* [ ] Ambiguous rules produce insufficient evidence instead of fabricated certainty.
* [ ] NVIDIA failure does not break Foundation.
* [ ] Layer 1 remains functional without NVIDIA.
* [ ] Violations persist correctly.
* [ ] Inspect can explain the evidence.
* [ ] Resend does not expose sensitive source.
* [ ] Unit tests pass.
* [ ] Type-check passes.
* [ ] Lint passes.
* [ ] Build passes.
* [ ] E2E tests pass in a stable environment.
* [ ] Security review passes.
* [ ] No unrelated Veben systems are changed.

Only then:

> **Layer 2 = COMPLETE**

---

# 11. Things Foundation Must NEVER Do

These are hard boundaries.

Foundation must never:

1. Modify a user's repository.
2. Push commits.
3. Create commits.
4. Delete files.
5. Change branches.
6. Change repository settings.
7. Deploy code.
8. Require write access when read-only access is sufficient.
9. Download an entire repository unnecessarily.
10. Mirror the entire repository into Veben.
11. Store entire source files unnecessarily.
12. Log source code unnecessarily.
13. Store raw secrets.
14. Display raw secrets in alerts.
15. Display raw secrets in emails.
16. Expose connector credentials to the browser.
17. expose API keys through `NEXT_PUBLIC_*`.
18. Send the entire repository to NVIDIA.
19. Send unrelated source code to NVIDIA.
20. Treat missing evidence as proof of compliance.
21. Treat insufficient evidence as a violation.
22. Fabricate evidence.
23. Pretend NVIDIA is certain when evidence is insufficient.
24. Become a second Blueprint.
25. Become a replacement for Deviation.
26. Become a replacement for Inspect.
27. silently swallow evaluation/persistence failures and report a clean result.
28. cross workspace/project ownership boundaries.
29. introduce unrelated Phase 2 functionality.
30. modify M5 Embeddings as part of Foundation work.
31. modify M4 Revision Suggestions unnecessarily.
32. modify M6/M7 architecture.
33. commit or push changes without explicit authorization.

---

# 12. Final Foundation Vision

The completed Foundation system should feel simple to the user even though the internal architecture is sophisticated.

The user writes a rule naturally:

> "Payment processing should always stay on the server. Never expose payment credentials to the browser."

Veben should not require the user to know:

* keywords
* regular expressions
* file paths
* programming terminology
* AI prompts
* evaluator syntax

Veben should understand the intended constraint.

Internally:

```text
Foundation Rule
       ↓
Layer 1
       ↓
Can deterministic evidence answer?
       │
       ├── Yes → Satisfied / Violated
       │
       └── No
            ↓
       Layer 2
            ↓
     Relevant code discovery
            ↓
     Minimal source retrieval
            ↓
       Secret protection
            ↓
     NVIDIA semantic analysis
            ↓
     Satisfied / Violated /
     Insufficient Evidence
            ↓
       Foundation result
            ↓
     Alert / Drift / Inspect
```

The objective is not simply:

> "Veben can scan code."

The objective is:

> **Veben understands the project's non-negotiable constraints and continuously checks the evolving implementation against those constraints using the minimum necessary evidence.**

Foundation should be:

**deterministic where possible, semantic where necessary, secure by design, read-only, evidence-driven, explainable, and honest about uncertainty.**
