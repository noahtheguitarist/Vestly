// Outbound email.
//
// Sends for real through Resend when RESEND_API_KEY is configured. Without a key
// the message is still fully rendered and written to the server log plus an
// in-memory outbox (readable at /api/email/outbox), so the flow is verifiable
// end to end in development instead of silently doing nothing.
import "server-only";

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SendResult {
  delivered: boolean;
  /** "resend" when actually sent, "outbox" when captured locally. */
  via: "resend" | "outbox";
  id?: string;
  error?: string;
}

interface OutboxEntry extends Mail {
  at: string;
  via: SendResult["via"];
}

const outbox: OutboxEntry[] = [];

export function recentMail(limit = 20): OutboxEntry[] {
  return outbox.slice(-limit).reverse();
}

function fromAddress(): string {
  return process.env.EMAIL_FROM?.trim() || "Vestly <onboarding@resend.dev>";
}

/**
 * How far this app can actually get a message, as a property of its own config.
 *
 *   "ready"      a key, and a sender on a domain someone verified. Mail goes out.
 *   "testing"    a key, but still sending from Resend's shared `onboarding@
 *                resend.dev`. That sender is deliberately crippled: Resend accepts
 *                it ONLY for the address that owns the account, and rejects every
 *                other recipient outright. A reset for anyone else is refused at
 *                the provider — which looks, from inside the app, exactly like a
 *                successful send followed by an email that never arrives.
 *   "none"       no key. Rendered to the server log and dropped.
 *
 * Every branch is about environment variables, never about the address being
 * looked up, so this can be reported to an unauthenticated caller without turning
 * the reset form into an account-enumeration oracle.
 */
export function mailerStatus(): "ready" | "testing" | "none" {
  if (!process.env.RESEND_API_KEY?.trim()) return "none";
  return /@resend\.dev>?\s*$/i.test(fromAddress()) ? "testing" : "ready";
}

/** True when mail can be sent at all — see `mailerStatus` for how well. */
export function mailerConfigured(): boolean {
  return mailerStatus() !== "none";
}

export async function sendMail(mail: Mail): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY?.trim();

  if (!key) {
    outbox.push({ ...mail, at: new Date().toISOString(), via: "outbox" });
    console.info(
      `\n[email] No RESEND_API_KEY set — captured instead of sent.\n` +
        `        To: ${mail.to}\n        Subject: ${mail.subject}\n` +
        `        View it at /api/email/outbox\n`,
    );
    return { delivered: false, via: "outbox" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress(),
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      outbox.push({ ...mail, at: new Date().toISOString(), via: "outbox" });
      return { delivered: false, via: "outbox", error: body.message ?? `HTTP ${res.status}` };
    }
    outbox.push({ ...mail, at: new Date().toISOString(), via: "resend" });
    return { delivered: true, via: "resend", id: body.id };
  } catch (err) {
    outbox.push({ ...mail, at: new Date().toISOString(), via: "outbox" });
    return { delivered: false, via: "outbox", error: String(err) };
  }
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const GREEN = "#123a2c";
const GOLD = "#e3a31b";

function shell(title: string, body: string): string {
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f5f4f0;font-family:Inter,Helvetica,Arial,sans-serif;color:#12110f">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e4e1d8">
        <tr><td style="background:${GREEN};padding:24px 28px">
          <span style="color:${GOLD};font-size:22px;font-weight:700;letter-spacing:0.06em">VESTLY</span>
          <div style="color:#9fbcae;font-size:10px;letter-spacing:0.18em;text-transform:uppercase;margin-top:4px">Investment Automator Assistant</div>
        </td></tr>
        <tr><td style="padding:28px">
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:600">${title}</h1>
          ${body}
        </td></tr>
        <tr><td style="padding:18px 28px;background:#faf9f6;border-top:1px solid #e4e1d8;font-size:11px;color:#8a877f">
          Vestly is an educational prototype. It uses paper money only and is not licensed financial advice.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/**
 * Confirm-this-address email. Deliberately single-purpose: one instruction, one
 * button, nothing about plans or dashboards. Anything else competing for attention
 * lowers the chance the one action that matters actually gets taken.
 */
export function passwordResetEmail(name: string, email: string, resetUrl: string): Mail {
  const first = name.split(" ")[0] || "there";
  return {
    to: email,
    subject: "Reset your Vestly password",
    html: shell(
      `Reset your password`,
      `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#55524c">
         Hi ${first} — someone asked to reset the password for
         <strong style="color:#12110f">${email}</strong>. If that was you, pick a new one here.
       </p>
       <a href="${resetUrl}"
          style="display:inline-block;background:${GREEN};color:#fff;text-decoration:none;padding:11px 22px;border-radius:999px;font-size:14px;font-weight:600">
         Choose a new password
       </a>
       <p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#8a877f">
         This link works once and expires in an hour. If the button doesn't work, paste this into
         your browser:<br />
         <span style="color:#55524c;word-break:break-all">${resetUrl}</span>
       </p>
       <p style="margin:14px 0 0;font-size:12px;color:#8a877f">
         If you didn't ask for this, ignore this email — your password stays exactly as it is, and
         nobody can use this link without your inbox.
       </p>`,
    ),
    text:
      `Hi ${first},\n\n` +
      `Someone asked to reset the Vestly password for ${email}. If that was you, open this link:\n\n${resetUrl}\n\n` +
      `It works once and expires in an hour.\n` +
      `If you didn't ask for this, ignore this email — nothing changes.\n\n` +
      `Vestly is an educational prototype using paper money. Not financial advice.`,
  };
}

export function verificationEmail(name: string, email: string, verifyUrl: string): Mail {
  const first = name.split(" ")[0] || "there";
  return {
    to: email,
    subject: "Confirm your email for Vestly",
    html: shell(
      `Confirm your email`,
      `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#55524c">
         Hi ${first} — please confirm that <strong style="color:#12110f">${email}</strong> is your
         address. It's the only way back into your account, so it needs to be one you can reach.
       </p>
       <a href="${verifyUrl}"
          style="display:inline-block;background:${GREEN};color:#fff;text-decoration:none;padding:11px 22px;border-radius:999px;font-size:14px;font-weight:600">
         Confirm my email
       </a>
       <p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#8a877f">
         This link works once and expires in 24 hours. If the button doesn't work, paste this into
         your browser:<br />
         <span style="color:#55524c;word-break:break-all">${verifyUrl}</span>
       </p>
       <p style="margin:14px 0 0;font-size:12px;color:#8a877f">
         If you didn't sign up for Vestly, ignore this email — no account will be confirmed.
       </p>`,
    ),
    text:
      `Hi ${first},\n\n` +
      `Confirm that ${email} is your address for Vestly by opening this link:\n\n${verifyUrl}\n\n` +
      `The link works once and expires in 24 hours.\n` +
      `If you didn't sign up for Vestly, ignore this email.\n\n` +
      `Vestly is an educational prototype using paper money. Not financial advice.`,
  };
}

export function welcomeEmail(name: string, email: string, dashboardUrl: string): Mail {
  const first = name.split(" ")[0] || "there";
  return {
    to: email,
    subject: "Your Vestly account is ready",
    html: shell(
      `Welcome, ${first}`,
      `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#55524c">
         Your Vestly account has been created and your plan is saved. You can sign back in any time
         with this email address — your finances, risk profile, portfolio and day-trading history
         travel with your account.
       </p>
       <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#55524c">
         For security we'll ask you to sign in again if you haven't opened Vestly for a week.
       </p>
       <a href="${dashboardUrl}"
          style="display:inline-block;background:${GREEN};color:#fff;text-decoration:none;padding:11px 22px;border-radius:999px;font-size:14px;font-weight:600">
         Open my dashboard
       </a>
       <p style="margin:18px 0 0;font-size:12px;color:#8a877f">
         If you didn't create this account, you can ignore this email.
       </p>`,
    ),
    text:
      `Welcome to Vestly, ${first}.\n\n` +
      `Your account has been created and your plan is saved. Sign back in any time with ${email}.\n` +
      `For security we'll ask you to sign in again if you haven't opened Vestly for a week.\n\n` +
      `Vestly is an educational prototype using paper money. Not financial advice.`,
  };
}
