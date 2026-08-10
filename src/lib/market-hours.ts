// US equity market hours, in the market's own timezone.
//
// Everything here works off the wall-clock time in America/New_York rather than the
// viewer's locale, because "is the market open" is a fact about New York, not about
// where the user happens to be sitting. Using the local clock would tell someone in
// London the market opens at 9:30 their time, which is wrong by five hours.

const ET = "America/New_York";

const REGULAR_OPEN_MIN = 9 * 60 + 30; // 09:30 ET
const REGULAR_CLOSE_MIN = 16 * 60; // 16:00 ET
const EARLY_CLOSE_MIN = 13 * 60; // 13:00 ET on half-days

/** Full-day closures, as YYYY-MM-DD in ET. Observed dates, not nominal ones. */
const HOLIDAYS: Record<string, string> = {
  "2025-01-01": "New Year's Day",
  "2025-01-09": "a national day of mourning",
  "2025-01-20": "Martin Luther King Jr. Day",
  "2025-02-17": "Presidents' Day",
  "2025-04-18": "Good Friday",
  "2025-05-26": "Memorial Day",
  "2025-06-19": "Juneteenth",
  "2025-07-04": "Independence Day",
  "2025-09-01": "Labor Day",
  "2025-11-27": "Thanksgiving",
  "2025-12-25": "Christmas Day",
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Presidents' Day",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving",
  "2026-12-25": "Christmas Day",
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Presidents' Day",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth (observed)",
  "2027-07-05": "Independence Day (observed)",
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving",
  "2027-12-24": "Christmas Day (observed)",
};

/** Days the market closes at 13:00 ET. */
const HALF_DAYS: Record<string, string> = {
  "2025-07-03": "the day before Independence Day",
  "2025-11-28": "the day after Thanksgiving",
  "2025-12-24": "Christmas Eve",
  "2026-11-27": "the day after Thanksgiving",
  "2026-12-24": "Christmas Eve",
  "2027-11-26": "the day after Thanksgiving",
};

interface EtParts {
  ymd: string;
  weekday: number; // 0 = Sunday
  minutes: number; // minutes since ET midnight
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function etParts(at: Date): EtParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ET,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(at);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  // Intl renders midnight as hour 24 in some environments; normalize it to 0.
  const hour = Number(get("hour")) % 24;

  return {
    ymd: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: WEEKDAY_INDEX[get("weekday")] ?? 0,
    minutes: hour * 60 + Number(get("minute")),
  };
}

export type MarketPhase = "open" | "premarket" | "afterhours" | "weekend" | "holiday";

export interface MarketStatus {
  open: boolean;
  phase: MarketPhase;
  /** One-line headline, e.g. "Market closed". */
  title: string;
  /** The specific reason plus when it next opens. */
  detail: string;
  /** Closing time for the current or next session, as an ET label. */
  closesAt: string;
}

const REGULAR_HOURS_LINE = "Regular hours are 9:30am – 4:00pm ET, Monday through Friday.";

function nextOpenLabel(from: EtParts): string {
  // Walk forward day by day until a session actually happens.
  const [y, m, d] = from.ymd.split("-").map(Number);
  for (let i = 0; i <= 10; i++) {
    // Noon UTC keeps the date stable regardless of DST when stepping days.
    const probe = new Date(Date.UTC(y, m - 1, d + i, 16, 0, 0));
    const p = etParts(probe);
    const isWeekend = p.weekday === 0 || p.weekday === 6;
    const isHoliday = Boolean(HOLIDAYS[p.ymd]);
    if (isWeekend || isHoliday) continue;
    // Today only counts if the opening bell is still ahead of us.
    if (i === 0 && from.minutes >= REGULAR_OPEN_MIN) continue;

    if (i === 0) return "later today at 9:30am ET";
    if (i === 1) return "tomorrow at 9:30am ET";
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: ET, weekday: "long" }).format(probe);
    return `${weekday} at 9:30am ET`;
  }
  return "at 9:30am ET on the next trading day";
}

/**
 * Whether US equities are trading right now, and a plain-language explanation when
 * they aren't. Callers should show `title` prominently and `detail` underneath.
 */
export function marketStatus(at: Date = new Date()): MarketStatus {
  const p = etParts(at);
  const holiday = HOLIDAYS[p.ymd];
  const halfDay = HALF_DAYS[p.ymd];
  const closeMin = halfDay ? EARLY_CLOSE_MIN : REGULAR_CLOSE_MIN;
  const closesAt = halfDay ? "1:00pm ET" : "4:00pm ET";

  if (holiday) {
    return {
      open: false,
      phase: "holiday",
      title: "Market closed — holiday",
      detail: `US markets are closed for ${holiday}. Trading resumes ${nextOpenLabel(p)}.`,
      closesAt,
    };
  }

  if (p.weekday === 0 || p.weekday === 6) {
    return {
      open: false,
      phase: "weekend",
      title: "Market closed — weekend",
      detail: `${REGULAR_HOURS_LINE} Trading resumes ${nextOpenLabel(p)}.`,
      closesAt,
    };
  }

  if (p.minutes < REGULAR_OPEN_MIN) {
    return {
      open: false,
      phase: "premarket",
      title: "Market closed — opens 9:30am ET",
      detail: `${REGULAR_HOURS_LINE} Trading resumes ${nextOpenLabel(p)}.`,
      closesAt,
    };
  }

  if (p.minutes >= closeMin) {
    return {
      open: false,
      phase: "afterhours",
      title: `Market closed — today's session ended at ${closesAt}`,
      detail: halfDay
        ? `Today was a shortened session (${halfDay}), closing at ${closesAt}. ${REGULAR_HOURS_LINE} Trading resumes ${nextOpenLabel(p)}.`
        : `${REGULAR_HOURS_LINE} Trading resumes ${nextOpenLabel(p)}.`,
      closesAt,
    };
  }

  return {
    open: true,
    phase: "open",
    title: "Market open",
    detail: halfDay
      ? `Shortened session — the market closes early at ${closesAt} (${halfDay}).`
      : `Today's session runs until ${closesAt}.`,
    closesAt,
  };
}

export function isMarketOpen(at: Date = new Date()): boolean {
  return marketStatus(at).open;
}
