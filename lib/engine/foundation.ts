import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { foundations, foundationViolations, projects, workspaces } from "@/lib/db/schema";
import { getUserEmailById } from "@/lib/supabase/admin";
import { sendSystemAlertEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/utils/app-url";

export type FoundationMatchKind = "message" | "path";

export interface FoundationMatch {
  kind: FoundationMatchKind;
  matched: string;
}

export interface ScannableCommit {
  sha: string;
  message: string;
  changedFiles?: string[] | null;
}

export interface FoundationScanResult {
  ok: boolean;
  violations: number;
}

const STOPWORDS = new Set([
  "about",
  "across",
  "after",
  "again",
  "against",
  "all",
  "almost",
  "also",
  "always",
  "among",
  "and",
  "another",
  "any",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "before",
  "being",
  "between",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "for",
  "from",
  "had",
  "has",
  "have",
  "having",
  "into",
  "is",
  "it",
  "its",
  "may",
  "more",
  "must",
  "never",
  "no",
  "not",
  "of",
  "off",
  "on",
  "only",
  "or",
  "our",
  "should",
  "so",
  "some",
  "than",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "to",
  "too",
  "up",
  "very",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "while",
  "who",
  "will",
  "with",
  "would",
  "you",
  "your",
]);

export function extractKeywords(rule: string): string[] {
  const tokens = rule.toLowerCase().split(/[^a-z0-9]+/);
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const token of tokens) {
    if (token.length < 3 || STOPWORDS.has(token) || seen.has(token)) continue;
    seen.add(token);
    keywords.push(token);
  }
  return keywords;
}

export function matchFoundationRule(
  rule: string,
  message: string,
  changedFiles: string[] = [],
): FoundationMatch[] {
  const keywords = extractKeywords(rule);
  if (keywords.length === 0) return [];

  const matches: FoundationMatch[] = [];
  if (keywords.some((k) => message.toLowerCase().includes(k))) {
    matches.push({ kind: "message", matched: message });
  }
  for (const file of changedFiles) {
    if (keywords.some((k) => file.toLowerCase().includes(k))) {
      matches.push({ kind: "path", matched: file });
    }
  }
  return matches;
}

export async function evaluateFoundationRules(
  projectId: string,
  commits: ScannableCommit[],
  snapshotId?: string,
): Promise<{ violations: number }> {
  if (commits.length === 0) return { violations: 0 };

  const rules = await db
    .select()
    .from(foundations)
    .where(and(eq(foundations.projectId, projectId), eq(foundations.isActive, true)));
  if (rules.length === 0) return { violations: 0 };

  const values: (typeof foundationViolations.$inferInsert)[] = [];
  for (const commit of commits) {
    for (const rule of rules) {
      const matches = matchFoundationRule(rule.rule, commit.message, commit.changedFiles ?? []);
      for (const match of matches) {
        values.push({
          projectId,
          foundationId: rule.id,
          snapshotId: snapshotId ?? null,
          commitSha: commit.sha,
          matchKind: match.kind,
          matched: match.matched,
          rule: rule.rule,
        });
      }
    }
  }
  if (values.length === 0) return { violations: 0 };

  const inserted = await db
    .insert(foundationViolations)
    .values(values)
    .onConflictDoNothing()
    .returning({ id: foundationViolations.id });

  return { violations: inserted.length };
}

/**
 * Flag-only evaluation. Foundation scanning must never block the capture,
 * sync, or webhook flow that triggered it.
 */
export async function scanFoundationSafely(
  projectId: string,
  commits: ScannableCommit[],
  snapshotId?: string,
): Promise<FoundationScanResult> {
  try {
    const result = await evaluateFoundationRules(projectId, commits, snapshotId);
    if (result.violations > 0) {
      await notifyOwnerOfNewViolations(projectId, result.violations);
    }
    return { ok: true, violations: result.violations };
  } catch {
    return { ok: false, violations: 0 };
  }
}

/** Resolve the workspace owner's email and send the alert; never throws. */
async function notifyOwnerOfNewViolations(projectId: string, count: number) {
  try {
    const [project] = await db
      .select({ workspaceId: projects.workspaceId, name: projects.name })
      .from(projects)
      .where(eq(projects.id, projectId));
    if (!project) return;
    const [workspace] = await db
      .select({ ownerId: workspaces.ownerId })
      .from(workspaces)
      .where(eq(workspaces.id, project.workspaceId));
    if (!workspace) return;
    const email = await getUserEmailById(workspace.ownerId);
    if (!email) return;
    await sendSystemAlertEmail({
      to: email,
      title: "Foundation policy violation detected",
      summary:
        `${count} new Foundation violation${count === 1 ? "" : "s"} ` +
        `detected for project "${project.name}". Recent commits matched one or ` +
        `more of its Foundation rules. Review the committed intent so drift is ` +
        `caught before it compounds.`,
      actionUrl: `${getAppUrl()}/drift?project=${encodeURIComponent(projectId)}`,
      actionLabel: "Review violations",
    });
  } catch {
    // Alerting is best-effort and must never affect the scan result.
  }
}