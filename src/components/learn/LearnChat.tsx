"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Sparkles, Loader2, GraduationCap } from "lucide-react";

interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
}

const STARTERS = [
  "What's an ETF, in plain English?",
  "How much of my money should I invest?",
  "Explain diversification like I'm new to this",
  "What's the difference between a stock and a bond?",
  "Is it a good idea to invest when the market is down?",
];

export function LearnChat() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    const userMsg: Msg = { id: crypto.randomUUID(), role: "user", content: trimmed };
    const next = [...messages, userMsg];
    setMessages(next);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.content })),
          pageContext: { pageLabel: "Learn" },
        }),
      });
      const data = await res.json();
      const reply =
        data.reply ??
        data.error ??
        "Something went wrong — try again in a moment.";
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: "assistant", content: reply }]);
    } catch {
      setMessages((m) => [
        ...m,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "I couldn't reach the assistant just now. You can still search the terms below.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-brand/25 bg-surface-raised shadow-[0_1px_2px_rgba(16,17,15,0.04),0_12px_32px_-20px_rgba(16,17,15,0.35)]">
      {/* Header */}
      <div className="flex items-center gap-2.5 border-b border-border bg-gradient-to-r from-brand/10 to-accent-amber/5 px-5 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
          <GraduationCap size={18} />
        </div>
        <div>
          <h2 className="text-sm font-semibold text-text-primary">Ask Vestly anything about investing</h2>
          <p className="text-xs text-text-muted">No question is too basic — that&apos;s the whole point.</p>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="max-h-[380px] min-h-[220px] space-y-3 overflow-y-auto px-5 py-4">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 text-sm text-text-secondary">
              <Sparkles size={16} className="mt-0.5 shrink-0 text-accent-amber" />
              <p>
                I&apos;ll explain things in plain language, tie ideas back to your situation, and never
                push you toward more risk. Try one of these, or ask your own:
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:border-brand hover:text-brand"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-brand text-white"
                    : "bg-surface text-text-primary"
                }`}
              >
                {m.content}
              </div>
            </div>
          ))
        )}
        {loading && (
          <div className="flex items-center gap-2 text-sm text-text-muted">
            <Loader2 size={14} className="animate-spin" /> Thinking…
          </div>
        )}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex items-center gap-2 border-t border-border p-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about any term, strategy, or worry…"
          className="flex-1 rounded-full border border-border-strong bg-surface px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-dark disabled:opacity-40"
          aria-label="Send"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
