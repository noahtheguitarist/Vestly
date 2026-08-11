import Anthropic from "@anthropic-ai/sdk";
import { apiErrorInfo, isOutOfCredit } from "@/lib/anthropic-errors";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;

const MODEL = "claude-opus-5";

interface Body {
  ticker?: string;
  name?: string;
  score?: number;
  metrics?: {
    dollarVolume?: number;
    relVolume?: number;
    atrPct?: number;
    gapPct?: number;
    spreadBps?: number;
  };
  reasons?: string[];
  levels?: { entry?: number; stop?: number; target?: number };
}

export interface WhyAnalysis {
  headline: string;
  /** Why the screen surfaced it, in plain language. */
  thesis: string;
  /** What would have to go right. */
  supports: string[];
  /** What would make this a bad trade. */
  risks: string[];
  plan: string;
}

/** Deterministic explanation built from the measured numbers — used when no AI key
 *  is configured, and as the fallback if the model is unavailable. */
function fallback(body: Body): WhyAnalysis {
  const t = (body.ticker ?? "This ticker").toUpperCase();
  const m = body.metrics ?? {};
  return {
    headline: `${t} ranks high on today's intraday screen`,
    thesis:
      body.reasons?.[0] ??
      `${t} cleared the liquidity, volatility and spread filters that a day trade needs to be worth attempting.`,
    supports: (body.reasons ?? []).slice(0, 3),
    risks: [
      `An average daily range of ${(m.atrPct ?? 0).toFixed(1)}% cuts both ways — the same movement that makes a target reachable makes a stop reachable.`,
      "A screen measures conditions, not outcomes. Nothing here predicts direction.",
      "Day trading is high-risk, and most active traders underperform simply holding an index fund.",
    ],
    plan:
      body.levels?.entry != null
        ? `The engine would enter near $${body.levels.entry.toFixed(2)}, stop out at $${body.levels.stop?.toFixed(2)}, and aim for $${body.levels.target?.toFixed(2)} — risking one unit to make three.`
        : "Entry, stop and target are set from the stock's own volatility when a signal actually fires.",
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
    return NextResponse.json({ source: "screen", analysis: fallback(body) });
  }

  const m = body.metrics ?? {};
  const prompt = `You are explaining, to a beginner, why an automated day-trading screen ranked ${body.ticker} (${body.name}) among today's top candidates.

Measured facts — use ONLY these numbers, do not invent others:
- Composite screen score: ${body.score?.toFixed(0)} / 100
- Dollar volume traded per day: $${((m.dollarVolume ?? 0) / 1e6).toFixed(0)} million
- Volume vs its own recent average: ${(m.relVolume ?? 1).toFixed(2)}x
- Average daily range: ${(m.atrPct ?? 0).toFixed(2)}% of price
- Opening gap vs prior close: ${(m.gapPct ?? 0).toFixed(2)}%
- Estimated round-trip spread cost: ${(m.spreadBps ?? 0).toFixed(1)} basis points
Screen notes: ${(body.reasons ?? []).join(" | ")}

Respond with ONLY a JSON object (no markdown fence) with exactly these keys:
- "headline": under 12 words, what makes this stock interesting today.
- "thesis": 2-3 plain sentences on why these specific conditions suit an intraday trade. Explain any jargon inline.
- "supports": array of 2-3 short strings — what would have to go right.
- "risks": array of 2-3 short strings — what would make this a bad trade. Always include that a screen measures conditions, not outcomes, and never predicts direction.
- "plan": 1-2 sentences on how a disciplined trader would size and exit this, referencing a stop and a 3:1 reward-to-risk target.

Never state or imply that the price will go up or down. This is an educational paper-trading tool, not advice.`;

  try {
    const client = new Anthropic();
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1200,
      // Low effort keeps this pop-up fast; thinking stays on its adaptive default,
      // which is both cheaper and better behaved than disabling it outright.
      output_config: { effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });

    // A refusal returns HTTP 200 with an empty/partial content array, so this has
    // to be checked before touching content.
    if (response.stop_reason === "refusal") {
      return NextResponse.json({ source: "screen", analysis: fallback(body) });
    }

    const text = response.content.find((b) => b.type === "text");
    const raw = text && "text" in text ? text.text : "";
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]) as WhyAnalysis;
      if (parsed.headline && parsed.thesis) {
        return NextResponse.json({
          source: "ai",
          analysis: {
            ...parsed,
            supports: parsed.supports ?? [],
            risks: parsed.risks ?? [],
          },
        });
      }
    }
  } catch (error) {
    // As in news/analyze: the fallback is the right behaviour, but it must not be
    // silent, or an unusable API key looks identical to a normal screen-only answer.
    const { status, type } = apiErrorInfo(error);
    console.error(
      isOutOfCredit(error)
        ? "market/why fell back: Anthropic account is OUT OF CREDIT — AI breakdowns are off until credits are added"
        : `market/why fell back: status=${status} type=${type}`,
      error,
    );
  }

  return NextResponse.json({ source: "screen", analysis: fallback(body) });
}
