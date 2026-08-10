"use client";

import type { Timeframe } from "@/lib/types";

const OPTIONS: Timeframe[] = ["1D", "1W", "1M", "1Y", "5Y", "10Y", "ALL"];
const LABELS: Record<Timeframe, string> = {
  "1D": "Day",
  "1W": "Week",
  "1M": "Month",
  "1Y": "Year",
  "5Y": "5Y",
  "10Y": "10Y",
  ALL: "Max",
};

export function TimeframeToggle({
  value,
  onChange,
  className = "",
}: {
  value: Timeframe;
  onChange: (tf: Timeframe) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label="Timeframe"
      className={`inline-flex rounded-full border border-border-strong bg-surface p-0.5 text-xs font-medium ${className}`}
    >
      {OPTIONS.map((opt) => (
        <button
          key={opt}
          role="tab"
          aria-selected={value === opt}
          onClick={() => onChange(opt)}
          className={`rounded-full px-3 py-1.5 transition-colors ${
            value === opt
              ? "bg-brand text-white"
              : "text-text-secondary hover:text-text-primary"
          }`}
        >
          {LABELS[opt]}
        </button>
      ))}
    </div>
  );
}
