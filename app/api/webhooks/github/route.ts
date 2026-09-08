import type { NextRequest } from "next/server";
import { processWebhook } from "@/lib/webhooks/process";
import { projectIdsForGithubRepo } from "@/lib/webhooks/match";

export async function POST(request: NextRequest): Promise<Response> {
  return processWebhook(request, {
    provider: "github",
    algorithm: "sha256",
    secretEnv: "GITHUB_WEBHOOK_SECRET",
    signatureHeader: "x-hub-signature-256",
    externalId: (req) => req.headers.get("x-github-delivery"),
    eventType: (req) => req.headers.get("x-github-event") ?? "push",
    projectIds: (body) =>
      projectIdsForGithubRepo((body as { repository?: { full_name?: string } }).repository?.full_name),
  });
}