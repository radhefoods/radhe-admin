"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useMemo,
  useState,
} from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
  SortSelect,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { TwoLine } from "@/components/domain/values";
import { UnsavedGuard } from "@/components/form/fields";
import { FormError } from "@/components/form/form";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import { Alert, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { Segmented } from "@/features/legal/segmented";
import { fieldProblems, hasErrorCode, isSessionError } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import {
  SHIPPING_LIMITS,
  WEIGHT_SORTS,
  WEIGHT_STATES,
  type ProductStatus,
  type ShippingWeightList,
  type ShippingWeightRow,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { plural, translated } from "@/lib/format/names";
import { formatWeight, gramsToInput } from "@/lib/format/weight";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { PRODUCT_STATUS, statusOptions } from "@/lib/status";
import { useSaveShippingWeights, useShippingWeights } from "./queries";
import {
  WEIGHT_SORT_LABEL,
  WEIGHT_STATE_LABEL,
  entryOf,
  readEdits,
  rowLabel,
  rulesText,
  stateCount,
  weightProblem,
  withEdit,
  withoutRows,
  type WeightEdits,
} from "./weights";

// Catalogue → Shipping weights (documentation, 34): every pack size with
// what it weighs as it is shipped. The weight is typed in the row, changed
// rows are marked, and one "Save" sends them: all of them, or none.

/** Rows of a page: a work list, so more of them than a list to browse. */
const PAGE_SIZE = 50;

const PRODUCT_STATUSES = [
  "draft",
  "active",
  "archived",
] as const satisfies readonly ProductStatus[];

interface WeightsContextValue {
  edits: WeightEdits;
  manage: boolean;
  /** A save is on its way: the rows wait. */
  busy: boolean;
  change: (
    row: ShippingWeightRow,
    patch: { weight?: string; separate?: boolean },
  ) => void;
}

// The cells are fixed components that read the edits from here: a cell
// that was made anew with every keystroke would lose the cursor.
const WeightsContext = createContext<WeightsContextValue | null>(null);

function useWeights(): WeightsContextValue {
  const value = useContext(WeightsContext);
  if (!value) throw new Error("The weights list is not set up.");
  return value;
}

function ProductCell({ row }: { row: ShippingWeightRow }) {
  return (
    <TwoLine
      primary={
        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            href={routes.product(row.productId)}
            className="font-medium text-accent-text hover:underline"
          >
            {translated(row.name)}
          </Link>
          {row.status !== "active" ? (
            <StatusBadge kind="product" value={row.status} />
          ) : null}
          {!row.isEnabled ? <Badge tone="neutral">Not offered</Badge> : null}
        </span>
      }
      secondary={row.sku}
    />
  );
}

function WeightCell({ row }: { row: ShippingWeightRow }) {
  const { edits, manage, busy, change } = useWeights();
  const id = useId();
  const edit = edits[row.variantId];
  const text = edit?.weight ?? gramsToInput(row.shippingWeight);
  const problem =
    edit?.weight !== undefined ? weightProblem(edit.weight) : null;
  const changed = edit ? entryOf(row.variantId, edit) !== null : false;
  // Without a weight in the field the delivery counts with the estimate.
  const estimated = text.trim() === "";

  if (!manage) {
    return (
      <span className="inline-flex items-center gap-2 whitespace-nowrap tabular">
        {formatWeight(row.weight)}
        {row.source === "estimated" ? (
          <Badge tone="attention">estimated</Badge>
        ) : null}
      </span>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <div className="relative w-32 shrink-0">
          <Input
            aria-label={`Shipping weight of ${rowLabel(row)} in kilograms`}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${id}-problem` : undefined}
            inputMode="decimal"
            autoComplete="off"
            disabled={busy}
            value={text}
            placeholder={gramsToInput(row.estimatedWeight)}
            className="pr-9 tabular"
            onChange={(event) => change(row, { weight: event.target.value })}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-13 text-ink-subtle"
          >
            kg
          </span>
        </div>
        {estimated ? <Badge tone="attention">estimated</Badge> : null}
        {changed ? <Badge tone="planned">Changed</Badge> : null}
      </div>
      {problem ? (
        <p id={`${id}-problem`} className="text-13 text-danger-fg">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function SeparateCell({ row }: { row: ShippingWeightRow }) {
  const { edits, manage, busy, change } = useWeights();
  const edit = edits[row.variantId];
  return (
    <Checkbox
      aria-label={`${rowLabel(row)} ships as a parcel of its own`}
      checked={edit?.separate ?? row.shipsSeparately}
      disabled={!manage || busy}
      onCheckedChange={(checked) => change(row, { separate: checked === true })}
    />
  );
}

/**
 * A pack size on a phone, where a card stands for the row: the list is
 * also worked through at the scales, with the phone in one hand.
 */
function WeightCard({ row }: { row: ShippingWeightRow }) {
  return (
    <div className="glass-card glass-lift flex flex-col gap-2.5 rounded-xl p-3.5">
      <div className="flex items-start justify-between gap-3">
        <ProductCell row={row} />
        <span className="shrink-0 text-13 whitespace-nowrap text-ink-muted tabular">
          {row.packSize.value} {row.packSize.unit}
        </span>
      </div>
      <WeightCell row={row} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-13 text-ink">
          <SeparateCell row={row} />
          <span aria-hidden="true">Own parcel</span>
        </span>
        {row.overweight ? (
          <Badge tone="attention">Heavier than a box</Badge>
        ) : null}
      </div>
    </div>
  );
}

const columns: Column<ShippingWeightRow>[] = [
  {
    id: "product",
    header: "Product",
    cell: ({ row }) => <ProductCell row={row.original} />,
    meta: { skeleton: "w-44", className: "max-w-80" },
  },
  {
    id: "brand",
    header: "Brand",
    cell: ({ row }) =>
      row.original.brand ? (
        <span className="text-ink-muted">{row.original.brand}</span>
      ) : (
        <span className="text-ink-subtle">—</span>
      ),
    meta: { from: "lg", skeleton: "w-16", className: "max-w-40 truncate" },
  },
  {
    id: "pack",
    header: "Pack size",
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular">
        {row.original.packSize.value} {row.original.packSize.unit}
      </span>
    ),
    meta: { skeleton: "w-12" },
  },
  {
    id: "weight",
    header: "Shipping weight (kg)",
    cell: ({ row }) => <WeightCell row={row.original} />,
    meta: { skeleton: "w-32" },
  },
  {
    id: "separate",
    header: "Own parcel",
    cell: ({ row }) => <SeparateCell row={row.original} />,
    meta: { align: "center", skeleton: "w-4" },
  },
  {
    id: "notes",
    header: () => <span className="sr-only">Notes</span>,
    cell: ({ row }) =>
      row.original.overweight ? (
        <Badge tone="attention">Heavier than a box</Badge>
      ) : null,
    meta: { skeleton: "w-0" },
  },
];

/** What the last save ended in, when it did not go through. */
type Failure =
  { kind: "gone"; dropped: number } | { kind: "error"; error: unknown };

/** The page "Shipping weights": needs `catalog.read`, and `catalog.manage` to change a row. */
export function ShippingWeightsView() {
  const can = useCan();
  const manage = can("catalog.manage");
  const client = useQueryClient();
  const [state, setState, clear] = useUrlState({
    state: param.oneOfOr(WEIGHT_STATES, "all"),
    status: param.oneOf(PRODUCT_STATUSES),
    q: param.text(SHIPPING_LIMITS.searchMax),
    sort: param.oneOfOr(WEIGHT_SORTS, "name"),
    page: param.page(),
  });
  const weights = useShippingWeights({
    state: state.state === "all" ? undefined : state.state,
    status: state.status,
    q: state.q || undefined,
    sort: state.sort === "name" ? undefined : state.sort,
    page: state.page,
    limit: PAGE_SIZE,
  });
  const save = useSaveShippingWeights();
  const [edits, setEdits] = useState<WeightEdits>({});
  const [failure, setFailure] = useState<Failure | null>(null);

  const data = weights.data;
  const { items, invalid } = useMemo(() => readEdits(edits), [edits]);
  const touched = Object.keys(edits).length;
  const dirty = touched > 0;
  const shown = new Set((data?.items ?? []).map((row) => row.variantId));
  const elsewhere = Object.keys(edits).filter((id) => !shown.has(id)).length;
  const filtered = Boolean(state.q || state.status || state.state !== "all");

  const change = useCallback<WeightsContextValue["change"]>(
    (row, patch) => {
      setFailure(null);
      // One request takes 500 pack sizes, and it is all of them or none.
      if (
        !(row.variantId in edits) &&
        touched >= SHIPPING_LIMITS.weightsPerSave
      ) {
        notify.info(
          "Save the changes first",
          `One save takes ${SHIPPING_LIMITS.weightsPerSave} pack sizes. Save these, then go on.`,
        );
        return;
      }
      setEdits((current) => withEdit(current, row, patch));
    },
    [edits, touched],
  );

  async function submit() {
    setFailure(null);
    try {
      const result = await save.mutateAsync(items);
      // What was saved stands in the rows at once; the counts, and what
      // follows from a weight, come with the list, which is read again.
      const saved = new Map(items.map((item) => [item.variantId, item]));
      client.setQueriesData<ShippingWeightList>(
        { queryKey: queryKeys.shipping.weightsAll },
        (list) =>
          list
            ? {
                ...list,
                items: list.items.map((row) => {
                  const item = saved.get(row.variantId);
                  if (!item) return row;
                  return {
                    ...row,
                    ...(item.shippingWeight !== undefined
                      ? { shippingWeight: item.shippingWeight }
                      : {}),
                    ...(item.shipsSeparately !== undefined
                      ? { shipsSeparately: item.shipsSeparately }
                      : {}),
                  };
                }),
              }
            : list,
      );
      setEdits({});
      notify.success(
        "Shipping weights saved",
        `${plural(result.updated, "pack size")} updated. Carts and new orders count with them from now on.`,
      );
    } catch (error) {
      if (isSessionError(error)) return;
      if (hasErrorCode(error, "PRODUCT_VARIANT_NOT_FOUND")) {
        // Nothing was written. The pack sizes that are gone leave the
        // form; what was typed for the others stays, to be saved again.
        const gone = error.details?.variantIds ?? [];
        const kept = withoutRows(edits, gone);
        setFailure({
          kind: "gone",
          dropped: touched - Object.keys(kept).length,
        });
        setEdits(kept);
        void client.invalidateQueries({
          queryKey: queryKeys.shipping.weightsAll,
        });
        return;
      }
      setFailure({ kind: "error", error });
    }
  }

  const context = useMemo<WeightsContextValue>(
    () => ({ edits, manage, busy: save.isPending, change }),
    [edits, manage, save.isPending, change],
  );

  return (
    <RequirePermission permission="catalog.read">
      <PageHeader
        title="Shipping weights"
        description="What one pack weighs as it is shipped, with its own packaging: what the scales say, not the pack size. The boxes of an order are counted with it. A pack size without a weight is still sold; its weight is estimated on the heavy side."
        actions={
          can("settings.read") ? (
            <Button asChild>
              <Link href={routes.settingsShipping}>Shipping rules</Link>
            </Button>
          ) : null
        }
      />
      <PageBody className="gap-3">
        <UnsavedGuard when={dirty} />
        <div className="-mx-1 no-scrollbar overflow-x-auto px-1 py-0.5">
          <Segmented
            label="Pack sizes by shipping weight"
            value={state.state}
            options={WEIGHT_STATES.map((value) => ({
              value,
              label: (
                <>
                  <span>{WEIGHT_STATE_LABEL[value]}</span>{" "}
                  {data ? (
                    <span className="text-ink-subtle tabular">
                      {stateCount(data.summary, value).toLocaleString("en")}
                    </span>
                  ) : null}
                </>
              ),
            }))}
            onChange={(next) => setState({ state: next })}
          />
        </div>
        <FilterBar active={filtered} onClear={clear}>
          <SearchField
            label="Search pack sizes"
            placeholder="Product, brand or article number"
            value={state.q}
            minLength={SHIPPING_LIMITS.searchMin}
            hint="At least two characters."
            onChange={(q) => setState({ q })}
          />
          <FilterSelect
            label="Product status"
            value={state.status}
            options={statusOptions(PRODUCT_STATUS)}
            onChange={(status) => setState({ status })}
          />
          <SortSelect
            value={state.sort === "name" ? undefined : state.sort}
            options={(
              Object.keys(
                WEIGHT_SORT_LABEL,
              ) as (keyof typeof WEIGHT_SORT_LABEL)[]
            ).map((value) => ({ value, label: WEIGHT_SORT_LABEL[value] }))}
            onChange={(sort) => setState({ sort: sort ?? "name" })}
          />
        </FilterBar>
        {data ? (
          <p className="text-13 text-ink-muted">{rulesText(data)}</p>
        ) : null}

        <WeightsContext.Provider value={context}>
          <DataTable
            caption="Shipping weights of the pack sizes"
            columns={columns}
            data={data?.items}
            getRowId={(row) => row.variantId}
            card={(row) => <WeightCard row={row} />}
            refreshing={weights.isPlaceholderData}
            error={weights.error}
            onRetry={() => void weights.refetch()}
            empty={
              <EmptyState
                icon={<Scale />}
                title={
                  state.state === "missing" && !state.q && !state.status
                    ? "Every pack size has a shipping weight"
                    : filtered
                      ? "No pack size matches"
                      : "No pack sizes yet"
                }
                action={
                  filtered ? (
                    <Button onClick={clear}>Clear the filters</Button>
                  ) : null
                }
              >
                {state.state === "missing" && !state.q && !state.status
                  ? "Nothing is estimated any more: the boxes of every order are counted with weights from the scales."
                  : filtered
                    ? "Change the search or the filters. The search looks at the words of a product and at the beginning of an article number."
                    : "A pack size appears here as soon as a product has one."}
              </EmptyState>
            }
            footer={
              data ? (
                <Pagination
                  {...data}
                  noun="pack size"
                  onPage={(page) => setState({ page })}
                />
              ) : null
            }
          />
        </WeightsContext.Provider>

        {failure?.kind === "gone" ? (
          <Alert
            tone="danger"
            title="Some pack sizes no longer exist. Nothing was saved."
          >
            The list was loaded again.{" "}
            {failure.dropped > 0
              ? `${plural(failure.dropped, "change")} belonged to pack sizes that are gone and ${failure.dropped === 1 ? "was" : "were"} dropped. `
              : ""}
            {dirty
              ? "The other changes are still in the rows: save them again."
              : ""}
          </Alert>
        ) : null}
        {failure?.kind === "error" ? (
          <FormError
            state={{
              error: failure.error,
              unplaced: fieldProblems(failure.error),
            }}
          />
        ) : null}

        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-glass-line bg-glass py-3 backdrop-blur-xl">
          <p className="text-13 text-ink-subtle" aria-live="polite">
            {!manage
              ? "Your role can read the weights, not change them."
              : invalid.length > 0
                ? `${plural(invalid.length, "weight")} cannot be saved as typed.`
                : items.length > 0
                  ? `${plural(items.length, "changed pack size")} not saved yet${elsewhere > 0 ? `, ${elsewhere} of them not on this page` : ""}.`
                  : "No unsaved changes."}
          </p>
          <div className="flex gap-2">
            {manage && dirty ? (
              <Button
                variant="ghost"
                disabled={save.isPending}
                onClick={() => {
                  setEdits({});
                  setFailure(null);
                }}
              >
                Discard changes
              </Button>
            ) : null}
            <ActionButton
              permission="catalog.manage"
              variant="primary"
              loading={save.isPending}
              disabled={items.length === 0 || invalid.length > 0}
              onClick={() => void submit()}
            >
              {items.length > 0
                ? `Save ${plural(items.length, "change")}`
                : "Save"}
            </ActionButton>
          </div>
        </div>
      </PageBody>
    </RequirePermission>
  );
}
