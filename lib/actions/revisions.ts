"use server";

import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { getLatestBlueprint } from "@/lib/db/blueprint-utils";
import { getDriftAction } from "./sync";
import {
  requestRevisionSuggestion,
  resolveNvidiaConfig,
  type RevisionSuggestion,
} from "@/lib/ai/revisions";

export type RevisionSuggestionResult =
  | { ok: true; suggestion: RevisionSuggestion }
  | { ok: false; code: "unauthorized" | "no_blueprint" | "not_configured" | "unavailable"; error: string };

const UNAVAILABLE = "Revision suggestions are unavailable right now.";

/**
 * On-demand NVIDIA revision suggestion (docs/16 §3). Never writes, never
 * auto-locks: the returned proposal is staged by the UI and the human still
 * reviews/submits through the existing Create Revision flow.
 */
export async function suggestRevisionAction(input: {
  projectId: string;
}): Promise<RevisionSuggestionResult> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, input.projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  const blueprint = await getLatestBlueprint(input.projectId);
  if (!blueprint) return { ok: false, code: "no_blueprint", error: "Lock a Blueprint first." };

  const drift = await getDriftAction(input.projectId);
  const commitMessages = drift.commits.map((c) => c.message);

  const apiKey = process.env.NVIDIA_REVISION_API_KEY?.trim();
  if (!apiKey) return { ok: false, code: "not_configured", error: UNAVAILABLE };

  const { baseUrl, model } = resolveNvidiaConfig();

  try {
    const suggestion = await requestRevisionSuggestion({
      apiKey,
      baseUrl,
      model,
      blueprint: blueprint.content,
      commitMessages,
    });
    return { ok: true, suggestion };
  } catch {
    return { ok: false, code: "unavailable", error: UNAVAILABLE };
  }
}