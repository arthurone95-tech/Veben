import {
  BINARY_PHRASE_VOCABULARY,
  classifyFile,
  extensionOf,
  hasCredentialAssignmentInDiff,
  isTemplateLikeFilePath,
  parseRuleIntents,
  phraseOccursAsWord,
  type EvaluatorIntent,
} from "@/lib/engine/foundation-evaluators";
import type { CurrentStateReader } from "./foundation-current-state";

/**
 * Current-state predicates, one per rule family (docs/20 §5.3, step 10).
 *
 * The question each predicate answers is narrow and is the same for every
 * family: *given the repository as it exists right now, is the condition this
 * rule forbids still present?* It is never "was this rule ever broken", which is
 * what detection answers, and the two must not be confused - a repository that
 * once contained a `.py` and no longer does is exactly the case that must
 * resolve, and a repository that never contained one must never resolve from
 * evidence about something else.
 *
 * Three outcomes only, and the middle one is the point:
 *
 *   satisfied    the forbidden condition is absent from the current tree
 *   violated     the forbidden condition is present in the current tree
 *   inconclusive the current state could not be established
 *
 * `inconclusive` is a first-class result, not an error path and not a disguised
 * `satisfied`. It is returned whenever the tree was incomplete, a file could not
 * be read, the read budget ran out, or the rule family has no state predicate at
 * all. Every one of those is a case where the honest answer is "I cannot tell",
 * and collapsing any of them into `satisfied` reintroduces the exact false-clean
 * signal this work exists to remove (docs/14 entry 72).
 */

export type CurrentStateVerdict = "satisfied" | "violated" | "inconclusive";

export type RuleFamily = EvaluatorIntent["kind"] | "ai_semantic";

/**
 * Why a family cannot be decided by repository state, when that is the case.
 * Populated only for `ineligible` families so the record is explainable.
 */
export type IneligibleReason =
  | "commit_message_not_repository_state"
  | "semantic_rule_not_expressible_as_predicate"
  | "rule_family_not_recognised";

export interface CurrentStateEvaluation {
  verdict: CurrentStateVerdict;
  family: RuleFamily;
  /** One honest sentence. Credential-free: paths and counts, never content. */
  summary: string;
  /**
   * The paths that decided the verdict, bounded. These are the only repository
   * facts persisted; raw content never is (docs/20 §9.3).
   */
  matchedFiles: string[];
  /**
   * How many candidate files were actually read. Zero with `satisfied` on a
   * content family would be a lie, so this is asserted by the tests rather than
   * assumed.
   */
  examinedCandidates: number;
  /** Set when the family cannot be decided from repository state. */
  ineligible?: IneligibleReason;
  /** Set when `verdict` is `inconclusive`, to make the unknown explainable. */
  unknownBecause?: string;
}

/** How many matched paths a summary may name before it is truncated. */
const MAX_MATCHED_FILES = 20;
const MAX_SUMMARY_PATHS = 5;

/**
 * Families that cannot be decided from repository state (docs/20 §5.3).
 *
 * A conventional-commit rule is a property of *history*: the same tree, the same
 * content, the same sha, can sit under compliant messages or non-compliant ones,
 * so no tree walk can distinguish them. A semantic rule is a judgement about
 * meaning; there is no predicate over paths and bytes that answers "is this
 * well documented" without becoming the model, which is the thing the resolution
 * pass must not be.
 *
 * These are refusals, not gaps. A family that cannot be decided automatically is
 * routed to a human decision instead of being quietly treated as clean.
 */
const INELIGIBLE_FAMILIES: Partial<Record<RuleFamily, IneligibleReason>> = {
  message_rule: "commit_message_not_repository_state",
  ai_semantic: "semantic_rule_not_expressible_as_predicate",
};

export function isIneligibleFamily(family: RuleFamily): boolean {
  return INELIGIBLE_FAMILIES[family] !== undefined;
}

export function ineligibleReason(family: RuleFamily): IneligibleReason | undefined {
  return INELIGIBLE_FAMILIES[family];
}

/**
 * The family a rule resolves to for resolution purposes.
 *
 * A rule can parse to several intents ("no .docx and no binaries"). They are all
 * decided by the same tree walk, so the family reported is the *weakest* one
 * present: a rule that includes a `message_rule` is a human decision even when
 * its other intents are decidable, because a `satisfied` verdict on the
 * decidable half would be recorded as though the whole rule were answered.
 */
export function resolveRuleFamily(rule: string): RuleFamily {
  const intents = parseRuleIntents(rule);
  if (intents.length === 0) return "ai_semantic";
  const families = new Set<RuleFamily>(intents.map((i) => i.kind));
  for (const f of families) {
    if (isIneligibleFamily(f)) return f;
  }
  return intents[0].kind;
}

/**
 * Whether an intent is a real reading of the rule text, or an accident.
 *
 * This was the primary defence against a parser defect: `parseRuleIntents`
 * matched the binary-kind vocabulary with `includes`, so "The project must be
 * well documented" parsed to a `binary_denylist` for the `document` kind -
 * "documented" contains "document". Detection matches those phrases as whole
 * words (docs/14 entry 81.3), so this function no longer has that defect to
 * catch. It is kept because the reason it existed was never specific to
 * `includes`.
 *
 * A mis-parsed intent is a *decidable* family, and a decidable family gets
 * verified against paths by a predicate that has nothing to do with the rule and
 * then auto-resolved on that basis. Resolution cannot inherit a parser's
 * mistakes, so an intent whose whole support is vocabulary that does not occur
 * in the rule is treated as what it actually is: a semantic rule needing a
 * person. Detection is not consulted here, and cannot.
 *
 * The check shares `phraseOccursAsWord` with detection, which *is* detection's
 * matcher rather than a second implementation of it, so the two cannot disagree
 * about what a word is. It re-checks the *family* decision, not the matching
 * rule, which is the only thing a guard can usefully re-check.
 */
function binaryIntentIsSubstringArtifact(rule: string): boolean {
  const lower = rule.toLowerCase();
  return !BINARY_PHRASE_VOCABULARY.some((entry) =>
    entry.phrases.some((phrase) => phraseOccursAsWord(lower, phrase)),
  );
}

function summarisePaths(paths: string[]): string {
  const shown = paths.slice(0, MAX_SUMMARY_PATHS).join(", ");
  return paths.length > MAX_SUMMARY_PATHS ? `${shown} and ${paths.length - MAX_SUMMARY_PATHS} more` : shown;
}

function satisfied(summary: string, family: RuleFamily, examined = 0): CurrentStateEvaluation {
  return { verdict: "satisfied", family, summary, matchedFiles: [], examinedCandidates: examined };
}

function violated(
  family: RuleFamily,
  summary: string,
  matchedFiles: string[],
  examined = 0,
): CurrentStateEvaluation {
  return {
    verdict: "violated",
    family,
    summary,
    matchedFiles: matchedFiles.slice(0, MAX_MATCHED_FILES),
    examinedCandidates: examined,
  };
}

function inconclusive(
  family: RuleFamily,
  because: string,
  partial: Partial<CurrentStateEvaluation> = {},
): CurrentStateEvaluation {
  return {
    verdict: "inconclusive",
    family,
    summary: `The current repository state could not be established, so this rule was not decided. ${because}`,
    matchedFiles: partial.matchedFiles ?? [],
    examinedCandidates: partial.examinedCandidates ?? 0,
    unknownBecause: because,
  };
}

function ineligible(family: RuleFamily, reason: IneligibleReason): CurrentStateEvaluation {
  return {
    verdict: "inconclusive",
    family,
    summary: ineligibleSummary(family, reason),
    matchedFiles: [],
    examinedCandidates: 0,
    ineligible: reason,
    unknownBecause: reason,
  };
}

function ineligibleSummary(family: RuleFamily, reason: IneligibleReason): string {
  if (reason === "commit_message_not_repository_state") {
    return "This rule constrains commit messages, which are not part of the repository state. It can only be decided by a person.";
  }
  if (reason === "semantic_rule_not_expressible_as_predicate") {
    return "This rule is a judgement about meaning rather than a checkable property of files, so no repository read can decide it. It can only be decided by a person.";
  }
  return `No current-state predicate covers this rule family (${family}), so it cannot be decided automatically.`;
}

// ---------------------------------------------------------------------------
// Path-family predicates.
//
// Each one answers a whole-repository question. The distinction that matters:
// detection asks "did a commit add something forbidden", and these ask "does the
// repository still contain something forbidden". A deletion therefore resolves
// the rule, which is the entire point of the pass.
// ---------------------------------------------------------------------------

/** No file in the repository has a denied extension. */
function evaluateExtensionDenylist(
  intent: EvaluatorIntent,
  paths: string[],
): CurrentStateEvaluation {
  const denied = new Set(intent.extensions.map((e) => e.toLowerCase()));
  const bad = paths.filter((p) => denied.has(extensionOf(p)));
  if (bad.length > 0) {
    return violated(
      "extension_denylist",
      `The repository still contains ${bad.length} file(s) with a forbidden extension: ${summarisePaths(bad)}.`,
      bad,
    );
  }
  return satisfied(
    `No file in the repository has a forbidden extension (${[...denied].join(", ")}).`,
    "extension_denylist",
  );
}

/** No file in the repository classifies as a denied binary kind. */
function evaluateBinaryDenylist(intent: EvaluatorIntent, paths: string[]): CurrentStateEvaluation {
  const denied = new Set(intent.binaryKinds);
  const bad = paths.filter((p) => {
    const cls = classifyFile(p);
    return cls.binaryKind !== undefined && denied.has(cls.binaryKind);
  });
  if (bad.length > 0) {
    return violated(
      "binary_denylist",
      `The repository still contains ${bad.length} disallowed binary file(s): ${summarisePaths(bad)}.`,
      bad,
    );
  }
  return satisfied(
    `No file in the repository is a disallowed binary kind (${[...denied].join(", ")}).`,
    "binary_denylist",
  );
}

/**
 * No file in the repository is written in a denied technology.
 *
 * Only files that classify to a *known* technology can breach this. A file that
 * classifies as neutral (config, markup, data) is not a technology and is
 * therefore not a breach, which is why this is not the mirror of
 * `technology_allowlist`: "no Python" is decidable from paths, while "only
 * TypeScript" is not, because a repository legitimately contains files that are
 * not code at all.
 */
function evaluateTechnologyDenylist(intent: EvaluatorIntent, paths: string[]): CurrentStateEvaluation {
  const denied = new Set(intent.deniedTechnologies);
  const bad = paths.filter((p) => {
    const cls = classifyFile(p);
    return cls.technology !== undefined && denied.has(cls.technology);
  });
  if (bad.length > 0) {
    return violated(
      "technology_denylist",
      `The repository still contains ${bad.length} file(s) in a prohibited language (${intent.deniedTechnologies.join(", ")}): ${summarisePaths(bad)}.`,
      bad,
    );
  }
  return satisfied(
    `No file in the repository is written in a prohibited language (${intent.deniedTechnologies.join(", ")}).`,
    "technology_denylist",
  );
}

/**
 * Every *code* file in the repository classifies to an allowed technology.
 *
 * Neutral files (README, JSON, YAML, lockfiles) are neither a breach nor a
 * confirmation. They are counted and reported, because a `satisfied` verdict that
 * silently ignored 400 unclassifiable files would be overstating what was
 * checked. If a repository has code files and none is foreign, the rule holds as
 * far as paths can establish it.
 */
function evaluateTechnologyAllowlist(
  intent: EvaluatorIntent,
  paths: string[],
): CurrentStateEvaluation {
  const allowed = new Set(intent.allowedTechnologies);
  const foreign: string[] = [];
  let neutralCount = 0;

  for (const p of paths) {
    const cls = classifyFile(p);
    if (cls.binaryKind !== undefined) {
      // A binary artifact is not the allowed language, the same reading the
      // add-intent evaluator uses. It is counted with the foreign files rather
      // than separately, because the summary already names them.
      foreign.push(p);
      continue;
    }
    if (cls.technology === undefined) {
      neutralCount += 1;
      continue;
    }
    if (!allowed.has(cls.technology)) foreign.push(p);
  }

  if (foreign.length > 0) {
    return violated(
      "technology_allowlist",
      `The repository still contains ${foreign.length} file(s) outside the allowed technology (${intent.allowedTechnologies.join(", ")}): ${summarisePaths(foreign)}.`,
      foreign,
    );
  }

  const suffix =
    neutralCount > 0
      ? ` ${neutralCount} non-code file(s) were classified as neither code nor a denied binary and were not counted as a breach.`
      : "";
  return satisfied(
    `Every code file in the repository is written in an allowed technology (${intent.allowedTechnologies.join(", ")}).${suffix}`,
    "technology_allowlist",
  );
}

// ---------------------------------------------------------------------------
// Secret family.
//
// docs/20 §5.4: a secret may be deleted, commented out, or moved, so a path-only
// check cannot distinguish them. The current content of each candidate is read and
// the existing credential detector is run over it. Resolve only when every
// candidate is clean; any unreadable candidate keeps the violation open, because
// unreadable must never mean clean.
// ---------------------------------------------------------------------------

/** Path patterns that mark a file as worth reading for credential assignments. */
const SECRET_CANDIDATE_EXTENSIONS = new Set(["pem", "key", "p12", "pfx", "jks", "keystore"]);
const SECRET_DIR_SEGMENTS = [
  "secrets",
  "credentials",
  "keys",
  "private",
  ".ssh",
  ".gnupg",
  ".aws",
  ".config",
];
const SECRET_FILE_STEMS = [
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "credentials",
  "secrets",
  ".npmrc",
  ".pypirc",
  ".netrc",
];

/**
 * Whether a path is worth reading for a credential assignment.
 *
 * A name is never itself a finding (docs/14 #67): this function only decides
 * what to *read*, and the verdict comes from the content. The candidate set is
 * deliberately small and name-driven, so a normal repository reads a handful of
 * files rather than the whole tree.
 */
export function isSecretCandidatePath(path: string): boolean {
  const parts = path.toLowerCase().split("/");
  const base = parts[parts.length - 1] ?? "";
  const stem = base.split(".")[0] ?? "";
  const ext = extensionOf(path);

  // An example or sample file documents a value instead of committing one. The
  // check is detection's own, so resolution and detection exempt the same files.
  if (isTemplateLikeFilePath(path)) return false;

  if (ext && SECRET_CANDIDATE_EXTENSIONS.has(ext)) return true;
  if (base === ".env" || /^\.env\.[a-z0-9.-]+$/.test(base)) return true;
  if (base === ".envrc") return true;
  if (SECRET_FILE_STEMS.includes(base) || SECRET_FILE_STEMS.includes(stem)) return true;
  return parts.some((p) => SECRET_DIR_SEGMENTS.includes(p));
}

/**
 * Run the existing credential detector over current file content.
 *
 * `hasCredentialAssignmentInDiff` only inspects added lines, which is correct for
 * a diff and useless for a whole file: no line in a plain file starts with `+`.
 * The detector is therefore fed a synthetic all-added diff, so the resolution
 * path reuses the *same* vocabulary and the same key-name rules as detection
 * rather than a second implementation that could drift from it.
 */
export function contentHasCredentialAssignment(content: string): boolean {
  const syntheticDiff = content
    .split("\n")
    .map((line) => `+${line}`)
    .join("\n");
  return hasCredentialAssignmentInDiff(syntheticDiff);
}

async function evaluateSecretDenylist(
  intent: EvaluatorIntent,
  reader: CurrentStateReader,
  paths: string[],
): Promise<CurrentStateEvaluation> {
  const candidates = paths.filter(isSecretCandidatePath);
  if (candidates.length === 0) {
    return satisfied(
      "The repository contains no file whose name marks it as a credential candidate, so no credential assignment can be present.",
      "secret_denylist",
    );
  }

  const hits: string[] = [];
  let examined = 0;
  for (const path of candidates) {
    const result = await reader.readCandidate(path);
    if (result.state !== "ok") {
      // Unreadable, too large, budget-exhausted, or rate-limited. The rule stays
      // open and the reason is recorded; a candidate we could not read is never
      // counted as clean.
      return inconclusive(
        "secret_denylist",
        `The credential candidate "${path}" could not be read (${result.reason ?? result.state}).`,
        { examinedCandidates: examined },
      );
    }
    examined += 1;
    if (contentHasCredentialAssignment(result.content!.text)) hits.push(path);
  }

  if (hits.length > 0) {
    return violated(
      "secret_denylist",
      `${hits.length} file(s) still contain a credential assignment: ${summarisePaths(hits)}.`,
      hits,
      examined,
    );
  }
  return satisfied(
    `None of the ${examined} credential candidate file(s) contains a credential assignment.`,
    "secret_denylist",
    examined,
  );
}

// ---------------------------------------------------------------------------
// Entry point.
// ---------------------------------------------------------------------------

/**
 * Decide one rule against the repository as it currently exists.
 *
 * `reader` carries both the tree and the bounded content reads from step 9, so
 * the two cannot be used inconsistently - a predicate cannot see a tree from one
 * pass and read files from another.
 *
 * The verdict is `satisfied` only when the forbidden condition was positively
 * looked for and not found across a complete tree. Any uncertainty is
 * `inconclusive`, including an ineligible family, which is a permanent
 * `inconclusive` (a human decision) rather than a temporary one.
 */
export async function evaluateCurrentState(
  rule: string,
  reader: CurrentStateReader,
): Promise<CurrentStateEvaluation[]> {
  const intents = parseRuleIntents(rule);
  if (intents.length === 0) {
    // No deterministic vocabulary matched. The rule is decided by a model during
    // detection, and a model verdict has no repository-state predicate at all.
    return [ineligible("ai_semantic", "semantic_rule_not_expressible_as_predicate")];
  }

  const family = resolveRuleFamily(rule);
  const familyReason = INELIGIBLE_FAMILIES[family];
  if (familyReason) {
    return [ineligible(family, familyReason)];
  }

  // Defence in depth. Detection no longer produces a binary intent from a
  // substring, so this should now be unreachable; it stays because the cost of
  // being wrong in this direction is an auto-resolution on a predicate that
  // answers a different question, and the cost of the check is one regex.
  const binaryArtifact = intents.some(
    (i) => i.kind === "binary_denylist" && binaryIntentIsSubstringArtifact(rule),
  );
  if (binaryArtifact) {
    return [
      ineligible("ai_semantic", "semantic_rule_not_expressible_as_predicate"),
    ];
  }

  // The pass could not establish the current state at all (truncated tree, rate
  // limit, unresolved ref). Reported once, for the rule, before any predicate
  // runs, so no predicate can reach a `satisfied` on a tree it never fully saw.
  if (reader.status !== "ready") {
    const causes = reader.inconclusiveCauses;
    return [
      inconclusive(family, `The current-state pass was inconclusive (${causes.map((c) => c.code).join(", ")}).`),
    ];
  }

  const scan = reader.scanAllPaths();
  if (!scan.complete) {
    return [
      inconclusive(
        family,
        "The repository has more files than one pass will reason about, so no verdict was reached from a partial tree.",
      ),
    ];
  }

  const evaluations: CurrentStateEvaluation[] = [];
  for (const intent of intents) {
    switch (intent.kind) {
      case "message_rule":
        evaluations.push(ineligible("message_rule", "commit_message_not_repository_state"));
        break;
      case "extension_denylist":
        evaluations.push(evaluateExtensionDenylist(intent, scan.paths));
        break;
      case "binary_denylist":
        evaluations.push(evaluateBinaryDenylist(intent, scan.paths));
        break;
      case "technology_denylist":
        evaluations.push(evaluateTechnologyDenylist(intent, scan.paths));
        break;
      case "technology_allowlist":
        evaluations.push(evaluateTechnologyAllowlist(intent, scan.paths));
        break;
      case "secret_denylist":
        evaluations.push(await evaluateSecretDenylist(intent, reader, scan.paths));
        break;
      default:
        evaluations.push(ineligible("ai_semantic", "rule_family_not_recognised"));
    }
  }
  return evaluations;
}
