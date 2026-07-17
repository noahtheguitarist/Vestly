export interface GlossaryEntry {
  term: string;
  definition: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: "Stock",
    definition:
      "A small ownership share in a company. If the company grows and becomes more valuable, your share generally becomes more valuable too — but if it struggles, your share can lose value.",
  },
  {
    term: "Bond",
    definition:
      "A loan you make to a government or company. In exchange, they pay you interest on a schedule and return your original amount (principal) at a set date. Generally less volatile than stocks, but with lower expected long-term returns.",
  },
  {
    term: "ETF (Exchange-Traded Fund)",
    definition:
      "A single investment that holds many underlying stocks or bonds at once. Buying one share gives you instant diversification instead of picking individual securities yourself.",
  },
  {
    term: "Expense ratio",
    definition:
      "The annual fee a fund charges, shown as a percentage of your investment. A 0.03% expense ratio costs $3/year per $10,000 invested — lower is generally better, all else equal.",
  },
  {
    term: "Diversification",
    definition:
      "Spreading your money across many different investments so that no single company or sector's bad day can sink your whole portfolio. It's one of the few ways to reduce risk without giving up expected return.",
  },
  {
    term: "Volatility",
    definition:
      "How much an investment's price moves up and down over time. Higher volatility means bigger swings in both directions — more potential upside, but also bigger paper losses along the way.",
  },
  {
    term: "Paper loss vs. realized loss",
    definition:
      "A paper loss is a drop in value you haven't locked in — it can still recover. A realized loss happens only when you actually sell at a lower price than you paid. Time horizon is what turns paper losses into (historically) temporary dips.",
  },
  {
    term: "Time horizon",
    definition:
      "How long before you'll actually need the money. Longer horizons can typically absorb more short-term volatility because there's more time to recover from a downturn.",
  },
  {
    term: "Risk tolerance vs. risk capacity",
    definition:
      "Risk tolerance is how volatility feels to you emotionally. Risk capacity is how much volatility your actual financial situation can withstand. A good plan never exceeds the lower of the two.",
  },
  {
    term: "Dividend yield",
    definition:
      "The annual cash a company or fund pays out to shareholders, shown as a percentage of the current price. It's a portion of your total return, separate from price appreciation.",
  },
  {
    term: "Market capitalization (market cap)",
    definition:
      "The total value of all of a company's outstanding shares — price per share × number of shares. A rough measure of how large a company is.",
  },
  {
    term: "Credit rating (bonds)",
    definition:
      "A letter grade (like AAA or BB) from an agency assessing how likely a bond issuer is to pay back what it owes. Higher ratings mean lower default risk, and usually lower interest payments in exchange.",
  },
  {
    term: "Emergency fund",
    definition:
      "Cash set aside — typically 3-6 months of expenses — to cover unexpected costs or income loss without having to sell investments at a bad time or take on debt.",
  },
  {
    term: "Dollar-cost averaging",
    definition:
      "Investing a fixed amount on a regular schedule (e.g. monthly) regardless of price. It smooths out the effect of buying at any single point in time and removes the pressure to \"time the market.\"",
  },
  {
    term: "Benchmark",
    definition:
      "A reference index (like the S&P 500) used to judge whether an investment or portfolio is performing well relative to the broader market.",
  },
];

export interface Article {
  slug: string;
  title: string;
  summary: string;
  body: string[];
}

export const ARTICLES: Article[] = [
  {
    slug: "why-volatility-is-normal",
    title: "Why volatility is normal (and how to sit with it)",
    summary: "Markets move every day. Here's why that's expected, not alarming.",
    body: [
      "Stock markets historically move up or down more than 1% on roughly one in three trading days. That's not a malfunction — it's just what happens when millions of people trade based on incomplete, constantly changing information.",
      "What matters far more than any single day is the trend over your actual time horizon. Historically, diversified portfolios held for 10+ years have weathered every major downturn on record and gone on to reach new highs.",
      "The single biggest risk to long-term returns isn't a market downturn — it's panic-selling during one. Locking in a paper loss by selling at the bottom is the one way volatility can permanently hurt you.",
    ],
  },
  {
    slug: "how-we-calculate-safe-to-invest",
    title: "How we calculate your safe-to-invest number",
    summary: "The math behind the number on your Dashboard, made visible.",
    body: [
      "We start with your monthly income and subtract fixed expenses and anything you've already committed to investing.",
      "Before recommending you invest another dollar, we check two things: do you have a 3-6 month emergency fund, and do you have any high-interest debt (roughly 8%+ APR)? If either is unmet, your safe-to-invest number is $0 — not because we don't want you investing, but because paying down high-interest debt or building a safety net is almost always the better move first.",
      "Once both are covered, we take a conservative share of what's left over each month as your safe-to-invest amount, leaving room for the unexpected.",
    ],
  },
];
