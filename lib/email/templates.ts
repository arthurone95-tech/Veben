/**
 * Simple, professional Veben-branded transactional email shell. Kept minimal by
 * design (Phase 4 M4) — no marketing campaigns or newsletter extras.
 */
export function emailLayout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#f5f6f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f6f7;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="padding:24px 32px;border-bottom:1px solid #e5e7eb;">
                <p style="margin:0;font-size:18px;font-weight:600;color:#0b1b33;">Veben</p>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;color:#374151;font-size:15px;line-height:1.6;">
                <h1 style="margin:0 0 16px;font-size:20px;color:#0b1b33;">${title}</h1>
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:12px;">
                <p style="margin:0;">Veben — a semantic connective layer for software development. You received this email because of activity in your Veben account.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buttonHtml(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 0;">
    <tr>
      <td style="border-radius:8px;background-color:#0b1b33;">
        <a href="${href}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">${label}</a>
      </td>
    </tr>
  </table>`;
}

export interface InvitationEmailInput {
  to: string;
  inviteLink: string;
  workspaceName: string;
  inviterName?: string;
}

/** Workspace invitation email. Ready to be wired into a future invitation flow. */
export function workspaceInvitationEmail(input: InvitationEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const inviter = input.inviterName ?? "A teammate";
  const subject = `${inviter} invited you to join "${input.workspaceName}" on Veben`;
  const bodyHtml = `
    <p>${inviter} invited you to the workspace <strong>${input.workspaceName}</strong> on Veben.</p>
    <p>Veben connects your Blueprint, Drift, Inspect, Connections, and History in one semantic layer.</p>
    ${buttonHtml(input.inviteLink, "Open invitation")}
    <p style="color:#9ca3af;font-size:13px;">If the button does not work, open this link: <a href="${input.inviteLink}" style="color:#0b1b33;">${input.inviteLink}</a></p>
  `;
  const text = `${inviter} invited you to join "${input.workspaceName}" on Veben.\n\nOpen: ${input.inviteLink}`;
  return { subject, html: emailLayout("You're invited to a Veben workspace", bodyHtml), text };
}

export interface SystemAlertEmailInput {
  title: string;
  summary: string;
  actionUrl?: string;
  actionLabel?: string;
}

/** System alert email for a meaningful app event. Deliberately not wired into
 *  any app flow yet; available for alerts and notifications as they are built. */
export function systemAlertEmail(input: SystemAlertEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `[Veben] ${input.title}`;
  const bodyHtml = `
    <p>${input.summary}</p>
    ${input.actionUrl && input.actionLabel ? buttonHtml(input.actionUrl, input.actionLabel) : ""}
  `;
  const text = `${input.title}\n\n${input.summary}${input.actionUrl ? `\n\n${input.actionUrl}` : ""}`;
  return { subject, html: emailLayout(input.title, bodyHtml), text };
}

/** Convenience wrapper that renders and sends a workspace invitation. */
export async function sendWorkspaceInvitationEmail(input: InvitationEmailInput) {
  const { sendEmail } = await import("./resend");
  const email = workspaceInvitationEmail(input);
  return sendEmail({ to: input.to, subject: email.subject, html: email.html, text: email.text });
}

/** Convenience wrapper that renders and sends a system alert email. */
export async function sendSystemAlertEmail(input: SystemAlertEmailInput & { to: string }) {
  const { sendEmail } = await import("./resend");
  const email = systemAlertEmail(input);
  return sendEmail({ to: input.to, subject: email.subject, html: email.html, text: email.text });
}