import { recentMail } from "@/lib/email/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Development view of every message the app has sent this server run. When
 * RESEND_API_KEY is configured these are real deliveries; without it, this page is
 * where the mail lands so the flow can still be verified.
 */
export async function GET() {
  const mail = recentMail();
  const configured = Boolean(process.env.RESEND_API_KEY?.trim());

  const body = mail.length
    ? mail
        .map(
          (m) => `<article>
            <header>
              <strong>${escapeHtml(m.subject)}</strong>
              <span>to ${escapeHtml(m.to)} · ${new Date(m.at).toLocaleString()} · ${m.via === "resend" ? "delivered" : "captured locally"}</span>
            </header>
            <iframe srcdoc="${escapeHtml(m.html)}" title="${escapeHtml(m.subject)}"></iframe>
          </article>`,
        )
        .join("")
    : `<p class="empty">No email sent yet this server run. Create an account and it'll show up here.</p>`;

  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><title>Vestly outbox</title>
    <style>
      body{font-family:system-ui,sans-serif;margin:0;padding:28px;background:#f5f4f0;color:#12110f}
      h1{margin:0 0 4px;font-size:20px}
      .note{font-size:13px;color:#55524c;margin:0 0 22px}
      article{background:#fff;border:1px solid #e4e1d8;border-radius:12px;margin-bottom:18px;overflow:hidden}
      header{padding:12px 16px;border-bottom:1px solid #e4e1d8;display:flex;flex-direction:column;gap:2px}
      header span{font-size:12px;color:#8a877f}
      iframe{width:100%;height:520px;border:0;display:block}
      .empty{color:#8a877f}
    </style></head><body>
      <h1>Vestly outbox</h1>
      <p class="note">${
        configured
          ? "RESEND_API_KEY is set — these were sent for real."
          : "No RESEND_API_KEY set, so mail is captured here instead of delivered. Add a key to .env.local to send for real."
      }</p>
      ${body}
    </body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
