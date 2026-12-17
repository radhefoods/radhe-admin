// Days and tax periods of billing (40). A day is `YYYY-MM-DD` in Germany.

import type { BillingSettings } from "../../src/lib/api/types/index.ts";
import { addDays } from "../time.ts";

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** A year (`2026`), a quarter (`2026-Q4`) or a month (`2026-11`). */
export const PERIOD_PATTERN = /^\d{4}(-Q[1-4]|-(0[1-9]|1[0-2]))?$/;

export interface TaxPeriod {
  key: string;
  kind: "year" | "quarter" | "month";
  year: number;
  from: string;
  to: string;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The last day of a month, `month` from 1 to 12. */
function monthEnd(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(last)}`;
}

/** The first and the last day of a period. The key must fit `PERIOD_PATTERN`. */
export function taxPeriod(key: string): TaxPeriod {
  const year = Number(key.slice(0, 4));
  if (key.length === 4) {
    return {
      key,
      kind: "year",
      year,
      from: `${year}-01-01`,
      to: `${year}-12-31`,
    };
  }
  if (key[5] === "Q") {
    const quarter = Number(key[6]);
    const first = (quarter - 1) * 3 + 1;
    return {
      key,
      kind: "quarter",
      year,
      from: `${year}-${pad(first)}-01`,
      to: monthEnd(year, first + 2),
    };
  }
  const month = Number(key.slice(5, 7));
  return {
    key,
    kind: "month",
    year,
    from: `${year}-${pad(month)}-01`,
    to: monthEnd(year, month),
  };
}

/** The key of the quarter or the month a day lies in. */
export function periodKeyOf(
  day: string,
  interval: "quarter" | "month",
): string {
  if (interval === "month") return day.slice(0, 7);
  const month = Number(day.slice(5, 7));
  return `${day.slice(0, 4)}-Q${Math.ceil(month / 3)}`;
}

/** The same day of the month, some months later. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const moved = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + months, d ?? 1));
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
}

/** The months a range touches, each cut to the range. */
export function monthsOf(
  from: string,
  to: string,
): { month: string; from: string; to: string }[] {
  const months: { month: string; from: string; to: string }[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  for (let guard = 0; guard < 600; guard += 1) {
    const key = `${year}-${pad(month)}`;
    const first = `${key}-01`;
    if (first > to) break;
    const last = monthEnd(year, month);
    months.push({
      month: key,
      from: first < from ? from : first,
      to: last > to ? to : last,
    });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** A day as a document prints it: `17.12.2026` in German, `17 Dec 2026` in English. */
export function printedDay(day: string, language: "en" | "de"): string {
  const [y, m, d] = day.split("-");
  if (language === "de") return `${d}.${m}.${y}`;
  const names = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${Number(d)} ${names[Number(m) - 1] ?? m} ${y}`;
}

// --- The due day of a VAT return -----------------------------------------------
// A deadline of the tax office that falls on a Saturday, a Sunday or a public
// holiday moves to the next working day (§ 108 AO).

/** Easter Sunday of a year (Gauss, Gregorian calendar). */
function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const inStates = (states: string) => new Set(states.split(" "));

/** Holidays that only some states keep: month-day and the states. */
const REGIONAL_FIXED: [string, Set<string>][] = [
  ["01-06", inStates("BW BY ST")],
  ["03-08", inStates("BE MV")],
  ["08-15", inStates("SL")],
  ["09-20", inStates("TH")],
  ["10-31", inStates("BB HB HH MV NI SN ST SH TH")],
  ["11-01", inStates("BW BY NW RP SL")],
];

/** Corpus Christi, 60 days after Easter Sunday. */
const CORPUS_CHRISTI = inStates("BW BY HE NW RP SL");

function publicHolidays(year: number, state: string): Set<string> {
  const easter = easterSunday(year);
  const days = new Set<string>([
    `${year}-01-01`,
    addDays(easter, -2),
    addDays(easter, 1),
    `${year}-05-01`,
    addDays(easter, 39),
    addDays(easter, 50),
    `${year}-10-03`,
    `${year}-12-25`,
    `${year}-12-26`,
  ]);
  for (const [day, states] of REGIONAL_FIXED) {
    if (states.has(state)) days.add(`${year}-${day}`);
  }
  if (CORPUS_CHRISTI.has(state)) days.add(addDays(easter, 60));
  return days;
}

function nextWorkingDay(date: string, state: string): string {
  let day = date;
  for (let guard = 0; guard < 10; guard += 1) {
    const weekday = new Date(`${day}T12:00:00.000Z`).getUTCDay();
    const holiday = publicHolidays(Number(day.slice(0, 4)), state).has(day);
    if (weekday !== 0 && weekday !== 6 && !holiday) return day;
    day = addDays(day, 1);
  }
  return day;
}

/**
 * The day the return of a period is due: the `dueDay` of the month after
 * the period, a month later with a standing extension, moved to the next
 * working day.
 */
export function vatReturnDueDate(
  period: Pick<TaxPeriod, "to">,
  settings: Pick<BillingSettings, "vatReturn">,
): string {
  const { dueDay, extensionMonths, state } = settings.vatReturn;
  const month = addMonths(addDays(period.to, 1), extensionMonths);
  return nextWorkingDay(`${month.slice(0, 8)}${pad(dueDay)}`, state);
}
