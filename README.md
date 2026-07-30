# Vestly — Investing Assistant (prototype)

Vestly tells you how much is safe to invest and where to put it, with clear reasoning behind every
suggestion. This is a working prototype built with realistic mock data, with a market-data layer
that upgrades to real prices when an API key is provided.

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

### Enabling live market data (Polygon.io)

Markets search, quotes, price charts, and news can pull real US market data from
[Polygon.io](https://polygon.io/dashboard/api-keys). To enable it, add your key to `.env.local`:

```bash
POLYGON_API_KEY=your_key_here
```

Then restart the dev server. With the key set, the Markets page searches Polygon's full US
stock/ETF universe and shows a green **"Live data"** badge; curated sample tickers keep their
plain-language write-ups but get live prices layered on. Without a key, everything falls back to
the built-in sample data automatically (a grey **"Sample data"** badge), so nothing breaks.

The key is read only on the server (`src/lib/market-data/*` is guarded with `server-only` and used
exclusively by the `/api/market/*` routes), so it never reaches the browser.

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

## Deploying to Vercel

This is a standard Next.js app, so Vercel builds it with no extra config.

1. **Push to GitHub.** Create an empty repo on github.com, then from this folder:
   ```bash
   git remote add origin https://github.com/<you>/<repo>.git
   git push -u origin main
   ```
2. **Import into Vercel.** At [vercel.com/new](https://vercel.com/new), pick the repo and click
   Deploy. Vercel auto-detects Next.js — no build settings to change.
3. **Add environment variables** in the Vercel project (Settings → Environment Variables), the same
   two keys used locally:
   - `POLYGON_API_KEY` — live market data (falls back to sample data if omitted)
   - `ANTHROPIC_API_KEY` — the AI chat and AI news breakdowns (graceful fallback if omitted)
   Redeploy after adding them.

After that, every `git push` to `main` auto-deploys. Secrets live only in Vercel's env settings and
`.env.local` (git-ignored) — they're never committed.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · Recharts · `@anthropic-ai/sdk`
