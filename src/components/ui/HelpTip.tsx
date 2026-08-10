"use client";

import { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

/**
 * The little "?" next to a term. Click (or focus and press Enter) to get a plain
 * explanation of what the number means — every piece of statistical jargon on a
 * screen should be one tap from an answer, not something the user has to go and
 * look up elsewhere.
 */
export function HelpTip({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  /** Which way the bubble opens, so it never runs off the edge of the screen. */
  const [align, setAlign] = useState<"left" | "center" | "right">("center");
  const wrap = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span ref={wrap} className="relative inline-flex align-middle">
      <button
        type="button"
        onClick={() => {
          // Pick the side with room before showing it, so a tip near the right
          // edge opens leftward instead of being clipped off-screen.
          const rect = wrap.current?.getBoundingClientRect();
          if (rect) {
            const half = 128; // half the bubble's width
            if (rect.left < half + 8) setAlign("left");
            else if (window.innerWidth - rect.right < half + 8) setAlign("right");
            else setAlign("center");
          }
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-label={`What does "${title}" mean?`}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-text-muted transition-colors hover:text-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
      >
        <HelpCircle size={13} />
      </button>

      {open && (
        <span
          role="tooltip"
          // normal-case/tracking-normal: the tip is often anchored inside an
          // uppercase tracking-wide stat label, and a paragraph of explanation
          // rendered in all caps is close to unreadable.
          className={`absolute top-full z-40 mt-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border-strong bg-surface-raised p-3 text-left normal-case tracking-normal shadow-xl ${
            align === "center"
              ? "left-1/2 -translate-x-1/2"
              : align === "left"
                ? "left-0"
                : "right-0"
          }`}
        >
          <span className="mb-1 block text-xs font-semibold text-text-primary">{title}</span>
          <span className="block text-[11px] leading-relaxed text-text-secondary">{children}</span>
        </span>
      )}
    </span>
  );
}
