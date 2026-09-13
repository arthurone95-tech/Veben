import { timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { captureSentryError } from "@/lib/monitoring";

const VERIFY_TOKEN = "a045e1c2035d2d8c2c540032038fe7f06949fc50f00e739e";

let firedOnce = false;

function tokenMatches(provided: string): boolean {
  const given = Buffer.from(provided, "utf8");
  const expected = Buffer.from(VERIFY_TOKEN, "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: NextRequest): Promise<Response> {
  const provided = request.headers.get("x-sentry-verify-token") ?? "";
  if (!tokenMatches(provided)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (firedOnce) {
    return NextResponse.json({ error: "Already fired" }, { status: 410 });
  }
  const captured = await captureSentryError(
    new Error("Veben Sentry production test"),
    { purpose: "sentry-production-verification" },
  );
  if (!captured) {
    return NextResponse.json({ captured: false }, { status: 500 });
  }
  firedOnce = true;
  return NextResponse.json({ captured: true });
}

export async function GET(): Promise<Response> {
  return NextResponse.json({ error: "Method Not Allowed" }, { status: 405 });
}