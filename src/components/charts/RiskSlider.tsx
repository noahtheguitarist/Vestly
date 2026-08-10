"use client";

import { riskLabelForScore } from "@/lib/mock-data";

export function RiskSlider({
  value,
  onChange,
  interactive = false,
}: {
  value: number;
  onChange?: (v: number) => void;
  interactive?: boolean;
}) {
  const pct = (value / 10) * 100;
  return (
    <div className="w-full">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-sm font-semibold text-text-primary">{riskLabelForScore(value)}</span>
        <span className="text-xs text-text-muted">{value}/10</span>
      </div>
      <div className="relative h-2 rounded-full bg-border-strong">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-brand"
          style={{ width: `${pct}%` }}
        />
        {/* The visible thumb is always the div below, so the knob sits at exactly the
            same spot whether or not the control is draggable. In interactive mode a
            transparent range input is laid over the track to capture drag, keyboard
            and click-to-jump for free — a bare div would handle none of those. */}
        <div
          className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 -translate-x-1/2 rounded-full border-2 border-brand bg-white shadow"
          style={{ left: `${pct}%` }}
        />
        {interactive && (
          <input
            type="range"
            min={1}
            max={10}
            step={1}
            value={value}
            onChange={(e) => onChange?.(Number(e.target.value))}
            aria-label="Risk position"
            className="absolute -inset-y-2 inset-x-0 w-full cursor-pointer appearance-none bg-transparent opacity-0"
          />
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-text-muted">
        <span>Conservative</span>
        <span>Aggressive</span>
      </div>
    </div>
  );
}
