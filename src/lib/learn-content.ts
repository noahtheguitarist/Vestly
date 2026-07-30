export interface GlossaryEntry {
  term: string;
  definition: string;
  category?: string;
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
    category: "Basics",
  },
  {
    term: "Index fund",
    definition:
      "A fund that simply tries to match a market index (like the S&P 500) instead of picking winners. Because it doesn't pay managers to guess, it's usually very low-cost and hard to beat over the long run.",
    category: "Funds",
  },
  {
    term: "Mutual fund",
    definition:
      "A pooled fund where many investors' money is combined and managed together. Unlike an ETF, it's priced once a day after markets close, and some charge higher fees.",
    category: "Funds",
  },
  {
    term: "Asset allocation",
    definition:
      "How your money is split across types of investments — stocks, bonds, cash, etc. It's the single biggest driver of how your portfolio behaves, more than any individual pick.",
    category: "Strategy",
  },
  {
    term: "Rebalancing",
    definition:
      "Periodically adjusting your holdings back to your target mix. If stocks surge and become too large a share, you trim them and top up the rest — selling high and buying low, automatically.",
    category: "Strategy",
  },
  {
    term: "Compound growth",
    definition:
      "When your returns start earning returns of their own. Over long periods this snowball effect does most of the heavy lifting — which is why starting early matters more than starting big.",
    category: "Strategy",
  },
  {
    term: "P/E ratio (price-to-earnings)",
    definition:
      "A stock's price divided by its yearly earnings per share. A rough gauge of how expensive a stock is relative to its profits — a high P/E means investors are paying up for expected growth.",
    category: "Valuation",
  },
  {
    term: "Market order vs. limit order",
    definition:
      "A market order buys/sells right now at the going price. A limit order only executes at a price you set or better — more control, but it might not fill if the market never reaches your price.",
    category: "Trading",
  },
  {
    term: "Bull market vs. bear market",
    definition:
      "A bull market is a sustained rise (roughly +20% from lows); a bear market is a sustained fall (roughly -20% from highs). Both are normal parts of a long investing lifetime.",
    category: "Basics",
  },
  {
    term: "Capital gains",
    definition:
      "The profit when you sell an investment for more than you paid. Held over a year, it's usually taxed at a lower 'long-term' rate — one reason patient investing can be tax-efficient.",
    category: "Taxes",
  },
  {
    term: "Roth vs. traditional retirement account",
    definition:
      "With a traditional account you get a tax break now and pay taxes on withdrawals later; with a Roth you pay taxes now and withdraw tax-free later. Which wins depends on your tax rate now vs. in retirement.",
    category: "Accounts",
  },
  {
    term: "Yield",
    definition:
      "The income an investment pays out relative to its price, as a percentage — from dividends (stocks) or interest (bonds). A 4% yield means $40 of income a year per $1,000 invested.",
    category: "Bonds",
  },
  {
    term: "Maturity (bonds)",
    definition:
      "The date a bond repays its original amount (the principal). Longer maturities usually pay more but swing more in price when interest rates change.",
    category: "Bonds",
  },
  {
    term: "Inflation",
    definition:
      "The gradual rise in prices over time, which erodes what your cash can buy. Beating inflation is the baseline goal of investing — money left in a low-interest account slowly loses purchasing power.",
    category: "Basics",
  },
  {
    term: "Liquidity",
    definition:
      "How quickly you can turn an investment into cash without moving its price much. Big stocks and ETFs are highly liquid; a house or a thinly-traded stock is not.",
    category: "Risk",
  },
  {
    term: "Beta",
    definition:
      "A measure of how much a stock moves relative to the overall market. Beta above 1 means bigger swings than the market; below 1 means calmer. A quick read on a holding's riskiness.",
    category: "Risk",
  },
  {
    term: "Sharpe ratio",
    definition:
      "A measure of return earned for the risk taken. Higher is better — it tells you whether an investment's gains actually justified how bumpy the ride was.",
    category: "Risk",
  },
  {
    term: "Bid-ask spread",
    definition:
      "The small gap between the highest price buyers will pay and the lowest price sellers will accept. Tight spreads (pennies) signal a liquid, easy-to-trade security.",
    category: "Trading",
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
  {
    slug: "why-not-just-one-stock",
    title: "Why not just put it all in one hot stock?",
    summary: "The most common beginner mistake, and the simple fix.",
    body: [
      "Putting everything into a single company — even a great one — means your entire financial future rides on that one bet. If it drops 40% in a week (which even big names do), so does your money, with no cushion.",
      "Diversification is the one genuinely free lunch in investing: spreading across many companies (via an index fund or ETF) smooths out the ride without giving up the long-term growth of the market as a whole.",
      "A simple, boring, diversified portfolio held for years has historically beaten the large majority of people trying to pick individual winners. Boring is a feature, not a bug.",
    ],
  },
  {
    slug: "how-much-should-i-invest",
    title: "How much of my money should I actually invest?",
    summary: "A plain framework for what to invest vs. keep in cash.",
    body: [
      "First, cover the essentials: keep 3-6 months of expenses in an easy-to-reach emergency fund, and pay off any high-interest debt (roughly 8%+ APR) — that debt is a guaranteed 'loss' no investment reliably beats.",
      "Money you'll need within a year or two generally shouldn't be in the stock market, because a downturn could hit right when you need it. That's what cash and short-term savings are for.",
      "What's left — money you won't touch for 5+ years — is what belongs invested. Investing it steadily, a bit each month, matters more than timing the perfect moment.",
    ],
  },
];
