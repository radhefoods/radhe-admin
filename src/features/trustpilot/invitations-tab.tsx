"use client";

import { useQueryClient } from "@tanstack/react-query";
import { MailCheck } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  SearchField,
  SortSelect,
  type SortOption,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime, TwoLine } from "@/components/domain/values";
import { toneClass } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert, EmptyState, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { FilterChip } from "@/features/notifications/filter-chip";
import { useRecordName } from "@/features/notifications/queries";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import {
  TRUSTPILOT_INVITATION_STATUSES,
  TRUSTPILOT_RULES,
  type SortParam,
  type TrustpilotInvitation,
  type TrustpilotInvitationCounts,
  type TrustpilotInvitationSortField,
  type TrustpilotInvitationStatus,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { LOCALE_LABEL, plural, shortId } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { TRUSTPILOT_INVITATION_STATUS } from "@/lib/status";
import { InvitationDialog, Invitee } from "./invitation-dialog";
import {
  useInvitationActions,
  useTrustpilotInvitationCount,
  useTrustpilotInvitations,
  useTrustpilotStatus,
} from "./queries";
import { STATUS_MEANING, reasonText } from "./rules";

/** The orders of the list the API offers (36). */
const SORTS: readonly SortOption<SortParam<TrustpilotInvitationSortField>>[] = [
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "sendAt:asc", label: "Due first" },
  { value: "sendAt:desc", label: "Due last" },
  { value: "status:asc", label: "By status" },
];
const SORT_VALUES = SORTS.map((option) => option.value);

/**
 * The invitations by status, with the counts of `GET /trustpilot/status`.
 * A status is also the way to that part of the list; nothing here selects
 * customers.
 */
function StatusTabs({
  counts,
  selected,
  onSelect,
}: {
  counts: TrustpilotInvitationCounts | undefined;
  selected: TrustpilotInvitationStatus | undefined;
  onSelect: (status: TrustpilotInvitationStatus | undefined) => void;
}) {
  return (
    <ul
      aria-label="Invitations by status"
      className="glass-card grid grid-cols-3 overflow-hidden rounded-xl md:grid-cols-6"
    >
      {TRUSTPILOT_INVITATION_STATUSES.map((status) => {
        const count = counts?.[status];
        const meta = TRUSTPILOT_INVITATION_STATUS[status];
        const active = selected === status;
        return (
          <li
            key={status}
            className="-mb-px -ml-px border-b border-l border-line"
          >
            <button
              type="button"
              aria-pressed={active}
              aria-label={
                count === undefined
                  ? meta.label
                  : `${meta.label}: ${plural(count, "invitation")}`
              }
              title={STATUS_MEANING[status]}
              onClick={() => onSelect(active ? undefined : status)}
              className={cn(
                "flex h-full w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors",
                active ? "bg-accent-soft" : "hover:bg-sunken/70",
              )}
            >
              <span
                className={cn(
                  "flex items-center gap-1.5 text-13 font-medium",
                  active ? "text-accent-text" : "text-ink-muted",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    toneClass[count ? meta.tone : "neutral"].dot,
                  )}
                />
                {meta.label}
              </span>
              {count === undefined ? (
                <Skeleton className="mt-1 h-7 w-12" />
              ) : (
                <span
                  className={cn(
                    "font-display text-2xl leading-none tabular",
                    count > 0 ? "text-ink" : "text-ink-subtle",
                  )}
                >
                  {count.toLocaleString("en")}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Opens the detail of a row, handed to its button from the list. The
 * columns are the same on every render, so a row is never rebuilt under a
 * click.
 */
const OpenInvitation = createContext<
  (invitation: TrustpilotInvitation) => void
>(() => undefined);

function OpenButton({
  invitation,
  className,
}: {
  invitation: TrustpilotInvitation;
  className?: string;
}) {
  const open = useContext(OpenInvitation);
  return (
    <button
      type="button"
      onClick={() => open(invitation)}
      aria-label={`Open the invitation of order ${invitation.orderNumber}`}
      className={className}
    >
      {invitation.email ?? "No address"}
    </button>
  );
}

function OrderLink({ invitation }: { invitation: TrustpilotInvitation }) {
  return (
    <Link
      href={routes.order(invitation.orderId)}
      className="font-semibold whitespace-nowrap text-accent-text tabular hover:underline"
    >
      {invitation.orderNumber}
    </Link>
  );
}

function InvitationCard({ invitation }: { invitation: TrustpilotInvitation }) {
  const reason = reasonText(invitation.reason);
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <OpenButton
          invitation={invitation}
          className="min-w-0 truncate text-left text-base font-semibold text-accent-text hover:underline"
        />
        <StatusBadge kind="trustpilotInvitation" value={invitation.status} />
      </span>
      {reason ? <span className="text-13 text-ink-muted">{reason}</span> : null}
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <OrderLink invitation={invitation} />
        <Invitee invitation={invitation} />
        <span>
          Due <DateTime value={invitation.sendAt} short />
        </span>
      </span>
    </div>
  );
}

const columns: Column<TrustpilotInvitation>[] = [
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => <OrderLink invitation={row.original} />,
    meta: { skeleton: "w-16" },
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row }) => <Invitee invitation={row.original} />,
    meta: { from: "lg", skeleton: "w-28" },
  },
  {
    id: "email",
    header: "Email address",
    cell: ({ row }) => (
      <OpenButton
        invitation={row.original}
        className="block max-w-full truncate text-left font-medium text-accent-text hover:underline"
      />
    ),
    meta: {
      skeleton: "w-40",
      className: "max-w-48 min-[1440px]:max-w-64",
    },
  },
  {
    id: "locale",
    header: "Language",
    cell: ({ row }) => LOCALE_LABEL[row.original.locale] ?? row.original.locale,
    meta: { from: "xl", skeleton: "w-14" },
  },
  {
    id: "due",
    header: "Due",
    cell: ({ row }) => <DateTime value={row.original.sendAt} short />,
    meta: { from: "sm", skeleton: "w-24" },
  },
  {
    id: "sent",
    header: "Sent",
    cell: ({ row }) => <DateTime value={row.original.sentAt} short />,
    meta: { from: "md", skeleton: "w-24" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <TwoLine
        primary={
          <StatusBadge
            kind="trustpilotInvitation"
            value={row.original.status}
          />
        }
        secondary={
          // Why it failed says more in the list than the bare status.
          row.original.status === "failed" && row.original.lastError ? (
            <span className="text-danger-fg">{row.original.lastError}</span>
          ) : (
            reasonText(row.original.reason)
          )
        }
      />
    ),
    meta: { className: "max-w-56", skeleton: "w-20" },
  },
];

/**
 * The invitations (`GET /trustpilot/invitations`): one per delivered
 * order, with how it stands. The list can be narrowed by status, by the
 * beginning of the address and by what a link brought along; never by a
 * rating. A failed invitation can be sent again, one that waits withdrawn,
 * each one by itself.
 */
export function InvitationsTab() {
  const client = useQueryClient();
  const [state, setState] = useUrlState({
    status: param.oneOf(TRUSTPILOT_INVITATION_STATUSES),
    q: param.text(TRUSTPILOT_RULES.searchMax),
    orderNumber: param.text(20),
    customerId: param.id(),
    sort: param.oneOf(SORT_VALUES),
    // The invitation whose detail is open.
    invitation: param.id(),
  });
  const q = state.q.length >= TRUSTPILOT_RULES.searchMin ? state.q : undefined;
  const orderNumber = state.orderNumber.toUpperCase() || undefined;
  const filters = {
    status: state.status,
    q,
    orderNumber,
    customerId: state.customerId,
  };
  const invitations = useTrustpilotInvitations({
    ...filters,
    sort: state.sort,
  });
  const total = useTrustpilotInvitationCount(filters);
  const status = useTrustpilotStatus();
  const actions = useInvitationActions();
  const customerName = useRecordName("customer", state.customerId);
  const [confirming, setConfirming] = useState<{
    action: "retry" | "withdraw";
    invitation: TrustpilotInvitation;
  } | null>(null);

  const rows = invitations.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(
    state.status || state.q || orderNumber || state.customerId,
  );
  const sortLabel =
    SORTS.find((option) => option.value === state.sort)?.label ??
    "newest first";
  const clear = () =>
    setState({
      status: undefined,
      q: "",
      orderNumber: "",
      customerId: undefined,
      sort: undefined,
    });
  const open = (invitation: TrustpilotInvitation) =>
    setState({ invitation: invitation.id });
  const start = (
    action: "retry" | "withdraw",
    invitation: TrustpilotInvitation,
  ) => {
    // One dialog at a time: the detail closes, the confirmation opens.
    setState({ invitation: undefined });
    setConfirming({ action, invitation });
  };

  const moved = (error: unknown) =>
    hasErrorCode(error, "TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED");
  /** The invitation moved on meanwhile: read where it stands now. */
  const reload = (error: unknown) => {
    if (moved(error)) {
      void client.invalidateQueries({
        queryKey: queryKeys.trustpilot.invitationsAll,
      });
      void client.invalidateQueries({ queryKey: queryKeys.trustpilot.status });
    }
  };

  const target = confirming?.invitation;
  const facts = target
    ? [
        { label: "Order", value: target.orderNumber },
        {
          label: "Email address",
          value: <span className="break-all">{target.email ?? "—"}</span>,
        },
      ]
    : [];

  return (
    <OpenInvitation.Provider value={open}>
      <div className="flex flex-col gap-3">
        {status.isError && !status.data ? (
          <Alert
            tone="danger"
            title="The counts could not be loaded"
            actions={
              <Button onClick={() => void status.refetch()}>Try again</Button>
            }
          >
            {errorMessage(status.error)}
          </Alert>
        ) : (
          <StatusTabs
            counts={status.data?.invitations}
            selected={state.status}
            onSelect={(next) => setState({ status: next })}
          />
        )}

        <FilterBar
          active={filtered || Boolean(state.sort)}
          onClear={clear}
          clearLabel="Clear the filters"
        >
          <SearchField
            label="Search the invitations"
            placeholder="Beginning of the address"
            value={state.q}
            minLength={TRUSTPILOT_RULES.searchMin}
            hint="At least two characters: the beginning of the email address."
            onChange={(text) => setState({ q: text })}
          />
          {orderNumber ? (
            <FilterChip
              label="Order"
              value={orderNumber}
              onRemove={() => setState({ orderNumber: "" })}
            />
          ) : null}
          {state.customerId ? (
            <FilterChip
              label="Customer"
              value={customerName ?? shortId(state.customerId)}
              onRemove={() => setState({ customerId: undefined })}
            />
          ) : null}
          <SortSelect
            value={state.sort}
            options={SORTS}
            onChange={(sort) => setState({ sort })}
          />
        </FilterBar>

        <DataTable
          caption={`Invitations to review on Trustpilot, ${sortLabel.toLowerCase()}`}
          columns={columns}
          data={rows}
          getRowId={(invitation) => invitation.id}
          refreshing={invitations.isPlaceholderData}
          error={invitations.error}
          onRetry={() => void invitations.refetch()}
          card={(invitation) => <InvitationCard invitation={invitation} />}
          empty={
            <EmptyState
              icon={<MailCheck />}
              title={
                filtered
                  ? state.status &&
                    !state.q &&
                    !orderNumber &&
                    !state.customerId
                    ? `No invitation is ${TRUSTPILOT_INVITATION_STATUS[state.status].label.toLowerCase()}`
                    : "No invitation matches"
                  : "No invitation yet"
              }
              action={
                filtered ? (
                  <Button onClick={clear}>Clear the filters</Button>
                ) : null
              }
            >
              {filtered
                ? "Change the filters or clear them."
                : "Every delivered order gets one invitation once invitations are switched on. Orders delivered before that get none."}
            </EmptyState>
          }
          footer={
            <>
              {invitations.isFetchNextPageError ? (
                <Alert
                  tone="danger"
                  title="More invitations could not be loaded"
                  actions={
                    <Button onClick={() => void invitations.fetchNextPage()}>
                      Try again
                    </Button>
                  }
                >
                  {errorMessage(invitations.error)}
                </Alert>
              ) : null}
              <LoadMore
                shown={rows?.length ?? 0}
                total={total.data?.total}
                noun="invitation"
                hasMore={invitations.hasNextPage}
                loading={invitations.isFetchingNextPage}
                onLoadMore={() => void invitations.fetchNextPage()}
              />
            </>
          }
        />

        <InvitationDialog
          id={state.invitation}
          row={rows?.find((row) => row.id === state.invitation)}
          onClose={() => setState({ invitation: undefined })}
          onRetry={(invitation) => start("retry", invitation)}
          onWithdraw={(invitation) => start("withdraw", invitation)}
        />

        <ConfirmDialog
          open={confirming?.action === "retry"}
          onOpenChange={(next) => {
            if (!next) setConfirming(null);
          }}
          title="Send this invitation again?"
          description="It is scheduled for the next run, with a full round of attempts. If Trustpilot refused the address itself, it will be refused again."
          facts={facts}
          confirmLabel="Send again"
          onConfirm={async () => {
            if (!target) return;
            try {
              await actions.retry.mutateAsync(target.id);
              notify.success(
                "The invitation is scheduled again",
                `Order ${target.orderNumber}`,
              );
            } catch (error) {
              reload(error);
              throw error;
            }
          }}
          errorHelp={(error) =>
            moved(error)
              ? "Only a failed invitation can be sent again. This one moved on in the meantime."
              : null
          }
        />

        <ConfirmDialog
          open={confirming?.action === "withdraw"}
          onOpenChange={(next) => {
            if (!next) setConfirming(null);
          }}
          title="Withdraw this invitation?"
          description="It will not be sent. This is for a mistake, such as a test order: Trustpilot asks that every customer is invited alike, so the withdrawal is recorded with your name."
          facts={facts}
          tone="danger"
          confirmLabel="Withdraw"
          cancelLabel="Keep it scheduled"
          onConfirm={async () => {
            if (!target) return;
            try {
              await actions.withdraw.mutateAsync(target.id);
              notify.success(
                "The invitation is withdrawn",
                `Order ${target.orderNumber}`,
              );
            } catch (error) {
              reload(error);
              throw error;
            }
          }}
          errorHelp={(error) =>
            moved(error)
              ? "Only an invitation that waits can be withdrawn. This one moved on in the meantime."
              : null
          }
        />
      </div>
    </OpenInvitation.Provider>
  );
}
