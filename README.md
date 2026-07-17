# Sable — Investing Assistant (prototype)

A personal investing assistant that helps people figure out how much they can safely invest and
where to put it, with clear reasoning behind every suggestion. This is a working prototype built
with realistic mock data — no real brokerage or market-data integration yet.

## Getting started

Requires Node.js 18.18+ (this repo was scaffolded with Next.js 16, which needs a current Node).

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — it redirects to `/dashboard`.

### Enabling the AI chat widget

The chat bubble in the bottom-right corner talks to the Claude API. To enable it:

```bash
cp .env.local.example .env.local
# then edit .env.local and set ANTHROPIC_API_KEY
```

Without a key, the rest of the app works normally — the chat widget just shows a friendly
"not connected yet" message instead of erroring out.

## What's here

- **Dashboard** — portfolio value, performance chart (with benchmark overlay), safe-to-invest
  callout, top holdings, allocation breakdown, risk score, recent activity.
- **Markets** — search + trending tickers across Stocks / Funds / Bonds, with a per-security
  detail page (price chart, key stats, plain-language "why", catalysts up/down, news).
- **Finances** — cash flow breakdown, safe-to-invest calculation, emergency fund tracker, debt
  snapshot, and an editable financial intake form.
- **Watchlist / Goals / Learn / Profile** — research without commitment, goal tracking, a
  glossary + articles, and account/risk/notification settings.
- **Onboarding** — first-run risk questionnaire + financial intake + plain-language explanation
  of how recommendations work.
- **AI chat widget** — global, context-aware (knows what page/ticker you're on), persistent
  history, wired to the Claude API (`src/app/api/chat/route.ts`).

All data lives in `src/lib/mock-data.ts` (deterministic, seeded — same numbers every load) and a
few localStorage-backed stores (`src/lib/*-store.ts`) for anything the user edits in the UI.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · Recharts · `@anthropic-ai/sdk`
