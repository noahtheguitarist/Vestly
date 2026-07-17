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
        {interactive && (
          <input
            type="range"
            min={1}
            max={10}
            step={1}
            value={value}
            onChange={(e) => onChange?.(Number(e.target.value))}
            className="absolute inset-0 h-2 w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:-translate-y-1/2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-brand [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow"
          />
        )}
        {!interactive && (
          <div
            className="absolute top-1/2 h-4 w-4 -translate-y-1/2 -translate-x-1/2 rounded-full border-2 border-brand bg-white shadow"
            style={{ left: `${pct}%` }}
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
