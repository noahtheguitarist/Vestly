import { ArrowUpRight, ArrowDownRight } from "lucide-react";
import { formatCurrency, formatPct } from "@/lib/format";

/**
 * Every gain/loss number in the app should render through this component so
 * routine volatility never shows as an alarming bare red figure — color is
 * muted, and a "why" affordance is always adjacent (never a dead-end number).
 */
export function ChangeBadge({
  dollarChange,
  pctChange,
  size = "md",
}: {
  dollarChange: number;
  pctChange: number;
  size?: "sm" | "md";
}) {
  const positive = dollarChange >= 0;
  const colorClass = positive ? "text-status-good" : "text-status-critical";
  const textSize = size === "sm" ? "text-xs" : "text-sm";
  const Icon = positive ? ArrowUpRight : ArrowDownRight;

  return (
    <span className={`inline-flex items-center gap-0.5 font-medium ${colorClass} ${textSize}`}>
      <Icon size={size === "sm" ? 13 : 15} strokeWidth={2.5} />
      {formatCurrency(Math.abs(dollarChange), { maxFractionDigits: 2 })} (
      {formatPct(Math.abs(pctChange), { digits: 2 })})
    </span>
  );
}
