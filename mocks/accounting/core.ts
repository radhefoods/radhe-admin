// Section 38: Tax & Accounting, what every part of its mock shares: who
// gets in, the date filter, paging, the closed months and the history of
// changes. The mock is a stand-in, not the books: its figures are demo
// data in the shapes of the API, and it ports none of the backend's
// accounting (docs/reference/backend/tax-accounting.md).

import type {
  AccountingAccess,
  AccountingAuditEntry,
  AccountingGrant,
  AccountingGrantablePermission,
  AccountingPermission,
  AccountingRange,
  AccountingRangeView,
  AccountingSpanView,
} from "../../src/lib/api/types/index.ts";
import {
  ACCOUNTING_PERMISSIONS,
  ACCOUNTING_RANGES,
} from "../../src/lib/api/types/accounting-common.ts";
import type { AdminRecord, Db } from "../db.ts";
import { fail, intParam, newId, validationFailed } from "../http.ts";
import type { Ctx } from "../router.ts";
import { addDays, berlinDay, iso } from "../time.ts";

export const TIME_ZONE = "Europe/Berlin";
export const OWNER_ROLE_KEY = "super_admin";
export const ADVISER_ROLE_KEY = "steuerberater";

/** What a tax adviser may always do. */
const ALWAYS: AccountingPermission[] = ["accounting.read", "accounting.export"];

/** What the owner can allow a tax adviser: everything but the two above and `accounting.access`. */
export const GRANTABLE = ACCOUNTING_PERMISSIONS.filter(
  (permission) =>
    !ALWAYS.includes(permission) && permission !== "accounting.access",
) as AccountingGrantablePermission[];

// --- Who gets in --------------------------------------------------------------

export function roleKeyOf(db: Db, admin: AdminRecord): string | null {
  return db.roles.find((role) => role.id === admin.roleId)?.key ?? null;
}

/** The grants of a tax adviser that still count. */
export function activeGrants(
  db: Db,
  adminId: string,
  now: number,
): AccountingGrant[] {
  return (db.accounting.setup.grants[adminId] ?? []).filter(
    (grant) =>
      grant.expiresAt === null || new Date(grant.expiresAt).getTime() > now,
  );
}

/** `GET access/me`, or `null` for everyone but the owner and a tax adviser. */
export function accessOf(
  db: Db,
  admin: AdminRecord,
  now: number,
): AccountingAccess | null {
  const key = roleKeyOf(db, admin);
  if (key === OWNER_ROLE_KEY) {
    return {
      role: "owner",
      permissions: [...ACCOUNTING_PERMISSIONS],
      grants: [],
      grantable: [...GRANTABLE],
    };
  }
  if (key !== ADVISER_ROLE_KEY) return null;
  const grants = activeGrants(db, admin.id, now);
  return {
    role: "steuerberater",
    permissions: [...ALWAYS, ...grants.map((grant) => grant.permission)],
    grants,
    grantable: [...GRANTABLE],
  };
}

/**
 * The guard of every route: `403 ACCOUNTING_ACCESS_DENIED` for everyone
 * but the owner and a tax adviser (also a role with `*`), and
 * `403 ADMIN_PERMISSION_DENIED` for a tax adviser without the permission.
 * The routes are registered without a role permission, so this is the
 * only check, as in the API.
 */
export function guard(
  ctx: Ctx,
  permission: AccountingPermission,
): AccountingAccess {
  const access = accessOf(ctx.db, ctx.admin, ctx.now);
  if (!access) {
    throw fail(
      403,
      "ACCOUNTING_ACCESS_DENIED",
      "Tax & Accounting is open to the owner and to tax advisers only.",
    );
  }
  if (!access.permissions.includes(permission)) {
    throw fail(
      403,
      "ADMIN_PERMISSION_DENIED",
      "You do not have permission to do this.",
      { required: [permission] },
    );
  }
  return access;
}

// --- Query parameters ---------------------------------------------------------

/** The API refuses a parameter it does not know (`400 VALIDATION_FAILED`). */
export function onlyParams(
  query: URLSearchParams,
  allowed: readonly string[],
): void {
  const unknown = [...new Set(query.keys())].filter(
    (key) => !allowed.includes(key),
  );
  if (unknown.length > 0) {
    throw validationFailed(
      unknown.map((field) => ({
        field,
        problems: [`property ${field} should not exist`],
      })),
    );
  }
}

export const RANGE_PARAMS = ["range", "from", "to"] as const;
export const SPAN_PARAMS = ["range", "from", "to", "period"] as const;

// --- The date filter ----------------------------------------------------------

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIOD = /^\d{4}(-(0[1-9]|1[0-2])|-Q[1-4])?$/;
const ROLLING: Record<string, number> = {
  today: 1,
  week: 7,
  two_weeks: 14,
  month: 30,
  quarter: 90,
};
const MAX_CUSTOM_DAYS = 3660;

const pad = (value: number) => String(value).padStart(2, "0");

/** Days from one day to another, both included. */
export function daysBetween(from: string, to: string): number {
  return (
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000,
    ) + 1
  );
}

/** The last day of a month `YYYY-MM`. */
export function endOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
  return `${month}-${pad(last)}`;
}

/** `YYYY-MM` of a day or a moment in Germany. */
export function monthOf(value: string | number): string {
  return (typeof value === "number" ? berlinDay(value) : value).slice(0, 7);
}

function invalidRange(message: string) {
  return fail(400, "ACCOUNTING_RANGE_INVALID", message);
}

export interface Days {
  from: string;
  to: string;
  days: number;
}

/** A rolling range of the screens: `week` is the last 7 days, today included. */
export function rangeOf(
  query: URLSearchParams | { range?: string; from?: string; to?: string },
  now: number,
): { view: AccountingRangeView; current: Days; previous: Days } {
  const read = (key: "range" | "from" | "to") =>
    query instanceof URLSearchParams
      ? (query.get(key) ?? undefined)
      : query[key];
  const today = berlinDay(now);
  const asked = read("range");
  if (
    asked !== undefined &&
    !(ACCOUNTING_RANGES as readonly string[]).includes(asked)
  ) {
    throw validationFailed([
      {
        field: "range",
        problems: [`range must be one of ${ACCOUNTING_RANGES.join(", ")}`],
      },
    ]);
  }
  const fromDay = read("from");
  const toDay = read("to");
  const range = (asked ??
    (fromDay || toDay ? "custom" : "month")) as AccountingRange;
  let from: string;
  let to: string;
  if (range === "custom") {
    if (!fromDay || !toDay || !DAY.test(fromDay) || !DAY.test(toDay)) {
      throw invalidRange("A custom range needs `from` and `to` as YYYY-MM-DD.");
    }
    if (fromDay > toDay) throw invalidRange("`from` must not come after `to`.");
    if (daysBetween(fromDay, toDay) > MAX_CUSTOM_DAYS) {
      throw invalidRange(
        `A custom range covers at most ${MAX_CUSTOM_DAYS} days.`,
      );
    }
    from = fromDay;
    to = toDay;
  } else if (range === "yesterday") {
    from = addDays(today, -1);
    to = from;
  } else {
    to = today;
    from = addDays(today, -((ROLLING[range] ?? 30) - 1));
  }
  const days = daysBetween(from, to);
  const previousTo = addDays(from, -1);
  const previous = {
    from: addDays(previousTo, -(days - 1)),
    to: previousTo,
    days,
  };
  return {
    view: {
      range,
      from,
      to,
      days,
      timeZone: TIME_ZONE,
      previous: { from: previous.from, to: previous.to },
    },
    current: { from, to, days },
    previous,
  };
}

export interface TaxPeriod extends Days {
  key: string;
  kind: "month" | "quarter" | "year";
  year: number;
}

/** The calendar period a key names: `2026`, `2026-Q4` or `2026-11`. */
export function taxPeriod(key: string): TaxPeriod {
  if (!PERIOD.test(key)) {
    throw validationFailed([
      { field: "period", problems: ["period reads 2026, 2026-Q3 or 2026-09"] },
    ]);
  }
  const year = Number(key.slice(0, 4));
  let from: string;
  let to: string;
  let kind: TaxPeriod["kind"];
  if (key.length === 4) {
    kind = "year";
    from = `${year}-01-01`;
    to = `${year}-12-31`;
  } else if (key.charAt(5) === "Q") {
    kind = "quarter";
    const quarter = Number(key.slice(6));
    from = `${year}-${pad(quarter * 3 - 2)}-01`;
    to = endOfMonth(`${year}-${pad(quarter * 3)}`);
  } else {
    kind = "month";
    from = `${key}-01`;
    to = endOfMonth(key);
  }
  return { key, kind, year, from, to, days: daysBetween(from, to) };
}

/** The calendar period right before one. */
export function previousTaxPeriod(current: TaxPeriod): TaxPeriod {
  if (current.kind === "year") return taxPeriod(String(current.year - 1));
  if (current.kind === "quarter") {
    const quarter = Number(current.key.slice(6));
    return taxPeriod(
      quarter === 1
        ? `${current.year - 1}-Q4`
        : `${current.year}-Q${quarter - 1}`,
    );
  }
  return taxPeriod(addDays(current.from, -1).slice(0, 7));
}

/** The calendar period that runs now, of the kind the filing frequency asks for. */
export function currentTaxPeriod(
  now: number,
  kind: TaxPeriod["kind"] = "month",
): TaxPeriod {
  const today = berlinDay(now);
  const year = today.slice(0, 4);
  if (kind === "year") return taxPeriod(year);
  if (kind === "quarter") {
    return taxPeriod(`${year}-Q${Math.ceil(Number(today.slice(5, 7)) / 3)}`);
  }
  return taxPeriod(today.slice(0, 7));
}

/** What an answer covers: a calendar period when one is named, else a rolling range. */
export function spanOf(
  query:
    | URLSearchParams
    | { range?: string; from?: string; to?: string; period?: string },
  now: number,
): { view: AccountingSpanView; current: Days; previous: Days } {
  const period =
    query instanceof URLSearchParams
      ? (query.get("period") ?? undefined)
      : query.period;
  if (period) {
    const current = taxPeriod(period);
    const previous = previousTaxPeriod(current);
    return {
      view: {
        range: "period",
        period: current.key,
        from: current.from,
        to: current.to,
        days: current.days,
        timeZone: TIME_ZONE,
        previous: { from: previous.from, to: previous.to },
      },
      current,
      previous,
    };
  }
  const range = rangeOf(query, now);
  return {
    view: { ...range.view, period: null },
    current: range.current,
    previous: range.previous,
  };
}

/** Whether a day or a moment lies in the days of a span. */
export function within(days: Days, value: string): boolean {
  const day = value.length > 10 ? berlinDay(Date.parse(value)) : value;
  return day >= days.from && day <= days.to;
}

/** A year of the tax screens: `?year=2026`, left out the year that runs. */
export function yearParam(query: URLSearchParams, now: number): number {
  return intParam(
    query,
    "year",
    Number(berlinDay(now).slice(0, 4)),
    2000,
    2100,
  );
}

// --- Lists ---------------------------------------------------------------------

/** One page of a cursor list, in the order given; the cursor is the id of the last row. */
export function cursorRows<T extends { id: string }>(
  rows: T[],
  query: URLSearchParams,
  options: { fallback?: number; max?: number } = {},
): { items: T[]; nextCursor: string | null } {
  const limit = intParam(
    query,
    "limit",
    options.fallback ?? 25,
    1,
    options.max ?? 100,
  );
  const cursor = query.get("cursor");
  if (cursor === "") {
    throw validationFailed([
      { field: "cursor", problems: ["cursor must not be empty"] },
    ]);
  }
  const start = cursor ? rows.findIndex((row) => row.id === cursor) + 1 : 0;
  const items = rows.slice(start, start + limit);
  return {
    items,
    nextCursor:
      start + limit < rows.length
        ? (items[items.length - 1]?.id ?? null)
        : null,
  };
}

// --- Closed months --------------------------------------------------------------

/** `409 ACCOUNTING_PERIOD_CLOSED` when a day lies in a closed month. */
export function assertOpen(
  db: Db,
  ...days: (string | null | undefined)[]
): void {
  const months = [
    ...new Set(
      days
        .filter((day): day is string => typeof day === "string" && day !== "")
        .map((day) => monthOf(day.length > 10 ? Date.parse(day) : day)),
    ),
  ].filter((month) => db.accounting.closedMonths.includes(month));
  if (months.length > 0) {
    throw fail(
      409,
      "ACCOUNTING_PERIOD_CLOSED",
      `${months.join(", ")} is closed. A closed month takes no change.`,
      { months },
    );
  }
}

// --- The history of changes -------------------------------------------------------

export interface AuditInput {
  /** `document.approve`, `category.update`. */
  action: string;
  entityType: string;
  entityId: string;
  label?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  /** The permission the route asked for. */
  permission: AccountingPermission;
  note?: string | null;
}

/** Writes a change into the history, as every changing route of the API does. */
export function record(ctx: Ctx, input: AuditInput): AccountingAuditEntry {
  const adviser = roleKeyOf(ctx.db, ctx.admin) === ADVISER_ROLE_KEY;
  const grant = adviser
    ? activeGrants(ctx.db, ctx.admin.id, ctx.now).find(
        (entry) => entry.permission === input.permission,
      )
    : undefined;
  const granter = grant
    ? ctx.db.admins.find((admin) => admin.id === grant.grantedBy)
    : undefined;
  const entry: AccountingAuditEntry = {
    id: newId(ctx.now),
    at: iso(ctx.now),
    actor: {
      id: ctx.admin.id,
      name: ctx.admin.name,
      role: adviser ? "steuerberater" : "owner",
    },
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    label: input.label ?? null,
    before: input.before ?? null,
    after: input.after ?? null,
    authorization: adviser
      ? {
          permission: input.permission,
          grantedBy: grant
            ? { id: grant.grantedBy, name: granter?.name ?? null }
            : null,
          grantedAt: grant?.grantedAt ?? null,
        }
      : null,
    note: input.note ?? null,
  };
  ctx.db.accounting.setup.audit.unshift(entry);
  return entry;
}

/** Ids that follow each other, for demo data seeded in one go. */
export function idsFrom(start: number): () => string {
  let step = 0;
  return () => {
    step += 1;
    return newId(start + step * 1000);
  };
}
