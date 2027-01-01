"use client";

import { ArrowRight, FileWarning } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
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
import type {
  SupplyReport,
  SupplyReportRow,
  SupplySummary,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import {
  formatCost,
  hintLabel,
  lineInFile,
  matchesRow,
  noteLabel,
  problemLabel,
} from "./import-labels";

// What a preview or an upload of the supplier's file says (51): the tiles
// of its summary and its rows, one tab per kind of row. Every figure and
// every row is the API's; the browser only searches and pages them.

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
  ];
  if (summary.adopted > 0) small.push(["Matched by name", summary.adopted]);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <FigureTile label="Rows in the file" value={count(summary.rows)} />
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
        className="glass-card grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl px-4 py-3 sm:grid-cols-3 lg:grid-cols-5"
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

/** The notes of a row as sentences, one under the other. */
function Notes({ row }: { row: SupplyReportRow }) {
  if (row.notes.length === 0 && row.hints.length === 0) return dash;
  return (
    <span className="flex min-w-40 flex-col gap-1 whitespace-normal">
      {row.notes.map((note) => (
        <span key={note} className="text-13 text-ink-muted">
          {noteLabel(note)}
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

const missingColumns: Column<SupplyReportRow>[] = [
  skuColumn,
  nameColumn,
  articleColumn,
  {
    id: "currentStock",
    header: "Current stock",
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

/** The updates, with the filter for the rows whose supplier price changed. */
function UpdatesTab({ rows }: { rows: SupplyReportRow[] }) {
  const [onlyPrice, setOnlyPrice] = useState(false);
  const id = useId();
  const changed = useMemo(
    () => rows.filter((row) => row.supplierPriceChange),
    [rows],
  );
  return (
    <RowsTable
      caption="Updates"
      rows={onlyPrice ? changed : rows}
      columns={updateColumns}
      noun="row"
      empty={
        onlyPrice
          ? "No supplier price changed in this file."
          : "No pack size of the shop changes."
      }
      filter={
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
}: {
  report: SupplyReport;
  /** Leads to the step where the stock of the missing pack sizes is typed. */
  onEnterStock?: () => void;
}) {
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
    };
  }, [report.rows]);
  const tabs: [string, string, number][] = [
    ["update", "Updates", groups.update.length],
    ["create", "New", groups.create.length],
    ["review", "Review", groups.review.length],
    ["notes", "Notes", groups.notes.length],
    ["skipped", "Skipped duplicates", report.summary.skipped],
    ["error", "Errors", groups.error.length],
    ["missing", "Missing", groups.missing.length],
  ];
  return (
    <Tabs defaultValue="update" className="flex flex-col gap-3">
      <TabsList aria-label="The rows of the file">
        {tabs.map(([value, label, total]) => (
          <TabsTrigger key={value} value={value}>
            {label}
            <span className="text-ink-subtle tabular">{count(total)}</span>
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
      <TabsContent value="missing" className="flex flex-col gap-3">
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
