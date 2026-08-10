"use client";

import { useMemo, useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { HelpTip } from "@/components/ui/HelpTip";
import { formatPct } from "@/lib/format";
import {
  CONFIDENCE_LEVELS,
  GLOSSARY,
  assumptionsFor,
  project,
  realizedVolatility,
  type ConfidenceLevel,
} from "@/lib/projections";
import type { Security } from "@/lib/types";

/**
 * The forward-looking view: a central estimate, an explicit range, and a confidence
 * level the user can change — each with a "?" that explains what it actually means.
 */
export function ProjectionCard({ security }: { security: Security }) {
  const [confidence, setConfidence] = useState<ConfidenceLevel>(90);
  const [horizon, setHorizon] = useState(1);

  const observedVol = useMemo(
    () => realizedVolatility(security.history.map((p) => p.value)),
    [security.history],
  );

  const projection = useMemo(() => {
    const { expectedPct, volatilityPct } = assumptionsFor(security.type, observedVol);
    return project({ expectedPct, volatilityPct, horizonYears: horizon, confidence });
  }, [security.type, observedVol, horizon, confidence]);

  // Where the central estimate sits inside the band, for the marker position.
  const span = projection.highPct - projection.lowPct || 1;
  const centerAt = ((projection.centralPct - projection.lowPct) / span) * 100;

  return (
    <Card>
      <CardHeader
        title="Projected return"
        subtitle="An estimate built from long-run asset behavior and this security's own volatility — never a guarantee"
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-xs text-text-muted">Over</span>
        <div className="inline-flex rounded-full border border-border-strong bg-surface p-0.5 text-xs font-medium">
          {[
            { label: "1 year", years: 1 },
            { label: "5 years", years: 5 },
            { label: "10 years", years: 10 },
          ].map((h) => (
            <button
              key={h.years}
              onClick={() => setHorizon(h.years)}
              className={`rounded-full px-3 py-1.5 transition-colors ${
                horizon === h.years ? "bg-brand text-white" : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {h.label}
            </button>
          ))}
        </div>
        <HelpTip title="Time horizon">{GLOSSARY.timeHorizon}</HelpTip>

        <span className="ml-auto flex items-center gap-2">
          <span className="text-xs text-text-muted">Confidence</span>
          <select
            value={confidence}
            onChange={(e) => setConfidence(Number(e.target.value) as ConfidenceLevel)}
            className="rounded-lg border border-border-strong bg-surface px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand/40"
          >
            {CONFIDENCE_LEVELS.map((c) => (
              <option key={c} value={c}>
                {c}%
              </option>
            ))}
          </select>
          <HelpTip title="Confidence interval">{GLOSSARY.confidenceInterval}</HelpTip>
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <p className="flex items-center text-xs text-text-muted">
            Central projection
            <HelpTip title="Central projection">{GLOSSARY.centralProjection}</HelpTip>
          </p>
          <p className="stat-num mt-1 text-3xl font-medium text-text-primary">
            {formatPct(projection.centralPct, { showSign: true, digits: 1 })}
            <span className="ml-1 text-sm font-normal text-text-muted">/yr</span>
          </p>
        </div>

        <div>
          <p className="flex items-center text-xs text-text-muted">
            Likely range
            <HelpTip title="Likely range">{GLOSSARY.likelyRange}</HelpTip>
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
            {formatPct(projection.lowPct, { showSign: true, digits: 1 })} to{" "}
            {formatPct(projection.highPct, { showSign: true, digits: 1 })}
          </p>
          <p className="text-[11px] text-text-muted">
            {projection.confidencePct}% of outcomes, annualized
          </p>
        </div>

        <div>
          <p className="flex items-center text-xs text-text-muted">
            Volatility
            <HelpTip title="Volatility">{GLOSSARY.volatility}</HelpTip>
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
            {projection.volatilityPct.toFixed(0)}%
          </p>
          <p className="text-[11px] text-text-muted">
            {observedVol ? "measured from this security" : "asset-class estimate"}
          </p>
        </div>
      </div>

      <div className="mt-5">
        <div className="relative h-2.5 rounded-full bg-gradient-to-r from-status-critical/35 via-border-strong to-status-good/35">
          <div
            className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded bg-text-primary"
            style={{ left: `${Math.max(2, Math.min(98, centerAt))}%` }}
          />
        </div>
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-text-muted">
          <span>{formatPct(projection.lowPct, { showSign: true, digits: 0 })}</span>
          <span className="text-text-secondary">central</span>
          <span>{formatPct(projection.highPct, { showSign: true, digits: 0 })}</span>
        </div>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-text-secondary">
        Notice how the range tightens as the horizon lengthens: a single year can land almost anywhere,
        while a ten-year average clusters far more tightly around the centre. That narrowing is the
        entire argument for staying invested — and about {100 - projection.confidencePct} times in 100
        the result still falls outside this band, in either direction.
      </p>
    </Card>
  );
}
