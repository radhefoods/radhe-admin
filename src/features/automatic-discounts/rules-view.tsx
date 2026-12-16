"use client";

import { CirclePercent, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { TwoLine } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { scopeText } from "@/features/discounts/scope-fields";
import { ERROR_TEXT } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  AUTOMATIC_DISCOUNT_RULES,
  AUTOMATIC_DISCOUNT_STATES,
  type AutomaticDiscount,
  type AutomaticDiscountSaved,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatDateTime } from "@/lib/format/dates";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { AUTOMATIC_DISCOUNT_STATE, statusOptions } from "@/lib/status";
import {
  useAutomaticDiscounts,
  useDeleteAutomaticDiscount,
  useReloadAutomaticDiscounts,
  useUpdateAutomaticDiscount,
} from "./queries";
import { appliedText, percentText, pricesText, rulePeriodText } from "./rules";

/** What the switch did, from the state the API answered and the prices it changed. */
export function switchedText({
  automaticDiscount: rule,
  prices,
}: AutomaticDiscountSaved): [string, string] {
  switch (rule.state) {
    case "active":
      return [
        `${rule.name} is switched on`,
        `The shop shows the reduced prices now. ${pricesText(prices)}`,
      ];
    case "scheduled":
      return [
        `${rule.name} is switched on`,
        `It begins on ${formatDateTime(rule.startsAt)}.`,
      ];
    case "expired":
      return [
        `${rule.name} is switched on, but its period has ended`,
        `It ended on ${formatDateTime(rule.endsAt)}. Move the end to reduce prices again.`,
      ];
    default:
      return [
        `${rule.name} is switched off`,
        `The prices are the regular prices, or the sale prices entered on the pack sizes, again. ${pricesText(prices)}`,
      ];
  }
}

function ActiveSwitch({
  rule,
  onGone,
}: {
  rule: AutomaticDiscount;
  onGone: (error: unknown) => boolean;
}) {
  const can = useCan();
  const update = useUpdateAutomaticDiscount();
  return (
    <Switch
      checked={rule.isActive}
      disabled={!can("discounts.manage") || update.isPending}
      aria-label={`${rule.name} is switched on`}
      onCheckedChange={(isActive) =>
        update.mutate(
          { id: rule.id, isActive },
          {
            onSuccess: (saved) => notify.success(...switchedText(saved)),
            onError: (error) => {
              if (!onGone(error)) notify.error(error);
            },
          },
        )
      }
    />
  );
}

function RuleName({ rule }: { rule: AutomaticDiscount }) {
  return (
    <Link
      href={routes.automaticDiscount(rule.id)}
      className="text-sm font-semibold text-link hover:underline"
    >
      {rule.name}
    </Link>
  );
}

function RuleCard({
  rule,
  onGone,
}: {
  rule: AutomaticDiscount;
  onGone: (error: unknown) => boolean;
}) {
  return (
    <div className="glass-inset flex items-center gap-3 rounded-lg p-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <RuleName rule={rule} />
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-13 text-ink-subtle">
          <span className="tabular">{percentText(rule.percent)}</span>
          <StatusBadge kind="automaticDiscount" value={rule.state} />
          <span className="truncate">{scopeText(rule.scope)}</span>
        </span>
        <span className="truncate text-13 text-ink-subtle">
          {rulePeriodText(rule, formatDateTime)}
        </span>
        <span className="truncate text-13 text-ink-subtle">
          {appliedText(rule.applied)}
        </span>
      </div>
      <ActiveSwitch rule={rule} onGone={onGone} />
    </div>
  );
}

/** Automatic discounts (39): the rules with the API's search and state filter, by page. */
export function AutomaticDiscountsView() {
  const manage = useCan()("discounts.manage");
  const [state, setState, clear] = useUrlState({
    q: param.text(60),
    status: param.oneOf(AUTOMATIC_DISCOUNT_STATES),
    page: param.page(),
  });
  const rules = useAutomaticDiscounts({
    q: state.q || undefined,
    status: state.status,
    page: state.page,
    limit: AUTOMATIC_DISCOUNT_RULES.pageLimit,
  });
  const remove = useDeleteAutomaticDiscount();
  const reload = useReloadAutomaticDiscounts();
  const [deleting, setDeleting] = useState<AutomaticDiscount | null>(null);
  const filtered = Boolean(state.q || state.status);

  /** The rule is gone (deleted by someone else): say so and load the list again. */
  const gone = useCallback(
    (error: unknown): boolean => {
      if (!hasErrorCode(error, "AUTOMATIC_DISCOUNT_NOT_FOUND")) return false;
      notify.info(ERROR_TEXT.AUTOMATIC_DISCOUNT_NOT_FOUND);
      void reload();
      return true;
    },
    [reload],
  );

  const columns = useMemo<Column<AutomaticDiscount>[]>(
    () => [
      {
        id: "name",
        header: "Rule",
        cell: ({ row }) => (
          <TwoLine
            primary={<RuleName rule={row.original} />}
            secondary={appliedText(row.original.applied)}
          />
        ),
        meta: { skeleton: "w-44", className: "max-w-80" },
      },
      {
        id: "percent",
        header: "Discount",
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {percentText(row.original.percent)}
          </span>
        ),
        meta: { skeleton: "w-12" },
      },
      {
        id: "scope",
        header: "Applies to",
        cell: ({ row }) => {
          const text = scopeText(row.original.scope);
          return <span title={text}>{text}</span>;
        },
        meta: { from: "md", skeleton: "w-28", className: "max-w-56 truncate" },
      },
      {
        id: "state",
        header: "State",
        cell: ({ row }) => (
          <StatusBadge kind="automaticDiscount" value={row.original.state} />
        ),
        meta: { skeleton: "w-16" },
      },
      {
        id: "period",
        header: "Period",
        cell: ({ row }) => (
          <span className="text-ink-muted">
            {rulePeriodText(row.original, formatDateTime)}
          </span>
        ),
        meta: { from: "lg", skeleton: "w-32", className: "max-w-64" },
      },
      {
        id: "active",
        header: "On",
        cell: ({ row }) => <ActiveSwitch rule={row.original} onGone={gone} />,
        meta: { align: "center", skeleton: "w-9" },
      },
      ...(manage
        ? ([
            {
              id: "actions",
              header: () => <span className="sr-only">Actions</span>,
              cell: ({ row }) => (
                <span className="flex items-center justify-end gap-1">
                  <Button asChild size="sm" variant="ghost">
                    <Link
                      href={routes.automaticDiscount(row.original.id)}
                      aria-label={`Edit the rule ${row.original.name}`}
                    >
                      <Pencil />
                      Edit
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 />}
                    aria-label={`Delete the rule ${row.original.name}`}
                    onClick={() => setDeleting(row.original)}
                  >
                    Delete
                  </Button>
                </span>
              ),
              meta: { align: "right", skeleton: "w-28" },
            },
          ] satisfies Column<AutomaticDiscount>[])
        : []),
    ],
    [manage, gone],
  );

  return (
    <RequirePermission permission="discounts.read">
      <PageHeader
        title="Automatic discounts"
        description="Rules that reduce the prices of brands and categories in the retail shop for a period, without a code. The reduced price shows everywhere, with the regular price crossed out. The wholesale site is not involved."
        actions={
          manage ? (
            <Button asChild variant="primary">
              <Link href={routes.automaticDiscountNew}>
                <Plus />
                New rule
              </Link>
            </Button>
          ) : (
            <ActionButton
              permission="discounts.manage"
              variant="primary"
              icon={<Plus />}
            >
              New rule
            </ActionButton>
          )
        }
      />
      <PageBody className="gap-3">
        <FilterBar active={filtered} onClear={clear}>
          <SearchField
            label="Search automatic discounts"
            placeholder="Name"
            value={state.q}
            onChange={(q) => setState({ q })}
          />
          <FilterSelect
            label="State"
            value={state.status}
            options={statusOptions(AUTOMATIC_DISCOUNT_STATE)}
            onChange={(status) => setState({ status })}
          />
        </FilterBar>

        <DataTable
          caption="Automatic discounts"
          columns={columns}
          data={rules.data?.items}
          getRowId={(rule) => rule.id}
          refreshing={rules.isPlaceholderData}
          error={rules.error}
          onRetry={() => void rules.refetch()}
          card={(rule) => <RuleCard rule={rule} onGone={gone} />}
          empty={
            <EmptyState
              icon={<CirclePercent />}
              title={filtered ? "No rule matches" : "No automatic discount yet"}
              action={
                filtered ? (
                  <Button onClick={clear}>Clear the filters</Button>
                ) : manage ? (
                  <Button asChild variant="primary">
                    <Link href={routes.automaticDiscountNew}>
                      Create the first rule
                    </Link>
                  </Button>
                ) : null
              }
            >
              {filtered
                ? "Change the search or the state. The search looks at the name."
                : "Every product is sold at its regular price, or at the sale price entered on its pack size."}
            </EmptyState>
          }
          footer={
            rules.data ? (
              <Pagination
                {...rules.data}
                noun="rule"
                onPage={(page) => setState({ page })}
              />
            ) : null
          }
        />
      </PageBody>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Delete the automatic discount ${deleting?.name ?? ""}?`}
        description="The prices it gives are the regular prices, or the sale prices entered on the pack sizes, again at once. Orders made meanwhile keep what was paid."
        confirmLabel="Delete the rule"
        tone="danger"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            notify.success(`${deleting.name} deleted`, "The prices went back.");
          } catch (error) {
            if (!gone(error)) throw error;
          }
        }}
      />
    </RequirePermission>
  );
}
