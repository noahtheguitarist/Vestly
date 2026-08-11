import Anthropic from "@anthropic-ai/sdk";
import { apiErrorInfo, isOutOfCredit } from "@/lib/anthropic-errors";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;

const MODEL = "claude-opus-4-8";

export interface NewsAnalysis {
  whatHappened: string;
  why: string;
  impact: string;
}

interface Body {
  ticker?: string;
  name?: string;
  headline?: string;
  summary?: string;
}

/** Consistent, honest fallback when the AI key isn't configured. */
function fallback(body: Body): NewsAnalysis {
  const ticker = (body.ticker || "this holding").toUpperCase();
  const base = body.summary?.trim() || body.headline?.trim() || "A notable development was reported.";
  return {
    whatHappened: base,
    why:
      "News moves a stock when it changes what investors expect for the company's future earnings, growth, or risk. Positive surprises tend to lift the price; disappointments or new risks tend to weigh on it.",
    impact:
      `A single headline can move ${ticker} in the short term, but for a long-term, diversified investor it rarely changes the underlying thesis on its own. What matters is whether it affects the company's fundamentals over time — not just today's price. If you own ${ticker}, this is context, not a reason to react.`,
  };
}

export async function POST(request: Request) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ source: "basic", analysis: fallback(body) });
  }

  const client = new Anthropic();
  const prompt = `A news item about ${body.name ?? body.ticker} (${body.ticker}):
Headline: ${body.headline ?? "(none)"}
Summary: ${body.summary ?? "(none)"}

Explain this for a nervous, non-expert investor who may hold ${body.ticker}. Respond with ONLY a JSON object (no markdown) with exactly these keys:
- "whatHappened": 2-3 plain sentences on what happened, based only on the headline/summary above. Do not invent specific numbers that aren't given.
- "why": 1-2 sentences on why this kind of news matters to a stock, in plain language.
- "impact": 2-3 sentences on how it might affect ${body.ticker}, honestly pairing any upside with the downside, and reminding a long-term investor not to overreact to one headline. Never guarantee a direction.`;

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 700,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content.find((b) => b.type === "text");
    const raw = text && "text" in text ? text.text : "";
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as NewsAnalysis;
      if (parsed.whatHappened && parsed.why && parsed.impact) {
        return NextResponse.json({ source: "ai", analysis: parsed });
      }
    }
  } catch (error) {
    // Falling back is correct, but doing it silently meant a permanently broken
    // API account was indistinguishable from "the model had nothing to add" —
    // this endpoint returned a cheerful 200 either way. Log enough to tell them apart.
    const { status, type } = apiErrorInfo(error);
    console.error(
      isOutOfCredit(error)
        ? "news/analyze fell back: Anthropic account is OUT OF CREDIT — AI analysis is off until credits are added"
        : `news/analyze fell back: status=${status} type=${type}`,
      error,
    );
  }
  return NextResponse.json({ source: "basic", analysis: fallback(body) });
}
