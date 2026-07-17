"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import type { AllocationBucket } from "@/lib/mock-data";
import { formatCurrency, formatPct } from "@/lib/format";

const COLOR_BY_LABEL: Record<string, string> = {
  Stocks: "var(--series-1)",
  Bonds: "var(--series-5)",
  "Real Estate": "var(--series-6)",
  Cash: "var(--text-muted)",
};

export function AllocationDonut({ data }: { data: AllocationBucket[] }) {
  return (
    <div className="viz-root flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="mx-auto h-[160px] w-[160px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius={48}
              outerRadius={72}
              paddingAngle={2}
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={d.label} fill={COLOR_BY_LABEL[d.label] ?? "var(--series-7)"} />
              ))}
            </Pie>
            <Tooltip content={<DonutTooltip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex-1 space-y-2">
        {data.map((d) => (
          <li key={d.label} className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-text-secondary">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: COLOR_BY_LABEL[d.label] ?? "var(--series-7)" }}
              />
              {d.label}
            </span>
            <span className="font-medium text-text-primary">
              {formatPct(d.pct, { digits: 0 })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DonutTooltip({ active, payload }: { active?: boolean; payload?: { name: string; value: number; payload: AllocationBucket }[] }) {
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
