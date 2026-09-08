import type { NextRequest } from "next/server";
import { processWebhook } from "@/lib/webhooks/process";
import { projectIdsForSentryProject } from "@/lib/webhooks/match";

interface SentryWebhookBody {
  action?: string;
  type?: string;
  data?: {
    event?: { event_id?: string };
    issue?: { id?: number };
    project?: { slug?: string };
  };
  project?: { slug?: string };
}

export async function POST(request: NextRequest): Promise<Response> {
  return processWebhook(request, {
    provider: "sentry",
    algorithm: "sha256",
    secretEnv: "SENTRY_WEBHOOK_SECRET",
    signatureHeader: "x-sentry-signature",
    externalId: (_req, body) => {
      const b = body as SentryWebhookBody | null;
      return b?.data?.event?.event_id ?? (b?.data?.issue ? String(b.data.issue.id) : null);
    },
    eventType: (_req, body) => {
      const b = body as SentryWebhookBody | null;
      return b?.action ?? b?.type ?? "issue";
    },
    projectIds: (body) => {
      const b = body as SentryWebhookBody | null;
      return projectIdsForSentryProject(b?.data?.project?.slug ?? b?.project?.slug);
    },
  });
}