# Vestly — Investment Automator Assistant (prototype)

Vestly works out how much is safe to invest, splits it between a long-term portfolio
and an automated day-trading sleeve, and shows the full reasoning behind every number.
Paper money only — no real orders are ever placed.

## Getting started

Requires Node.js 18.18+ (this repo is on Next.js 16).

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). New visitors land on onboarding;
signed-in users go straight to the dashboard.

### Environment

Copy `.env.local.example` to `.env.local` and fill in what you have:

| Key | What it unlocks | Without it |
| --- | --- | --- |
| `POLYGON_API_KEY` | Full-market screening, live prices, minute bars, per-ticker news | Falls back to a curated sample universe, badged "Sample data" |
| `ANTHROPIC_API_KEY` | The chat widget, AI news breakdowns, the "why this stock" pop-up | Deterministic explanations built from the screen data |
| `RESEND_API_KEY` | Actually delivers the account-created email | Mail is rendered and captured at `/api/email/outbox` |
| `EMAIL_FROM` | Sender address for outbound mail | `onboarding@resend.dev` |
| `ALPACA_API_KEY` + `ALPACA_API_SECRET` | **Second-by-second live trade ticks** | Day trader runs on replayed bars |
| `FINNHUB_API_KEY` | Same, as an alternative to Alpaca | — |
| `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Real accounts in Supabase Auth | Falls back to a local `.data/accounts.json` store |
| `SUPABASE_SECRET_KEY` | Roster export at `/api/admin/users.csv`, and erasing the login on account deletion | Those two return a clear error; everything else works |

### Setting up accounts (Supabase)

Sign-in runs on Supabase Auth whenever the URL and publishable key are set, and on a
local JSON file otherwise — so a fresh clone with no keys still boots. `src/lib/auth/store.ts`
is the only module that knows which is live; every route talks to it.

Three one-time steps in the [Supabase dashboard](https://supabase.com/dashboard):

1. **Create the profile table.** SQL Editor → New query → paste `supabase/schema.sql` → Run.
   This is where the display name and each user's saved plan/portfolio live. Row-level
   security is what keeps one account out of another's data — the publishable key is
   public by design, so those policies, not the key, are the boundary. **Sign-in works
   without this step, but nothing the user builds will persist.**
2. **Allow the confirmation link back in.** Authentication → URL Configuration → set
   Site URL and add `http://localhost:3000/api/auth/verify` (plus your deployed URL) to
   Redirect URLs. Without it, clicking "confirm" bounces to Supabase's own error page.
3. **Point Supabase at Resend** — or turn confirmation off. With "Confirm email" on
   (the default), Supabase refuses to create an account it can't email, and signup
   fails with a 500. Three fields are easy to get wrong, so exactly:

   | Field | Value | Common mistake |
   | --- | --- | --- |
   | Host | `smtp.resend.com` | — |
   | Port | `465` | — |
   | Username | `resend` | Putting a project or person's name here. It is the literal word `resend`. |
   | Password | your Resend **API key**, `re_…` | Pasting a personal password. Resend has no SMTP password of its own. |
   | Sender email | an address on a domain **verified in Resend**, or `onboarding@resend.dev` | A `@gmail.com` address. Resend can't verify a domain you don't control, so it rejects the send. |

   `onboarding@resend.dev` works without any domain setup but only delivers to the
   email on your own Resend account — fine for testing, useless for a demo with real
   users. For that, verify a domain in Resend and send from it.

   **The fastest way to a working demo is to skip email entirely:** Authentication →
   Sign In / Providers → Email → turn off "Confirm email". Signup then drops the user
   straight on the dashboard, and nothing has to be mailed.

With confirmation on, new accounts must confirm before the first sign-in, so signup
shows a "check your inbox" screen. The plan built during onboarding stays in the
browser and uploads on that first sign-in.

### Turning on second-by-second data

The day trader streams real trade prints and rolls them into one-second candles. Pick
either provider (both have a free real-time US-stock tier) and restart the dev server:

**Alpaca** (recommended — free real-time IEX feed)
1. Sign up at [alpaca.markets](https://alpaca.markets)
2. On the dashboard home, click **Generate API Keys**
3. Put the key and secret in `.env.local` as `ALPACA_API_KEY` / `ALPACA_API_SECRET`

**Finnhub** (alternative)
1. Sign up at [finnhub.io/register](https://finnhub.io/register)
2. Copy the API key into `.env.local` as `FINNHUB_API_KEY`

With a key set, the day-trading card shows *"Second-by-second trades streaming from
…"*; without one it says which fallback it's using. One process-wide WebSocket is
shared by all viewers, ticks are buffered per symbol, and clients resume by sequence
number so no print is replayed or skipped across a reconnect.

> Both free tiers stream **only during US market hours**. Outside 9:30am–4:00pm ET
> there are no prints to receive, so the engine stays on replayed bars.

## What's here

- **Onboarding** — every money field starts at zero. Risk tolerance maps to a score
  (low 4 / medium 6 / high 8) on a slider the user can move, which re-drives the
  recommended holdings live. Emergency fund is capped at 100% funded with any surplus
  called out separately.
- **Your plan** (`/plan`) — the long-term portfolio re-screened against the whole US
  market, with buy/sell/trim suggestions, a one-click **Reconfigure**, and projected
  value for the next week / month / year / 5 years versus the current mix.
- **Day trading** (`/trade`) — screens every US ticker, surfaces the five best
  intraday candidates (tap one for an AI breakdown), and trades the best of them
  automatically. Starts on its own; pause and resume are the only controls.
- **Dashboard** — Overall / Day trading / Long-term views over one combined balance:
  long-term holdings + uninvested cash + day-trading capital + swept profits.
- **Markets** — search any US security; per-ticker page with Day → All-Time
  timeframes, comparison against the S&P 500 or any other ticker, multi-source news,
  and a projection with an adjustable confidence level.
- **Accounts** — sign-up, sign-in, salted+hashed passwords, a confirmation email, and
  re-authentication after a week away. Backed by Supabase Auth when configured, and by
  a local scrypt-hashed JSON store otherwise.

## How the money model works

`safe to invest` → split into **long-term** and **day trading** (75/25 to 55/45,
scaled by risk and by how much is on the table). The day-trading sleeve gets a monthly
budget; the user picks how much of it can ride on one trade (a quarter, a third, or a
half, each with a stated reason). Profits are swept out to the dashboard as they're
earned rather than recycled — next month may reuse about half of what was banked.

Trading risk is managed by volatility: every position risks the same number of dollars,
sized so the stop sits one Average True Range from entry. Once a trade is up 3R that
gain is locked as a hard floor, then trails 2.5R behind the peak. A daily loss cap
halts trading for the day.

## Honest limits

These are data-plan constraints, not missing code — each one lifts by upgrading the
relevant provider, with no UI changes:

- **No real-time tick data.** The Polygon free tier has no real-time snapshots and a
  5-call/minute limit, so the engine runs on 5-minute bars. When intraday bars can't be
  fetched, it replays a path calibrated to that ticker's *real* daily statistics and
  labels it "Simulated intraday".
- **~2 years of price history.** "All-Time" shows everything the plan holds, and the UI
  states the actual start date rather than implying history back to listing.
- **News breadth.** The market-data news feed is ~88% one publisher, so the app blends
  it with public RSS from the WSJ, NYT, CNBC and MarketWatch and caps how many items
  any single outlet contributes.
- **No fundamentals.** Screening uses price, volume, volatility and liquidity. Spread
  is estimated from liquidity and labelled as an estimate; order-flow imbalance is a
  documented OHLCV proxy for Level 2 depth.

Nothing here is financial advice, and no real trades are placed.

## Deploying

`.env.local` is gitignored and must stay that way — every key goes in the host's
environment settings instead, never in a commit.

**1. Push to GitHub.**

```bash
git add -A && git commit -m "Vestly: personalized screening, honest returns, day-trading controls"
```

Then create the repo and push (the `gh` CLI does both in one step):

```bash
gh repo create vestly --private --source=. --push
```

Without `gh`, make an empty repo on github.com and:

```bash
git remote add origin https://github.com/<you>/vestly.git && git push -u origin main
```

**2. Deploy on Vercel.** It's the same company that makes Next.js, the free tier covers
this, and it builds straight from the repo. At [vercel.com/new](https://vercel.com/new),
import the repo and accept the detected settings — the build command and output
directory are correct as offered.

**3. Add the environment variables** before the first build finishes, under Project →
Settings → Environment Variables. Copy the values out of your local `.env.local`:

| Key | Needed for |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Accounts and sign-in |
| `POLYGON_API_KEY` | Full-market screening and live prices |
| `ALPACA_API_KEY`, `ALPACA_API_SECRET`, `ALPACA_FEED` | Second-by-second day-trading data |
| `ANTHROPIC_API_KEY` | Chat widget and AI breakdowns |
| `APP_URL` | Set to your deployed URL, e.g. `https://vestly.vercel.app` — it builds the email confirmation link |

Redeploy after adding them (Deployments → ⋯ → Redeploy); variables added mid-build
don't apply retroactively.

**4. Tell Supabase about the new URL.** Authentication → URL Configuration → set Site
URL to your deployed URL and add `https://<your-app>.vercel.app/api/auth/verify` to
Redirect URLs. Skip this and confirmation links bounce to a Supabase error page.

Every push to `main` redeploys automatically. Pull requests get their own preview URL.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · Recharts · `@anthropic-ai/sdk`
