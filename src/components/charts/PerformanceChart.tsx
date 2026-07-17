"use client";

import { useMemo } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import type { PricePoint, Timeframe } from "@/lib/types";
import { formatCurrency, formatDate, formatPct } from "@/lib/format";

interface Props {
  data: PricePoint[];
  timeframe: Timeframe;
  showBenchmark: boolean;
  benchmarkLabel?: string;
  height?: number;
}

function tickFormatterFor(timeframe: Timeframe) {
  if (timeframe === "1D") {
    return (iso: string) =>
      new Date(iso).toLocaleTimeString("en-US", { hour: "numeric" });
  }
  if (timeframe === "1W" || timeframe === "1M") {
    return (iso: string) => formatDate(iso, { month: "short", day: "numeric" });
  }
  return (iso: string) => formatDate(iso, { month: "short", year: "2-digit" });
}

export function PerformanceChart({
  data,
  timeframe,
  showBenchmark,
  benchmarkLabel = "S&P 500",
  height = 260,
}: Props) {
  const tickFormatter = tickFormatterFor(timeframe);

  const dollarSeries = useMemo(
    () => data.map((d) => ({ date: d.date, value: d.value })),
    [data],
  );

  const indexedSeries = useMemo(() => {
    if (data.length === 0) return [];
    const base = data[0].value;
    const baseBench = data[0].benchmarkValue;
    return data.map((d) => ({
      date: d.date,
      portfolio: ((d.value - base) / base) * 100,
      benchmark: ((d.benchmarkValue - baseBench) / baseBench) * 100,
    }));
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="flex h-[260px] items-center justify-center text-sm text-text-muted">
        No data for this range.
      </div>
    );
  }

  if (!showBenchmark) {
    return (
      <div className="viz-root">
        <ResponsiveContainer width="100%" height={height}>
          <AreaChart data={dollarSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="portfolioFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.28} />
                <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border-strong)" strokeDasharray="0" opacity={0.5} />
            <XAxis
              dataKey="date"
              tickFormatter={tickFormatter}
              tick={{ fill: "var(--text-muted)", fontSize: 11 }}
              axisLine={{ stroke: "var(--border-strong)" }}
              tickLine={false}
              minTickGap={40}
            />
            <YAxis
              tickFormatter={(v: number) => formatCurrency(v, { maxFractionDigits: 0 })}
              tick={{ fill: "var(--text-muted)", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={64}
              domain={["auto", "auto"]}
            />
            <Tooltip content={<DollarTooltip />} />
            <Area
              type="monotone"
              dataKey="value"
              stroke="var(--series-1)"
              strokeWidth={2}
              fill="url(#portfolioFill)"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <div className="viz-root">
      <div className="mb-2 flex items-center gap-4 text-xs text-text-secondary">
        <LegendSwatch color="var(--series-1)" label="Your portfolio" />
        <LegendSwatch color="var(--text-muted)" label={benchmarkLabel} dashed />
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={indexedSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border-strong)" opacity={0.5} />
          <XAxis
            dataKey="date"
            tickFormatter={tickFormatter}
            tick={{ fill: "var(--text-muted)", fontSize: 11 }}
            axisLine={{ stroke: "var(--border-strong)" }}
            tickLine={false}
            minTickGap={40}
          />
          <YAxis
            tickFormatter={(v: number) => formatPct(v, { showSign: true, digits: 0 })}
            tick={{ fill: "var(--text-muted)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={52}
          />
          <Tooltip content={<PctTooltip benchmarkLabel={benchmarkLabel} />} />
          <Line
            type="monotone"
            dataKey="portfolio"
            stroke="var(--series-1)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0 }}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="benchmark"
            stroke="var(--text-muted)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
            activeDot={{ r: 3, strokeWidth: 0 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function LegendSwatch({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block h-0.5 w-3.5 rounded-full"
        style={{ backgroundColor: dashed ? "transparent" : color, borderTop: dashed ? `1.5px dashed ${color}` : undefined }}
      />
      {label}
    </span>
  );
}

function DollarTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-0.5 text-text-muted">{label ? formatDate(label, { month: "short", day: "numeric", year: "numeric" }) : ""}</p>
      <p className="font-semibold text-text-primary">{formatCurrency(payload[0].value, { maxFractionDigits: 2 })}</p>
    </div>
  );
}

function PctTooltip({
  active,
  payload,
  label,
  benchmarkLabel,
}: {
  active?: boolean;
  payload?: { value: number; dataKey: string }[];
  label?: string;
  benchmarkLabel: string;
}) {
  if (!active || !payload?.length) return null;
  const portfolio = payload.find((p) => p.dataKey === "portfolio")?.value ?? 0;
  const benchmark = payload.find((p) => p.dataKey === "benchmark")?.value ?? 0;
  return (
    <div className="rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 text-text-muted">{label ? formatDate(label, { month: "short", day: "numeric", year: "numeric" }) : ""}</p>
      <p className="text-text-primary">
        <span className="font-semibold">{formatPct(portfolio, { showSign: true })}</span> your portfolio
      </p>
      <p className="text-text-secondary">
        {formatPct(benchmark, { showSign: true })} {benchmarkLabel}
      </p>
    </div>
  );
}
