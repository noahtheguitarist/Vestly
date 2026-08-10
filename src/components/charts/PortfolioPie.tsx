"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { formatCurrency, formatPct } from "@/lib/format";
import type { Slice } from "@/lib/portfolio-summary";

/**
 * The dashboard allocation breakdown: percentage AND cash value on every row, so a
 * "38%" slice never has to be mentally converted into dollars.
 */
export function PortfolioPie({ slices, total }: { slices: Slice[]; total: number }) {
  if (slices.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-text-muted">
        Nothing allocated yet — fund your account and this fills in.
      </p>
    );
  }

  // A single-slice portfolio has no gaps to draw; a paddingAngle on one slice leaves
  // a visible notch in what should be an unbroken ring.
  const paddingAngle = slices.length > 1 ? 2 : 0;

  return (
    // Stacked, not side-by-side: this sits in a one-third-width dashboard column,
    // where a horizontal split squeezed the labels into three-line wraps.
    <div className="viz-root flex flex-col gap-4">
      <div className="mx-auto h-[168px] w-[168px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              innerRadius={50}
              outerRadius={76}
              paddingAngle={paddingAngle}
              stroke="var(--surface-raised)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {slices.map((s) => (
                <Cell key={s.key} fill={`var(${s.color})`} />
              ))}
            </Pie>
            <Tooltip content={<PieTooltip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>

      <ul className="space-y-2.5">
        {slices.map((s) => (
          <li key={s.key}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-baseline gap-2 text-text-secondary">
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 translate-y-0.5 rounded-full"
                  style={{ backgroundColor: `var(${s.color})` }}
                />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                <span className="font-semibold text-text-primary">{formatPct(s.pct, { digits: 0 })}</span>
                <span className="ml-2 text-text-muted">{formatCurrency(s.value)}</span>
              </span>
            </div>
            <p className="mt-0.5 pl-[1.125rem] text-[11px] leading-snug text-text-muted">{s.hint}</p>
          </li>
        ))}
        <li className="flex items-center justify-between border-t border-border pt-2 text-sm">
          <span className="font-medium text-text-secondary">Total</span>
          <span className="stat-num font-semibold text-text-primary">{formatCurrency(total)}</span>
        </li>
      </ul>
    </div>
  );
}

function PieTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { name: string; value: number; payload: Slice }[];
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0];
  return (
    <div className="rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-text-primary">{item.name}</p>
      <p className="text-text-secondary">
        {formatCurrency(item.value)} · {formatPct(item.payload.pct, { digits: 0 })}
      </p>
    </div>
  );
}
