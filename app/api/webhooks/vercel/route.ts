import type { NextRequest } from "next/server";
import { processWebhook } from "@/lib/webhooks/process";
import { projectIdsForVercelProject } from "@/lib/webhooks/match";

interface VercelWebhookBody {
  type?: string;
  payload?: { id?: string; project?: { id?: string } };
  project?: { id?: string };
}

export async function POST(request: NextRequest): Promise<Response> {
  return processWebhook(request, {
    provider: "vercel",
    algorithm: "sha1",
    secretEnv: "VERCEL_WEBHOOK_SECRET",
    signatureHeader: "x-vercel-signature",
    externalId: (_req, body) => (body as VercelWebhookBody | null)?.payload?.id ?? null,
    eventType: (_req, body) => (body as VercelWebhookBody | null)?.type ?? "deployment",
    projectIds: (body) => {
      const b = body as VercelWebhookBody | null;
      return projectIdsForVercelProject(b?.payload?.project?.id ?? b?.project?.id);
    },
  });
}