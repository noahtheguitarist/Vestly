// Multi-source financial news.
//
// The market-data provider's news feed is overwhelmingly one publisher — for a
// typical ticker roughly 88 of 100 items come from a single outlet, and none from
// the mainstream financial press. Reading one publisher's take as though it were
// "the news" is exactly the failure mode this is meant to avoid, so we blend that
// feed with public RSS from established outlets and cap how many items any one
// source can contribute.
import "server-only";
import type { NewsItem } from "@/lib/types";
import { cached } from "./cache";

export interface Outlet {
  id: string;
  name: string;
  url: string;
}

/** Public RSS feeds from established financial desks. No API keys required. */
const OUTLETS: Outlet[] = [
  { id: "wsj-markets", name: "The Wall Street Journal", url: "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain" },
  { id: "nyt-business", name: "The New York Times", url: "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml" },
  { id: "cnbc-finance", name: "CNBC", url: "https://www.cnbc.com/id/10001147/device/rss/rss.html" },
  { id: "marketwatch", name: "MarketWatch", url: "https://feeds.marketwatch.com/marketwatch/topstories/" },
  { id: "wsj-tech", name: "WSJ Technology", url: "https://feeds.a.dj.com/rss/RSSWSJD.xml" },
];

// ---------------------------------------------------------------------------
// Minimal RSS parsing
// ---------------------------------------------------------------------------

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .trim();
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function field(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? decodeEntities(m[1]) : "";
}

function parseRss(xml: string, outlet: Outlet): NewsItem[] {
  const items: NewsItem[] = [];
  const blocks = xml.split(/<item[\s>]/i).slice(1);
  for (const raw of blocks) {
    const block = raw.split(/<\/item>/i)[0];
    const title = stripTags(field(block, "title"));
    if (!title) continue;
    const link = field(block, "link").trim();
    const desc = stripTags(field(block, "description"));
    const date = field(block, "pubDate") || field(block, "dc:date");
    items.push({
      id: `${outlet.id}-${link || title}`.slice(0, 160),
      ticker: "",
      headline: title,
      summary: desc.slice(0, 320),
      date: date ? new Date(date).toISOString() : new Date().toISOString(),
      source: outlet.name,
      url: link || undefined,
    });
  }
  return items;
}

async function fetchOutlet(outlet: Outlet): Promise<NewsItem[]> {
  try {
    const res = await fetch(outlet.url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; VestlyPrototype/1.0)" },
      cache: "no-store",
      signal: AbortSignal.timeout(9_000),
    });
    if (!res.ok) return [];
    return parseRss(await res.text(), outlet);
  } catch {
    // One unreachable outlet must never take down the whole news section.
    return [];
  }
}

/** Every outlet's latest items, newest first. Cached for 15 minutes. */
export async function marketNews(): Promise<NewsItem[]> {
  const res = await cached<NewsItem[]>("rss-news-v1", 15 * 60_000, async () => {
    const batches = await Promise.all(OUTLETS.map(fetchOutlet));
    const all = batches.flat();
    return all.length > 0 ? all : null;
  });
  if (!res) return [];
  return [...res.value].sort((a, b) => b.date.localeCompare(a.date));
}

// ---------------------------------------------------------------------------
// Ticker relevance
// ---------------------------------------------------------------------------

/** Words too generic to identify a company by. */
const STOP = new Set([
  "inc", "corp", "corporation", "company", "co", "the", "group", "holdings",
  "holding", "plc", "ltd", "limited", "class", "common", "stock", "shares",
  "technologies", "technology", "international", "trust", "etf", "fund", "index",
  "systems", "services", "solutions", "&",
]);

/** The distinctive tokens of a company name — "Apple" from "Apple Inc." */
function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[.,()]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .slice(0, 2);
}

function mentions(item: NewsItem, ticker: string, name: string): boolean {
  const hay = `${item.headline} ${item.summary}`;
  // Ticker as a standalone uppercase word — avoids matching "IT" inside a sentence.
  if (new RegExp(`\\b${ticker.toUpperCase()}\\b`).test(hay)) return true;
  const tokens = nameTokens(name);
  if (tokens.length === 0) return false;
  const lower = hay.toLowerCase();
  return tokens.every((t) => lower.includes(t));
}

export interface BlendedNews {
  /** Stories about this specific security. */
  items: NewsItem[];
  /** Broader market stories, when there's little ticker-specific coverage. */
  context: NewsItem[];
  outlets: string[];
}

/**
 * Blends provider news with the RSS outlets, capping any single publisher so one
 * prolific source can't crowd out the rest.
 */
export function blendForTicker(
  providerNews: NewsItem[],
  rss: NewsItem[],
  ticker: string,
  name: string,
  perSourceCap = 2,
): BlendedNews {
  const relevant = rss.filter((n) => mentions(n, ticker, name)).map((n) => ({ ...n, ticker }));
  const merged = diversify([...relevant, ...providerNews], perSourceCap, 8);

  // Only fill with general market stories when coverage is thin.
  const used = new Set(merged.map((n) => n.headline));
  const context =
    merged.length >= 5
      ? []
      : diversify(rss.filter((n) => !used.has(n.headline)), 1, 4);

  return {
    items: merged,
    context,
    outlets: [...new Set([...merged, ...context].map((n) => n.source))],
  };
}

/** Round-robins across publishers so the list reads as a range of views. */
function diversify(items: NewsItem[], perSource: number, limit: number): NewsItem[] {
  const bySource = new Map<string, NewsItem[]>();
  for (const item of items) {
    const list = bySource.get(item.source) ?? [];
    list.push(item);
    bySource.set(item.source, list);
  }
  for (const list of bySource.values()) list.sort((a, b) => b.date.localeCompare(a.date));

  const out: NewsItem[] = [];
  const seen = new Set<string>();
  for (let round = 0; round < perSource; round++) {
    for (const list of bySource.values()) {
      const item = list[round];
      if (!item) continue;
      // Different outlets often syndicate the same wire story.
      const key = item.headline.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export const OUTLET_NAMES = OUTLETS.map((o) => o.name);
