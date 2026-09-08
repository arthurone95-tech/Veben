import type { NextRequest } from "next/server";
import { captureProjectSnapshot } from "@/lib/engine/capture";
import { maybeAutoInspect } from "@/lib/engine/inspect";
import { markWebhookProcessed, recordWebhookEvent } from "@/lib/db/upserts";
import { verifySignature } from "./verify";

export interface WebhookOptions {
  provider: string;
  algorithm: "sha1" | "sha256";
  /** Env var name holding the shared webhook secret. */
  secretEnv: string;
  /** Header carrying the signature. */
  signatureHeader: string;
  /** Extract X-GitHub-Delivery / deployment payload id / event id, or null to ack. */
  externalId(request: NextRequest, body: unknown): string | null;
  eventType(request: NextRequest, body: unknown): string;
  /** Project ids whose credentials match this webhook. */
  projectIds(body: unknown): Promise<string[]>;
}

/** Verify, record, and process a provider webhook (docs/15 §3.2 webhooks). */
export async function processWebhook(request: NextRequest, opts: WebhookOptions): Promise<Response> {
  const raw = await request.text();
  if (!verifySignature(process.env[opts.secretEnv], raw, request.headers.get(opts.signatureHeader) ?? undefined, opts.algorithm)) {
    return new Response("Invalid signature.", { status: 401 });
  }

  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    return new Response("Invalid JSON body.", { status: 400 });
  }

  const externalId = opts.externalId(request, body);
  if (!externalId) return new Response("OK", { status: 200 });

  const eventType = opts.eventType(request, body);
  const { inserted, id } = await recordWebhookEvent({
    provider: opts.provider,
    eventType,
    externalId,
    payload: body,
  });
  if (!inserted || !id) return new Response("OK", { status: 200 });

  try {
    const projectIds = await opts.projectIds(body);
    for (const projectId of projectIds) {
      const result = await captureProjectSnapshot(projectId);
      if (result.ok) await maybeAutoInspect(projectId);
    }
    await markWebhookProcessed(id);
  } catch (error) {
    await markWebhookProcessed(id, error instanceof Error ? error.message : "Processing failed.");
  }

  return new Response("OK", { status: 200 });
}