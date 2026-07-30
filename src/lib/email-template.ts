import { formatCurrency } from "@/lib/format";

// Hardcoded palette — email clients don't support CSS variables. Mirrors the app's
// blue / amber / green brand in a light theme (emails are conventionally light).
const C = {
  bg: "#f4f2ee",
  card: "#ffffff",
  ink: "#12110f",
  secondary: "#55524c",
  muted: "#8a877f",
  border: "#e4e1d8",
  brand: "#1f6fd0",
  amber: "#b0812f",
  green: "#1a8f4c",
  red: "#cf3b3b",
};

export interface WeeklyEmailData {
  name: string;
  portfolioValue: number;
  week: { dollar: number; pct: number };
  month: { dollar: number; pct: number };
  allTime: { dollar: number; pct: number };
  benchmarkWeekPct: number;
  mover?: { ticker: string; pct: number; why: string };
  goal?: { name: string; pct: number; horizon: string };
}

function pct(n: number): string {
  const arrow = n >= 0 ? "▲" : "▼";
  return `${arrow} ${Math.abs(n).toFixed(2)}%`;
}
function color(n: number): string {
  return n >= 0 ? C.green : C.red;
}

function changeRow(label: string, d: { dollar: number; pct: number }): string {
  return `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid ${C.border};color:${C.secondary};font-size:14px;">${label}</td>
      <td align="right" style="padding:10px 0;border-bottom:1px solid ${C.border};font-size:14px;font-variant-numeric:tabular-nums;">
        <span style="color:${C.ink};font-weight:600;">${formatCurrency(d.dollar)}</span>
        <span style="color:${color(d.pct)};font-weight:600;margin-left:8px;">${pct(d.pct)}</span>
      </td>
    </tr>`;
}

export function renderWeeklyEmail(d: WeeklyEmailData): string {
  const beat = d.week.pct >= d.benchmarkWeekPct;
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your Vestly weekly report</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

        <!-- Brand -->
        <tr><td style="padding:4px 8px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="width:32px;height:32px;background:${C.brand};border-radius:8px;color:#fff;font-weight:700;text-align:center;font-size:16px;vertical-align:middle;">V</td>
            <td style="padding-left:10px;font-size:18px;font-weight:700;color:${C.ink};">Vestly</td>
          </tr></table>
        </td></tr>

        <!-- Hero -->
        <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:16px;padding:24px;">
          <p style="margin:0 0 4px;color:${C.muted};font-size:13px;">Your weekly report · Hi ${d.name.split(" ")[0]}</p>
          <p style="margin:0;color:${C.muted};font-size:13px;text-transform:uppercase;letter-spacing:.06em;">Portfolio value</p>
          <p style="margin:4px 0 0;font-size:34px;font-weight:700;color:${C.ink};font-variant-numeric:tabular-nums;">${formatCurrency(d.portfolioValue)}</p>
          <p style="margin:6px 0 0;font-size:15px;font-weight:600;color:${color(d.week.pct)};">
            ${formatCurrency(d.week.dollar)} · ${pct(d.week.pct)} this week
          </p>

          <!-- Benchmark -->
          <div style="margin-top:16px;padding:12px 14px;background:${beat ? "#eef6f0" : "#f5f2ec"};border-radius:10px;">
            <p style="margin:0;font-size:13px;color:${C.secondary};">
              vs. the S&amp;P 500 (${pct(d.benchmarkWeekPct)} this week):
              <strong style="color:${beat ? C.green : C.amber};">
                ${beat ? "you kept pace or ahead" : "the market edged ahead this week"}
              </strong>. Week to week means little — what matters is the long-term trend.
            </p>
          </div>

          <!-- Change table -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;">
            ${changeRow("This week", d.week)}
            ${changeRow("This month", d.month)}
            ${changeRow("All-time", d.allTime)}
          </table>
        </td></tr>

        ${
          d.mover
            ? `<!-- Why -->
        <tr><td style="padding-top:16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.border};border-radius:16px;">
            <tr><td style="padding:20px 24px;">
              <p style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:${C.brand};font-weight:700;">What moved</p>
              <p style="margin:0;font-size:15px;color:${C.ink};font-weight:600;">${d.mover.ticker} ${pct(d.mover.pct)} this week</p>
              <p style="margin:6px 0 0;font-size:14px;color:${C.secondary};line-height:1.5;">${d.mover.why}</p>
            </td></tr>
          </table>
        </td></tr>`
            : ""
        }

        ${
          d.goal
            ? `<!-- Goal -->
        <tr><td style="padding-top:16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.border};border-radius:16px;">
            <tr><td style="padding:20px 24px;">
              <p style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:${C.amber};font-weight:700;">Your goal</p>
              <p style="margin:0;font-size:15px;color:${C.ink};font-weight:600;">${d.goal.name} · ${d.goal.horizon}</p>
              <div style="margin-top:10px;height:8px;background:${C.border};border-radius:99px;">
                <div style="height:8px;width:${Math.round(Math.min(100, d.goal.pct))}%;background:${C.green};border-radius:99px;"></div>
              </div>
              <p style="margin:6px 0 0;font-size:13px;color:${C.muted};">${Math.round(d.goal.pct)}% of the way there. Staying the course beats reacting to any single week.</p>
            </td></tr>
          </table>
        </td></tr>`
            : ""
        }

        <!-- Footer -->
        <tr><td style="padding:20px 24px 8px;">
          <p style="margin:0;font-size:12px;color:${C.muted};line-height:1.6;">
            This is a plain summary, not a nudge to deposit more or take more risk. Vestly is an informal tool, not a licensed financial advisor.
          </p>
          <p style="margin:10px 0 0;font-size:12px;color:${C.muted};">
            <a href="#" style="color:${C.brand};text-decoration:none;">Manage email preferences</a>
            &nbsp;·&nbsp;
            <a href="#" style="color:${C.brand};text-decoration:none;">View in app</a>
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
