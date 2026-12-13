"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { History, PackageCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { z } from "zod";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  TextField,
  TextareaField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  FactRows,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { STOCK_REASON_LABEL } from "@/features/catalogue/stock";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingInventory,
  AccountingInventoryCostOfGoods,
  AccountingInventoryCurrent,
  AccountingInventoryItem,
  AccountingInventoryMovement,
  AccountingInventorySnapshot,
  AccountingInventorySnapshotInput,
  Cents,
  Id,
} from "@/lib/api/types";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { cn } from "@/lib/cn";
import { routes } from "@/lib/routes";
import { AccountingAction, AccountingPage } from "../shared/access";
import { DASH, cents, count, day, moment, readable } from "../shared/format";
import {
  ChangeError,
  Loaded,
  Statement,
  Tile,
  Tiles,
  type StatementRow,
} from "../shared/parts";
import {
  Coverage,
  CUSTOM_RANGE_HINT,
  SpanFilter,
  useSpan,
} from "../shared/span";

// Inventory Valuation (38, 12): the stock of now at its buying prices, how
// it moved over the span, both ways of the cost of goods side by side, and
// the inventories that were taken. Every value is the API's. A pack size
// without a buying price has no value: it is said so, never shown as 0.
// Buying prices are shown here because Tax & Accounting is open only to
// the owner and to tax advisers.

/** The limits of `POST inventory/snapshots`. */
const LABEL_MAX = 120;
const NOTE_MAX = 1000;

const OWNERSHIP_LABEL: Record<AccountingInventoryCurrent["ownership"], string> =
  {
    supplier: "Fulfilment supplier",
    own: "The business",
  };

const METHOD_LABEL: Record<AccountingInventoryCostOfGoods["method"], string> = {
  order_costs: "Order costs",
  inventory_change: "Inventory change",
};

const SUPPLIER_STOCK_NOTE =
  "The stock belongs to the fulfilment supplier until an order is sent. It is shown for information and is no asset of the business.";

/**
 * The buying price of one pack. The API states it in cents and it may have
 * decimals, which the money format of the panel does not take: the digits
 * after whole cents are printed as they came, nothing is rounded.
 */
function unitCost(value: number | null): string {
  if (value === null) return DASH;
  if (Number.isSafeInteger(value)) return cents(value);
  const [, whole, fraction] = /^(\d+)\.(\d+)$/.exec(String(value)) ?? [];
  if (whole === undefined || fraction === undefined) return DASH;
  return `${cents(Number(whole))}${fraction}`;
}

export function InventoryView() {
  return (
    <AccountingPage>
      <Inventory />
    </AccountingPage>
  );
}

function Inventory() {
  const span = useSpan({ periods: true });
  const [taking, setTaking] = useState(false);
  const [opened, setOpened] = useState<Id | null>(null);

  const overview = useQuery({
    queryKey: queryKeys.accounting.part("inventory", span.query),
    queryFn: ({ signal }) =>
      api.accounting.inventory.overview(span.query ?? {}, signal),
    enabled: span.query !== null,
    placeholderData: keepPreviousData,
  });
  const snapshots = useQuery({
    queryKey: queryKeys.accounting.part("inventory-snapshots"),
    queryFn: ({ signal }) => api.accounting.inventory.snapshots(signal),
  });

  const columns = useMemo<Column<AccountingInventorySnapshot>[]>(
    () => [
      {
        id: "label",
        header: "Inventory",
        cell: ({ row }) => (
          <span className="flex min-w-0 flex-col items-start">
            <button
              type="button"
              onClick={() => setOpened(row.original.id)}
              className="max-w-full truncate rounded-xs font-medium text-link hover:underline"
            >
              {row.original.label}
            </button>
            {row.original.note ? (
              <span className="max-w-full truncate text-xs text-ink-subtle">
                {row.original.note}
              </span>
            ) : null}
          </span>
        ),
        meta: { className: "max-w-72", skeleton: "w-40" },
      },
      {
        id: "date",
        header: "Day",
        cell: ({ row }) => day(row.original.date),
        meta: { className: "whitespace-nowrap tabular", skeleton: "w-20" },
      },
      {
        id: "ownership",
        header: "Stock of",
        cell: ({ row }) => OWNERSHIP_LABEL[row.original.ownership],
        meta: { from: "md" },
      },
      {
        id: "units",
        header: "Units",
        cell: ({ row }) => count(row.original.units),
        meta: { align: "right", skeleton: "w-10" },
      },
      {
        id: "value",
        header: "Value",
        cell: ({ row }) => cents(row.original.value),
        meta: { align: "right", skeleton: "w-16" },
      },
      {
        id: "withoutCost",
        header: "Without buying price",
        cell: ({ row }) =>
          row.original.withoutCost > 0 ? (
            <span className="text-gold">{count(row.original.withoutCost)}</span>
          ) : (
            count(row.original.withoutCost)
          ),
        meta: { align: "right", skeleton: "w-10" },
      },
      {
        id: "createdAt",
        header: "Taken",
        cell: ({ row }) => moment(row.original.createdAt),
        meta: { from: "lg", className: "whitespace-nowrap tabular" },
      },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Inventory Valuation"
        description="What is in stock and what it is worth at its buying prices, how the stock moved, and the inventories that were taken."
        actions={
          <AccountingAction
            permission="accounting.records"
            variant="primary"
            icon={<PackageCheck aria-hidden="true" />}
            onClick={() => setTaking(true)}
          >
            Take inventory
          </AccountingAction>
        }
      />
      <PageBody>
        <div className="flex flex-col gap-2">
          <SpanFilter span={span} />
          <p className="text-13 text-ink-muted">
            The stock and its value are of now, whatever the days. The days
            count for how the stock moved and for the cost of goods.
          </p>
        </div>

        {span.query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <Loaded query={overview} label="Loading the inventory">
            {(data) => (
              <Overview data={data} stale={overview.isPlaceholderData} />
            )}
          </Loaded>
        )}

        <section className="flex flex-col gap-3">
          <SectionTitle description="The last 200, newest first. An inventory keeps the stock and the buying prices of its moment; the cost of goods by inventory change needs one before a span and one up to its end.">
            Inventories taken
          </SectionTitle>
          <DataTable
            caption="Inventories taken"
            columns={columns}
            data={snapshots.data?.items}
            getRowId={(row) => row.id}
            error={snapshots.error}
            onRetry={() => void snapshots.refetch()}
            empty={
              <EmptyState icon={<History />} title="No inventory was taken yet">
                An inventory keeps the stock of its moment. Take one at the
                start and one at the end of a span to work out the cost of goods
                by inventory change.
              </EmptyState>
            }
          />
        </section>
      </PageBody>

      {taking ? (
        <TakeInventoryDialog
          current={overview.data?.current}
          onClose={() => setTaking(false)}
        />
      ) : null}
      {opened ? (
        <SnapshotDialog id={opened} onClose={() => setOpened(null)} />
      ) : null}
    </>
  );
}

// --- The stock of now, its movement, the cost of goods ---------------------------

function Overview({
  data,
  stale,
}: {
  data: AccountingInventory;
  stale: boolean;
}) {
  const current = data.current;
  const [onlyWithoutCost, setOnlyWithoutCost] = useState(false);
  // The API says which pack sizes have no buying price: `unitCost` is null.
  const items =
    onlyWithoutCost && current.withoutCost > 0
      ? current.items.filter((item) => item.unitCost === null)
      : current.items;

  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        stale && "opacity-60 transition-opacity",
      )}
    >
      {current.ownership === "supplier" ? (
        <Alert tone="info" title="The stock is the fulfilment supplier's">
          {SUPPLIER_STOCK_NOTE}
        </Alert>
      ) : null}
      {current.withoutCost > 0 ? (
        <Alert
          tone="warning"
          title={`${count(current.withoutCost)} of ${count(current.skus)} pack sizes in stock have no buying price`}
        >
          They are in stock but have no value here: the stock value leaves them
          out. Enter their buying prices on the products to value them.
        </Alert>
      ) : null}

      <Tiles>
        <Tile
          label="Stock value"
          value={cents(current.value)}
          detail={`As of ${day(current.asOf)}, valued at: ${readable(current.valuation).toLowerCase()}`}
        />
        <Tile
          label="Own stock"
          value={cents(current.ownValue)}
          detail="The value that is the business's own"
        />
        <Tile
          label="With the fulfilment supplier"
          value={cents(current.supplierValue)}
          detail="The value that lies with the supplier"
        />
        <Tile
          label="Units in stock"
          value={count(current.units)}
          detail={`In ${count(current.skus)} pack sizes`}
        />
      </Tiles>

      <Card>
        <CardHeader
          title="Stock now"
          description={`Per pack size, as of ${day(current.asOf)}: the units, the buying price of one pack and the value the API states. Stock of: ${OWNERSHIP_LABEL[current.ownership]}.`}
          actions={
            current.withoutCost > 0 ? (
              <Button
                size="sm"
                variant={onlyWithoutCost ? "soft" : "ghost"}
                aria-pressed={onlyWithoutCost}
                onClick={() => setOnlyWithoutCost((value) => !value)}
              >
                Only without buying price
              </Button>
            ) : null
          }
        />
        <CardBody>
          <ItemsTable
            caption="The stock of now per pack size"
            items={items}
            link
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="How the stock moved"
          description="From the stock ledger of the shop, valued at the buying price of today."
        />
        <CardBody className="flex flex-col gap-4">
          {/* Only the days: the answer has no figures of the span before. */}
          <Coverage view={{ from: data.from, to: data.to, days: data.days }} />
          <MovementTables movement={data.movement} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Cost of goods"
          description={`Both ways side by side. The settings use: ${METHOD_LABEL[data.costOfGoods.method]}.`}
        />
        <CardBody>
          <CostOfGoods cost={data.costOfGoods} />
        </CardBody>
      </Card>
    </div>
  );
}

const numberCell = "py-2 pr-3 text-right whitespace-nowrap tabular";
const lastNumberCell = "py-2 text-right whitespace-nowrap tabular";
const headRow =
  "border-b border-line text-left text-xs font-medium text-ink-subtle";

/** Pack sizes with their units, buying price and value, as the API states them. */
function ItemsTable({
  caption,
  items,
  link = false,
}: {
  caption: string;
  items: readonly AccountingInventoryItem[];
  /** Lead to the product, where it is known to be in the catalogue now. */
  link?: boolean;
}) {
  // A tax adviser reaches nothing outside the books.
  const { adviser } = useAccountingAccess();
  if (items.length === 0) {
    return <p className="text-13 text-ink-muted">No pack size is in stock.</p>;
  }
  return (
    <ScrollX label={caption}>
      <table className="w-full min-w-[40rem] text-13">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className={headRow}>
            <th scope="col" className="py-2 pr-3">
              Product
            </th>
            <th scope="col" className="py-2 pr-3">
              Pack size
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Units
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Buying price
            </th>
            <th scope="col" className="py-2 text-right">
              Value
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((item) => (
            <tr key={item.variantId} className="align-top">
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                {link && !adviser ? (
                  <Link
                    href={routes.product(item.productId)}
                    className="font-medium text-link hover:underline"
                  >
                    {item.name}
                  </Link>
                ) : (
                  <span className="font-medium text-ink">{item.name}</span>
                )}
                <span className="block text-xs text-ink-subtle tabular">
                  {[item.brand, item.sku].filter(Boolean).join(" · ")}
                </span>
              </th>
              <td className="py-2 pr-3 whitespace-nowrap">{item.pack}</td>
              <td className={numberCell}>{count(item.quantity)}</td>
              <td className={numberCell}>{unitCost(item.unitCost)}</td>
              <td className={lastNumberCell}>
                {item.unitCost === null ? (
                  <span className="text-gold">No buying price</span>
                ) : (
                  cents(item.value)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

function MovementTables({
  movement,
}: {
  movement: AccountingInventoryMovement;
}) {
  const lines: Array<{
    label: string;
    hint: string;
    units: number | null;
    value: Cents | null;
  }> = [
    {
      label: "Received",
      hint: "Units that came in: restocks and imports.",
      units: movement.received.units,
      value: movement.received.value,
    },
    {
      label: "Sold",
      hint: "Units that left with orders, less what came back.",
      units: movement.sold.units,
      value: movement.sold.value,
    },
    {
      label: "Adjustments",
      hint: "Corrections of the count, with their sign.",
      units: movement.adjustments.units,
      value: movement.adjustments.value,
    },
    {
      label: "Damaged",
      hint: "Not recorded by the shop.",
      units: movement.damaged,
      value: movement.damaged,
    },
    {
      label: "Expired",
      hint: "Not recorded by the shop.",
      units: movement.expired,
      value: movement.expired,
    },
  ];
  return (
    <>
      <ScrollX label="How the stock moved">
        <table className="w-full min-w-[28rem] text-13">
          <caption className="sr-only">How the stock moved</caption>
          <thead>
            <tr className={headRow}>
              <th scope="col" className="py-2 pr-3">
                Movement
              </th>
              <th scope="col" className="py-2 pr-3 text-right">
                Units
              </th>
              <th scope="col" className="py-2 text-right">
                Value
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lines.map((line) => (
              <tr key={line.label} className="align-top">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className="text-ink">{line.label}</span>
                  <span className="block text-xs text-ink-subtle">
                    {line.hint}
                  </span>
                </th>
                <td className={numberCell}>{count(line.units)}</td>
                <td className={lastNumberCell}>{cents(line.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>

      {movement.byReason.length > 0 ? (
        <ScrollX label="The stock ledger by reason">
          <table className="w-full min-w-[32rem] text-13">
            <caption className="pb-1 text-left text-xs font-medium text-ink-subtle">
              By reason of the stock ledger
            </caption>
            <thead>
              <tr className={headRow}>
                <th scope="col" className="py-2 pr-3">
                  Reason
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Changes
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Units
                </th>
                <th scope="col" className="py-2 text-right">
                  Value
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {movement.byReason.map((row) => (
                <tr key={row.reason}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    {STOCK_REASON_LABEL[row.reason]}
                  </th>
                  <td className={numberCell}>{count(row.movements)}</td>
                  <td className={numberCell}>{count(row.units)}</td>
                  <td className={lastNumberCell}>{cents(row.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      ) : null}
    </>
  );
}

function CostOfGoods({ cost }: { cost: AccountingInventoryCostOfGoods }) {
  const inUse = (
    <Badge tone="success" dot={false} className="ml-2">
      In use
    </Badge>
  );
  const rows: StatementRow[] = [
    {
      label: "Opening inventory",
      value: cents(cost.opening?.value),
      hint: cost.opening
        ? `Taken ${day(cost.opening.date)}: the last one before these days.`
        : "No inventory was taken before these days.",
    },
    {
      label: "Goods bought",
      value: cents(cost.purchases),
      hint: "Goods bought in these days.",
    },
    {
      label: "Closing inventory",
      value: cents(cost.closing?.value),
      hint: cost.closing
        ? `Taken ${day(cost.closing.date)}: the last one up to the end of these days.`
        : "No inventory was taken up to the end of these days.",
    },
    {
      label: (
        <>
          Cost of goods by inventory change
          {cost.method === "inventory_change" ? inUse : null}
        </>
      ),
      value: cents(cost.byInventoryChange),
      strong: true,
      hint:
        cost.byInventoryChange === null
          ? "Not known: it needs two inventories, one before these days and one up to their end."
          : "Opening inventory plus goods bought less closing inventory.",
    },
    {
      label: (
        <>
          Cost of goods by order costs
          {cost.method === "order_costs" ? inUse : null}
        </>
      ),
      value: cents(cost.byOrderCosts),
      strong: true,
      hint: "What the orders of these days kept as the buying price of their goods.",
    },
  ];
  return <Statement rows={rows} />;
}

// --- One inventory that was taken ------------------------------------------------

function SnapshotDialog({ id, onClose }: { id: Id; onClose: () => void }) {
  const snapshot = useQuery({
    queryKey: queryKeys.accounting.record("inventory-snapshot", id),
    queryFn: ({ signal }) => api.accounting.inventory.snapshot(id, signal),
  });
  const data = snapshot.data;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="xl">
        <DialogHeader
          title={data ? data.label : "Inventory"}
          description={
            data
              ? `Taken ${day(data.date)}. The stock and the buying prices of that moment.`
              : "The stock and the buying prices of the moment it was taken."
          }
        />
        <DialogBody className="pb-6">
          <Loaded
            query={snapshot}
            label="Loading the inventory"
            title="The inventory could not be loaded"
          >
            {(taken) => (
              <>
                {taken.ownership === "supplier" ? (
                  <Alert tone="info">{SUPPLIER_STOCK_NOTE}</Alert>
                ) : null}
                <FactRows
                  rows={[
                    { label: "Taken", value: moment(taken.createdAt) },
                    {
                      label: "Stock of",
                      value: OWNERSHIP_LABEL[taken.ownership],
                    },
                    { label: "Units", value: count(taken.units) },
                    {
                      label: "Pack sizes without a buying price, not valued",
                      value: count(taken.withoutCost),
                    },
                    {
                      label: "Value",
                      value: cents(taken.value),
                      strong: true,
                    },
                  ]}
                />
                {taken.note ? (
                  <p className="text-13 whitespace-pre-line text-ink-muted">
                    {taken.note}
                  </p>
                ) : null}
                <ItemsTable
                  caption={`The pack sizes of the inventory ${taken.label}`}
                  items={taken.items}
                />
              </>
            )}
          </Loaded>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

// --- Take an inventory -----------------------------------------------------------

const takeSchema = z.object({
  label: z.string().trim().max(LABEL_MAX, `At most ${LABEL_MAX} characters.`),
  note: z.string().trim().max(NOTE_MAX, `At most ${NOTE_MAX} characters.`),
});

/**
 * Asks before the stock of now is kept as an inventory (`POST
 * inventory/snapshots`, `accounting.records`), with the figures the API
 * states for the stock of now.
 */
function TakeInventoryDialog({
  current,
  onClose,
}: {
  /** The stock of now, when the screen has it. */
  current: AccountingInventoryCurrent | undefined;
  onClose: () => void;
}) {
  const take = useMutation({
    mutationFn: (input: AccountingInventorySnapshotInput) =>
      api.accounting.inventory.takeSnapshot(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const form = useZodForm(takeSchema, {
    defaultValues: { label: "", note: "" },
  });
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    const input: AccountingInventorySnapshotInput = {};
    if (values.label !== "") input.label = values.label;
    if (values.note !== "") input.note = values.note;
    const taken = await take.mutateAsync(input);
    notify.success(
      "Inventory taken",
      `${taken.label}: ${count(taken.units)} units, ${cents(taken.value)}.`,
    );
    onClose();
  });

  return (
    <Dialog
      open
      onOpenChange={(open) => (open || pending ? undefined : onClose())}
    >
      <DialogContent>
        <DialogHeader
          title="Take an inventory now?"
          description="It keeps the stock of now with the buying prices of now. The panel has no way to change or delete an inventory afterwards."
        />
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogBody>
            {current ? (
              <FactRows
                rows={[
                  {
                    label: `Units in stock, as of ${day(current.asOf)}`,
                    value: count(current.units),
                  },
                  {
                    label: "Pack sizes without a buying price, not valued",
                    value: count(current.withoutCost),
                  },
                  {
                    label: "Stock value",
                    value: cents(current.value),
                    strong: true,
                  },
                ]}
              />
            ) : null}
            <TextField
              form={form}
              name="label"
              label="Name"
              hint="Left empty, the API names it Inventory and the day."
              optional
              maxLength={LABEL_MAX}
            />
            <TextareaField
              form={form}
              name="note"
              label="Note"
              optional
              rows={2}
              maxLength={NOTE_MAX}
            />
            <ChangeError error={state?.error} />
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="lg"
              onClick={onClose}
              disabled={pending}
            >
              Not now
            </Button>
            <Button type="submit" variant="primary" size="lg" loading={pending}>
              Take inventory
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
