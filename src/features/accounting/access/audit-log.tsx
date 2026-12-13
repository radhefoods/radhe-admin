"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import { useId } from "react";
import {
  FilterBar,
  FilterSelect,
  SearchField,
  type FilterOption,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert, Card, EmptyState } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/error-text";
import { queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_AUDIT_ACTOR_ROLES,
  ACCOUNTING_AUDIT_ENTITY_TYPES,
  type AccountingAuditActorRole,
  type AccountingAuditEntityType,
  type AccountingAuditEntry,
  type AccountingAuditQuery,
} from "@/lib/api/types";
import { berlinToIso } from "@/lib/format/dates";
import { param, useUrlState, type Param } from "@/lib/hooks/use-url-state";
import { DASH, moment, readable } from "../shared/format";
import { DAY_PATTERN, permissionText } from "./change-problems";

// The history of changes in Tax & Accounting (`GET audit`). Read only:
// the API writes an entry with every change and offers no route that
// changes or deletes one, and neither does this list.

const PAGE = 30;

const dayParam: Param<string> = {
  parse: (raw) => (raw !== null && DAY_PATTERN.test(raw) ? raw : ""),
  serialize: (value) => (DAY_PATTERN.test(value) ? value : null),
};

// `since` and `until` and not `from` and `to`: those belong to the date
// filter of the screens with figures.
const AUDIT_PARAMS = {
  actor: param.oneOf(ACCOUNTING_AUDIT_ACTOR_ROLES),
  entity: param.oneOf(ACCOUNTING_AUDIT_ENTITY_TYPES),
  record: param.text(80),
  since: dayParam,
  until: dayParam,
};

const ACTOR_LABEL: Record<AccountingAuditActorRole, string> = {
  owner: "Owner",
  steuerberater: "Steuerberater",
  system: "System",
};

const ACTOR_OPTIONS: readonly FilterOption<AccountingAuditActorRole>[] =
  ACCOUNTING_AUDIT_ACTOR_ROLES.map((role) => ({
    value: role,
    label: ACTOR_LABEL[role],
  }));

const ENTITY_OPTIONS: readonly FilterOption<AccountingAuditEntityType>[] =
  ACCOUNTING_AUDIT_ENTITY_TYPES.map((type) => ({
    value: type,
    label: readable(type),
  }));

/** The day after a calendar day, for a range that includes its last day. */
function dayAfter(day: string): string | null {
  if (!DAY_PATTERN.test(day)) return null;
  const next = new Date(
    Date.UTC(
      Number(day.slice(0, 4)),
      Number(day.slice(5, 7)) - 1,
      Number(day.slice(8, 10)) + 1,
    ),
  );
  return Number.isNaN(next.getTime()) ? null : next.toISOString().slice(0, 10);
}

/** `document.approve` reads as "Document: approve". */
function actionText(action: string): string {
  const dot = action.indexOf(".");
  if (dot === -1) return readable(action);
  return `${readable(action.slice(0, dot))}: ${readable(action.slice(dot + 1)).toLowerCase()}`;
}

/** A value of the history as text. It is printed, never read as an amount or a day. */
function valueText(value: unknown): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value === "string") return value === "" ? DASH : value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? DASH;
  } catch {
    return DASH;
  }
}

function roleLabel(role: string): string {
  return (
    (ACTOR_LABEL as Record<string, string | undefined>)[role] ?? readable(role)
  );
}

function Changes({ entry }: { entry: AccountingAuditEntry }) {
  const before = entry.before ?? {};
  const after = entry.after ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  if (keys.length === 0) return null;
  const caption = `Values before and after: ${actionText(entry.action)}`;
  return (
    <ScrollX label={caption} className="glass-inset rounded-lg">
      <table className="w-full min-w-[30rem] text-13">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="px-3 py-1.5">
              Field
            </th>
            <th scope="col" className="px-3 py-1.5">
              Before
            </th>
            <th scope="col" className="px-3 py-1.5">
              After
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {keys.map((key) => (
            <tr key={key} className="align-top">
              <th
                scope="row"
                className="px-3 py-1.5 text-left font-mono text-xs font-normal text-ink-muted"
              >
                {key}
              </th>
              <td className="px-3 py-1.5 break-all text-ink-muted">
                {valueText(before[key])}
              </td>
              <td className="px-3 py-1.5 break-all text-ink">
                {valueText(after[key])}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

function Entry({
  entry,
  onRecord,
}: {
  entry: AccountingAuditEntry;
  /** Narrows the list to the history of this record. */
  onRecord: (() => void) | null;
}) {
  const who =
    entry.actor.name ??
    (entry.actor.role === "system" ? "The system" : "Unknown");
  const granted = entry.authorization;
  return (
    <li className="flex flex-col gap-2 px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 text-sm font-medium text-ink">
          {actionText(entry.action)}
          <span className="font-normal text-ink-muted">
            {" · "}
            {entry.label ?? entry.entityId}
          </span>
        </p>
        <p className="text-13 whitespace-nowrap text-ink-subtle tabular">
          {moment(entry.at)}
        </p>
      </div>
      <p className="text-13 text-ink-muted">
        {who}
        {entry.actor.role === "system" && !entry.actor.name
          ? ""
          : ` (${roleLabel(entry.actor.role)})`}
        {" · "}
        {readable(entry.entityType)}{" "}
        <span className="font-mono text-xs break-all">{entry.entityId}</span>
        {onRecord ? (
          <>
            {" · "}
            <button
              type="button"
              onClick={onRecord}
              className="text-link hover:underline"
            >
              Only this record
            </button>
          </>
        ) : null}
      </p>
      {granted ? (
        <p className="text-13 text-ink-muted">
          Made under the permission “{permissionText(granted.permission).label}”
          {granted.grantedBy
            ? `, granted by ${granted.grantedBy.name ?? "an owner"}${
                granted.grantedAt ? ` on ${moment(granted.grantedAt)}` : ""
              }.`
            : ". No grant was found any more when the change was written."}
        </p>
      ) : null}
      {entry.note ? (
        <p className="text-13 whitespace-pre-line text-ink">
          Note: {entry.note}
        </p>
      ) : null}
      <Changes entry={entry} />
    </li>
  );
}

/**
 * The audit log: who changed what and when, the values before and after,
 * and for a change of a tax adviser the permission it was made under. The
 * filters are the ones `GET audit` offers; they live in the address.
 */
export function AuditLog() {
  const id = useId();
  const [state, setState] = useUrlState(AUDIT_PARAMS);

  const backwards =
    state.since !== "" && state.until !== "" && state.since > state.until;
  const query: AccountingAuditQuery = { limit: PAGE };
  if (state.actor) query.actorRole = state.actor;
  if (state.entity) query.entityType = state.entity;
  if (state.record !== "") query.entityId = state.record;
  // German days: from the start of the first, to the end of the last.
  const from = state.since !== "" ? berlinToIso(`${state.since}T00:00`) : null;
  if (from) query.from = from;
  const next = state.until !== "" ? dayAfter(state.until) : null;
  const to = next ? berlinToIso(`${next}T00:00`) : null;
  if (to) query.to = to;

  const list = useInfiniteQuery({
    queryKey: [...queryKeys.accounting.part("audit", query), "pages"],
    queryFn: ({ pageParam, signal }) =>
      api.accounting.audit.list({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !backwards,
  });
  const first = list.data?.pages[0];
  const entries = list.data?.pages.flatMap((page) => page.items) ?? [];

  const filtered =
    state.actor !== undefined ||
    state.entity !== undefined ||
    state.record !== "" ||
    state.since !== "" ||
    state.until !== "";
  const clear = () =>
    setState({
      actor: undefined,
      entity: undefined,
      record: "",
      since: "",
      until: "",
    });

  const knownType = (type: string): AccountingAuditEntityType | undefined =>
    ACCOUNTING_AUDIT_ENTITY_TYPES.find((entry) => entry === type);

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-13 text-ink-muted">
        Every change in Tax & Accounting is written here by the API. The history
        is read only: an entry cannot be changed or deleted.
      </p>
      <FilterBar active={filtered} onClear={clear} clearLabel="Clear filters">
        <SearchField
          label="Filter by the record"
          placeholder="Id of a record"
          value={state.record}
          onChange={(record) => setState({ record })}
        />
        <FilterSelect
          label="Who"
          value={state.actor}
          options={ACTOR_OPTIONS}
          onChange={(actor) => setState({ actor })}
        />
        <FilterSelect
          label="Kind of record"
          value={state.entity}
          options={ENTITY_OPTIONS}
          onChange={(entity) => setState({ entity })}
        />
        <label htmlFor={`${id}-since`} className="sr-only">
          From this day
        </label>
        <Input
          id={`${id}-since`}
          type="date"
          value={state.since}
          max={state.until || undefined}
          onChange={(event) => setState({ since: event.target.value })}
          className="h-8 w-38 text-13 tabular"
        />
        <span aria-hidden="true" className="text-13 text-ink-subtle">
          to
        </span>
        <label htmlFor={`${id}-until`} className="sr-only">
          To this day
        </label>
        <Input
          id={`${id}-until`}
          type="date"
          value={state.until}
          min={state.since || undefined}
          onChange={(event) => setState({ until: event.target.value })}
          className="h-8 w-38 text-13 tabular"
        />
      </FilterBar>

      {backwards ? (
        <Alert tone="info">The first day must not come after the last.</Alert>
      ) : list.isPending ? (
        <LoadingBlock label="Loading the history" />
      ) : list.isError && !first ? (
        <Alert
          tone="danger"
          title="The history could not be loaded"
          actions={
            <Button onClick={() => void list.refetch()}>Try again</Button>
          }
        >
          {describeError(list.error).message}
        </Alert>
      ) : entries.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ScrollText />}
            title="No changes here"
            action={
              filtered ? (
                <Button onClick={clear}>Clear filters</Button>
              ) : undefined
            }
          >
            {filtered
              ? "Nothing was changed under these filters."
              : "A change appears here as soon as something in the books is changed."}
          </EmptyState>
        </Card>
      ) : (
        <>
          <Card>
            <ul className="divide-y divide-line">
              {entries.map((entry) => {
                const type = knownType(entry.entityType);
                const narrowed =
                  state.record === entry.entityId && state.entity === type;
                return (
                  <Entry
                    key={entry.id}
                    entry={entry}
                    onRecord={
                      narrowed || entry.entityId.length > 80
                        ? null
                        : () =>
                            setState({ entity: type, record: entry.entityId })
                    }
                  />
                );
              })}
            </ul>
          </Card>
          <LoadMore
            shown={entries.length}
            noun="change"
            hasMore={list.hasNextPage}
            loading={list.isFetchingNextPage}
            onLoadMore={() => void list.fetchNextPage()}
            error={list.isFetchNextPageError ? list.error : null}
          />
        </>
      )}
    </div>
  );
}
