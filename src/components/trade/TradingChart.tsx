"use client";

import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { Bar as Candle } from "@/lib/trading/strategies";
import type { Position } from "@/lib/trading/engine";
import { formatCurrency } from "@/lib/format";
import { marketStatus } from "@/lib/market-hours";

export interface ChartPoint {
  i: number;
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  /** [low, high] — the range the candle body is drawn inside. */
  range: [number, number];
}

export function toChartPoints(bars: Candle[], from: number, to: number): ChartPoint[] {
  const out: ChartPoint[] = [];
  for (let i = Math.max(0, from); i <= Math.min(bars.length - 1, to); i++) {
    const b = bars[i];
    out.push({ i, t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, range: [b.l, b.h] });
  }
  return out;
}

/**
 * The trading chart: candles, the live price line, and — when a position is open —
 * the risk and reward zones shaded from the entry candle forward, with the stop and
 * target marked on the price axis.
 *
 * The price axis sits on the right with horizontal gridlines, which is where a
 * trader's eye goes to read a level off the chart.
 */
export function TradingChart({
  points,
  position,
  entryIndex,
  rewardRatio = 3,
  height = 340,
}: {
  points: ChartPoint[];
  position: Position | null;
  entryIndex: number | null;
  rewardRatio?: number;
  height?: number;
}) {
  if (points.length < 2) {
    // An empty chart outside trading hours isn't a failure — say which it is, so a
    // closed market doesn't read as a broken feed.
    const status = marketStatus();
    return (
      <div
        className="flex flex-col items-center justify-center gap-1.5 px-6 text-center"
        style={{ height }}
      >
        {status.open ? (
          <p className="text-sm text-text-muted">Waiting for price data…</p>
        ) : (
          <>
            <p className="text-sm font-medium text-text-secondary">{status.title}</p>
            <p className="max-w-sm text-xs leading-relaxed text-text-muted">{status.detail}</p>
          </>
        )}
      </div>
    );
  }

  let min = Math.min(...points.map((p) => p.l));
  let max = Math.max(...points.map((p) => p.h));
  if (position) {
    min = Math.min(min, position.stopPrice, position.targetPrice);
    max = Math.max(max, position.stopPrice, position.targetPrice);
  }
  const pad = (max - min) * 0.08 || max * 0.01;
  const domain: [number, number] = [min - pad, max + pad];

  const firstIdx = points[0].i;
  const lastIdx = points[points.length - 1].i;
  // Zones start at the entry candle when it's still on screen, otherwise at the
  // left edge — so a long-running position still shows its zones.
  const zoneStart =
    position && entryIndex != null ? Math.max(firstIdx, entryIndex) : null;

  return (
    <div>
      <div className="viz-root" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 8, right: 66, bottom: 4, left: 4 }}>
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--border)"
              vertical={false}
            />
            <XAxis dataKey="i" type="number" domain={[firstIdx, lastIdx]} hide />
            <YAxis
              orientation="right"
              domain={domain}
              width={62}
              tickCount={6}
              tick={{ fontSize: 11, fill: "var(--text-muted)" }}
              tickFormatter={(v: number) => `$${v.toFixed(2)}`}
              axisLine={false}
              tickLine={false}
            />

            {/* Risk: entry down to the stop. Reward: entry out to the target. */}
            {position && zoneStart != null && (
              <>
                <ReferenceArea
                  x1={zoneStart}
                  x2={lastIdx}
                  y1={Math.min(position.avgPrice, position.stopPrice)}
                  y2={Math.max(position.avgPrice, position.stopPrice)}
                  fill="var(--status-critical)"
                  fillOpacity={0.13}
                  stroke="none"
                />
                <ReferenceArea
                  x1={zoneStart}
                  x2={lastIdx}
                  y1={Math.min(position.avgPrice, position.targetPrice)}
                  y2={Math.max(position.avgPrice, position.targetPrice)}
                  fill="var(--series-1)"
                  fillOpacity={0.16}
                  stroke="none"
                />
              </>
            )}

            <Bar dataKey="range" shape={<CandleShape />} isAnimationActive={false} />

            <Line
              type="monotone"
              dataKey="c"
              stroke="var(--brand)"
              strokeWidth={1.5}
              dot={false}
              isAnimationActive={false}
            />

            {position && (
              <>
                <ReferenceLine
                  y={position.avgPrice}
                  stroke="var(--text-secondary)"
                  strokeDasharray="5 4"
                  label={<LevelBadge text="ENTRY" tone="neutral" />}
                />
                <ReferenceLine
                  y={position.stopPrice}
                  stroke="var(--status-critical)"
                  strokeWidth={1.4}
                  label={<LevelBadge text="SL" tone="bad" />}
                />
                <ReferenceLine
                  y={position.targetPrice}
                  stroke="var(--status-good)"
                  strokeDasharray="5 4"
                  label={<LevelBadge text="TP" tone="good" />}
                />
              </>
            )}

            <Tooltip content={<CandleTooltip />} cursor={{ stroke: "var(--border-strong)" }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-status-critical/50" />
          Risk (to stop-loss)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "var(--series-1)" }} />
          Reward target (1:{rewardRatio})
        </span>
        {position && (
          <span className="tabular-nums">
            SL {formatCurrency(position.stopPrice, { maxFractionDigits: 2 })} · Entry{" "}
            {formatCurrency(position.avgPrice, { maxFractionDigits: 2 })} · TP{" "}
            {formatCurrency(position.targetPrice, { maxFractionDigits: 2 })}
          </span>
        )}
      </div>
    </div>
  );
}

/** A rounded pill on the right edge marking a price level. */
function LevelBadge(props: {
  text?: string;
  tone?: "good" | "bad" | "neutral";
  viewBox?: { x?: number; y?: number; width?: number; height?: number };
}) {
  const { text = "", tone = "neutral", viewBox } = props;
  if (!viewBox) return null;
  const fill =
    tone === "good" ? "var(--status-good)" : tone === "bad" ? "var(--status-critical)" : "var(--text-muted)";
  const w = text.length > 3 ? 44 : 26;
  const x = (viewBox.x ?? 0) + (viewBox.width ?? 0) - w + 2;
  const y = (viewBox.y ?? 0) - 8;
  return (
    <g>
      <rect x={x} y={y} width={w} height={16} rx={4} fill={fill} />
      <text
        x={x + w / 2}
        y={y + 11.5}
        textAnchor="middle"
        fontSize={9.5}
        fontWeight={700}
        fill="#fff"
      >
        {text}
      </text>
    </g>
  );
}

interface ShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: ChartPoint;
}

/** One candle: a high-low wick with the open-close body over it. */
function CandleShape({ x = 0, y = 0, width = 0, height = 0, payload }: ShapeProps) {
  if (!payload) return null;
  const { o, c, h, l } = payload;
  const up = c >= o;
  const color = up ? "var(--status-good)" : "var(--status-critical)";

  const span = h - l;
  const priceToY = (p: number) => (span > 0 ? y + ((h - p) / span) * height : y);

  const bodyTop = priceToY(Math.max(o, c));
  const bodyHeight = Math.max(1, priceToY(Math.min(o, c)) - bodyTop);
  const bodyWidth = Math.max(1.5, Math.min(width * 0.66, 8));
  const cx = x + width / 2;

  return (
    <g>
      <line x1={cx} y1={y} x2={cx} y2={y + height} stroke={color} strokeWidth={1} />
      <rect
        x={cx - bodyWidth / 2}
        y={bodyTop}
        width={bodyWidth}
        height={bodyHeight}
        fill={color}
        opacity={up ? 0.92 : 1}
      />
    </g>
  );
}

function CandleTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const up = p.c >= p.o;
  return (
    <div className="rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-text-primary">
        {new Date(p.t).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
          second: "2-digit",
        })}
      </p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums text-text-secondary">
        <span>Open</span>
        <span className="text-right">{formatCurrency(p.o, { maxFractionDigits: 2 })}</span>
        <span>High</span>
        <span className="text-right">{formatCurrency(p.h, { maxFractionDigits: 2 })}</span>
        <span>Low</span>
        <span className="text-right">{formatCurrency(p.l, { maxFractionDigits: 2 })}</span>
        <span>Close</span>
        <span
          className={`text-right font-semibold ${up ? "text-status-good" : "text-status-critical"}`}
        >
          {formatCurrency(p.c, { maxFractionDigits: 2 })}
        </span>
      </div>
    </div>
  );
}
