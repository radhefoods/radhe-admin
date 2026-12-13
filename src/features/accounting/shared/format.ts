// How Tax & Accounting prints what the API answers (38). The panel works
// out no amount, no rate and no day: it prints them. `null` is "not known"
// and reads as a dash, never as 0.

import type {
  AccountingDay,
  AccountingPercent,
  Cents,
  IsoDateTime,
  VatRate,
} from "@/lib/api/types";
import { formatDateTime, formatDay } from "@/lib/format/dates";
import { formatMoney, formatVatRate } from "@/lib/format/money";

export const DASH = "–";

type Maybe<T> = T | null | undefined;

/** Whole cents as money: `1999` is `€19.99`; `null` is a dash. */
export function cents(value: Maybe<Cents>): string {
  return value === null || value === undefined || !Number.isSafeInteger(value)
    ? DASH
    : formatMoney(value);
}

/** Hundredths of a percent: `700` is `7 %`; `null` is a dash. */
export function rate(value: Maybe<VatRate>): string {
  return value === null || value === undefined || !Number.isSafeInteger(value)
    ? DASH
    : formatVatRate(value);
}

/** Plain percent (`margin`, `roi`, `utilization`, `change`, `completion`). */
export function percent(value: Maybe<AccountingPercent>): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? DASH
    : `${value.toLocaleString("en", { maximumFractionDigits: 2 })} %`;
}

/** A count or a quantity with thousands separators. */
export function count(value: Maybe<number>): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? DASH
    : value.toLocaleString("en", { maximumFractionDigits: 3 });
}

/** A ratio such as the ROAS: `3.42`; `null` is a dash. */
export function ratio(value: Maybe<number>): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? DASH
    : value.toLocaleString("en", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
}

/** A calendar day as the panel prints days: `5 Oct 2026`. */
export function day(value: Maybe<AccountingDay>): string {
  return value ? formatDay(value) : DASH;
}

/** A moment in German time. */
export function moment(value: Maybe<IsoDateTime>): string {
  return value ? formatDateTime(value) : DASH;
}

/** The days an answer covers, as the answer names them. */
export function span(view: { from: AccountingDay; to: AccountingDay }): string {
  return view.from === view.to
    ? day(view.from)
    : `${day(view.from)} – ${day(view.to)}`;
}

/** A text of the API that may be missing. */
export function text(value: Maybe<string>): string {
  return value === null || value === undefined || value.trim() === ""
    ? DASH
    : value;
}

/** `product_purchase` reads as `Product purchase`: the API's name, made readable. */
export function readable(value: Maybe<string>): string {
  if (!value) return DASH;
  const words = value.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A file size: `3.5 KB`, `1.2 MB`. */
export function fileSize(bytes: Maybe<number>): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return DASH;
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
