/**
 * Inspect Causal Trace builder (Phase 2, docs/15 §3.3).
 *
 * Trace taxonomy (user-approved, Phase 2 prep):
 *   Intent → Reason/Evidence → Code → Deployment → Runtime Error
 *
 * - Intent:          best-matching Blueprint line (read-only similarity).
 * - Reason/Evidence: the commit message + author. The message is evidence of
 *   intent, never described as "the exact prompt". When absent, the trace
 *   explicitly reports "No prompt evidence captured."
 * - Code:            GitHub commit file changes with capped patch excerpts.
 * - Deployment:      Vercel production/preview deployment matching the commit.
 * - Runtime Error:   Sentry error groups whose release matches the commit SHA.
 *
 * The Deviation algorithm itself is NOT modified in Phase 2.
 */

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  blueprints,
  commits,
  connectorCredentials,
  deployments,
  deviations,
  errorGroups,
  projects,
  snapshots,
} from "@/lib/db/schema";
import { semanticSimilarity } from "@/lib/ai/deviation";
import { fetchGitHubCommitDetail } from "@/lib/connectors/github";
import { GitHubRepoUrlSchema } from "@/lib/connectors/schemas";
import { decryptSecret } from "@/lib/connectors/credentials";
import { findShaMatch, shaMatches } from "@/lib/utils/sha-match";

export interface TraceItem {
  label: string;
  value: string;
  href?: string | null;
}

/** A single node in the causal trace (stored in inspections.trace_graph). */
export interface TraceNode {
  key: "intent" | "reason" | "code" | "deployment" | "runtime";
  label: string;
  status: "ok" | "empty" | "warning" | "info";
  description: string;
  detail?: Record<string, unknown> | null;
  items?: TraceItem[];
}

export interface TraceResult {
  nodes: TraceNode[];
  commitSha: string | null;
  deviationId: string | null;
}

const PATCH_CAP_PER_FILE = 1024;

function capPatch(patch: string | null): string | null {
  if (!patch) return null;
  return patch.length > PATCH_CAP_PER_FILE ? patch.slice(0, PATCH_CAP_PER_FILE) : patch;
}

function bestMatchingLine(blueprint: string, commitMessage: string) {
  const lines = blueprint
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  let best: { line: string; score: number } | null = null;
  for (const line of lines) {
    const res = semanticSimilarity(line, commitMessage);
    if (res && (!best || res.similarity > best.score)) best = { line, score: res.similarity };
  }
  return best;
}

/** Build the causal trace for a project, preferring the given deviation/snapshot. */
export async function buildTrace(
  projectId: string,
  deviationId?: string | null,
  commitShaArg?: string | null,
): Promise<TraceResult | null> {
  const project = (await db.select().from(projects).where(eq(projects.id, projectId)).limit(1))[0];
  if (!project) return null;

  const devRow = deviationId
    ? (await db.select().from(deviations).where(eq(deviations.id, deviationId)).limit(1))[0]
    : undefined;
  let snapshot = devRow
    ? (await db.select().from(snapshots).where(eq(snapshots.id, devRow.snapshotId)).limit(1))[0]
    : undefined;
  // When the trace is rooted at a specific commit (per-row Inspect in Drift /
  // As-Built) and no deviation/snapshot is available, find the latest snapshot
  // taken for that commit so the trace can still be built.
  if (!snapshot && commitShaArg) {
    snapshot = (
      await db
        .select()
        .from(snapshots)
        .where(and(eq(snapshots.projectId, projectId), eq(snapshots.commitSha, commitShaArg), eq(snapshots.source, "production")))
        .orderBy(desc(snapshots.capturedAt))
        .limit(1)
    )[0];
  }
  const commitSha = snapshot?.commitSha || commitShaArg || null;

  const blueprint = (
    await db
      .select()
      .from(blueprints)
      .where(eq(blueprints.projectId, projectId))
      .orderBy(desc(blueprints.version))
      .limit(1)
  )[0] ?? null;

  // Commit lookup by full/short SHA: fetch the project's stored commits and
  // select the unique unambiguous match (case-insensitive, prefix semantics).
  const commitCandidates = commitSha
    ? await db.select().from(commits).where(eq(commits.projectId, projectId)).orderBy(desc(commits.committedAt)).limit(50)
    : [];
  const commitShaRow = commitSha ? findShaMatch(commitSha, commitCandidates.map((c) => c.sha)) : null;
  const commitRow = commitShaRow
    ? commitCandidates.find((c) => c.sha === commitShaRow)
    : undefined;

  const deploymentRows = commitSha
    ? (
        await db
          .select()
          .from(deployments)
          .where(eq(deployments.projectId, projectId))
          .orderBy(desc(deployments.deployedAt))
          .limit(25)
      )
        .filter((d) => d.commitSha && shaMatches(commitSha, d.commitSha))
        .slice(0, 3)
    : [];

  const runtimeRows = commitSha
    ? (
        await db
          .select()
          .from(errorGroups)
          .where(eq(errorGroups.projectId, projectId))
          .orderBy(desc(errorGroups.lastSeenAt))
          .limit(25)
      )
        .filter((g) => g.release && shaMatches(commitSha, g.release))
        .slice(0, 10)
    : [];

  // Intent node: best-matching Blueprint line against the commit message.
  const referenceMessage = commitRow?.message ?? null;
  const intentNode = (() => {
    if (!blueprint) {
      return {
        key: "intent" as const,
        label: "Intent",
        status: "info" as const,
        description: "No Blueprint is locked yet, so there is no intended behavior to compare against.",
      };
    }
    if (!referenceMessage) {
      return {
        key: "intent" as const,
        label: "Intent",
        status: "info" as const,
        description: "Blueprint locked, but no commit is linked to this trace.",
      };
    }
    const best = bestMatchingLine(blueprint.content, referenceMessage);
    if (!best) {
      return {
        key: "intent" as const,
        label: "Intent",
        status: "warning" as const,
        description: "No blueprint line meaningfully matched the commit evidence.",
      };
    }
    return {
      key: "intent" as const,
      label: "Intent",
      status: "ok" as const,
      description: "Best-matching Blueprint line for this implementation.",
      detail: { blueprintVersion: blueprint.version, matchScore: Math.round(best.score * 100) },
      items: [{ label: "Blueprint statement", value: best.line }],
    };
  })();

  // Reason/Evidence node: commit message, author, link. The commit message is
  // the stated reason for a change — NEVER the exact prompt. Prompt/reasoning
  // evidence is attached manually per inspection; until then the node states
  // so explicitly, whether or not a commit exists.
  const reasonItems: TraceItem[] = [];
  if (commitRow) {
    reasonItems.push({ label: "Commit message", value: commitRow.message });
    reasonItems.push({ label: "Commit", value: commitRow.sha });
    if (commitRow.author) reasonItems.push({ label: "Author", value: commitRow.author });
    if (commitRow.rawUrl) reasonItems.push({ label: "Source", value: commitRow.rawUrl, href: commitRow.rawUrl });
  }
  reasonItems.push({ label: "Prompt evidence", value: "No prompt evidence captured." });
  const reasonNode: TraceNode = {
    key: "reason",
    label: "Reason / Evidence",
    status: commitRow ? "ok" : "empty",
    description: commitRow
      ? "The commit linked to this snapshot and the surrounding evidence."
      : "This trace has no commit evidence. When the pipeline cannot capture the original prompt, it reports that explicitly.",
    items: reasonItems,
  };

  // Code node: GitHub commit detail (files + capped patch excerpts).
  const codeItems: TraceItem[] = [];
  if (commitRow && project.repoUrl) {
    const repo = GitHubRepoUrlSchema.safeParse(project.repoUrl);
    if (repo.success) {
      const creds = (
        await db.select().from(connectorCredentials).where(eq(connectorCredentials.workspaceId, project.workspaceId)).limit(1)
      )[0];
      let token = "";
      if (creds) {
        try {
          token = await decryptSecret(creds.accessToken);
        } catch {}
      }
      if (token) {
        try {
          const files = await fetchGitHubCommitDetail(token, repo.data, commitRow.sha);
          for (const file of files) {
            const patch = capPatch(file.patch);
            codeItems.push({
              label: file.filename,
              value: `${file.additions} added, ${file.deletions} removed${patch ? ` — ${patch.slice(0, 160)}` : ""}`,
            });
            codeItems.push({ label: "Diff", value: patch ? `\`\`\`diff\n${patch}\n\`\`\`` : "No patch available." });
          }
        } catch {
          codeItems.push({ label: "Unavailable", value: "Could not fetch commit details (rate limit or token issue)." });
        }
      }
    }
  }
  const codeNode: TraceNode = {
    key: "code",
    label: "Code",
    status: codeItems.length > 0 ? "ok" : "info",
    description: "Files changed by this commit, with diff excerpts.",
    items: codeItems.length > 0 ? codeItems : [{ label: "Unavailable", value: "No stored commit to inspect." }],
  };

  // Deployment node.
  const deploymentNode: TraceNode = {
    key: "deployment",
    label: "Deployment",
    status: deploymentRows.length > 0 ? "ok" : "empty",
    description:
      deploymentRows.length > 0
        ? "Vercel deployments tied to this commit."
        : "No Vercel deployment matched this commit. Connect Vercel and enable webhooks.",
    items: deploymentRows.map((d) => ({
      label: `${d.environment ?? "—"} | ${d.state} | ${d.deployedAt ? d.deployedAt.toISOString().slice(0, 10) : "—"}`,
      value: d.url || d.externalId,
      href: d.url || null,
    })),
  };

  // Runtime Error node.
  const runtimeNode: TraceNode = {
    key: "runtime",
    label: "Runtime Error",
    status: runtimeRows.length > 0 ? "ok" : "empty",
    description:
      runtimeRows.length > 0
        ? "Sentry error groups whose release matches this commit."
        : "No Sentry error groups matched this release. Connect Sentry to trace runtime behavior.",
    items: runtimeRows.map((g) => ({
      label: `${g.level} | ${g.eventCount} events`,
      value: g.title,
      href: g.permalink || null,
    })),
  };

  return {
    nodes: [intentNode, reasonNode, codeNode, deploymentNode, runtimeNode],
    commitSha,
    deviationId: devRow?.id ?? null,
  };
}