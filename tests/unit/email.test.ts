import { describe, expect, it, afterAll } from "vitest";
import {
  workspaceInvitationEmail,
  systemAlertEmail,
} from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/resend";

const OLD_KEY = process.env.RESEND_API_KEY;

describe("email templates", () => {
  it("renders a workspace invitation with a working link", () => {
    const email = workspaceInvitationEmail({
      to: "alice@example.com",
      inviteLink: "https://veben.dev/invite/abc",
      workspaceName: "Acme",
      inviterName: "Bob",
    });
    expect(email.subject).toContain("invited you to join");
    expect(email.subject).toContain("Acme");
    expect(email.html).toContain("https://veben.dev/invite/abc");
    expect(email.text).toContain("https://veben.dev/invite/abc");
    expect(email.html).toContain("Veben");
  });

  it("renders a system alert email without inventing a campaign structure", () => {
    const email = systemAlertEmail({
      title: "Found a major deviation",
      summary: "Project acme drifted 82%.",
      actionUrl: "https://veben.dev/drift",
      actionLabel: "Open Drift",
    });
    expect(email.subject).toBe("[Veben] Found a major deviation");
    expect(email.html).toContain("Project acme drifted 82%.");
    expect(email.html).toContain("https://veben.dev/drift");
    expect(email.text).toContain("https://veben.dev/drift");
  });

  it("degrades gracefully when Resend is not configured (returns an error, never crashes)", async () => {
    delete process.env.RESEND_API_KEY;
    const result = await sendEmail({
      to: "alice@example.com",
      subject: "Test",
      html: "<p>test</p>",
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not configured");
  });

  afterAll(() => {
    if (OLD_KEY === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = OLD_KEY;
  });
});