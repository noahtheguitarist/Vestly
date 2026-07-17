"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, X, Send, Loader2 } from "lucide-react";
import { usePageContext } from "@/lib/page-context";
import { CHAT_OPEN_EVENT } from "@/lib/chat-bus";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

const QUICK_ACTIONS = [
  "Why did my portfolio move today?",
  "Am I on track for my goal?",
  "Explain this stock",
  "I'm nervous about a drop — help.",
];

const STORAGE_KEY = "ia-chat-history";

export function ChatWidget() {
  const { pageLabel, ticker } = usePageContext();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setMessages(JSON.parse(saved));
    } catch {
      // ignore corrupt storage
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // storage may be full/unavailable; non-critical for a prototype
    }
  }, [messages]);

  const sendRef = useRef<(text: string) => void>(() => {});
  useEffect(() => {
    function handleOpenWithPrompt(e: Event) {
      const detail = (e as CustomEvent<{ prompt: string }>).detail;
      setOpen(true);
      if (detail?.prompt) sendRef.current(detail.prompt);
    }
    window.addEventListener(CHAT_OPEN_EVENT, handleOpenWithPrompt);
    return () => window.removeEventListener(CHAT_OPEN_EVENT, handleOpenWithPrompt);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open, loading]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setError(null);
    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: "user", content: trimmed };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          pageContext: { pageLabel, ticker },
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || `Request failed (${res.status})`);
      }
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "assistant", content: data.reply as string },
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }
  sendRef.current = send;

  return (
    <>
      {open && (
        <div className="fixed bottom-20 right-4 z-40 flex h-[min(640px,calc(100vh-140px))] w-[min(400px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface-raised shadow-2xl md:bottom-24 md:right-6">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <p className="text-sm font-semibold">Investing Assistant</p>
              <p className="text-xs text-text-muted">
                {ticker ? `Viewing ${ticker}` : `Looking at ${pageLabel}`}
              </p>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="rounded-full p-1.5 text-text-muted hover:bg-surface"
              aria-label="Close chat"
            >
              <X size={18} />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {messages.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-text-secondary">
                  I&apos;m here to help you understand your money and investments — with the numbers
                  and the &quot;why&quot; behind every suggestion. What&apos;s on your mind?
                </p>
                <div className="flex flex-col gap-2">
                  {QUICK_ACTIONS.map((q) => (
                    <button
                      key={q}
                      onClick={() => send(q)}
                      className="rounded-lg border border-border-strong bg-surface px-3 py-2 text-left text-sm hover:border-brand hover:text-brand"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "ml-auto bg-brand text-white"
                    : "mr-auto bg-surface text-text-primary border border-border"
                }`}
              >
                {m.content}
              </div>
            ))}

            {loading && (
              <div className="mr-auto flex items-center gap-2 rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-sm text-text-muted">
                <Loader2 size={14} className="animate-spin" /> Thinking…
              </div>
            )}

            {error && (
              <div className="mr-auto rounded-2xl border border-status-critical/30 bg-status-critical/10 px-3.5 py-2.5 text-sm text-status-critical">
                {error}
              </div>
            )}
          </div>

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
              placeholder="Ask about your money…"
              className="flex-1 rounded-full border border-border-strong bg-surface px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-full bg-brand p-2.5 text-white disabled:opacity-40"
              aria-label="Send"
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}

      <button
        onClick={() => setOpen((o) => !o)}
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-xl transition-transform hover:scale-105 md:bottom-6 md:right-6"
        aria-label="Open investing assistant chat"
      >
        {open ? <X size={22} /> : <MessageCircle size={22} />}
      </button>
    </>
  );
}
