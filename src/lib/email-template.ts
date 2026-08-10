import { formatCurrency } from "@/lib/format";

// Hardcoded palette — email clients don't support CSS variables. Mirrors the app's
// forest-green and gold brand in a light theme (emails are conventionally light).
const C = {
  bg: "#f4f2ee",
  card: "#ffffff",
  ink: "#12110f",
  secondary: "#55524c",
  muted: "#8a877f",
  border: "#e4e1d8",
  brand: "#10513c",
  amber: "#b0812f",
  green: "#1a8f4c",
  red: "#cf3b3b",
  logoGreen: "#123a2c",
};

/**
 * The Vestly mark, as a data URI.
 *
 * A copy of `components/brand/Logo.tsx` rather than a shared import: that one is a
 * React component and this file has to produce a string an email client can render.
 * Keep the two in step — if the mark changes, change it here too.
 *
 * Encoded with `encodeURIComponent` rather than base64 so it works unchanged on both
 * sides of the app (no `Buffer`, no `btoa` unicode caveat). Gmail strips SVG images,
 * so the cell behind it carries the brand green and the alt text: a blocked image
 * degrades to a green tile reading "Vestly" instead of a broken-image icon.
 */
const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 64 64" fill="none">
<defs>
<linearGradient id="g" x1="12" y1="8" x2="54" y2="58" gradientUnits="userSpaceOnUse"><stop stop-color="#F9D468"/><stop offset="1" stop-color="#D28E12"/></linearGradient>
<linearGradient id="b" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse"><stop stop-color="#1D4C3D"/><stop offset="1" stop-color="#0B2620"/></linearGradient>
</defs>
<rect width="64" height="64" rx="15" fill="url(#b)"/>
<g fill="url(#g)" opacity="0.4"><rect x="22" y="34" width="6" height="13" rx="2"/><rect x="31" y="28" width="6" height="19" rx="2"/><rect x="40" y="22" width="6" height="25" rx="2"/></g>
<path d="M11 12 L24 44 Q27.5 51 32 44 L46 18" stroke="url(#g)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
<path d="M53 9 L37.5 13 L49 24 Z" fill="url(#g)"/>
</svg>`;

const MARK_URI = `data:image/svg+xml,${encodeURIComponent(MARK_SVG)}`;

export interface EmailChange {
  dollar: number;
  pct: number;
  /** False when there isn't enough recorded history to measure the period honestly. */
  available?: boolean;
}

export interface WeeklyEmailData {
  name: string;
  portfolioValue: number;
  week: EmailChange;
  month: EmailChange;
  allTime: EmailChange;
  benchmarkWeekPct: number;
  /** Held for the long run: positions plus cash not yet put to work. */
  longTerm: { value: number };
  /** The day-trading sleeve: capital at work plus profit already swept out. */
  shortTerm: {
    value: number;
    week: EmailChange;
    month: EmailChange;
    allTime: EmailChange;
  };
  /** The position worth explaining this week, and the reason it was bought. */
  highlight?: { ticker: string; pct: number; why: string };
  goal?: { name: string; pct: number; horizon: string };
}

function pct(n: number): string {
  const arrow = n >= 0 ? "▲" : "▼";
  return `${arrow} ${Math.abs(n).toFixed(2)}%`;
}
function color(n: number): string {
  return n >= 0 ? C.green : C.red;
}
/** Signed, so a loss reads as one at a glance rather than as a bare amount. */
function signed(n: number): string {
  return `${n < 0 ? "−" : n > 0 ? "+" : ""}${formatCurrency(Math.abs(n))}`;
}

function changeRow(label: string, d: EmailChange): string {
  const cell =
    d.available === false
      ? `<span style="color:${C.muted};font-size:13px;">Not enough history yet</span>`
      : `<span style="color:${C.ink};font-weight:600;">${signed(d.dollar)}</span>
         <span style="color:${color(d.pct)};font-weight:600;margin-left:8px;">${pct(d.pct)}</span>`;
  return `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid ${C.border};color:${C.secondary};font-size:14px;">${label}</td>
      <td align="right" style="padding:10px 0;border-bottom:1px solid ${C.border};font-size:14px;font-variant-numeric:tabular-nums;">
        ${cell}
      </td>
    </tr>`;
}

/** One compact P&L line inside the day-trading column. */
function sleeveRow(label: string, d: EmailChange): string {
  const value =
    d.available === false
      ? `<span style="color:${C.muted};">—</span>`
      : `<span style="color:${color(d.dollar)};font-weight:600;">${signed(d.dollar)}</span>`;
  return `
    <tr>
      <td style="padding:3px 0;font-size:12px;color:${C.secondary};">${label}</td>
      <td align="right" style="padding:3px 0;font-size:12px;font-variant-numeric:tabular-nums;">${value}</td>
    </tr>`;
}

export function renderWeeklyEmail(d: WeeklyEmailData): string {
  const beat = d.week.available !== false && d.week.pct >= d.benchmarkWeekPct;
  const firstName = d.name.trim().split(/\s+/)[0];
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
            <td style="width:36px;height:36px;background:${C.logoGreen};border-radius:9px;text-align:center;vertical-align:middle;line-height:0;">
              <img src="${MARK_URI}" width="36" height="36" alt="Vestly" style="display:block;border:0;border-radius:9px;" />
            </td>
            <td style="padding-left:10px;font-size:18px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${C.ink};">Vestly</td>
          </tr></table>
        </td></tr>

        <!-- Hero -->
        <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:16px;padding:24px;">
          <p style="margin:0 0 4px;color:${C.muted};font-size:13px;">Your weekly report${firstName ? ` · Hi ${firstName}` : ""}</p>
          <p style="margin:0;color:${C.muted};font-size:13px;text-transform:uppercase;letter-spacing:.06em;">Portfolio value</p>
          <p style="margin:4px 0 0;font-size:34px;font-weight:700;color:${C.ink};font-variant-numeric:tabular-nums;">${formatCurrency(d.portfolioValue)}</p>
          <p style="margin:6px 0 0;font-size:15px;font-weight:600;color:${color(d.week.pct)};">
            ${
              d.week.available === false
                ? `<span style="color:${C.muted};font-weight:500;">First week — we'll have a comparison for you next time.</span>`
                : `${signed(d.week.dollar)} · ${pct(d.week.pct)} this week`
            }
          </p>

          <!-- The two sleeves, side by side. They add up to the value above: the
               long-term column is holdings plus cash not yet invested, the
               day-trading column is capital at work plus profit swept out of it.
               The cards ARE the <td>s rather than tables nested inside them —
               cells in one row are always the same height, whereas a nested table
               cannot be made to stretch to its parent in most mail clients. -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;">
            <tr>
              <td width="48%" valign="top" style="background:#f3f6f4;border:1px solid ${C.border};border-radius:12px;padding:14px;">
                <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:${C.brand};font-weight:700;">Long-term investing</p>
                <p style="margin:6px 0 0;font-size:22px;font-weight:700;color:${C.ink};font-variant-numeric:tabular-nums;">${formatCurrency(d.longTerm.value)}</p>
                <p style="margin:6px 0 0;font-size:12px;color:${C.muted};line-height:1.45;">Held for the long run — the part that isn't meant to move week to week.</p>
              </td>
              <td width="4%" style="font-size:0;line-height:0;">&nbsp;</td>
              <td width="48%" valign="top" style="background:#faf5ea;border:1px solid ${C.border};border-radius:12px;padding:14px;">
                <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:${C.amber};font-weight:700;">Short-term investing</p>
                <p style="margin:6px 0 0;font-size:22px;font-weight:700;color:${C.ink};font-variant-numeric:tabular-nums;">${formatCurrency(d.shortTerm.value)}</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border-top:1px solid ${C.border};">
                  ${sleeveRow("This week", d.shortTerm.week)}
                  ${sleeveRow("This month", d.shortTerm.month)}
                  ${sleeveRow("All-time", d.shortTerm.allTime)}
                </table>
              </td>
            </tr>
          </table>

          <!-- Benchmark -->
          <div style="margin-top:16px;padding:12px 14px;background:${beat ? "#eef6f0" : "#f5f2ec"};border-radius:10px;">
            <p style="margin:0;font-size:13px;color:${C.secondary};">
              ${
                d.week.available === false
                  ? `The S&amp;P 500 moved <strong style="color:${C.secondary};">${pct(d.benchmarkWeekPct)}</strong> this week. Once we have a full week of your own history we'll put the two side by side.`
                  : `vs. the S&amp;P 500 (${pct(d.benchmarkWeekPct)} this week):
              <strong style="color:${beat ? C.green : C.amber};">
                ${beat ? "you kept pace or ahead" : "the market edged ahead this week"}
              </strong>. Week to week means little — what matters is the long-term trend.`
              }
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
          d.highlight
            ? `<!-- Why -->
        <tr><td style="padding-top:16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.border};border-radius:16px;">
            <tr><td style="padding:20px 24px;">
              <p style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:${C.brand};font-weight:700;">Your largest holding</p>
              <p style="margin:0;font-size:15px;color:${C.ink};font-weight:600;">${d.highlight.ticker} ${pct(d.highlight.pct)} since you bought it</p>
              <p style="margin:6px 0 0;font-size:14px;color:${C.secondary};line-height:1.5;">${d.highlight.why}</p>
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
