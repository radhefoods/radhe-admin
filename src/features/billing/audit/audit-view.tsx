"use client";

import { ScrollText } from "lucide-react";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { FilterBar, FilterSelect } from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/surface";
import {
  BILLING_AUDIT_ACTIONS,
  BILLING_AUDIT_ENTITY_TYPES,
  BILLING_LIMITS,
  type BillingAuditAction,
  type BillingAuditEntityType,
  type BillingAuditEntry,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { useBilling } from "../use-billing";
import { auditHref, auditRecordHref } from "./links";
import { useBillingAudit } from "./queries";

/** The filters take a text of up to 40 characters, matched whole. */
const ID_MAX_LENGTH = 40;

/** The keys of `details` that hold whole cents (as the API writes them). */
const MONEY_KEYS: readonly string[] = [
  "amount",
  "gross",
  "net",
  "vat",
  "total",
  "outstanding",
  "payable",
  "filedPayable",
];
const DAY_KEYS: readonly string[] = ["date", "dueDate", "retainUntil"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A value of `details`, in words a person reads. */
function DetailValue({ name, value }: { name: string; value: unknown }) {
  const { t, f } = useBilling();
  if (value === null || value === undefined || value === "") {
    return <span className="text-ink-subtle">{t.common.notSet}</span>;
  }
  if (typeof value === "boolean") return value ? t.common.yes : t.common.no;
  if (typeof value === "number") {
    if (MONEY_KEYS.includes(name)) return f.money(value);
    if (name === "size") return f.fileSize(value);
    return f.number(value);
  }
  if (typeof value === "string") {
    if (DAY_KEYS.includes(name)) return f.day(value);
    if (name === "kind" && value in t.common.kind) {
      return t.common.kind[value as keyof typeof t.common.kind];
    }
    if (name === "method" && value in t.common.paymentMethod) {
      return t.common.paymentMethod[
        value as keyof typeof t.common.paymentMethod
      ];
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="text-ink-subtle">{t.common.none}</span>;
    }
    return (
      <>
        {value.map((item, index) => (
          <span key={index}>
            {index > 0 ? ", " : null}
            <DetailValue name={name} value={item} />
          </span>
        ))}
      </>
    );
  }
  if (isRecord(value)) return <DetailList details={value} nested />;
  return String(value);
}

/** `details` as pairs of a name and a value; a key the page has no word for is shown as it is. */
function DetailList({
  details,
  nested = false,
}: {
  details: Record<string, unknown>;
  nested?: boolean;
}) {
  const { t } = useBilling();
  const entries = Object.entries(details);
  if (entries.length === 0) {
    return <span className="text-ink-subtle">{t.audit.noDetails}</span>;
  }
  return (
    <dl
      className={
        nested
          ? "mt-0.5 flex flex-col gap-0.5 border-l border-line pl-2"
          : "flex flex-col gap-0.5"
      }
    >
      {entries.map(([name, value]) => (
        <div key={name} className="flex flex-wrap gap-x-1.5 text-13">
          <dt className="text-ink-subtle">{t.audit.detail[name] ?? name}:</dt>
          <dd className="min-w-0 break-words text-ink">
            <DetailValue name={name} value={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Details({ entry }: { entry: BillingAuditEntry }) {
  const { t } = useBilling();
  if (entry.details === null) {
    return <span className="text-13 text-ink-subtle">{t.audit.noDetails}</span>;
  }
  return <DetailList details={entry.details} />;
}

/** Who did it: the admin, or the system for a scheduled job. */
function Who({ entry }: { entry: BillingAuditEntry }) {
  const { t } = useBilling();
  if (entry.adminEmail) return <>{entry.adminEmail}</>;
  // `adminId: null` is the system; an admin without an address is not known.
  return <>{entry.adminId === null ? t.common.system : t.common.unknown}</>;
}

function useNames() {
  const { t } = useBilling();
  const a = t.audit;
  return useMemo(
    () => ({
      // A value the page has no word for is shown as the API wrote it.
      action: (action: string) =>
        a.actionName[action as BillingAuditAction] ?? action,
      entity: (entityType: string) =>
        a.entity[entityType as BillingAuditEntityType] ?? entityType,
    }),
    [a],
  );
}

/** What the entry is about: the kind of record and what a person calls it. */
function About({
  entry,
  history,
}: {
  entry: BillingAuditEntry;
  /** Offers the history of the record; not while it is what the list shows. */
  history: boolean;
}) {
  const { t } = useBilling();
  const names = useNames();
  const label = entry.label ?? entry.entityId;
  const href = auditRecordHref(entry.entityType, entry.entityId);
  let record: ReactNode = <span className="break-words text-ink">{label}</span>;
  if (href) {
    record = (
      <Link
        href={href}
        aria-label={t.audit.openRecord(label)}
        className="font-semibold break-words text-link hover:underline"
      >
        {label}
      </Link>
    );
  }
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-13 text-ink-subtle">
        {names.entity(entry.entityType)}
      </span>
      {record}
      {history ? (
        <Link
          href={auditHref(entry.entityType, entry.entityId)}
          aria-label={t.audit.historyOf(label)}
          className="text-13 text-link hover:underline"
        >
          {t.audit.history}
        </Link>
      ) : null}
    </span>
  );
}

/**
 * The audit log of billing (40; billing.md, section 14): newest first,
 * with its filters in the address, so a document or an entry can link to
 * its own history. Nothing here can be changed.
 */
export function BillingAuditView() {
  const { t, f } = useBilling();
  const a = t.audit;
  const names = useNames();
  const [state, setState, clear] = useUrlState({
    entityType: param.text(ID_MAX_LENGTH),
    entityId: param.text(ID_MAX_LENGTH),
    action: param.text(60),
    page: param.page(),
  });
  const audit = useBillingAudit({
    entityType: state.entityType || undefined,
    entityId: state.entityId || undefined,
    action: state.action || undefined,
    page: state.page,
    limit: BILLING_LIMITS.pageLimit,
  });
  const filtered = Boolean(state.entityType || state.entityId || state.action);
  const first = audit.data?.items[0];
  const history = state.entityId === "";

  const columns = useMemo<Column<BillingAuditEntry>[]>(
    () => [
      {
        id: "at",
        header: a.when,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {f.dateTime(row.original.at)}
          </span>
        ),
        meta: { skeleton: "w-28" },
      },
      {
        id: "who",
        header: a.who,
        cell: ({ row }) => (
          <span className="break-all">
            <Who entry={row.original} />
          </span>
        ),
        meta: { from: "lg", skeleton: "w-36", className: "max-w-56" },
      },
      {
        id: "action",
        header: a.what,
        cell: ({ row }) => (
          <span className="font-medium text-ink">
            {names.action(row.original.action)}
          </span>
        ),
        meta: { skeleton: "w-36" },
      },
      {
        id: "about",
        header: a.about,
        cell: ({ row }) => <About entry={row.original} history={history} />,
        meta: { from: "sm", skeleton: "w-32", className: "max-w-64" },
      },
      {
        id: "details",
        header: a.details,
        cell: ({ row }) => <Details entry={row.original} />,
        meta: { from: "md", skeleton: "w-40", className: "max-w-80" },
      },
    ],
    [a, f, names, history],
  );

  return (
    <>
      <PageHeader title={a.title} description={a.description} />
      <PageBody className="gap-3">
        {state.entityId ? (
          <Alert
            tone="info"
            actions={
              <Button size="sm" variant="secondary" onClick={clear}>
                {a.showAll}
              </Button>
            }
          >
            {first ? a.oneRecordOf(first.label ?? first.entityId) : a.oneRecord}
          </Alert>
        ) : null}
        <FilterBar active={filtered} onClear={clear}>
          <FilterSelect
            label={a.entityType}
            value={state.entityType || undefined}
            options={[
              ...BILLING_AUDIT_ENTITY_TYPES.map((value) => ({
                value: value as string,
                label: a.entity[value],
              })),
              // A type the address names and the page has no word for.
              ...(state.entityType &&
              !(BILLING_AUDIT_ENTITY_TYPES as readonly string[]).includes(
                state.entityType,
              )
                ? [{ value: state.entityType, label: state.entityType }]
                : []),
            ]}
            onChange={(entityType) =>
              // The id of a record belongs to its type: it goes with it.
              setState({ entityType: entityType ?? "", entityId: "" })
            }
          />
          <FilterSelect
            label={a.action}
            value={state.action || undefined}
            options={[
              ...BILLING_AUDIT_ACTIONS.map((value) => ({
                value: value as string,
                label: a.actionName[value],
              })),
              ...(state.action &&
              !(BILLING_AUDIT_ACTIONS as readonly string[]).includes(
                state.action,
              )
                ? [{ value: state.action, label: state.action }]
                : []),
            ]}
            onChange={(action) => setState({ action: action ?? "" })}
          />
        </FilterBar>

        <DataTable
          caption={a.caption}
          columns={columns}
          data={audit.data?.items}
          getRowId={(row) => row.id}
          refreshing={audit.isPlaceholderData}
          error={audit.error}
          onRetry={() => void audit.refetch()}
          card={(row) => (
            <div className="glass-inset flex flex-col gap-1.5 rounded-lg p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-ink">
                  {names.action(row.action)}
                </span>
                <span className="text-13 text-ink-subtle tabular">
                  {f.dateTime(row.at)}
                </span>
              </div>
              <span className="text-13 break-all text-ink-muted">
                <Who entry={row} />
              </span>
              <About entry={row} history={history} />
              <Details entry={row} />
            </div>
          )}
          empty={
            <EmptyState
              icon={<ScrollText />}
              title={filtered ? a.emptyFiltered : a.empty}
              action={
                filtered ? (
                  <Button onClick={clear}>{t.common.clearFilters}</Button>
                ) : null
              }
            >
              {filtered ? a.emptyFilteredText : a.emptyText}
            </EmptyState>
          }
          footer={
            audit.data ? (
              <Pagination
                page={audit.data.page}
                limit={audit.data.limit}
                total={audit.data.total}
                totalPages={audit.data.totalPages}
                noun={audit.data.total === 1 ? a.noun.one : a.noun.many}
                onPage={(page) => setState({ page })}
              />
            ) : null
          }
        />
      </PageBody>
    </>
  );
}
