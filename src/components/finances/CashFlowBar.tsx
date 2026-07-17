"use client";

import { formatCurrency } from "@/lib/format";

interface Segment {
  label: string;
  value: number;
  color: string;
}

export function CashFlowBar({ segments, total }: { segments: Segment[]; total: number }) {
  return (
    <div className="viz-root">
      <div className="flex h-8 w-full overflow-hidden rounded-lg bg-surface">
        {segments.map((s) =>
          s.value > 0 ? (
            <div
              key={s.label}
              title={`${s.label}: ${formatCurrency(s.value)}`}
              style={{ width: `${Math.max((s.value / total) * 100, 1.5)}%`, backgroundColor: s.color }}
              className="h-full first:rounded-l-lg last:rounded-r-lg"
            />
          ) : null,
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-text-secondary">
        {segments.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}: <span className="font-medium text-text-primary">{formatCurrency(s.value)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
