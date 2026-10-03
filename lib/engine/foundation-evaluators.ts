/**
 * Deterministic Foundation evaluators (Phase 3 Foundation replacement).
 *
 * Foundation rules are natural-language, non-negotiable constraints
 * ("never commit api keys", "the project must use TypeScript only"). Each
 * commit is evaluated against them from the concrete signals Veben already
 * holds — the commit message, the changed-file paths (plus their extensions)
 * and, when the sync/capture already fetched it (docs/07; Inspect reuses the
 * same endpoint), the bounded per-file diff excerpt of that commit. Veben
 * never fetches or stores full code contents (docs/08 §5), so only the capped
 * diff excerpt already in hand (`PATCH_CAP_PER_FILE`) may inform a content
 * signal; it is threaded in memory on the commit and never persisted.
 *
 * Evaluators govern a closed, documented vocabulary. A rule is mapped to the
 * evaluators whose intent it expresses, and each evaluator reasons only about
 * its own vocabulary. Arbitrary rule words are never repurposed into
 * substring matchers — the false-positive class that made the old engine flag
 * unrelated commits (docs/14 #65).
 *
 * Verdict semantics are strictly deterministic-first:
 *   satisfied     — the signals positively show the rule was honored
 *   violated      — the signals positively show the rule was breached
 *   insufficient  — the signals cannot support either call; never a fake verdict
 *
 * When a rule maps to the vocabulary, the verdict is determined here without
 * any model. Unmappable rules (and ambiguous signals) fall through to
 * "insufficient", where the optional NVIDIA layer (lib/ai/foundation.ts) may
 * refine the call — never the reverse.
 */

// Type-only: the per-file status/type vocabulary is owned by the GitHub
// connector (the only producer of this evidence) and is never re-declared here.
import type { CommitFileStatus, CommitFileType } from "@/lib/connectors/github";

export type FoundationVerdict = "satisfied" | "violated" | "insufficient";
export type FoundationMethod = "deterministic" | "ai";

/**
 * Per-file evidence as read from the GitHub commit detail. The status is what
 * separates an addition from a deletion, and `previousFilename` is what makes a
 * move distinguishable from a creation (docs/20 Group A step 1-3).
 */
export interface ScannableFileInfo {
  filename: string;
  status: CommitFileStatus;
  type: CommitFileType;
  previousFilename: string | null;
}

/** Minimal commit shape the evaluators can read off. */
export interface ScannableCommit {
  sha: string;
  message: string;
  changedFiles?: string[] | null;
  /**
   * Bounded, already-fetched evidence: per-file diff excerpt (capped to
   * PATCH_CAP_PER_FILE) for the files of this commit whose GitHub detail was
   * fetched during sync/capture. Missing entries / null mean "no diff
   * evidence" and evaluators fall back to metadata-only reasoning.
   */
  changedFileDiffs?: Record<string, string | null> | null;
  /**
   * Per-file status / type / rename origin for the same detail fetch. Absent
   * when the detail was not fetched; when present, `changedFiles` is only the
   * file list, never a statement that every entry was added.
   */
  changedFileInfo?: ScannableFileInfo[] | null;
  /**
   * Whether this commit's changed files were actually examined.
   *
   * `false` means the evidence is missing (the commit fell outside the bounded
   * detail window, or its detail fetch failed). File-based intents then return
   * `insufficient` instead of `satisfied` - "we did not look" is not "we
   * looked and found nothing" (docs/20 Group A step 4).
   *
   * `undefined` means the caller did not report an evidence state, which is how
   * commits constructed by hand (and by pre-Group A callers) are read: the
   * caller is asserting the file list is complete.
   */
  fileEvidenceFetched?: boolean;
}

export interface RuleEvidenceCommit {
  sha: string;
  message: string;
  changedFiles: string[];
}

/** Supportable, human-verifiable evidence attached to a rule result. */
export interface RuleEvidence {
  /** Which evaluator produced the result ("none" when no vocabulary matched). */
  evaluator: string;
  /** One-paragraph explanation of the verdict on the concrete evidence. */
  summary: string;
  /** The commits whose signals motivated the verdict (messages + files). */
  commits: RuleEvidenceCommit[];
  /** Files that concretely support a violation (empty for satisfied/insufficient). */
  matchedFiles: string[];
  /** Offending commit for "violated" results ("", otherwise). */
  commitSha: string;
  /**
   * The oldest examined commit that *added* one of `matchedFiles`, which is what
   * `foundation_violations.first_commit_sha` stores and what the resolution pass's
   * ancestry floor compares against.
   *
   * This is deliberately not `commitSha`. `commitSha` is the newest flagged
   * commit - the one whose scan opened the row - and on the real project that
   * was the tip of a backup branch `main` did not contain, so the floor refused
   * to decide anything (docs/14 entry 80). The floor needs the commit that
   * *introduced* the offending path, which is a commit the project actually
   * ships.
   *
   * `null` when the window carries no per-file status, or when no examined
   * commit added any of the matched files. The anchor is proof, so a value that
   * cannot be established is recorded as absent rather than filled with a
   * plausible guess; a null anchor makes the violation unresolvable by a pass,
   * which is the safe direction, and it is distinguishable from a resolved one.
   */
  firstBreachCommitSha: string | null;
  /**
   * SHAs of commits whose changed files were not examined and which therefore
   * blocked a decision. Non-empty means the sampled window could not answer the
   * rule at all, so the model must not be asked to guess from file *names* it
   * cannot see. Absent for callers that never reported an evidence state.
   */
  unexaminedCommits?: string[];
  /**
   * The branch states a repository-wide detection examined.
   *
   * Present only when detection read the repository rather than a commit window.
   * This is what keeps *one rule = one open violation cycle* true while still
   * recording that the breach lived on three branches: the branches are evidence
   * attached to the single row, not rows of their own. Names and shas only, never
   * content, which is the same privacy contract the resolution proof follows.
   *
   * Absent for a commit-window detection, which had no branch list to report.
   */
  branches?: {
    name: string;
    commitSha: string;
    treeSha: string | null;
    isDefault: boolean;
    readable: boolean;
  }[];
  /**
   * False when the repository-wide pass could not read the whole repository, so
   * the absence of a breach was never established.
   *
   * Recorded on the evidence so a `satisfied` result that somehow carries it can
   * be read as the contradiction it is. Absent means the pass had no coverage
   * claim to make.
   */
  coverageComplete?: boolean;
  /** The code explaining an `insufficient` repository-wide verdict. */
  unknownBecause?: string | null;
}

export interface RuleResult {
  foundationId: string;
  rule: string;
  verdict: FoundationVerdict;
  method: FoundationMethod;
  summary: string;
  evidence: RuleEvidence;
}

export function extensionOf(path: string): string {
  const base = (path.split("/").pop() ?? path).toLowerCase();
  const i = base.lastIndexOf(".");
  if (i <= 0) return ""; // dotfiles (.env) have no extension on this contract
  return base.slice(i + 1);
}

// ---------------------------------------------------------------------------
// Technology vocabulary (code languages).
// ---------------------------------------------------------------------------

export type TechnologyId =
  | "typescript"
  | "javascript"
  | "python"
  | "go"
  | "rust"
  | "java"
  | "csharp"
  | "cpp"
  | "c"
  | "ruby"
  | "php"
  | "swift"
  | "kotlin"
  | "dart"
  | "elixir"
  | "scala"
  | "haskell"
  | "lua"
  | "r"
  | "shell"
  | "sql";

const TECH_EXTENSIONS: Record<TechnologyId, string[]> = {
  typescript: ["ts", "tsx"],
  javascript: ["js", "jsx", "mjs", "cjs"],
  python: ["py", "pyw"],
  go: ["go"],
  rust: ["rs"],
  java: ["java"],
  csharp: ["cs"],
  cpp: ["cpp", "hpp", "cc", "cxx"],
  c: ["c", "h"],
  ruby: ["rb"],
  php: ["php"],
  swift: ["swift"],
  kotlin: ["kt", "kts"],
  dart: ["dart"],
  elixir: ["ex", "exs"],
  scala: ["scala", "sc"],
  haskell: ["hs"],
  lua: ["lua"],
  r: ["r", "rmd"],
  shell: ["sh", "bash", "zsh", "fish"],
  sql: ["sql"],
};

/** Technology mentions Veben recognizes in rule text (closed set). */
const TECH_ALIASES: Array<{ phrases: string[]; id: TechnologyId }> = [
  { phrases: ["typescript", "ts"], id: "typescript" },
  { phrases: ["javascript", "js", "ecmascript", "node", "nodejs"], id: "javascript" },
  { phrases: ["python", "py"], id: "python" },
  { phrases: ["go", "golang"], id: "go" },
  { phrases: ["rust"], id: "rust" },
  { phrases: ["java"], id: "java" },
  { phrases: ["csharp", "c#", "c sharp", ".net", "dotnet"], id: "csharp" },
  { phrases: ["cpp", "c++", "c plus plus"], id: "cpp" },
  { phrases: ["c"], id: "c" },
  { phrases: ["ruby"], id: "ruby" },
  { phrases: ["php"], id: "php" },
  { phrases: ["swift"], id: "swift" },
  { phrases: ["kotlin"], id: "kotlin" },
  { phrases: ["dart"], id: "dart" },
  { phrases: ["elixir"], id: "elixir" },
  { phrases: ["scala"], id: "scala" },
  { phrases: ["haskell"], id: "haskell" },
  { phrases: ["lua"], id: "lua" },
  { phrases: ["r"], id: "r" },
  { phrases: ["shell", "bash", "zsh"], id: "shell" },
  { phrases: ["sql"], id: "sql" },
];

// ---------------------------------------------------------------------------
// Binary artifact vocabulary (for "no binary / documents / archives" intents).
// ---------------------------------------------------------------------------

export type BinaryKind = "archive" | "document" | "image" | "media" | "executable" | "other";

const BINARY_EXTENSIONS: Record<BinaryKind, string[]> = {
  archive: ["zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "jar", "war"],
  document: ["doc", "docx", "xls", "xlsx", "ppt", "pptx", "pdf", "odt", "ods", "odp"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "svg", "tiff"],
  media: ["mp3", "mp4", "wav", "mov", "avi", "mkv", "ogg", "flac", "webm"],
  executable: ["exe", "dll", "so", "dylib", "class", "bin", "apk", "deb", "rpm", "msi", "wasm", "elf"],
  other: ["asar", "dmg", "iso"],
};

const BINARY_PHRASES: Array<{ phrases: string[]; kinds: BinaryKind[] }> = [
  { phrases: ["binary", "binaries"], kinds: ["archive", "document", "image", "media", "executable", "other"] },
  { phrases: ["archive", "archives", "zip", "compressed"], kinds: ["archive"] },
  { phrases: ["document", "documents"], kinds: ["document"] },
  { phrases: ["image", "images", "picture", "pictures", "photo", "photos"], kinds: ["image"] },
  { phrases: ["media", "video", "audio", "movie", "music"], kinds: ["media"] },
  { phrases: ["executable", "executables"], kinds: ["executable"] },
];

/** Files that legitimately accompany any codebase (config, markup, data). */
const NEUTRAL_EXTENSIONS = new Set([
  "json", "jsonc", "yaml", "yml", "toml", "ini", "conf", "cfg", "xml", "yaml.lock",
  "md", "markdown", "mdx", "txt", "rtf", "csv", "tsv",
  "html", "htm", "css", "scss", "sass", "less",
  "lock", "gitignore", "dockerignore", "editorconfig", "prettierrc", "eslintrc",
  "mustache", "hbs", "pug", "twig", "graphql",
]);

/**
 * How a path classifies against the detection vocabulary.
 *
 * Exported so the current-state predicates (Group B step 10) reason about a path
 * with the *same* table the add-intent evaluators use. Duplicating the
 * vocabulary would let detection and resolution disagree about what a `.py` is,
 * which would mean a rule could be flagged by one and cleared by the other.
 */
export interface FileClass {
  technology?: TechnologyId;
  binaryKind?: BinaryKind;
  neutral?: boolean;
}

export function classifyFile(path: string): FileClass {
  const ext = extensionOf(path);
  for (const id of Object.keys(TECH_EXTENSIONS) as TechnologyId[]) {
    if (TECH_EXTENSIONS[id].includes(ext)) return { technology: id };
  }
  for (const kind of Object.keys(BINARY_EXTENSIONS) as BinaryKind[]) {
    if (BINARY_EXTENSIONS[kind].includes(ext)) return { binaryKind: kind };
  }
  if (NEUTRAL_EXTENSIONS.has(ext)) return { neutral: true };
  return { neutral: true }; // unknown extensions are treated as not decidable
}

// ---------------------------------------------------------------------------
// Secret / credential vocabulary.
//
// Commit messages are never used to prove a secret was committed; a mention is
// not a breach (docs/14 #65). A file path is a weaker signal still — it narrows
// where to look, it does not by itself establish a credential (docs/14 #67).
// ---------------------------------------------------------------------------

/** Path-segment prefixes that look like committed credentials. Conservative. */
const SECRET_PREFIXES = [
  "apikey",
  "apikeys",
  "secret",
  "secrets",
  "credential",
  "credentials",
  "password",
  "passwd",
  "privatekey",
  "privkey",
  "accesstoken",
  "refreshtoken",
  "authtoken",
  "apitoken",
  "oauth",
  "netrc",
  "git-credentials",
  "dotenv",
];

/** Segments/basenames that show a file is a template, not a real credential. */
const TEMPLATE_MARKERS = ["example", "sample", "template", "fixture", "stub", "mock"];

const SECRET_PHRASES = [
  "api key",
  "api keys",
  "apikey",
  "apikeys",
  "api-key",
  "api-keys",
  "secret",
  "secrets",
  "credential",
  "credentials",
  "password",
  "passwd",
  "token",
  "tokens",
  "hardcoded credential",
  "env file",
  ".env",
  "dotenv",
];

function isEnvFile(basename: string): boolean {
  return basename === ".env" || /^\.env\.[a-z0-9.-]+$/.test(basename);
}

function isTemplateLikePath(parts: string[]): boolean {
  const haystack = parts.join(" ").toLowerCase();
  return TEMPLATE_MARKERS.some((m) => haystack.includes(m));
}

/**
 * Whether a path is a template/example rather than a real credential holder.
 *
 * Exported so the current-state predicate (Group B step 10) excludes the same
 * files detection excludes. A second list here would let `.env.example` be
 * ignored by resolution and flagged by detection, which is the disagreement
 * that lets a rule be cleared by one path and reported by the other.
 */
export function isTemplateLikeFilePath(path: string): boolean {
  return isTemplateLikePath(path.toLowerCase().split("/"));
}

/**
 * The binary-kind phrase vocabulary detection matches against.
 *
 * Exported for the step 10 eligibility guard. Detection matches these phrases as
 * whole words, through the same tokenizer every other vocabulary uses, so
 * "The project must be well documented" no longer parses as a `binary_denylist`
 * for the `document` kind - it parsed that way until docs/14 entry 80, and every
 * such rule then produced a real compliance violation for a `.doc` or `.pdf` file
 * merely existing.
 *
 * The guard still needs the vocabulary to re-check its own match, because a
 * guard that shares the parser's matching rule cannot catch the parser being
 * wrong about which family a rule belongs to. Sharing it is now safe in a way it
 * was not: both sides go through `phraseOccursAsWord`, which is the parser's own
 * matcher, so "shares the rule" no longer means "reimplements it".
 */
export const BINARY_PHRASE_VOCABULARY: ReadonlyArray<{ phrases: string[]; kinds: BinaryKind[] }> =
  BINARY_PHRASES;

/**
 * Whether `phrase` occurs in `text` as a standalone word rather than as a
 * substring of a longer word.
 *
 * Whole-word by token, which is the same rule `parseRuleIntents` applies to every
 * vocabulary. It used to be a separate regex with its own idea of a boundary, and
 * the guard in `foundation-predicates.ts` called *that* while the parser called
 * something else - so a guard whose entire job is to re-check the parser's family
 * decision was checking it against a different definition of "word", and could not
 * have caught a disagreement if there had been one.
 *
 * Two properties the earlier regex had and this keeps:
 *
 * - The sentence-final full stop does not hide the phrase. `documents.` tokenizes
 *   with the dot stripped, so "Do not commit any documents." is still a document
 *   denial. An earlier version excluded `.` from the boundary characters instead,
 *   which broke exactly that rule.
 * - A technology alias that is itself punctuation still matches. `c++`, `c#` and
 *   `.net` are single tokens because `+`, `#` and `.` are word characters to this
 *   tokenizer.
 *
 * One property it gains: inflection is folded on both sides, so `phraseOccursAsWord`
 *   answers true for `documents` against `document`. The vocabularies no longer
 *   need both numbers spelled out, and cannot disagree about them.
 *
 * The boundary is `[a-z0-9+#.]` rather than "not a Unicode letter or digit". For
 * the plain-word vocabularies this is equivalent; it differs only for non-ASCII
 * letters, which act as separators here.
 */
export function phraseOccursAsWord(text: string, phrase: string): boolean {
  return tokensContainPhrase(tokenizeRuleText(text), phrase);
}

// ---------------------------------------------------------------------------
// Bounded diff evidence.
//
// sync/capture already fetches each commit's changed files from
// `fetchGitHubCommitDetail` (the same endpoint Inspect's Code node uses). The
// per-file patch is capped with this exact limit (matching lib/engine/trace.ts
// PATCH_CAP_PER_FILE) before it is handed to the evaluators, kept in memory,
// and never persisted or logged with its content.
// ---------------------------------------------------------------------------

export const PATCH_CAP_PER_FILE = 1024;

export function capPatchPerFile(patch: string | null | undefined): string | null {
  if (!patch) return null;
  return patch.length > PATCH_CAP_PER_FILE ? patch.slice(0, PATCH_CAP_PER_FILE) : patch;
}

/**
 * True when a diff contains an added credential-style line (e.g.
 * `+API_KEY=...`, `+client_secret: ...`, `+GITHUB_TOKEN=...`). Only lines
 * that add a value are considered (`+` prefix, not the `+++ b/...` header);
 * a key name with no value is ignored. The name must be an actual credential
 * name (never a bare "key", so i18n keys like `key: "Save"` are safe), and
 * the value characters are never returned — only a boolean.
 *
 * `DATABASE_URL` is included because a connection string almost always embeds a
 * password, which makes it a credential in substance even though its name reads
 * as configuration (docs/14 #71). Only that one connection variable was added;
 * a speculative list of similar names was deliberately not (docs/14 #71).
 */
function isCredentialKeyName(name: string): boolean {
  return /(?:^|[-_.])(?:api[-_.]?key|apikey|client[-_.]?secret|secret|password|passwd|credential|database[-_.]?url|access[-_.]?token|refresh[-_.]?token|auth[-_.]?token|token|private[-_.]?key|privkey|oauth)(?:[-_.]|$)/i.test(
    name,
  );
}

export function hasCredentialAssignmentInDiff(patch: string): boolean {
  for (const line of patch.split("\n")) {
    const trimmed = line.trimStart();
    if (!trimmed.startsWith("+") || trimmed.startsWith("+++")) continue;
    const body = trimmed.slice(1);
    const match = body.match(/^\s*"?([A-Za-z0-9._-]+)"?\s*[:=]\s*"?\S+/);
    if (match && isCredentialKeyName(match[1])) return true;
  }
  return false;
}

/**
 * Credential evidence for one changed file. A file name is never proof that a
 * credential exists: the only signal that satisfies "don't commit real
 * credentials" with examined evidence is a credential assignment actually
 * present in the (already capped) diff. Banishing `.env` paths outright is a
 * file/path policy, not a credential finding, so it must not be smuggled in
 * here (docs/14 #67).
 */
function secretEvidenceForFile(file: string, diff?: string | null): { hit: boolean; ambiguous: boolean } {
  const parts = file.toLowerCase().split("/");
  const basename = parts[parts.length - 1] ?? "";
  const ext = extensionOf(file);
  if (ext === "pem" || ext === "key") return { hit: true, ambiguous: false };
  // A template/example path documents a value rather than committing one, so
  // it is exempt whatever its contents are. This is checked before the `.env`
  // and path heuristics so `config/example/.env` and `.env.example` are covered.
  if (isTemplateLikePath(parts)) return { hit: false, ambiguous: false };

  let ambiguous = false;
  for (const part of parts) {
    const bare = part.replace(/[-_]/g, "");
    if (SECRET_PREFIXES.some((p) => bare.startsWith(p))) {
      const cls = classifyFile(file);
      if (cls.technology) ambiguous = true; // could be code *about* secrets
      else return { hit: true, ambiguous: false };
    }
  }
  // An `.env`/`.env.*` basename carries no credential evidence of its own, so it
  // is never a finding on the strength of its name. It is still examined: only
  // the diff can establish that a real credential was committed. Placed after
  // the path-segment scan so `secrets/.env` still matches on its directory.
  if (isEnvFile(basename)) {
    if (diff && hasCredentialAssignmentInDiff(diff)) return { hit: true, ambiguous: false };
    return { hit: false, ambiguous: false };
  }
  // A credential assignment in the (already capped) diff is a positive breach
  // signal that file names alone cannot see: "test-secret.txt" containing
  // "+API_KEY=..." (docs/14 #66). The value is never echoed into a summary.
  if (diff && hasCredentialAssignmentInDiff(diff)) return { hit: true, ambiguous: false };
  if (ambiguous) return { hit: false, ambiguous: true };
  return { hit: false, ambiguous: false };
}

// ---------------------------------------------------------------------------
// Rule intent parsing.
// ---------------------------------------------------------------------------

export interface EvaluatorIntent {
  kind: "technology_allowlist" | "technology_denylist" | "binary_denylist" | "extension_denylist" | "secret_denylist" | "message_rule";
  allowedTechnologies: TechnologyId[];
  deniedTechnologies: TechnologyId[];
  binaryKinds: BinaryKind[];
  extensions: string[];
}

/**
 * One tokenizer for rule text, and therefore one definition of "a word in a rule".
 *
 * Every vocabulary check below - technologies, binary artifacts, credentials - goes
 * through this. That is the whole point: the engine used to have two matchers with
 * opposite behaviour, `includes` for the credential vocabulary and a word-boundary
 * regex for the binary one, and a rule could be classified by one and not the other
 * for no reason a reader could see. Two definitions of a word is how "token" came
 * to match inside "tokenizer" while "document" was carefully kept out of
 * "documented".
 *
 * ## What counts as part of a word
 *
 * `[a-z0-9+#.]`, and nothing else. `.` is kept so `.env` and `.docx` survive as
 * single tokens, and `+`/`#` so the technology aliases `c++` and `c#` do too.
 *
 * Trailing dots are stripped. Without that, the sentence-final full stop became
 * part of the token: `documents.` is not `documents`, so "Do not commit any
 * documents." would stop being a document denial - the exact regression the
 * word-boundary regex had been written to avoid, reintroduced through the
 * tokenizer. Stripping from the right only, because a *leading* dot is
 * meaningful: `.env` must not degrade into `env`.
 */
function tokenizeRuleText(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter(Boolean)
    .map((token) => token.replace(/\.+$/, ""));
}

/**
 * The singular of a token, so a vocabulary entry matches the word the user wrote.
 *
 * The two vocabularies previously disagreed about this too: the credential list
 * spelled out both `password` and `passwords` because a substring match covered
 * the plural for free, while the binary list had to list `document` and
 * `documents` by hand. Folding inflection once means neither list has to, and a
 * new entry cannot be added in a form that silently fails to match its own
 * plural.
 *
 * ## Why `-es` is only stripped in some cases
 *
 * The obvious rule - "strip `es`, else strip `s`" - is wrong for the most common
 * plural in English. `files` ends in `es`, and stripping two characters turns it
 * into `fil`, which then fails to match the singular `file` that the *other* side
 * of the comparison keeps intact. That is not a hypothetical: it is why
 * "Env files are stored in the vault" stopped being read as a credential rule
 * while "env file" was in the vocabulary the whole time. The two sides of a
 * symmetric fold still have to fold to the same thing, and a rule that folds
 * some plurals by two characters and others by one folds the list and the rule
 * differently.
 *
 * So `-es` is stripped only after `s`, `x`, `z`, `ch` or `sh`, which is where
 * English actually keeps the extra syllable: `boxes`, `matches`, `classes`,
 * `dishes`. Everything else takes the plain `-s`.
 *
 * Irregular Latinate plurals are not folded: `licenses` becomes `licens`, not
 * `license`. No vocabulary entry needs it, and guessing at them would mean
 * carrying a second list of exceptions next to a list that exists to remove
 * them.
 *
 * `-ss` is excluded so `class` is not read as `cla`, and nothing is stripped
 * from a token too short to carry the ending safely. A word that merely *contains*
 * a credential term - `tokenizer`, `passwordless`, `secretary` - is left alone,
 * which is the whole point of moving off `includes`.
 */
function singularToken(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("es")) {
    const stem = token.slice(0, -2);
    // The syllable English keeps the `e` for. `files` is not one of them.
    if (/(?:s|x|z|ch|sh)$/.test(stem)) return stem;
  }
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

/**
 * Whether `tokens` contains `phrase` as a run of whole words.
 *
 * A run, not a substring: `api key` is two tokens and has to appear as two
 * adjacent ones, and `document` has to be a token of its own rather than the
 * opening of `documented`. Both sides are folded through `singularToken`, so
 * "passwords" answers to `password` in either direction.
 */
function tokensContainPhrase(tokens: string[], phrase: string): boolean {
  const wanted = tokenizeRuleText(phrase).map(singularToken);
  if (wanted.length === 0 || wanted.length > tokens.length) return false;

  const folded = tokens.map(singularToken);
  const first = wanted[0];
  for (let start = 0; start + wanted.length <= folded.length; start += 1) {
    if (folded[start] !== first) continue;
    let matched = true;
    for (let offset = 1; offset < wanted.length; offset += 1) {
      if (folded[start + offset] !== wanted[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

/**
 * Whether any phrase of a vocabulary occurs as whole words in `tokens`.
 *
 * The single vocabulary matcher. Both the binary and the credential lists call it,
 * so a rule cannot be classified by one vocabulary on whole-word terms and by the
 * other on substring terms - which is what let `token` match inside `tokenizer`
 * and put the engine into `secret_denylist` for a rule about text processing.
 */
function hasPhraseTokens(tokens: string[], phrases: readonly string[]): boolean {
  return phrases.some((phrase) => tokensContainPhrase(tokens, phrase));
}

function ruleTokens(rule: string): string[] {
  return tokenizeRuleText(rule);
}

function textOf(tokens: string[]): string {
  return ` ${tokens.join(" ")} `;
}

const ONLY_RESTRICTION = /(?:\s|^)(?:only|exclusively|solely|purely)(?:\s|$)/;
const FORBID_RESTRICTION =
  /(?:\s|^)(?:no|never|avoid|without)(?:\s|$)|(?:\s|^)(?:do|does|did)\s+not(?:\s|$)|(?:\s|^)(?:must|shall|should|can|could|will|would)\s+not(?:\s|$)|(?:\s|^)don'?t(?:\s|$)|(?:\s|^)ban(?:ning)?(?:\s|$)|forbid|prohibit|disallow|\bnot use\b|\bnot allowed\b/;
const MUST_USE_RESTRICTION =
  /(?:must|should|has to|have to)\s+(?:use|be|be written|be built)|written in|written with|written using|built in|developed in|using\s+\w+\s+for/;

export function parseRuleIntents(rule: string): EvaluatorIntent[] {
  const lower = rule.toLowerCase();
  const tokens = ruleTokens(rule);
  const text = textOf(tokens);

  const intents: EvaluatorIntent[] = [];

  // Technology mentions.
  const mentioned = new Set<TechnologyId>();
  for (const alias of TECH_ALIASES) {
    for (const phrase of alias.phrases) {
      if (phrase.includes(" ") ? text.includes(` ${phrase} `) : tokens.includes(phrase)) {
        mentioned.add(alias.id);
        break;
      }
    }
  }

  const hasOnly = ONLY_RESTRICTION.test(lower);
  const hasForbid = FORBID_RESTRICTION.test(text);
  const hasMustUse = MUST_USE_RESTRICTION.test(lower);

  if (mentioned.size > 0) {
    if (hasOnly) {
      intents.push({ kind: "technology_allowlist", deniedTechnologies: [], binaryKinds: [], extensions: [], allowedTechnologies: [...mentioned] });
    } else if (hasForbid) {
      intents.push({ kind: "technology_denylist", allowedTechnologies: [], binaryKinds: [], extensions: [], deniedTechnologies: [...mentioned] });
    } else if (hasMustUse) {
      intents.push({ kind: "technology_allowlist", deniedTechnologies: [], binaryKinds: [], extensions: [], allowedTechnologies: [...mentioned] });
    }
  }

  // Explicit extension denials: "no .docx", "no .py files".
  if (hasForbid) {
    const explicit = [...new Set(tokens.filter((t) => t.startsWith(".") && /^\.[a-z0-9]+$/.test(t)).map((t) => t.slice(1)))];
    if (explicit.length > 0) {
      intents.push({ kind: "extension_denylist", allowedTechnologies: [], deniedTechnologies: [], binaryKinds: [], extensions: explicit });
    }
  }

  // Binary artifact denials: "no binary files", "no documents in the repo".
  //
  // One intent for the whole vocabulary, not one per matching entry. A rule that
  // names two kinds ("no binary documents") matched two entries and produced two
  // `binary_denylist` intents whose verdicts disagreed about what the rule
  // forbade - one claiming every binary kind, the other only documents. The
  // aggregate was still right, but the recorded proof described a broader rule
  // than the user wrote. The kinds are unioned, which is the faithful reading:
  // the rule denies what each of its own words denies.
  const binaryKinds = new Set<BinaryKind>();
  for (const bin of BINARY_PHRASES) {
    if (hasPhraseTokens(tokens, bin.phrases)) {
      for (const kind of bin.kinds) binaryKinds.add(kind);
    }
  }
  if (binaryKinds.size > 0) {
    intents.push({
      kind: "binary_denylist",
      allowedTechnologies: [],
      deniedTechnologies: [],
      binaryKinds: [...binaryKinds],
      extensions: [],
    });
  }

  // Secret / credential denial: "never commit api keys", "no hardcoded secrets".
  //
  // Whole-word matching, the same as every other vocabulary. This was the last
  // `includes` in the parser, and it put `secret_denylist` on rules that have
  // nothing to do with credentials: "token" matched inside "tokenizer",
  // "password" inside "passwordless", "secret" inside "secretary". A decidable
  // family then ran a credential scan the user never asked for, and the rows it
  // opened were about files the rule never mentioned.
  //
  // The safety argument that kept `includes` - that missing a credential phrase
  // stops a secrets rule being scanned as a secrets rule - is now held by
  // `singularToken` instead: a plural or an inflection still matches, so
  // "passwords", "tokens" and "apikeys" all still resolve to `secret_denylist`.
  // What is given up is matching a credential term *inside an unrelated longer
  // word*, which was never a secrets rule to begin with.
  if (hasPhraseTokens(tokens, SECRET_PHRASES)) {
    intents.push({ kind: "secret_denylist", allowedTechnologies: [], deniedTechnologies: [], binaryKinds: [], extensions: [] });
  }

  // Commit-message convention: "use conventional commits".
  if (/conventional commit/i.test(lower) || (/commit message/i.test(lower) && /convention|prefix/i.test(lower))) {
    intents.push({ kind: "message_rule", allowedTechnologies: [], deniedTechnologies: [], binaryKinds: [], extensions: [] });
  }

  return intents;
}

// ---------------------------------------------------------------------------
// Per-commit evaluation.
// ---------------------------------------------------------------------------

const CONVENTIONAL_PREFIX =
  /^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([a-z0-9-]+\))?!?: /;

export interface IntentVerdict {
  verdict: FoundationVerdict;
  summary: string;
  matchedFiles: string[];
}

/** A path the evaluators reason about, with the provenance of the path. */
interface EvaluableFile {
  path: string;
  /** Set when the path is the destination of a move, for honest summaries. */
  renamedFrom?: string;
}

/**
 * The files an "added something" intent may reason about.
 *
 * Without GitHub's per-file status the only signal Veben had was the path
 * itself, so a `git rm secret.py` was read as "added secret.py" and flagged a
 * technology rule (docs/20 Group A step 3). The rules are:
 *
 *   removed / unchanged  excluded - nothing was added; these commits are not
 *                        evidence of a breach in either direction
 *   dir                  excluded - a directory carries no content and no
 *                        extension, so classifying it would invent a signal
 *   renamed / copied     evaluated on the path the file now occupies (that is
 *                        what the repository holds), with the origin kept only
 *                        so the summary can name it
 *   added / modified /   evaluated normally
 *   changed
 *
 * A rename is deliberately NOT re-evaluated on its origin path: the file
 * already existed, so re-flagging it would report a pre-existing condition as
 * a new breach.
 */
function filesAddedBy(commit: ScannableCommit): EvaluableFile[] {
  const detail = commit.changedFileInfo;
  if (!detail) {
    // No per-file status was reported: the caller's list is all we have, and
    // treating it as additions is the historical contract.
    return (commit.changedFiles ?? []).filter(Boolean).map((path) => ({ path }));
  }
  const out: EvaluableFile[] = [];
  for (const f of detail) {
    if (!f?.filename) continue;
    if (f.status === "removed" || f.status === "unchanged") continue;
    if (f.type === "dir") continue;
    out.push(
      f.status === "renamed" && f.previousFilename
        ? { path: f.filename, renamedFrom: f.previousFilename }
        : { path: f.filename },
    );
  }
  return out;
}

/**
 * True when this commit's changed files were actually examined. See
 * `ScannableCommit.fileEvidenceFetched`.
 */
function fileEvidenceExamined(commit: ScannableCommit): boolean {
  return commit.fileEvidenceFetched === undefined ? true : commit.fileEvidenceFetched;
}

/** Human phrasing for a file in a summary ("src/a.py", "src/a.py, moved from old/a.py"). */
function describeFile(file: EvaluableFile): string {
  return file.renamedFrom ? `${file.path} (moved from ${file.renamedFrom})` : file.path;
}

function evaluateIntentForCommit(intent: EvaluatorIntent, commit: ScannableCommit): IntentVerdict {
  // A commit-message rule is decidable from the message alone, so a missing
  // file list must not downgrade it.
  if (intent.kind !== "message_rule" && !fileEvidenceExamined(commit)) {
    return {
      verdict: "insufficient",
      summary: "the changed files of this commit were not examined, so no add-intent signal is available.",
      matchedFiles: [],
    };
  }

  const files = intent.kind === "message_rule" ? [] : filesAddedBy(commit);
  switch (intent.kind) {
    case "technology_allowlist": {
      const allowed = new Set(intent.allowedTechnologies);
      const foreign: EvaluableFile[] = [];
      let ambiguous = false;
      for (const file of files) {
        const cls = classifyFile(file.path);
        if (cls.technology) {
          if (!allowed.has(cls.technology)) foreign.push(file);
        } else if (cls.binaryKind) {
          foreign.push(file); // a binary artifact is not the allowed language
        } else if (cls.neutral) {
          ambiguous = true; // config/markup/data: not detectable from path alone
        }
      }
      if (foreign.length > 0) {
        return {
          verdict: "violated",
          summary: `added files outside the allowed technology (${intent.allowedTechnologies.join(", ")}): ${foreign.map(describeFile).join(", ")}.`,
          matchedFiles: foreign.map((f) => f.path),
        };
      }
      if (ambiguous) {
        return {
          verdict: "insufficient",
          summary: `changed non-code files that cannot be classified as the allowed technology from paths alone.`,
          matchedFiles: [],
        };
      }
      return { verdict: "satisfied", summary: "no added file contradicts the allowed technology.", matchedFiles: [] };
    }
    case "technology_denylist": {
      const denied = new Set(intent.deniedTechnologies);
      const bad: EvaluableFile[] = [];
      for (const file of files) {
        const cls = classifyFile(file.path);
        if (cls.technology && denied.has(cls.technology)) bad.push(file);
      }
      if (bad.length > 0) {
        return {
          verdict: "violated",
          summary: `added prohibited code files (${intent.deniedTechnologies.join(", ")}): ${bad.map(describeFile).join(", ")}.`,
          matchedFiles: bad.map((f) => f.path),
        };
      }
      return { verdict: "satisfied", summary: "no added file is written in a prohibited language.", matchedFiles: [] };
    }
    case "binary_denylist": {
      const denied = new Set(intent.binaryKinds);
      const bad: EvaluableFile[] = [];
      for (const file of files) {
        const cls = classifyFile(file.path);
        if (cls.binaryKind && denied.has(cls.binaryKind)) bad.push(file);
      }
      if (bad.length > 0) {
        return {
          verdict: "violated",
          summary: `added disallowed binary files: ${bad.map(describeFile).join(", ")}.`,
          matchedFiles: bad.map((f) => f.path),
        };
      }
      return { verdict: "satisfied", summary: "no disallowed binary files were added.", matchedFiles: [] };
    }
    case "extension_denylist": {
      const denied = new Set(intent.extensions);
      const bad: EvaluableFile[] = [];
      for (const file of files) {
        if (denied.has(extensionOf(file.path))) bad.push(file);
      }
      if (bad.length > 0) {
        return {
          verdict: "violated",
          summary: `added files with a forbidden extension (${[...denied].join(", ")}): ${bad.map(describeFile).join(", ")}.`,
          matchedFiles: bad.map((f) => f.path),
        };
      }
      return { verdict: "satisfied", summary: "no added file has a forbidden extension.", matchedFiles: [] };
    }
    case "secret_denylist": {
      const bad: EvaluableFile[] = [];
      let undecidable = false;
      for (const file of files) {
        const ev = secretEvidenceForFile(file.path, commit.changedFileDiffs?.[file.path] ?? null);
        if (ev.hit && !ev.ambiguous) bad.push(file);
        else if (ev.ambiguous) undecidable = true;
      }
      if (bad.length > 0) {
        return {
          verdict: "violated",
          summary: "committed files that look like real credentials: " + bad.map(describeFile).join(", ") + ".",
          matchedFiles: bad.map((f) => f.path),
        };
      }
      if (undecidable) {
        return { verdict: "insufficient", summary: "changed a file whose name hints at secrets but could be code about secrets.", matchedFiles: [] };
      }
      return { verdict: "satisfied", summary: "no committed file looks like a real credential.", matchedFiles: [] };
    }
    case "message_rule": {
      if (!CONVENTIONAL_PREFIX.test(commit.message)) {
        return {
          verdict: "violated",
          summary: `the commit message "${commit.message.slice(0, 120)}" does not follow Conventional Commits.`,
          matchedFiles: [],
        };
      }
      return { verdict: "satisfied", summary: "the commit message follows Conventional Commits.", matchedFiles: [] };
    }
    default:
      return { verdict: "insufficient", summary: "no deterministic evaluator covers this rule intent.", matchedFiles: [] };
  }
}

const WORST = { satisfied: 0, insufficient: 1, violated: 2 } as const;

function worstVerdict(a: FoundationVerdict, b: FoundationVerdict): FoundationVerdict {
  return WORST[a] >= WORST[b] ? a : b;
}

// ---------------------------------------------------------------------------
// Rule-level evaluation.
// ---------------------------------------------------------------------------

export function evaluateRuleDeterministic(rule: string, commits: ScannableCommit[]): RuleResult {
  const intents = parseRuleIntents(rule);
  if (intents.length === 0) {
    return {
      foundationId: "",
      rule,
      verdict: "insufficient",
      method: "deterministic",
      summary: "This rule is not covered by Veben's deterministic evaluators, so it cannot be verified without a model.",
      evidence: {
        evaluator: "none",
        summary: "The rule text does not map to any deterministic evaluator vocabulary.",
        // No evaluator ran, so nothing introduced anything.
        firstBreachCommitSha: null,
        // The whole window is passed on purpose, and only here: with no
        // deterministic intent nothing can narrow the sample, so the model is
        // the only decider and needs the full metadata context. This is not the
        // removed satisfied-path fallback, which attached the entire window to
        // a verdict that nothing in the window had motivated.
        commits: commits.map(toEvidenceCommit),
        matchedFiles: [],
        commitSha: "",
      },
    };
  }

  // Evaluate every (intent, commit) pair; a rule result is the worst verdict
  // across both dimensions. Violated always wins; satisfied is only claimed
  // when no intent was ambiguous on any commit.
  let verdict: FoundationVerdict = "satisfied";
  let summary = "";
  const matchedFiles = new Set<string>();
  const flagged = new Set<string>(); // shas of commits that motivated the verdict
  const undecidedShas: string[] = [];
  const unexaminedShas: string[] = [];
  const partSummaries: string[] = [];

  for (const commit of commits) {
    let commitVerdict: FoundationVerdict = "satisfied";
    const commitFiles = new Set<string>();
    const commitParts: string[] = [];
    // A rule that inspects changed files cannot be answered from a commit whose
    // file list was never fetched. Record the sha so the caller can tell "the
    // window could not see this" apart from "the window saw it and it was
    // ambiguous", and refuse to let the gap be filled by a guess.
    if (intents.some((i) => i.kind !== "message_rule") && !fileEvidenceExamined(commit)) {
      unexaminedShas.push(commit.sha);
    }
    for (const intent of intents) {
      const r = evaluateIntentForCommit(intent, commit);
      commitVerdict = worstVerdict(commitVerdict, r.verdict);
      r.matchedFiles.forEach((f) => commitFiles.add(f));
      if (r.summary) commitParts.push(r.summary);
    }
    if (commitVerdict === "insufficient") undecidedShas.push(commit.sha);
    if (commitVerdict === "violated") {
      flagged.add(commit.sha);
      commitFiles.forEach((f) => matchedFiles.add(f));
    }
    if (commitVerdict === "satisfied" || commitVerdict === "violated") {
      // The last evaluator that spoke for this commit: earlier intents may have
      // returned no summary, so the tail is the one that decided the commit.
      // (This used to be `Math.min(len - 1, 0)`, which always resolved to index
      // 0 and reported a satisfied intent's sentence for a violation.)
      partSummaries.push(commitParts[commitParts.length - 1] ?? "");
    }
    verdict = worstVerdict(verdict, commitVerdict);
  }

  if (verdict === "violated") {
    summary = summary || `A recent commit breaches the rule "${rule}".`;
  } else if (verdict === "insufficient") {
    summary = "The changed signals are not enough to confirm whether this rule was breached. ";
    if (unexaminedShas.length > 0) {
      summary += `${unexaminedShas.length} of ${commits.length} sampled commits were not examined at file level, so this rule could not be decided.`;
    }
  } else {
    summary = "No committed change breaches this rule.";
  }

  const relevantCommits = commits.filter((c) => flagged.has(c.sha) || undecidedShas.includes(c.sha)).map(toEvidenceCommit);

  return {
    foundationId: "",
    rule,
    verdict,
    method: "deterministic",
    summary,
    evidence: {
      evaluator: intents.map((i) => i.kind).join("+"),
      // Every decided commit contributes its own sentence. The previous
      // `.slice(0, 3)` silently dropped the commits that came after the third,
      // so the stored evidence contradicted the stored verdict.
      summary: partSummaries.filter(Boolean).join(" "),
      // No fallback to the whole window. `commits` lists the commits whose
      // signals *motivated* the verdict, so a satisfied verdict carries none:
      // nothing in the window argued for the rule being kept. The previous
      // fallback wrote all 25 sampled commits into every satisfied result,
      // which is both misleading and the reason a satisfied scan looked like
      // a detected one to anything reading `evidence.commits` (docs/20
      // Group A.1). What the window actually lacked is already recorded
      // honestly by `unexaminedCommits`, and the per-commit sentences stay
      // in `summary`.
      commits: relevantCommits,
      matchedFiles: [...matchedFiles],
      commitSha: commits.find((c) => flagged.has(c.sha))?.sha ?? "",
      // Only a real violation has an anchor. A satisfied or undecided result has
      // no breach to point at, and writing the newest examined commit would put
      // a plausible sha in a proof column that is supposed to hold proof.
      firstBreachCommitSha:
        verdict === "violated" ? findIntroducingCommit(commits, matchedFiles) : null,
      ...(unexaminedShas.length > 0 ? { unexaminedCommits: unexaminedShas } : {}),
    },
  };
}

function toEvidenceCommit(c: ScannableCommit): RuleEvidenceCommit {
  return { sha: c.sha, message: c.message, changedFiles: (c.changedFiles ?? []).filter(Boolean) };
}

/**
 * The oldest examined commit that added one of the offending paths.
 *
 * `commits` arrives newest-first (GitHub's commits endpoint; `capture.ts` relies
 * on the same order when it reads `commitRows[0]` as the tip), so "oldest" is
 * the last match in array order. The order is a property of the caller rather
 * than of this type, so the direction is pinned by a test rather than assumed
 * here.
 *
 * Only `status: "added"` counts. A commit that *modified* the file did not
 * introduce it, and a rename did not create it - the file already existed under
 * its previous name. Anchoring on those would put the anchor after the breach in
 * exactly the way this function exists to prevent.
 */
function findIntroducingCommit(
  commits: ScannableCommit[],
  matchedFiles: ReadonlySet<string>,
): string | null {
  if (matchedFiles.size === 0) return null;
  for (let i = commits.length - 1; i >= 0; i -= 1) {
    const commit = commits[i];
    // No per-file status means every entry is only a path, and a path cannot
    // distinguish "added" from "modified". Guessing here is what produced the
    // anchor on a branch the project does not ship.
    if (!commit.changedFileInfo) continue;
    const added = commit.changedFileInfo.some(
      (f) => f?.filename && f.status === "added" && matchedFiles.has(f.filename),
    );
    if (added) return commit.sha;
  }
  return null;
}