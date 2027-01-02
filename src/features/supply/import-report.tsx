"use client";

import { ArrowRight, FileWarning, RefreshCw } from "lucide-react";
import {
  createContext,
  useContext,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { FilterBar } from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Checkbox,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import { Alert, EmptyState } from "@/components/ui/surface";
import { FigureTile } from "@/features/analytics/kpi";
import {
  SUPPLY_IMPORT_LIMITS,
  type FineCents,
  type SupplyBuyingPrice,
  type SupplyReport,
  type SupplyReportRow,
  type SupplySummary,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import {
  costOrDash,
  formatCost,
  formatQuantity,
  hintLabel,
  lineInFile,
  matchesRow,
  noteLabel,
  problemLabel,
} from "./import-labels";
import { costToInput, parseCost } from "./pricing";

// What a preview or an upload of the supplier's file says (51, 52): the
// tiles of its summary and its rows, one tab per kind of row. Every figure,
// every row and every mark on a row (new, back in stock, no buying price)
// is the API's; the browser only searches and pages them.

const count = (value: number) => value.toLocaleString("en");
const PAGE_SIZE = 50;

/** The fixed note under the tiles. */
export const SELLING_PRICES_NOTE =
  "Selling prices, sale prices and discounts are not changed by this import. Products whose supplier price changed will be listed under Supplier Price Changes as Pending.";

/** The tiles of a summary: the large ones, and the smaller figures under them. */
export function SummaryTiles({ summary }: { summary: SupplySummary }) {
  const small: [string, number][] = [
    ["Stock changes", summary.stockChanges],
    ["Buying price changes", summary.costChanges],
    ["Barcode changes", summary.barcodeChanges],
    ["Supplier price changes", summary.supplierPriceChanges],
    ["Pack size changes", summary.sizeChanges],
  ];
  if (summary.adopted > 0) small.push(["Matched by name", summary.adopted]);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <FigureTile label="Rows in the file" value={count(summary.rows)} />
        <FigureTile
          label="In stock at supplier"
          value={count(summary.inStock)}
        />
        <FigureTile label="New products" value={count(summary.newArticles)} />
        <FigureTile label="Back in stock" value={count(summary.backInStock)} />
        <FigureTile
          label="Missing buying price"
          value={count(summary.missingCost)}
          tone={summary.missingCostUnanswered > 0 ? "attention" : undefined}
          detail={
            summary.missingCost > 0
              ? summary.missingCostUnanswered > 0
                ? `${count(summary.missingCostUnanswered)} without a price entered`
                : "A price is entered for each"
              : undefined
          }
        />
        <FigureTile
          label="New pack sizes"
          value={count(summary.create)}
          detail={`in ${plural(summary.newProducts, "new product")}`}
        />
        <FigureTile label="Updated" value={count(summary.update)} />
        <FigureTile label="Unchanged" value={count(summary.unchanged)} />
        <FigureTile
          label="Waiting for review"
          value={count(summary.review)}
          tone={summary.review > 0 ? "attention" : undefined}
        />
        <FigureTile
          label="Missing"
          value={count(summary.missing)}
          tone={summary.missing > 0 ? "attention" : undefined}
          detail={
            summary.missing > 0
              ? summary.missingUnanswered > 0
                ? `${count(summary.missingUnanswered)} without a stock entered`
                : "A stock is entered for each"
              : undefined
          }
        />
        <FigureTile
          label="Skipped duplicates"
          value={count(summary.skipped)}
          tone={summary.skipped > 0 ? "attention" : undefined}
          detail={plural(summary.duplicateSkus, "SKU")}
        />
        <FigureTile
          label="Errors"
          value={count(summary.error)}
          tone={summary.error > 0 ? "danger" : undefined}
        />
      </div>
      <dl
        aria-label="What changes"
        className="glass-card grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl px-4 py-3 sm:grid-cols-3 lg:grid-cols-6"
      >
        {small.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs font-medium text-ink-subtle">{label}</dt>
            <dd className="font-display text-lg leading-none text-ink tabular">
              {count(value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// --- Cells ----------------------------------------------------------------------

const dash = <span className="text-ink-subtle">–</span>;

/** `before → after`, or a dash where the upload changes nothing. */
function Change({ before, after }: { before: ReactNode; after: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular">
      <span className="text-ink-muted">{before}</span>
      <ArrowRight aria-label="becomes" className="size-3.5 text-ink-subtle" />
      <span className="font-semibold text-ink">{after}</span>
    </span>
  );
}

function Line({ row }: { row: SupplyReportRow }) {
  return (
    <span className="tabular">
      {row.row === null ? "–" : lineInFile(row.row)}
    </span>
  );
}

function Labels({
  values,
  label,
  tone,
}: {
  values: string[];
  label: (value: string) => string;
  tone: "neutral" | "attention" | "planned";
}) {
  if (values.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {values.map((value) => (
        <Badge
          key={value}
          tone={tone}
          dot={false}
          className="whitespace-normal"
        >
          {label(value)}
        </Badge>
      ))}
    </span>
  );
}

/** The notes whose pack size is worked out: the supplier's wording stands beside them. */
const SIZE_NOTES = ["multipack_total", "size_converted"];

/**
 * A note as a sentence. Where the pack size was worked out from what the
 * supplier wrote, that wording follows, exactly as it is in the file.
 */
function noteText(row: SupplyReportRow, note: string): string {
  return row.statedSize !== null && SIZE_NOTES.includes(note)
    ? `${noteLabel(note)} · supplier: ${row.statedSize}`
    : noteLabel(note);
}

/** The notes of a row as sentences, one under the other. */
function Notes({ row }: { row: SupplyReportRow }) {
  if (row.notes.length === 0 && row.hints.length === 0) return dash;
  return (
    <span className="flex min-w-40 flex-col gap-1 whitespace-normal">
      {row.notes.map((note) => (
        <span key={note} className="text-13 text-ink-muted">
          {noteText(row, note)}
        </span>
      ))}
      <Labels values={row.hints} label={hintLabel} tone="planned" />
    </span>
  );
}

const lineColumn: Column<SupplyReportRow> = {
  id: "line",
  header: "Line in file",
  cell: ({ row }) => <Line row={row.original} />,
  meta: { align: "right", className: "w-20", skeleton: "w-8" },
};
const skuColumn: Column<SupplyReportRow> = {
  id: "supplierSku",
  header: "Supplier SKU",
  cell: ({ row }) => (
    <span className="tabular">{row.original.supplierSku ?? "–"}</span>
  ),
  meta: { skeleton: "w-16" },
};
const nameColumn: Column<SupplyReportRow> = {
  id: "name",
  header: "Name",
  cell: ({ row }) => (
    <span className="block max-w-80 min-w-44 whitespace-normal text-ink">
      {row.original.name}
    </span>
  ),
  meta: { skeleton: "w-52" },
};
const articleColumn: Column<SupplyReportRow> = {
  id: "sku",
  header: "Article number",
  cell: ({ row }) => <span className="tabular">{row.original.sku ?? "–"}</span>,
  meta: { skeleton: "w-16" },
};

/**
 * A pack size the shop has: stock, buying price and an empty barcode. No
 * column holds a selling price: an upload never changes one.
 */
const updateColumns: Column<SupplyReportRow>[] = [
  lineColumn,
  skuColumn,
  nameColumn,
  articleColumn,
  {
    id: "stock",
    header: "Stock",
    cell: ({ row }) => {
      const change = row.original.changes.stock;
      return change ? <Change before={change[0]} after={change[1]} /> : dash;
    },
    meta: { skeleton: "w-16" },
  },
  {
    id: "cost",
    header: "Buying price",
    cell: ({ row }) => {
      const change = row.original.changes.cost;
      return change ? (
        <Change before={formatCost(change[0])} after={formatCost(change[1])} />
      ) : (
        dash
      );
    },
    meta: { skeleton: "w-24" },
  },
  {
    id: "supplierPrice",
    header: "Supplier price",
    cell: ({ row }) => {
      const change = row.original.supplierPriceChange;
      return change ? (
        <Change
          before={formatMoney(change[0])}
          after={formatMoney(change[1])}
        />
      ) : (
        dash
      );
    },
    meta: { skeleton: "w-24" },
  },
  {
    id: "gtin",
    header: "Barcode",
    cell: ({ row }) => {
      const change = row.original.changes.gtin;
      return change ? <Change before="none" after={change[1]} /> : dash;
    },
    meta: { skeleton: "w-24" },
  },
  {
    // The supplier's new size, as the API states it: nothing to edit here.
    id: "packSize",
    header: "Pack size",
    cell: ({ row }) => {
      const change = row.original.changes.packSize;
      return change ? <Change before={change[0]} after={change[1]} /> : dash;
    },
    meta: { skeleton: "w-24" },
  },
  {
    id: "notes",
    header: "Notes",
    cell: ({ row }) => <Notes row={row.original} />,
    meta: { skeleton: "w-32" },
  },
];

const createColumns: Column<SupplyReportRow>[] = [
  lineColumn,
  skuColumn,
  nameColumn,
  {
    id: "stock",
    header: "Stock",
    cell: ({ row }) => (
      <span className="tabular">{row.original.changes.stock?.[1] ?? 0}</span>
    ),
    meta: { align: "right", skeleton: "w-8" },
  },
  {
    id: "price",
    header: "Starting price",
    cell: ({ row }) => {
      const price = row.original.changes.price?.[1];
      return (
        <span className="tabular">
          {price === undefined ? "–" : formatMoney(price)}
        </span>
      );
    },
    meta: { align: "right", skeleton: "w-14" },
  },
  {
    id: "gtin",
    header: "Barcode",
    cell: ({ row }) => (
      <span className="tabular">{row.original.changes.gtin?.[1] ?? "–"}</span>
    ),
    meta: { skeleton: "w-24" },
  },
  {
    id: "hints",
    header: "Hints",
    cell: ({ row }) => <Notes row={row.original} />,
    meta: { skeleton: "w-24" },
  },
];

const reviewColumns: Column<SupplyReportRow>[] = [
  lineColumn,
  skuColumn,
  nameColumn,
  {
    id: "problems",
    header: "Why it waits",
    cell: ({ row }) => (
      <span className="flex min-w-40 flex-col gap-1 whitespace-normal">
        <Labels
          values={row.original.problems}
          label={problemLabel}
          tone="attention"
        />
        {row.original.renameOf ? (
          <span className="text-13 text-ink-muted">
            looks like {row.original.renameOf.name}
          </span>
        ) : null}
        <Labels values={row.original.hints} label={hintLabel} tone="planned" />
      </span>
    ),
    meta: { skeleton: "w-40" },
  },
];

const errorColumns: Column<SupplyReportRow>[] = [
  lineColumn,
  skuColumn,
  nameColumn,
  {
    id: "error",
    header: "Error",
    cell: ({ row }) => (
      <span className="whitespace-normal text-danger-fg">
        {row.original.problems.join("; ")}
      </span>
    ),
    meta: { skeleton: "w-40" },
  },
];

// --- The rows the API marks: new, back in stock, missing, no buying price -------------

const ACTION_BADGE: Partial<Record<SupplyReportRow["action"], string>> = {
  create: "New draft",
  review: "Needs review",
};

/** The name of the article, what the upload does with it, and its notes. */
function ProductName({ row }: { row: SupplyReportRow }) {
  const badge = ACTION_BADGE[row.action];
  return (
    <span className="flex max-w-96 min-w-52 flex-col items-start gap-1 whitespace-normal">
      <span className="text-ink">{row.name}</span>
      {badge ? (
        <Badge tone={row.action === "review" ? "attention" : "neutral"}>
          {badge}
        </Badge>
      ) : null}
      {row.notes.map((note) => (
        <span key={note} className="text-13 text-ink-muted">
          {noteText(row, note)}
        </span>
      ))}
    </span>
  );
}

const productColumn: Column<SupplyReportRow> = {
  id: "product",
  header: "Product Name",
  cell: ({ row }) => <ProductName row={row.original} />,
  meta: { skeleton: "w-56" },
};

/** The Supplier SKU; a product the files of before knew by its name has none yet. */
export function SupplierSkuCell({ row }: { row: SupplyReportRow }) {
  return row.supplierSku === null ? (
    <span className="flex flex-col">
      <span>–</span>
      <span className="text-13 whitespace-normal text-ink-subtle">
        No supplier SKU on record yet
      </span>
    </span>
  ) : (
    <span className="tabular">{row.supplierSku}</span>
  );
}

const figure = (
  id: string,
  header: string,
  read: (row: SupplyReportRow) => string,
): Column<SupplyReportRow> => ({
  id,
  header,
  cell: ({ row }) => (
    <span className="whitespace-nowrap tabular">{read(row.original)}</span>
  ),
  meta: { align: "right", skeleton: "w-12" },
});

const availableColumn = figure("supplierStock", "Available stock", (row) =>
  formatQuantity(row.supplierStock),
);
const costColumn = figure("cost", "Buying price", (row) =>
  costOrDash(row.cost),
);

const newProductColumns: Column<SupplyReportRow>[] = [
  productColumn,
  skuColumn,
  availableColumn,
  costColumn,
];

const backInStockColumns: Column<SupplyReportRow>[] = [
  productColumn,
  skuColumn,
  // The number the file before stated: 0, or what the supplier wrote for less.
  figure("previousStock", "Previous stock", (row) =>
    formatQuantity(row.previousSupplierStock),
  ),
  figure("newStock", "New stock", (row) => formatQuantity(row.supplierStock)),
  costColumn,
];

/** What the price fields read and write: what the admin typed, by Supplier SKU. */
export type PriceEntries = Readonly<Record<string, string>>;

/** A buying price typed in euros, in cents: above 0, or `null` when it is not one. */
export function priceOf(text: string | undefined): FineCents | null {
  const cents = parseCost(text ?? "");
  return cents !== null &&
    cents > 0 &&
    cents <= SUPPLY_IMPORT_LIMITS.buyingPrice
    ? cents
    : null;
}

const isBlank = (text: string | undefined) => (text ?? "").trim() === "";

/**
 * What the price field of a row holds: what the admin typed, and before
 * that the price entered with an earlier look or upload. Never the buying
 * price the product has now.
 */
export function priceText(row: SupplyReportRow, entries: PriceEntries): string {
  const typed = row.supplierSku === null ? undefined : entries[row.supplierSku];
  return typed ?? costToInput(row.enteredCost);
}

/** The prices the admin typed, as the request takes them: nothing else is sent. */
export function buyingPricesOf(entries: PriceEntries): SupplyBuyingPrice[] {
  const prices: SupplyBuyingPrice[] = [];
  for (const [supplierSku, text] of Object.entries(entries)) {
    const cost = priceOf(text);
    if (cost !== null) prices.push({ supplierSku, cost });
  }
  return prices;
}

/** The Supplier SKUs whose field holds something that is not a price. */
export function invalidPrices(entries: PriceEntries): string[] {
  return Object.entries(entries)
    .filter(([, text]) => !isBlank(text) && priceOf(text) === null)
    .map(([supplierSku]) => supplierSku);
}

export interface BuyingPriceFields {
  entries: PriceEntries;
  busy: boolean;
  onEntry: (supplierSku: string, text: string) => void;
  /** Whether a typed price is not in the preview yet. */
  pending: boolean;
  /** Reads the preview again, with the prices typed. */
  onRefresh: () => void;
}

const PriceFields = createContext<BuyingPriceFields | null>(null);

/** The optional price field of one row, in euros. */
function PriceField({ row }: { row: SupplyReportRow }) {
  const fields = useContext(PriceFields);
  if (!fields || row.supplierSku === null) {
    return <span className="tabular">{costOrDash(row.enteredCost)}</span>;
  }
  const sku = row.supplierSku;
  const text = priceText(row, fields.entries);
  const invalid = !isBlank(text) && priceOf(text) === null;
  return (
    <span className="flex flex-col items-end gap-1">
      <Input
        inputMode="decimal"
        value={text}
        placeholder="0.00"
        aria-label={`Buying price of ${row.name} in euros`}
        aria-invalid={invalid || undefined}
        disabled={fields.busy}
        className="w-28 text-right tabular"
        onChange={(event) => fields.onEntry(sku, event.target.value)}
      />
      {invalid ? (
        <span className="text-13 whitespace-normal text-danger-fg">
          A price above 0, in euros
        </span>
      ) : null}
    </span>
  );
}

const missingCostColumns: Column<SupplyReportRow>[] = [
  productColumn,
  skuColumn,
  availableColumn,
  figure("currentCost", "Current buying price", (row) =>
    costOrDash(row.currentCost),
  ),
  {
    id: "enteredCost",
    header: "Buying price (€)",
    cell: ({ row }) => <PriceField row={row.original} />,
    meta: { align: "right", skeleton: "w-24" },
  },
];

/** The product the file lacks, with its article number under the name. */
const missingProductColumn: Column<SupplyReportRow> = {
  id: "product",
  header: "Product Name",
  cell: ({ row }) => (
    <span className="flex max-w-96 min-w-52 flex-col whitespace-normal">
      <span className="text-ink">{row.original.name}</span>
      {row.original.sku ? (
        <span className="text-13 text-ink-subtle tabular">
          {row.original.sku}
        </span>
      ) : null}
    </span>
  ),
  meta: { skeleton: "w-56" },
};

const missingColumns: Column<SupplyReportRow>[] = [
  missingProductColumn,
  {
    id: "supplierSku",
    header: "Supplier SKU",
    cell: ({ row }) => <SupplierSkuCell row={row.original} />,
    meta: { skeleton: "w-16" },
  },
  figure("previousStock", "Previous supplier stock", (row) =>
    formatQuantity(row.previousSupplierStock),
  ),
  {
    id: "currentStock",
    header: "Current Radhe Foods stock",
    cell: ({ row }) => (
      <span className="tabular">{row.original.currentStock ?? "–"}</span>
    ),
    meta: { align: "right", skeleton: "w-8" },
  },
  {
    id: "enteredStock",
    header: "New stock",
    cell: ({ row }) => {
      const entered = row.original.enteredStock;
      return entered === null || entered === undefined ? (
        <span className="text-ink-subtle">Not entered yet</span>
      ) : (
        <span className="font-semibold text-ink tabular">{entered}</span>
      );
    },
    meta: { align: "right", skeleton: "w-8" },
  },
];

// --- One tab: its rows with a search and pages -------------------------------------

const rowId = (row: SupplyReportRow) =>
  `${row.action}:${row.row ?? row.itemId ?? row.name}`;

function RowsTable({
  caption,
  rows,
  columns,
  noun,
  empty,
  filter,
}: {
  caption: string;
  rows: SupplyReportRow[];
  columns: Column<SupplyReportRow>[];
  noun: string;
  empty: string;
  /** One more filter beside the search. */
  filter?: ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const id = useId();
  const found = useMemo(
    () => rows.filter((row) => matchesRow(row, search)),
    [rows, search],
  );
  const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const shown = found.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  return (
    <div className="flex flex-col gap-3">
      <FilterBar>
        <div className="w-full sm:w-72">
          <label htmlFor={id} className="sr-only">
            Search {caption.toLowerCase()}
          </label>
          <Input
            id={id}
            type="search"
            value={search}
            placeholder="Supplier SKU or name"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        {filter}
      </FilterBar>
      <DataTable
        caption={caption}
        columns={columns}
        data={shown}
        getRowId={rowId}
        empty={
          <EmptyState title={search.trim() ? "No row matches" : empty}>
            {search.trim() ? "Change the search or empty it." : undefined}
          </EmptyState>
        }
        footer={
          <Pagination
            page={current}
            limit={PAGE_SIZE}
            total={found.length}
            totalPages={totalPages}
            onPage={setPage}
            noun={noun}
          />
        }
      />
    </div>
  );
}

/**
 * The updates, with the filters for the rows whose supplier price changed
 * and for the rows whose pack size takes the supplier's new size.
 */
function UpdatesTab({ rows }: { rows: SupplyReportRow[] }) {
  const [onlyPrice, setOnlyPrice] = useState(false);
  const [onlySize, setOnlySize] = useState(false);
  const id = useId();
  const sizeId = useId();
  const changed = useMemo(
    () => rows.filter((row) => row.supplierPriceChange),
    [rows],
  );
  const resized = useMemo(
    () => rows.filter((row) => row.changes.packSize),
    [rows],
  );
  const shown = rows.filter(
    (row) =>
      (!onlyPrice || row.supplierPriceChange) &&
      (!onlySize || row.changes.packSize),
  );
  return (
    <RowsTable
      caption="Updates"
      rows={onlyPrice || onlySize ? shown : rows}
      columns={updateColumns}
      noun="row"
      empty={
        onlyPrice && onlySize
          ? "No row has both a new supplier price and a new pack size."
          : onlySize
            ? "No pack size changed in this file."
            : onlyPrice
              ? "No supplier price changed in this file."
              : "No pack size of the shop changes."
      }
      filter={
        <>
          <span className="flex items-center gap-2 text-13 text-ink">
            <Checkbox
              id={id}
              checked={onlyPrice}
              onCheckedChange={(next) => setOnlyPrice(next === true)}
            />
            <label htmlFor={id}>
              Supplier price changed ({count(changed.length)})
            </label>
          </span>
          <span className="flex items-center gap-2 text-13 text-ink">
            <Checkbox
              id={sizeId}
              checked={onlySize}
              onCheckedChange={(next) => setOnlySize(next === true)}
            />
            <label htmlFor={sizeId}>
              Pack size changed ({count(resized.length)})
            </label>
          </span>
        </>
      }
    />
  );
}

/** One group per SKU that is in the file more than once. */
function DuplicatesTab({ report }: { report: SupplyReport }) {
  if (report.duplicates.length === 0) {
    return <EmptyState title="No SKU is in the file more than once." />;
  }
  return (
    <ul className="flex flex-col gap-3">
      {report.duplicates.map((group) => {
        const rows = report.rows.filter(
          (row) =>
            row.action === "skipped" && row.supplierSku === group.supplierSku,
        );
        return (
          <li
            key={group.supplierSku}
            aria-label={`SKU ${group.supplierSku}`}
            className="glass-card flex flex-col gap-2 rounded-xl px-4 py-3"
          >
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-semibold text-ink tabular">
                {group.supplierSku}
              </span>
              <span className="text-13 text-ink-muted">
                Lines in file:{" "}
                <span className="tabular">
                  {group.rows.map(lineInFile).join(", ")}
                </span>
              </span>
            </p>
            <ul className="flex flex-col gap-1 text-13 text-ink-muted">
              {rows.map((row) => (
                <li key={rowId(row)}>
                  <span className="tabular">
                    Line {row.row === null ? "–" : lineInFile(row.row)}
                  </span>
                  : {row.name}
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

const TAB_NOTE = "text-13 text-ink-muted";

/**
 * The rows of a preview, one tab per kind. The counts on the tabs are the
 * rows the report lists; a row that changes nothing and has nothing to say
 * is counted in the tiles and not listed.
 */
export function ReportTabs({
  report,
  onEnterStock,
  prices,
}: {
  report: SupplyReport;
  /** Leads to the step where the stock of the missing pack sizes is typed. */
  onEnterStock?: () => void;
  /** The price fields of the rows without a buying price; left out: read only. */
  prices?: BuyingPriceFields;
}) {
  const { summary } = report;
  const groups = useMemo(() => {
    const of = (action: SupplyReportRow["action"]) =>
      report.rows.filter((row) => row.action === action);
    return {
      update: of("update"),
      create: of("create"),
      review: of("review"),
      notes: of("unchanged"),
      error: of("error"),
      missing: of("missing"),
      // What the API marks; nothing is worked out here.
      isNew: report.rows.filter((row) => row.isNew),
      backInStock: report.rows.filter((row) => row.backInStock),
      missingCost: report.rows.filter((row) => row.missingCost),
    };
  }, [report.rows]);
  const tabs: [string, string, string][] = [
    ["update", "Updates", count(groups.update.length)],
    ["create", "New", count(groups.create.length)],
    ["review", "Review", count(groups.review.length)],
    ["notes", "Notes", count(groups.notes.length)],
    ["skipped", "Skipped duplicates", count(summary.skipped)],
    ["error", "Errors", count(groups.error.length)],
    ["newProducts", "New Products", count(summary.newArticles)],
    ["backInStock", "Back in Stock", count(summary.backInStock)],
    ["missing", "Missing Products", count(groups.missing.length)],
    [
      "missingCost",
      "Missing Buying Price",
      `${count(summary.missingCostUnanswered)} of ${count(summary.missingCost)}`,
    ],
  ];
  return (
    <Tabs defaultValue="update" className="flex flex-col gap-3">
      {summary.hidden > 0 ? (
        <p className={TAB_NOTE}>
          Only products the supplier has in stock are shown.{" "}
          {plural(summary.hidden, "row")} without stock{" "}
          {summary.hidden === 1 ? "is" : "are"} imported as usual and not listed
          {summary.soldOut > 0
            ? `; ${count(summary.soldOut)} of our products ${summary.soldOut === 1 ? "goes" : "go"} to stock 0.`
            : "."}
        </p>
      ) : null}
      <TabsList aria-label="The rows of the file">
        {tabs.map(([value, label, total]) => (
          <TabsTrigger key={value} value={value}>
            {label}
            <span className="text-ink-subtle tabular">{total}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="update">
        <UpdatesTab rows={groups.update} />
      </TabsContent>
      <TabsContent value="create" className="flex flex-col gap-3">
        <p className={TAB_NOTE}>
          New products are created as drafts in the category Unsorted. Nothing
          is published.
        </p>
        <RowsTable
          caption="New pack sizes"
          rows={groups.create}
          columns={createColumns}
          noun="row"
          empty="The file has no pack size the shop does not know."
        />
      </TabsContent>
      <TabsContent value="review" className="flex flex-col gap-3">
        <p className={TAB_NOTE}>
          These rows are not imported. They wait in the review list.
        </p>
        <RowsTable
          caption="Rows for the review list"
          rows={groups.review}
          columns={reviewColumns}
          noun="row"
          empty="No row waits for a decision."
        />
      </TabsContent>
      <TabsContent value="notes" className="flex flex-col gap-3">
        <p className={TAB_NOTE}>
          Rows that change nothing and have something worth knowing.
        </p>
        <RowsTable
          caption="Unchanged rows with a note"
          rows={groups.notes}
          columns={updateColumns}
          noun="row"
          empty="No unchanged row has a note."
        />
      </TabsContent>
      <TabsContent value="skipped" className="flex flex-col gap-3">
        {report.duplicates.length > 0 ? (
          <Alert tone="warning" title="Skipped duplicates">
            This SKU is in the file more than once. None of these rows is
            imported, and the product keeps its current stock. Correct the file
            and upload it again; the other rows can be imported now.
          </Alert>
        ) : null}
        <DuplicatesTab report={report} />
      </TabsContent>
      <TabsContent value="error">
        <RowsTable
          caption="Rows with an error"
          rows={groups.error}
          columns={errorColumns}
          noun="row"
          empty="No row has an error."
        />
      </TabsContent>
      <TabsContent value="newProducts" className="flex flex-col gap-3">
        <p className={TAB_NOTE}>
          Articles the supplier has in stock that the shop meets for the first
          time.
        </p>
        <RowsTable
          caption="New products"
          rows={groups.isNew}
          columns={newProductColumns}
          noun="product"
          empty="The file has no article in stock that is new to the shop."
        />
      </TabsContent>
      <TabsContent value="backInStock" className="flex flex-col gap-3">
        <p className={TAB_NOTE}>
          These products had no stock in the previous supplier file and are
          available again.
        </p>
        <RowsTable
          caption="Products back in stock"
          rows={groups.backInStock}
          columns={backInStockColumns}
          noun="product"
          empty="No product is back in stock in this file."
        />
      </TabsContent>
      <TabsContent value="missingCost" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={TAB_NOTE}>
            The supplier has these articles in stock, and the file states no
            buying price for them. A price is optional.
          </p>
          {prices && groups.missingCost.length > 0 ? (
            <Button
              icon={<RefreshCw />}
              disabled={!prices.pending}
              loading={prices.busy}
              onClick={prices.onRefresh}
            >
              Update the preview
            </Button>
          ) : null}
        </div>
        <PriceFields.Provider value={prices ?? null}>
          <RowsTable
            caption="Rows without a buying price"
            rows={groups.missingCost}
            columns={missingCostColumns}
            noun="row"
            empty="Every row in stock states a buying price."
          />
        </PriceFields.Provider>
        <p className={TAB_NOTE}>
          Rows without a price are imported as before: an existing product keeps
          its buying price, a new article waits in the review list.
        </p>
      </TabsContent>
      <TabsContent value="missing" className="flex flex-col gap-3">
        <p className={TAB_NOTE}>
          These products are not deleted, unpublished or set to zero. They get
          the stock you enter.
        </p>
        {groups.missing.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={TAB_NOTE}>
              {plural(groups.missing.length, "product")} of the shop{" "}
              {groups.missing.length === 1 ? "is" : "are"} not in this file. The
              next step asks for the stock of each.
            </p>
            {onEnterStock ? (
              <Button icon={<FileWarning />} onClick={onEnterStock}>
                Enter the stock
              </Button>
            ) : null}
          </div>
        ) : null}
        <RowsTable
          caption="Products of the shop that are not in the file"
          rows={groups.missing}
          columns={missingColumns}
          noun="product"
          empty="Every supplier product of the shop is in the file."
        />
      </TabsContent>
    </Tabs>
  );
}
