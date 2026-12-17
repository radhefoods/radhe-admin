"use client";

import { Contact, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { ActionButton } from "@/components/domain/permission";
import { TwoLine } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/surface";
import {
  BILLING_CONTACT_ROLES,
  BILLING_CUSTOMER_TYPES,
  BILLING_LIMITS,
  type BillingContact,
  type BillingVatIdCheckStatus,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import type { Tone } from "@/lib/status";
import { CustomerTypeTag, ReadOnlyNote } from "../parts";
import { useBilling } from "../use-billing";
import { useBillingContacts } from "./queries";

const VAT_STATUS_TONE: Record<BillingVatIdCheckStatus, Tone> = {
  valid: "success",
  invalid: "danger",
  unavailable: "attention",
};

/** What the last check of the VAT ID said. */
export function VatIdStatusBadge({
  status,
}: {
  status: BillingVatIdCheckStatus;
}) {
  const { t } = useBilling();
  return (
    <Badge tone={VAT_STATUS_TONE[status] ?? "neutral"}>
      {t.contacts.vat.status[status] ?? status}
    </Badge>
  );
}

function ContactName({ contact }: { contact: BillingContact }) {
  return (
    <Link
      href={routes.billingContact(contact.id)}
      className="text-sm font-semibold text-link hover:underline"
    >
      {contact.name}
    </Link>
  );
}

/** Postcode and town as the contact has them, then the country. */
function placeOf(contact: BillingContact): string {
  const { postalCode, city, countryCode } = contact.address;
  return [[postalCode, city].filter(Boolean).join(" "), countryCode]
    .filter(Boolean)
    .join(", ");
}

function Roles({ contact }: { contact: BillingContact }) {
  const { t } = useBilling();
  return (
    <span className="text-ink-muted">
      {contact.roles
        .map((role) => t.common.contactRole[role] ?? role)
        .join(", ")}
    </span>
  );
}

function VatId({ contact }: { contact: BillingContact }) {
  if (!contact.vatId) return <span className="text-ink-subtle">—</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="tabular">{contact.vatId}</span>
      {contact.vatIdCheck ? (
        <VatIdStatusBadge status={contact.vatIdCheck.status} />
      ) : null}
    </span>
  );
}

function ContactCard({ contact }: { contact: BillingContact }) {
  const place = placeOf(contact);
  return (
    <div className="glass-inset flex flex-col gap-1.5 rounded-lg p-3">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <ContactName contact={contact} />
        <CustomerTypeTag type={contact.customerType} />
      </span>
      {contact.contactPerson ? (
        <span className="truncate text-13 text-ink-subtle">
          {contact.contactPerson}
        </span>
      ) : null}
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-13">
        <Roles contact={contact} />
        {place ? <span className="text-ink-subtle">{place}</span> : null}
      </span>
      {contact.vatId ? (
        <span className="text-13">
          <VatId contact={contact} />
        </span>
      ) : null}
      {contact.email ? (
        <span className="truncate text-13 text-ink-subtle">
          {contact.email}
        </span>
      ) : null}
    </div>
  );
}

/** The contacts of billing (40): the API's search, filters and pages. */
export function BillingContactsView() {
  const { t, manage } = useBilling();
  const c = t.contacts;
  const [state, setState, clear] = useUrlState({
    q: param.text(BILLING_LIMITS.searchMaxLength),
    role: param.oneOf(BILLING_CONTACT_ROLES),
    customerType: param.oneOf(BILLING_CUSTOMER_TYPES),
    archived: param.oneOf(["true"] as const),
    page: param.page(),
  });
  const archived = state.archived === "true";
  const contacts = useBillingContacts({
    q: state.q || undefined,
    role: state.role,
    customerType: state.customerType,
    archived: archived ? true : undefined,
    page: state.page,
    limit: BILLING_LIMITS.pageLimit,
  });
  const filtered = Boolean(state.q || state.role || state.customerType);

  const columns = useMemo<Column<BillingContact>[]>(
    () => [
      {
        id: "name",
        header: c.columnName,
        cell: ({ row }) => (
          <TwoLine
            primary={<ContactName contact={row.original} />}
            secondary={row.original.contactPerson}
          />
        ),
        meta: { skeleton: "w-44", className: "max-w-72" },
      },
      {
        id: "type",
        header: c.columnType,
        cell: ({ row }) => <CustomerTypeTag type={row.original.customerType} />,
        meta: { skeleton: "w-10" },
      },
      {
        id: "roles",
        header: c.columnRoles,
        cell: ({ row }) => <Roles contact={row.original} />,
        meta: { from: "sm", skeleton: "w-20" },
      },
      {
        id: "place",
        header: c.columnPlace,
        cell: ({ row }) => (
          <span className="text-ink-muted">{placeOf(row.original) || "—"}</span>
        ),
        meta: { from: "md", skeleton: "w-28", className: "max-w-56 truncate" },
      },
      {
        id: "vatId",
        header: c.columnVatId,
        cell: ({ row }) => <VatId contact={row.original} />,
        meta: { from: "lg", skeleton: "w-32" },
      },
      {
        id: "email",
        header: c.columnEmail,
        cell: ({ row }) => (
          <span className="text-ink-muted">{row.original.email ?? "—"}</span>
        ),
        meta: { from: "xl", skeleton: "w-36", className: "max-w-56 truncate" },
      },
    ],
    [c],
  );

  const create = manage ? (
    <Button asChild variant="primary">
      <Link href={routes.billingContactNew}>
        <Plus />
        {c.newContact}
      </Link>
    </Button>
  ) : (
    <ActionButton permission="billing.manage" variant="primary" icon={<Plus />}>
      {c.newContact}
    </ActionButton>
  );

  return (
    <>
      <PageHeader
        title={c.title}
        description={c.description}
        actions={create}
      />
      <PageBody className="gap-3">
        <ReadOnlyNote />
        <FilterBar
          active={filtered || archived}
          onClear={clear}
          clearLabel={t.common.clearFilters}
        >
          <SearchField
            label={c.searchLabel}
            placeholder={c.searchPlaceholder}
            value={state.q}
            onChange={(q) => setState({ q })}
          />
          <FilterSelect
            label={c.filterRole}
            value={state.role}
            options={BILLING_CONTACT_ROLES.map((role) => ({
              value: role,
              label: t.common.contactRole[role],
            }))}
            onChange={(role) => setState({ role })}
          />
          <FilterSelect
            label={c.filterType}
            value={state.customerType}
            options={BILLING_CUSTOMER_TYPES.map((type) => ({
              value: type,
              label: t.common.customerType[type],
            }))}
            onChange={(customerType) => setState({ customerType })}
          />
          <FilterSelect
            label={c.filterArchived}
            value={state.archived}
            options={[{ value: "true" as const, label: c.archivedOnly }]}
            onChange={(next) => setState({ archived: next })}
          />
        </FilterBar>

        <DataTable
          caption={c.caption}
          columns={columns}
          data={contacts.data?.items}
          getRowId={(contact) => contact.id}
          refreshing={contacts.isPlaceholderData}
          error={contacts.error}
          onRetry={() => void contacts.refetch()}
          card={(contact) => <ContactCard contact={contact} />}
          empty={
            <EmptyState
              icon={<Contact />}
              title={
                filtered
                  ? c.emptyFilteredTitle
                  : archived
                    ? c.emptyArchivedTitle
                    : c.emptyTitle
              }
              action={
                filtered || archived ? (
                  <Button onClick={clear}>{t.common.clearFilters}</Button>
                ) : manage ? (
                  <Button asChild variant="primary">
                    <Link href={routes.billingContactNew}>{c.createFirst}</Link>
                  </Button>
                ) : null
              }
            >
              {filtered
                ? c.emptyFilteredText
                : archived
                  ? c.emptyArchivedText
                  : c.emptyText}
            </EmptyState>
          }
          footer={
            contacts.data ? (
              <Pagination
                {...contacts.data}
                noun={c.pageNoun(contacts.data.total)}
                onPage={(page) => setState({ page })}
              />
            ) : null
          }
        />
      </PageBody>
    </>
  );
}
