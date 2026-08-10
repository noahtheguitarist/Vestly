// The Vestly mark: a gold "V" cut through an ascending bar chart, with the right
// arm carrying on into an arrow. Gold on deep green — deliberately nothing like the
// blue rounded-square that read as a payments app.

const GOLD_FROM = "#F9D468";
const GOLD_TO = "#D28E12";
const GREEN_FROM = "#1D4C3D";
const GREEN_TO = "#0B2620";

export function VestlyMark({
  size = 40,
  className = "",
  rounded = true,
}: {
  size?: number;
  className?: string;
  rounded?: boolean;
}) {
  // Unique gradient ids so multiple marks on one page don't collide.
  const uid = `vestly-${size}-${rounded ? "r" : "s"}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      role="img"
      aria-label="Vestly"
    >
      <defs>
        <linearGradient id={`${uid}-gold`} x1="12" y1="8" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor={GOLD_FROM} />
          <stop offset="1" stopColor={GOLD_TO} />
        </linearGradient>
        <linearGradient id={`${uid}-green`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor={GREEN_FROM} />
          <stop offset="1" stopColor={GREEN_TO} />
        </linearGradient>
      </defs>

      <rect width="64" height="64" rx={rounded ? 15 : 0} fill={`url(#${uid}-green)`} />

      {/* Ascending bars, held back to a whisper so they read as texture behind the
          V rather than competing with it at small sizes. */}
      <g fill={`url(#${uid}-gold)`} opacity="0.4">
        <rect x="22" y="34" width="6" height="13" rx="2" />
        <rect x="31" y="28" width="6" height="19" rx="2" />
        <rect x="40" y="22" width="6" height="25" rx="2" />
      </g>

      {/* The V — its right arm keeps going, becoming the growth arrow */}
      <path
        d="M11 12 L24 44 Q27.5 51 32 44 L46 18"
        stroke={`url(#${uid}-gold)`}
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      {/* Solid arrowhead — a filled triangle stays legible where a chevron muddles. */}
      <path d="M53 9 L37.5 13 L49 24 Z" fill={`url(#${uid}-gold)`} />
    </svg>
  );
}

/** The "VESTLY" wordmark in the display face. */
export function VestlyWordmark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`font-display font-bold uppercase tracking-[0.06em] text-text-primary ${className}`}
    >
      Vestly
    </span>
  );
}

/** Mark + wordmark + optional tagline, as it appears on the brand sheet. */
export function VestlyLockup({
  size = 40,
  tagline = false,
  className = "",
}: {
  size?: number;
  tagline?: boolean;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <VestlyMark size={size} />
      <span className="flex flex-col leading-none">
        <VestlyWordmark className="text-lg" />
        {tagline && (
          <span className="mt-1 text-[9px] font-medium uppercase tracking-[0.18em] text-text-muted">
            Investment Automator Assistant
          </span>
        )}
      </span>
    </span>
  );
}
