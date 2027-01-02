"use client";

import { FileSpreadsheet, FileUp, X } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { FilterBar } from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox } from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import { Alert, EmptyState } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  SUPPLY_IMPORT_LIMITS,
  type Id,
  type SupplyBuyingPrice,
  type SupplyImportInput,
  type SupplyMissingStock,
  type SupplyReport,
  type SupplyReportRow,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { formatQuantity, matchesRow } from "./import-labels";
import { usePreviewImport, useRunImport } from "./import-queries";
import {
  buyingPricesOf,
  invalidPrices,
  ReportTabs,
  SELLING_PRICES_NOTE,
  SummaryTiles,
  SupplierSkuCell,
  type PriceEntries,
} from "./import-report";
import { readSupplierFile, type SupplierFile } from "./supplier-file";
import { UploadLists } from "./upload-lists";

// The upload of the supplier's file, step by step (51, 52): choose the
// file, look at what it would do, type the stock of the products it lacks
// and, where the admin wants, a buying price the file does not state,
// confirm. The preview is the only call before "Import now"; nothing is
// written before that button, and nothing is sent that was not typed.

const count = (value: number) => value.toLocaleString("en");

type Step = "file" | "preview" | "missing" | "confirm" | "done";

const STEP_LABEL: Record<Exclude<Step, "done">, string> = {
  file: "Choose the file",
  preview: "Preview",
  missing: "Missing Products",
  confirm: "Confirm",
};

/** What was typed for a missing pack size, by the id of its line. */
type Entries = Record<Id, string>;

/** The whole number a field holds, or `null` while it is empty or not one. */
export function stockOf(text: string | undefined): number | null {
  const value = (text ?? "").trim();
  if (!/^\d{1,7}$/.test(value)) return null;
  const number = Number(value);
  return number <= SUPPLY_IMPORT_LIMITS.missingStock ? number : null;
}

const isEmpty = (text: string | undefined) => (text ?? "").trim() === "";

/** The typed buying prices as one text: two sets are the same when it is. */
const priceKey = (prices: SupplyBuyingPrice[]) =>
  JSON.stringify(
    [...prices].sort((a, b) => a.supplierSku.localeCompare(b.supplierSku)),
  );

const missingRows = (report: SupplyReport | null) =>
  (report?.rows ?? []).filter(
    (row): row is SupplyReportRow & { itemId: Id } =>
      row.action === "missing" && row.itemId !== null,
  );

/** The stock the admin typed, for the missing rows of this report only. */
function missingStockOf(
  report: SupplyReport | null,
  entries: Entries,
): SupplyMissingStock[] {
  const stock: SupplyMissingStock[] = [];
  for (const row of missingRows(report)) {
    const quantity = stockOf(entries[row.itemId]);
    if (quantity !== null) stock.push({ itemId: row.itemId, quantity });
  }
  return stock;
}

// --- The steps at the top --------------------------------------------------------

function Steps({ step, withMissing }: { step: Step; withMissing: boolean }) {
  const steps = (["file", "preview", "missing", "confirm"] as const).filter(
    (entry) => entry !== "missing" || withMissing,
  );
  const at = step === "done" ? steps.length : steps.indexOf(step);
  return (
    <ol
      aria-label="The steps of the import"
      className="flex flex-wrap items-center gap-x-5 gap-y-2"
    >
      {steps.map((entry, index) => (
        <li
          key={entry}
          aria-current={index === at ? "step" : undefined}
          className={cn(
            "flex items-center gap-2 text-13 font-semibold",
            index === at
              ? "text-ink"
              : index < at
                ? "text-accent-text"
                : "text-ink-subtle",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-6 items-center justify-center rounded-full border text-xs tabular",
              index === at
                ? "border-accent bg-accent text-accent-fg"
                : index < at
                  ? "border-accent bg-accent-soft text-accent-text"
                  : "border-line-strong",
            )}
          >
            {index + 1}
          </span>
          {STEP_LABEL[entry]}
        </li>
      ))}
    </ol>
  );
}

// --- Step 1: the file --------------------------------------------------------------

function FileStep({
  file,
  problem,
  checking,
  onFile,
  onRemove,
  onCheck,
}: {
  file: SupplierFile | null;
  problem: string | null;
  checking: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
  onCheck: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const id = useId();

  function take(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    if (checking) return;
    const dropped = event.dataTransfer.files[0];
    if (dropped) onFile(dropped);
  }

  return (
    <div className="flex flex-col gap-3">
      {file ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-sunken/60 px-3.5 py-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface text-accent-text shadow-card"
          >
            <FileSpreadsheet className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">
              {file.name}
            </p>
            <p className="text-13 text-ink-muted">
              {plural(file.rows.length, "row")},{" "}
              {plural(file.columns.length, "column")}
            </p>
            <p className="text-13 break-words text-ink-muted">
              Columns found: {file.columns.join(", ")}
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            icon={<X />}
            disabled={checking}
            onClick={onRemove}
          >
            Remove
          </Button>
        </div>
      ) : (
        <div
          onDragEnter={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDragLeave={() => setOver(false)}
          onDrop={take}
          className={cn(
            "flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors",
            over ? "border-accent bg-accent-soft" : "border-line-strong",
          )}
        >
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-full bg-accent-soft text-accent-text"
          >
            <FileUp className="size-5" />
          </span>
          <p className="text-sm text-ink">
            Drop the file here, or{" "}
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="rounded-xs font-semibold text-link underline-offset-2 hover:underline"
            >
              choose a file
            </button>
          </p>
          <input
            ref={input}
            id={id}
            type="file"
            accept=".csv,text/csv"
            aria-label="Choose the supplier's .csv file"
            tabIndex={-1}
            className="sr-only"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (chosen) onFile(chosen);
            }}
          />
        </div>
      )}
      <p className="text-13 text-ink-muted">
        The daily stock file of the supplier (namaste_stock_….csv) with the
        column <code>sku</code>.
      </p>
      {problem ? (
        <Alert tone="danger" title="This file cannot be used">
          {problem}
        </Alert>
      ) : null}
      {checking ? (
        <p role="status" className="text-13 text-ink-muted">
          Checking the file. A large file can take up to two minutes; nothing is
          written.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!file}
          loading={checking}
          onClick={onCheck}
        >
          Check file
        </Button>
      </div>
    </div>
  );
}

// --- Step 3: the stock of the pack sizes the file lacks --------------------------------

const PAGE_SIZE = 50;

type Fill = "current" | "zero";

type MissingRow = SupplyReportRow & { itemId: Id };

/**
 * What the fields of the table read and write. The columns are the same on
 * every render, so a field is never rebuilt under the typing.
 */
const StockFields = createContext<{
  entries: Entries;
  marked: ReadonlySet<Id>;
  busy: boolean;
  onEntry: (itemId: Id, text: string) => void;
}>({ entries: {}, marked: new Set(), busy: false, onEntry: () => undefined });

/** The required number field of one missing pack size: empty until the admin types. */
function StockField({ row }: { row: MissingRow }) {
  const { entries, marked, busy, onEntry } = useContext(StockFields);
  const text = entries[row.itemId] ?? "";
  const invalid = !isEmpty(text) && stockOf(text) === null;
  const unanswered = isEmpty(text) && marked.has(row.itemId);
  return (
    <span className="flex flex-col items-end gap-1">
      <Input
        inputMode="numeric"
        required
        value={text}
        aria-label={`New stock of ${row.name}`}
        aria-invalid={invalid || unanswered || undefined}
        disabled={busy}
        className="w-28 text-right tabular"
        onChange={(event) => onEntry(row.itemId, event.target.value)}
      />
      {invalid ? (
        <span className="text-13 text-danger-fg">
          A whole number from 0 to 1,000,000
        </span>
      ) : unanswered ? (
        <span className="text-13 text-danger-fg">No stock entered</span>
      ) : null}
    </span>
  );
}

const missingColumns: Column<MissingRow>[] = [
  {
    id: "product",
    header: "Product Name",
    cell: ({ row }) => (
      <span className="flex max-w-80 min-w-44 flex-col whitespace-normal">
        <span className="text-ink">{row.original.name}</span>
        {row.original.productId && row.original.sku ? (
          <Link
            href={routes.product(row.original.productId)}
            target="_blank"
            className="self-start text-13 font-medium text-link tabular hover:underline"
          >
            {row.original.sku}
          </Link>
        ) : row.original.sku ? (
          <span className="text-13 text-ink-subtle tabular">
            {row.original.sku}
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "supplierSku",
    header: "Supplier SKU",
    cell: ({ row }) => <SupplierSkuCell row={row.original} />,
  },
  {
    // What the last file that had the product stated, as the number it is.
    id: "previousStock",
    header: "Previous supplier stock",
    cell: ({ row }) => (
      <span className="tabular">
        {formatQuantity(row.original.previousSupplierStock)}
      </span>
    ),
    meta: { align: "right" },
  },
  {
    id: "currentStock",
    header: "Current Radhe Foods stock",
    cell: ({ row }) => (
      <span className="tabular">{row.original.currentStock ?? "–"}</span>
    ),
    meta: { align: "right" },
  },
  {
    id: "newStock",
    header: "New stock",
    cell: ({ row }) => <StockField row={row.original} />,
    meta: { align: "right" },
  },
];

function MissingStep({
  rows,
  entries,
  marked,
  problem,
  busy,
  onEntry,
  onFill,
  onBack,
  onContinue,
}: {
  rows: MissingRow[];
  entries: Entries;
  /** The fields the API named as not answered. */
  marked: ReadonlySet<Id>;
  problem: ReactNode;
  busy: boolean;
  onEntry: (itemId: Id, text: string) => void;
  onFill: (changes: Entries) => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  // The rows that were empty when the filter was switched on: a row stays
  // where it is while its number is typed.
  const [onlyEmpty, setOnlyEmpty] = useState<ReadonlySet<Id> | null>(null);
  const [filling, setFilling] = useState<Fill | null>(null);
  const searchId = useId();
  const filterId = useId();

  const empty = rows.filter((row) => isEmpty(entries[row.itemId]));
  const entered = rows.filter((row) => stockOf(entries[row.itemId]) !== null);
  const complete = entered.length === rows.length;
  const found = rows.filter(
    (row) =>
      matchesRow(row, search) && (!onlyEmpty || onlyEmpty.has(row.itemId)),
  );
  const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const shown = found.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const emptyIds = () => new Set(empty.map((row) => row.itemId));

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-lg text-ink">
        Missing Products – Action Required
      </h2>
      <p className="max-w-3xl text-13 text-ink-muted">
        These products of the shop are not in the uploaded file. Enter the stock
        each of them should have from now on. Nothing is set to zero and nothing
        is kept without your entry. The products are not deleted, and their
        prices, pictures and other data do not change.
      </p>
      <p className="max-w-3xl text-13 text-ink-muted">
        These products are not deleted, unpublished or set to zero. They get the
        stock you enter.
      </p>
      {problem}
      <FilterBar>
        <div className="w-full sm:w-72">
          <label htmlFor={searchId} className="sr-only">
            Search the missing products
          </label>
          <Input
            id={searchId}
            type="search"
            value={search}
            placeholder="Supplier SKU or name"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <span className="flex items-center gap-2 text-13 text-ink">
          <Checkbox
            id={filterId}
            checked={onlyEmpty !== null}
            onCheckedChange={(next) => {
              setOnlyEmpty(next === true ? emptyIds() : null);
              setPage(1);
            }}
          />
          <label htmlFor={filterId}>Only without an entry</label>
        </span>
        <p role="status" className="ml-auto text-13 font-semibold text-ink">
          {count(entered.length)} of {count(rows.length)} entered
        </p>
      </FilterBar>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || empty.length === 0}
          onClick={() => setFilling("current")}
        >
          Fill empty fields with the current stock
        </Button>
        <Button
          size="sm"
          disabled={busy || empty.length === 0}
          onClick={() => setFilling("zero")}
        >
          Fill empty fields with 0
        </Button>
      </div>
      <StockFields.Provider value={{ entries, marked, busy, onEntry }}>
        <DataTable
          caption="Products of the shop that are not in the uploaded file"
          columns={missingColumns}
          data={shown}
          getRowId={(row) => row.itemId}
          empty={
            <EmptyState
              title={
                onlyEmpty
                  ? "Every product shown has an entry"
                  : "No row matches"
              }
            >
              Change the search or the filter.
            </EmptyState>
          }
          footer={
            <Pagination
              page={current}
              limit={PAGE_SIZE}
              total={found.length}
              totalPages={totalPages}
              onPage={setPage}
              noun="product"
            />
          }
        />
      </StockFields.Provider>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy} onClick={onBack}>
          Back to the preview
        </Button>
        <Button
          variant="primary"
          disabled={!complete}
          loading={busy}
          onClick={onContinue}
        >
          Continue
        </Button>
        {!complete ? (
          <span className="text-13 text-ink-muted">
            {plural(rows.length - entered.length, "product")} still{" "}
            {rows.length - entered.length === 1 ? "needs" : "need"} a number.
          </span>
        ) : null}
      </div>

      <ConfirmDialog
        open={filling !== null}
        onOpenChange={(next) => {
          if (!next) setFilling(null);
        }}
        title={
          filling === "zero"
            ? `Fill ${plural(empty.length, "empty field")} with 0?`
            : `Fill ${plural(empty.length, "empty field")} with the current stock?`
        }
        description={
          filling === "zero"
            ? "Each of these products will have a stock of 0 after the import and cannot be ordered. Fields that hold a number stay as they are."
            : "Each of these products keeps the stock it has now. Fields that hold a number stay as they are."
        }
        confirmLabel={`Fill ${plural(empty.length, "field")}`}
        onConfirm={async () => {
          const changes: Entries = {};
          for (const row of empty) {
            changes[row.itemId] =
              filling === "zero" ? "0" : String(row.currentStock ?? 0);
          }
          onFill(changes);
          if (onlyEmpty) setOnlyEmpty(new Set());
          setFilling(null);
        }}
      />
    </div>
  );
}

// --- Step 4: what will be written ------------------------------------------------------

function ConfirmStep({
  report,
  problem,
  running,
  onBack,
  onImport,
}: {
  report: SupplyReport;
  problem: ReactNode;
  running: boolean;
  onBack: () => void;
  onImport: () => void;
}) {
  const [reviewed, setReviewed] = useState(false);
  const id = useId();
  const { summary } = report;
  const missing = missingRows(report);
  const stockChanges = missing.filter((row) => row.changes.stock).length;
  const written: string[] = [
    `${plural(summary.create, "new pack size")} in ${plural(summary.newProducts, "new product")}, created as drafts.`,
    `${plural(summary.update, "pack size")} updated: ${plural(summary.stockChanges - stockChanges, "stock change")}, ${plural(summary.costChanges, "buying price change")}, ${plural(summary.barcodeChanges, "barcode change")}.`,
  ];
  if (summary.missing > 0) {
    written.push(
      `${plural(summary.missing, "missing pack size")}: the stock of ${count(stockChanges)} changes to the number you entered, ${count(summary.missing - stockChanges)} keep their stock.`,
    );
  }
  if (summary.sizeChanges > 0) {
    written.push(
      `${plural(summary.sizeChanges, "pack size")} ${summary.sizeChanges === 1 ? "takes" : "take"} the supplier's new size. Their selling prices stay as they are.`,
    );
  }
  written.push(
    `${plural(summary.supplierPriceChanges, "supplier price change")} will be listed as Pending.`,
    "No selling price, sale price or discount is changed.",
  );
  // The lists the upload keeps, as the API counts them.
  const lists: [string, string][] = [
    ["New products", count(summary.newArticles)],
    ["Back in stock", count(summary.backInStock)],
    ["Missing products", count(summary.missing)],
    [
      `Missing buying prices (${count(summary.missingCost - summary.missingCostUnanswered)} entered)`,
      count(summary.missingCost),
    ],
  ];
  const left: string[] = [];
  if (summary.review > 0) {
    left.push(`${plural(summary.review, "row")} that wait in the review list`);
  }
  if (summary.skipped > 0) {
    left.push(
      `${plural(summary.skipped, "row")} of ${plural(summary.duplicateSkus, "SKU")} that ${summary.duplicateSkus === 1 ? "is" : "are"} in the file more than once`,
    );
  }
  if (summary.error > 0) {
    left.push(`${plural(summary.error, "row")} with an error`);
  }
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-lg text-ink">Confirm the import</h2>
      <section
        aria-label="What will be written"
        className="glass-card flex flex-col gap-2 rounded-xl px-4 py-3.5"
      >
        <h3 className="text-13 font-semibold text-ink">What will be written</h3>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
          {written.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      <section
        aria-label="What will not be imported"
        className="glass-card flex flex-col gap-2 rounded-xl px-4 py-3.5"
      >
        <h3 className="text-13 font-semibold text-ink">
          What will not be imported
        </h3>
        {left.length > 0 ? (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
            {left.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">
            Every row of the file is imported.
          </p>
        )}
      </section>
      <section
        aria-label="The lists of this import"
        className="glass-card flex flex-col gap-2 rounded-xl px-4 py-3.5"
      >
        <h3 className="text-13 font-semibold text-ink">
          The lists of this import
        </h3>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {lists.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs font-medium text-ink-subtle">{label}</dt>
              <dd className="font-display text-lg leading-none text-ink tabular">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-13 text-ink-muted">
          After the import these lists are saved with status Pending, so you can
          work through them and mark each product as completed.
        </p>
      </section>
      {problem}
      <span className="flex items-center gap-2 text-sm text-ink">
        <Checkbox
          id={id}
          checked={reviewed}
          disabled={running}
          onCheckedChange={(next) => setReviewed(next === true)}
        />
        <label htmlFor={id}>I have reviewed the changes</label>
      </span>
      <div className="flex flex-wrap gap-2">
        <Button disabled={running} onClick={onBack}>
          Back
        </Button>
        <Button
          variant="primary"
          disabled={!reviewed}
          loading={running}
          onClick={onImport}
        >
          Import now
        </Button>
      </div>
      {running ? (
        <p role="status" className="text-13 text-ink-muted">
          Importing. Keep this page open; a large file can take up to two
          minutes.
        </p>
      ) : null}
    </div>
  );
}

// --- The steps together ----------------------------------------------------------------

/**
 * The import as a stepper. What is typed for a missing pack size is kept
 * by the id of its line, and a buying price by its Supplier SKU, for as
 * long as the page is open, also when another file is chosen; only what
 * the admin typed is ever sent.
 */
export function ImportWizard({ onReviewList }: { onReviewList: () => void }) {
  const [step, setStep] = useState<Step>("file");
  const [file, setFile] = useState<SupplierFile | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [report, setReport] = useState<SupplyReport | null>(null);
  const [result, setResult] = useState<SupplyReport | null>(null);
  const [entries, setEntries] = useState<Entries>({});
  // The buying prices typed, in euros as typed, by Supplier SKU; and the
  // ones the preview in view was asked with.
  const [prices, setPrices] = useState<PriceEntries>({});
  const [previewed, setPreviewed] = useState("[]");
  const [marked, setMarked] = useState<ReadonlySet<Id>>(new Set());
  const [problem, setProblem] = useState<unknown>(null);
  const preview = usePreviewImport();
  const run = useRunImport();
  // One click, one request: a second click finds the first still on its way.
  const sending = useRef(false);
  const reading = useRef(0);

  const missing = useMemo(() => missingRows(report), [report]);
  const busy = preview.isPending || run.isPending;
  const typedPrices = useMemo(() => buyingPricesOf(prices), [prices]);
  const pricesKey = priceKey(typedPrices);
  /** A price was typed, changed or emptied since the preview in view. */
  const pricesPending = pricesKey !== previewed;
  // A field of this file that holds something that is not a price.
  const wrongPrices = useMemo(() => {
    const invalid = new Set(invalidPrices(prices));
    return (report?.rows ?? []).filter(
      (row) =>
        row.missingCost &&
        row.supplierSku !== null &&
        invalid.has(row.supplierSku),
    ).length;
  }, [prices, report]);

  // The typed stock and the typed buying prices go with every call; a call
  // without any of them carries neither field.
  const inputOf = (chosen: SupplierFile, stock: SupplyMissingStock[]) => {
    const input: SupplyImportInput = {
      rows: chosen.rows,
      fileName: chosen.name,
    };
    if (stock.length > 0) input.missingStock = stock;
    if (typedPrices.length > 0) input.buyingPrices = typedPrices;
    return input;
  };

  /** The preview in view is the one of these prices; empty fields show the API's again. */
  const shown = (answer: SupplyReport) => {
    setReport(answer);
    setPreviewed(pricesKey);
    setPrices((before) =>
      Object.fromEntries(
        Object.entries(before).filter(([, text]) => text.trim() !== ""),
      ),
    );
  };

  /** A file the API does not take leads back to the first step. */
  const toFileStep = (error: unknown) => {
    setFileProblem(errorMessage(error));
    setReport(null);
    setStep("file");
  };

  async function chooseFile(chosen: File) {
    const turn = ++reading.current;
    setFileProblem(null);
    setFile(null);
    const read = await readSupplierFile(chosen);
    if (turn !== reading.current) return;
    if (read.ok) setFile(read.file);
    else setFileProblem(read.reason);
  }

  async function check() {
    if (!file || sending.current) return;
    sending.current = true;
    setFileProblem(null);
    setProblem(null);
    try {
      // The first look at a file: no stock is sent with it.
      const answer = await preview.mutateAsync(inputOf(file, []));
      shown(answer);
      setMarked(new Set());
      setStep("preview");
    } catch (error) {
      setFileProblem(errorMessage(error));
    } finally {
      sending.current = false;
    }
  }

  /**
   * The preview again with the buying prices typed, so that a row shows
   * what it does with its price. The step stays, or moves on with `then`.
   */
  async function previewWithPrices(then?: Step) {
    if (!file || sending.current) return;
    sending.current = true;
    setProblem(null);
    try {
      shown(
        await preview.mutateAsync(
          inputOf(file, missingStockOf(report, entries)),
        ),
      );
      if (then) setStep(then);
    } catch (error) {
      if (hasErrorCode(error, "SUPPLY_FILE_FORMAT")) toFileStep(error);
      else setProblem(error);
    } finally {
      sending.current = false;
    }
  }

  /** The preview again, with the stock of every missing pack size. */
  async function previewWithStock() {
    if (!file || sending.current) return;
    sending.current = true;
    setProblem(null);
    try {
      const answer = await preview.mutateAsync(
        inputOf(file, missingStockOf(report, entries)),
      );
      shown(answer);
      if (answer.summary.missingUnanswered > 0) {
        // The shop has a pack size more than the preview before knew.
        setMarked(
          new Set(
            missingRows(answer)
              .filter((row) => row.enteredStock === null)
              .map((row) => row.itemId),
          ),
        );
        setStep("missing");
      } else {
        setMarked(new Set());
        setStep("confirm");
      }
    } catch (error) {
      if (hasErrorCode(error, "SUPPLY_FILE_FORMAT")) toFileStep(error);
      else setProblem(error);
    } finally {
      sending.current = false;
    }
  }

  async function importNow() {
    if (!file || !report || sending.current) return;
    sending.current = true;
    setProblem(null);
    const input = inputOf(file, missingStockOf(report, entries));
    try {
      const answer = await run.mutateAsync(input);
      setResult(answer);
      setStep("done");
    } catch (error) {
      if (hasErrorCode(error, "SUPPLY_MISSING_STOCK_REQUIRED")) {
        const ids = error.details?.itemIds;
        // What the shop has changed since the preview: look again, then ask.
        try {
          shown(await preview.mutateAsync(input));
        } catch {
          // The rows of the preview before stay; the fields are marked.
        }
        setMarked(new Set(Array.isArray(ids) ? ids : []));
        setProblem(error);
        setStep("missing");
      } else if (hasErrorCode(error, "SUPPLY_FILE_FORMAT")) {
        toFileStep(error);
      } else {
        setProblem(error);
      }
    } finally {
      sending.current = false;
    }
  }

  function startOver(keepEntries: boolean) {
    reading.current += 1;
    setStep("file");
    setFile(null);
    setFileProblem(null);
    setReport(null);
    setResult(null);
    setProblem(null);
    setMarked(new Set());
    setPreviewed("[]");
    if (!keepEntries) {
      setEntries({});
      setPrices({});
    }
  }

  const problemNotice = problem ? (
    <Alert
      tone="danger"
      title={
        hasErrorCode(problem, "SUPPLY_MISSING_STOCK_REQUIRED")
          ? "Nothing was imported"
          : "That did not work"
      }
    >
      {errorMessage(problem)}
    </Alert>
  ) : null;

  return (
    <section
      aria-label="Import the supplier's file"
      className="glass-card flex flex-col gap-4 rounded-xl px-4 py-4 sm:px-5"
    >
      <Steps
        step={step}
        withMissing={((report ?? result)?.summary.missing ?? 0) > 0}
      />

      {step === "file" ? (
        <FileStep
          file={file}
          problem={fileProblem}
          checking={preview.isPending}
          onFile={(chosen) => void chooseFile(chosen)}
          onRemove={() => {
            setFile(null);
            setFileProblem(null);
          }}
          onCheck={() => void check()}
        />
      ) : null}

      {step === "preview" && report ? (
        <div className="flex flex-col gap-3">
          {report.summary.manyMissing ? (
            <Alert tone="warning" title="Is this the complete file?">
              More than half of the shop&apos;s supplier products are not in
              this file. Please check that it is the complete file.
            </Alert>
          ) : null}
          <SummaryTiles summary={report.summary} />
          <p className="text-13 text-ink-muted">{SELLING_PRICES_NOTE}</p>
          <ReportTabs
            report={report}
            onEnterStock={() => {
              setProblem(null);
              setStep("missing");
            }}
            prices={{
              entries: prices,
              busy,
              onEntry: (supplierSku, text) =>
                setPrices((before) => ({ ...before, [supplierSku]: text })),
              pending: pricesPending && wrongPrices === 0,
              onRefresh: () => void previewWithPrices(),
            }}
          />
          {problemNotice}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={busy} onClick={() => startOver(true)}>
              Choose another file
            </Button>
            <Button
              variant="primary"
              disabled={wrongPrices > 0}
              loading={busy}
              onClick={() => {
                setProblem(null);
                const next = missing.length > 0 ? "missing" : "confirm";
                // The step that follows counts what the typed prices do.
                if (pricesPending) void previewWithPrices(next);
                else setStep(next);
              }}
            >
              Continue
            </Button>
            {wrongPrices > 0 ? (
              <span className="text-13 text-danger-fg">
                {plural(wrongPrices, "buying price")} under Missing Buying Price{" "}
                {wrongPrices === 1 ? "is" : "are"} not a price above 0. Correct
                or empty {wrongPrices === 1 ? "it" : "them"}.
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {step === "missing" && report ? (
        <MissingStep
          rows={missing}
          entries={entries}
          marked={marked}
          problem={problemNotice}
          busy={busy}
          onEntry={(itemId, text) =>
            setEntries((before) => ({ ...before, [itemId]: text }))
          }
          onFill={(changes) =>
            setEntries((before) => ({ ...before, ...changes }))
          }
          onBack={() => {
            setProblem(null);
            setStep("preview");
          }}
          onContinue={() => void previewWithStock()}
        />
      ) : null}

      {step === "confirm" && report ? (
        <ConfirmStep
          report={report}
          problem={problemNotice}
          running={busy}
          onBack={() => {
            setProblem(null);
            setStep(missing.length > 0 ? "missing" : "preview");
          }}
          onImport={() => void importNow()}
        />
      ) : null}

      {step === "done" && result ? (
        <div className="flex flex-col gap-3">
          <Alert tone="success" title="Import finished">
            {file?.name ?? "The file"} was imported. No selling price, sale
            price or discount was changed.
          </Alert>
          <SummaryTiles summary={result.summary} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <Link
              href={routes.supplierPriceChanges}
              className="font-semibold text-link hover:underline"
            >
              Supplier Price Changes (
              {count(result.summary.supplierPriceChanges)})
            </Link>
            <button
              type="button"
              onClick={onReviewList}
              className="rounded-xs font-semibold text-link hover:underline"
            >
              Review list
            </button>
            <Button onClick={() => startOver(false)}>
              Import another file
            </Button>
          </div>
          {result.importId ? (
            <section
              aria-label="The lists of this import"
              className="flex flex-col gap-2"
            >
              <h2 className="font-display text-lg text-ink">
                The lists of this import
              </h2>
              <p className="text-13 text-ink-muted">
                Work through them and mark each product as completed. Marking
                changes the status only.
              </p>
              <UploadLists importId={result.importId} />
            </section>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
