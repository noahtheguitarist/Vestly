import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { buildSystemPrompt } from "@/lib/system-prompt";
import { isOutOfCredit } from "@/lib/anthropic-errors";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;

interface IncomingMessage {
  role: "user" | "assistant";
  content: string;
}

const MODEL = "claude-opus-4-8";

export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      {
        error:
          "The assistant isn't connected yet — add ANTHROPIC_API_KEY to .env.local and restart the dev server.",
      },
      { status: 503 },
    );
  }

  let body: { messages?: IncomingMessage[]; pageContext?: { pageLabel?: string; ticker?: string } };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const messages = (body.messages ?? []).filter(
    (m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string",
  );
  if (messages.length === 0) {
    return NextResponse.json({ error: "No messages provided." }, { status: 400 });
  }

  const client = new Anthropic();

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: buildSystemPrompt(body.pageContext ?? {}),
      output_config: { effort: "medium" },
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    });

    if (response.stop_reason === "refusal") {
      return NextResponse.json(
        {
          error:
            "I'm not able to help with that request. If this seems like a mistake, try rephrasing, or reach out to support.",
        },
        { status: 200 },
      );
    }

    const textBlock = response.content.find((b) => b.type === "text");
    const reply = textBlock && "text" in textBlock ? textBlock.text : "";

    return NextResponse.json({ reply });
  } catch (error) {
    // Log the status and API error type, not just the object. Every non-auth,
    // non-rate-limit failure used to collapse into one "had trouble responding"
    // 502, which is indistinguishable between an out-of-credit account, a bad
    // model id, and an Anthropic outage — so a permanently broken assistant looked
    // exactly like a transient blip and went unnoticed in production.
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    const type = error instanceof Anthropic.APIError ? error.type : undefined;
    console.error(`Chat API error: status=${status} type=${type}`, error);

    if (error instanceof Anthropic.AuthenticationError) {
      return NextResponse.json(
        { error: "The assistant's API key was rejected. Check ANTHROPIC_API_KEY.", reason: "auth" },
        { status: 503 },
      );
    }
    if (error instanceof Anthropic.PermissionDeniedError) {
      // Almost always billing: credit exhausted, or the key's org can't use this model.
      return NextResponse.json(
        {
          error:
            "The assistant is unavailable — the API account was refused (usually exhausted credits).",
          reason: "permission",
        },
        { status: 503 },
      );
    }
    if (error instanceof Anthropic.NotFoundError) {
      return NextResponse.json(
        { error: "The assistant is misconfigured — unknown model.", reason: "model" },
        { status: 503 },
      );
    }
    if (error instanceof Anthropic.RateLimitError) {
      return NextResponse.json(
        { error: "The assistant is getting a lot of requests right now — try again in a moment." },
        { status: 429 },
      );
    }
    // An exhausted credit balance arrives as a 400 invalid_request_error, NOT the
    // 403 permission_error you would expect, so it lands in the same bucket as a
    // genuinely malformed request. Worth naming explicitly: it is the one failure
    // here that no amount of retrying or code-fixing will clear.
    if (isOutOfCredit(error)) {
      return NextResponse.json(
        {
          error:
            "The assistant is out of API credit. Add credits to the Anthropic account to re-enable it.",
          reason: "billing",
        },
        { status: 503 },
      );
    }
    if (error instanceof Anthropic.BadRequestError) {
      return NextResponse.json(
        { error: "The assistant rejected that request.", reason: "bad_request" },
        { status: 400 },
      );
    }
    if (error instanceof Anthropic.APIError) {
      return NextResponse.json(
        { error: "The assistant had trouble responding. Please try again.", reason: "upstream" },
        { status: 502 },
      );
    }
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
