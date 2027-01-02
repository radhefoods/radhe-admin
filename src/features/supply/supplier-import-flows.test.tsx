// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { SUPPLIER_ITEM_PROBLEMS, SUPPLY_ROW_NOTES } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { packLabel } from "../../../mocks/domain.ts";
import type { SupplierItemRecord } from "../../../mocks/modules/supply-import.ts";
import { formatCost, noteLabel, problemLabel } from "./import-labels";
import { SupplierImportView } from "./supplier-import-view";

// Catalogue → Supplier CSV Import (51, 52), against the mock API: the
// checks of the browser, the preview with the rows the API marks (new,
// back in stock, missing, no buying price), the stock of the products the
// file lacks, a buying price typed by hand, the one request of the import,
// the history with the lists of an upload and "Take back", and what a role
// without `catalog.manage` sees.

const PAGE = "/catalogue/supplier-import";
const PREVIEW = "/v1/admin/supply/import/preview";
const IMPORT = "/v1/admin/supply/import";
// A name no upload of the demo data has, whatever the day is.
const FILE_NAME = "namaste_stock_of_the_test.csv";
const HISTORY = "Uploads of the supplier's file, newest first";
const COLUMNS = [
  "sku",
  "product",
  "category",
  "on_hand",
  "unit",
  "cost_eur",
  "vat_rate_pct",
  "barcode",
];

let api: TestApi;
const db = () => api.mock.db();
const posts = (path: string) =>
  api.calls.filter((call) => call.method === "POST" && call.path === path);
/** Everything that writes: the preview is the only other call that is not a GET. */
const writes = () =>
  api.calls.filter((call) => call.method !== "GET" && call.path !== PREVIEW);

type Cells = Record<string, string>;
interface Body {
  rows: Cells[];
  fileName?: string;
  missingStock?: { itemId: string; quantity: number }[];
  buyingPrices?: { supplierSku: string; cost: number }[];
  includeOutOfStock?: boolean;
}
const bodyOf = (call: { body: unknown } | undefined) => call?.body as Body;

const linked = () =>
  db().supplierItems.filter((item) => item.state === "linked");

function packOf(item: { variantId: string | null }) {
  for (const product of db().products) {
    const variant = product.variants.find(
      (entry) => entry.id === item.variantId,
    );
    if (variant) return { product, variant };
  }
  throw new Error("The demo data has no such pack size");
}

/** The row the supplier would write for a line: nothing about it changes. */
function rowOf(item: SupplierItemRecord, changes: Cells = {}): Cells {
  return {
    sku: item.supplierSku ?? "",
    product: `[${item.supplierSku}] ${item.name}`,
    category: "Food / Staples",
    on_hand: `${item.quantity}.0`,
    unit: "Units",
    cost_eur: String((packOf(item).variant.cost ?? 0) / 100),
    ...changes,
  };
}

const cell = (text: string) =>
  /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

function fileOf(rows: Cells[], name = FILE_NAME, columns = COLUMNS): File {
  const lines = [
    columns.join(","),
    ...rows.map((row) => columns.map((key) => cell(row[key] ?? "")).join(",")),
  ];
  return new File([lines.join("\n")], name, { type: "text/csv" });
}

/**
 * A file of 20 rows: one pack size with another stock and another price,
 * fourteen that stay, a new pack size, a name with two sizes, a SKU twice,
 * a row without a SKU. Two pack sizes of the shop are not in it.
 */
function scenario() {
  const lines = linked();
  const kept = lines.slice(0, -2);
  const gone = lines.slice(-2);
  const first = kept[0]!;
  const rows: Cells[] = [
    rowOf(first, { on_hand: "13.0", cost_eur: "2.80" }),
    ...kept.slice(1).map((item) => rowOf(item)),
    {
      sku: "ID9001",
      product: "[ID9001] TRS: 500g Moong Dal Test",
      category: "Food / Pulses",
      on_hand: "20.0",
      unit: "Units",
      cost_eur: "1.10",
      vat_rate_pct: "7.0",
      barcode: "036000291452",
    },
    {
      sku: "ID9002",
      product: "Prestige: Idli Stand Test For 3 ltr Cooker (12 piece)",
      on_hand: "3.0",
      cost_eur: "0.50",
      vat_rate_pct: "19.0",
    },
    {
      sku: "ID9003",
      product: "Heera: 1kg Twice",
      on_hand: "1.0",
      cost_eur: "1.00",
      vat_rate_pct: "7.0",
    },
    {
      sku: "ID9003",
      product: "Heera: 1kg Twice Again",
      on_hand: "2.0",
      cost_eur: "1.00",
      vat_rate_pct: "7.0",
    },
    { sku: "", product: "A row without a SKU", on_hand: "4.0" },
  ];
  return { rows, kept, gone, first };
}

const wizard = () =>
  within(screen.getByRole("region", { name: "Import the supplier's file" }));

async function choose(user: UserEvent, file: File) {
  const input = await screen.findByLabelText("Choose the supplier's .csv file");
  await user.upload(input, file);
}

/** Chooses the file and looks at it: the preview is on the screen. */
async function check(user: UserEvent, file: File) {
  await choose(user, file);
  await user.click(await screen.findByRole("button", { name: "Check file" }));
  await screen.findByText("Rows in the file");
}

const stockField = (item: SupplierItemRecord) =>
  screen.getByLabelText(`New stock of ${item.name}`) as HTMLInputElement;

const MISSING_STEP = "Missing Products – Action Required";

/** From the preview to the step that asks for the stock of the missing pack sizes. */
async function toMissingStep(user: UserEvent) {
  await user.click(wizard().getByRole("button", { name: "Continue" }));
  await screen.findByRole("heading", { name: MISSING_STEP });
}

const priceField = (name: string) =>
  screen.getByLabelText(`Buying price of ${name} in euros`) as HTMLInputElement;

/** The texts of the cells of the row that holds `text`, in a table of the preview. */
function cellsOf(table: HTMLElement, text: string): (string | null)[] {
  const row = within(table).getByText(text).closest("tr")!;
  return within(row)
    .getAllByRole("cell")
    .map((entry) => entry.textContent);
}

const headersOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole("columnheader")
    .map((header) => header.textContent);

/** The rows of a table without its header row. */
const bodyRows = (table: HTMLElement) =>
  within(table).getAllByRole("row").slice(1);

const tile = (label: string) =>
  wizard().getByText(label, { selector: "p" }).parentElement!;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("step 1: the file", () => {
  it("refuses the file of before in the browser, names the columns and calls nothing", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await choose(
      user,
      fileOf(
        [{ product: "AB: 100g Pepper", quantity: "3", cost_eur: "1.29" }],
        "namaste_stock_old.csv",
        ["product", "category", "quantity", "cost_eur"],
      ),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This is not the supplier file in the new format. Missing columns: sku, on_hand. Only the file with the sku column is accepted.",
    );
    expect(screen.getByRole("button", { name: "Check file" })).toBeDisabled();
    expect(api.calls.filter((call) => call.method !== "GET")).toEqual([]);
  });

  it("says why an empty file and a file that is not a CSV cannot be used", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await choose(user, new File([""], FILE_NAME, { type: "text/csv" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file is empty.",
    );
    // A file dropped on the field is checked like one that was chosen.
    fireEvent.drop(screen.getByText(/Drop the file here/), {
      dataTransfer: { files: [new File(["x"], "stock.xlsx")] },
    });
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Only a .csv file is accepted",
      ),
    );
    expect(api.calls.filter((call) => call.method !== "GET")).toEqual([]);
  });

  it("shows the file, its rows and its columns before anything is sent", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await choose(user, fileOf(scenario().rows));
    expect(await screen.findByText(FILE_NAME)).toBeInTheDocument();
    expect(screen.getByText("20 rows, 8 columns")).toBeInTheDocument();
    expect(
      screen.getByText(`Columns found: ${COLUMNS.join(", ")}`),
    ).toBeInTheDocument();
    expect(posts(PREVIEW)).toEqual([]);
  });

  it("sends every row as the text of the file, unchanged and in order", async () => {
    const { rows } = scenario();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    expect(posts(PREVIEW)).toHaveLength(1);
    const body = bodyOf(posts(PREVIEW)[0]);
    expect(Object.keys(body).sort()).toEqual(["fileName", "rows"]);
    expect(body.fileName).toBe(FILE_NAME);
    // Every column of the file, every cell as text: `13.0` is not 13, and
    // the barcode keeps its leading zero.
    expect(body.rows).toEqual(
      rows.map((row) =>
        Object.fromEntries(COLUMNS.map((key) => [key, row[key] ?? ""])),
      ),
    );
    expect(body.rows[0]?.on_hand).toBe("13.0");
    expect(body.rows[15]?.barcode).toBe("036000291452");
    // The preview wrote nothing.
    expect(writes()).toEqual([]);
  });

  it("shows the API's message and stays on the first step when the API refuses the format", async () => {
    // The browser sees the column; the API finds no SKU in any row.
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await choose(
      user,
      fileOf([{ product: "A row without a SKU", on_hand: "1.0" }]),
    );
    await user.click(await screen.findByRole("button", { name: "Check file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This is not the supplier file in the new format. Missing column: sku. Only the file with the sku column is accepted.",
    );
    expect(posts(PREVIEW)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Check file" })).toBeEnabled();
    expect(screen.queryByText("Rows in the file")).not.toBeInTheDocument();
  });
});

describe("step 2: the preview", () => {
  it("shows the tiles of the summary and the note that selling prices stay", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(scenario().rows));

    expect(tile("Rows in the file")).toHaveTextContent("20");
    // The rows that are read and have a quantity above zero.
    expect(tile("In stock at supplier")).toHaveTextContent("17");
    expect(tile("New products")).toHaveTextContent("2");
    expect(tile("Back in stock")).toHaveTextContent("0");
    expect(tile("Missing buying price")).toHaveTextContent("0");
    expect(tile("New pack sizes")).toHaveTextContent("1");
    expect(tile("New pack sizes")).toHaveTextContent("in 1 new product");
    expect(tile("Updated")).toHaveTextContent("1");
    expect(tile("Unchanged")).toHaveTextContent("14");
    expect(tile("Waiting for review")).toHaveTextContent("1");
    expect(tile("Missing")).toHaveTextContent("2");
    expect(tile("Skipped duplicates")).toHaveTextContent("2");
    expect(tile("Skipped duplicates")).toHaveTextContent("1 SKU");
    expect(tile("Errors")).toHaveTextContent("1");
    const small = within(screen.getByLabelText("What changes"));
    for (const [label, value] of [
      ["Stock changes", "1"],
      ["Buying price changes", "1"],
      ["Barcode changes", "0"],
      ["Supplier price changes", "1"],
      ["Pack size changes", "0"],
    ] as const) {
      expect(small.getByText(label).parentElement).toHaveTextContent(value);
    }
    // No line of before took its SKU by name: the figure is not shown.
    expect(small.queryByText("Matched by name")).not.toBeInTheDocument();
    expect(
      wizard().getByText(
        "Selling prices, sale prices and discounts are not changed by this import. Products whose supplier price changed will be listed under Supplier Price Changes as Pending.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/More than half/)).not.toBeInTheDocument();
  });

  it("lists an update with its line in the file and no selling price", async () => {
    const { rows, first } = scenario();
    const { variant } = packOf(first);
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    const table = screen.getByRole("table", { name: "Updates" });
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).toEqual([
      "Line in file",
      "Supplier SKU",
      "Name",
      "Article number",
      "Stock",
      "Buying price",
      "Supplier price",
      "Barcode",
      "Pack size",
      "Notes",
    ]);
    const row = within(table).getByText(first.supplierSku!).closest("tr")!;
    const cells = within(row)
      .getAllByRole("cell")
      .map((entry) => entry.textContent);
    // The first data row of the file is line 2: the header row is line 1.
    expect(cells[0]).toBe("2");
    expect(cells[3]).toBe(variant.sku);
    expect(cells[4]).toBe(`${variant.stock.quantity}8`);
    // Hundredths of a cent are the finest a buying price is shown in.
    expect(cells[5]).toBe("€2.6442€2.80");
    expect(cells[6]).toBe("€2.64€2.80");
    // The selling price of the pack size is nowhere in the preview.
    expect(variant.regularPrice).toBe(499);
    expect(wizard().queryByText(/€4\.99/)).not.toBeInTheDocument();
    // The supplier's category is sent and never shown.
    expect(screen.queryByText(/Food \/ Staples/)).not.toBeInTheDocument();

    // The filter leaves the rows whose supplier price changed.
    await user.click(
      screen.getByRole("checkbox", { name: "Supplier price changed (1)" }),
    );
    expect(within(table).getAllByRole("row")).toHaveLength(2);
  });

  it("shows every other kind of row on its tab", async () => {
    const { rows, gone } = scenario();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    for (const [name, total] of [
      ["Updates", 1],
      ["New", 1],
      ["Review", 1],
      ["Notes", 0],
      ["Skipped duplicates", 2],
      ["Errors", 1],
      ["New Products", 2],
      ["Back in Stock", 0],
      ["Missing Products", 2],
      ["Missing Buying Price", "0 of 0"],
    ] as const) {
      expect(
        screen.getByRole("tab", {
          name: new RegExp(`^${name}\\s*${total}$`),
        }),
      ).toBeInTheDocument();
    }
    // The tab of before is called "Missing Products" now.
    expect(
      screen.queryByRole("tab", { name: /^Missing\s*\d+$/ }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /^New\s*1$/ }));
    expect(
      screen.getByText(
        "New products are created as drafts in the category Unsorted. Nothing is published.",
      ),
    ).toBeInTheDocument();
    const created = within(
      screen.getByRole("table", { name: "New pack sizes" }),
    )
      .getByText("ID9001")
      .closest("tr")!;
    expect(created).toHaveTextContent("TRS: 500g Moong Dal Test");
    expect(within(created).getAllByRole("cell")[0]).toHaveTextContent("17");
    // 20 at the supplier less the safety buffer of 5; the barcode as written.
    expect(within(created).getAllByRole("cell")[3]).toHaveTextContent("15");
    expect(created).toHaveTextContent("036000291452");

    await user.click(screen.getByRole("tab", { name: /^Review\s*1$/ }));
    expect(
      screen.getByText(
        "These rows are not imported. They wait in the review list.",
      ),
    ).toBeInTheDocument();
    const waiting = within(
      screen.getByRole("table", { name: "Rows for the review list" }),
    )
      .getByText("ID9002")
      .closest("tr")!;
    expect(waiting).toHaveTextContent("Several pack sizes in the name");
    expect(within(waiting).getAllByRole("cell")[0]).toHaveTextContent("18");

    await user.click(screen.getByRole("tab", { name: /^Skipped duplicates/ }));
    expect(
      screen.getByText(
        /This SKU is in the file more than once\. None of these rows is imported, and the product keeps its current stock\. Correct the file and upload it again; the other rows can be imported now\./,
      ),
    ).toBeInTheDocument();
    const group = screen.getByRole("listitem", { name: "SKU ID9003" });
    expect(group).toHaveTextContent("Lines in file: 19, 20");
    expect(group).toHaveTextContent("Line 19: Heera: 1kg Twice");
    expect(group).toHaveTextContent("Line 20: Heera: 1kg Twice Again");
    // Nothing lets the admin pick one of the two.
    expect(within(group).queryByRole("button")).not.toBeInTheDocument();
    expect(within(group).queryByRole("radio")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /^Errors/ }));
    const failed = within(
      screen.getByRole("table", { name: "Rows with an error" }),
    )
      .getByText("A row without a SKU")
      .closest("tr")!;
    expect(failed).toHaveTextContent("sku: is required");
    expect(within(failed).getAllByRole("cell")[0]).toHaveTextContent("21");

    await user.click(screen.getByRole("tab", { name: /^Missing Products/ }));
    expect(
      screen.getByText(
        "These products are not deleted, unpublished or set to zero. They get the stock you enter.",
      ),
    ).toBeInTheDocument();
    const missing = screen.getByRole("table", {
      name: "Products of the shop that are not in the file",
    });
    expect(headersOf(missing)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Previous supplier stock",
      "Current Radhe Foods stock",
      "New stock",
    ]);
    for (const item of gone) {
      // The quantity of the last file that had the line, and the stock of the shop.
      expect(cellsOf(missing, item.name).slice(1)).toEqual([
        item.supplierSku,
        String(item.quantity),
        String(packOf(item).variant.stock.quantity),
        "Not entered yet",
      ]);
    }
    expect(bodyRows(missing)).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Enter the stock" }));
    expect(
      await screen.findByRole("heading", { name: MISSING_STEP }),
    ).toBeInTheDocument();
  });

  it("warns when more than half of the shop's supplier products are not in the file", async () => {
    // Twenty lines and more make the warning possible.
    const taken = new Set(linked().map((item) => item.variantId));
    let number = 0;
    for (const product of db().products) {
      for (const variant of product.variants) {
        if (taken.has(variant.id) || linked().length >= 22) continue;
        number += 1;
        db().supplierItems.push({
          ...linked()[0]!,
          id: `aaaaaaaaaaaaaaaaaaaa${String(1000 + number)}`,
          supplierSku: `ID8${String(number).padStart(3, "0")}`,
          name: `Extra: line ${number}`,
          productId: product.id,
          variantId: variant.id,
        });
      }
    }
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf([rowOf(linked()[0]!)]));
    expect(
      screen.getByText(
        "More than half of the shop's supplier products are not in this file. Please check that it is the complete file.",
      ),
    ).toBeInTheDocument();
  });
});

/**
 * A file for what the API marks. Of the shop's products: two the supplier
 * had none of and has again, one it has none of any more, one whose row
 * states no buying price, one whose pack size it changed; the others stay.
 * And seven articles the shop does not know, one of them without stock.
 */
function marks() {
  const lines = linked();
  const soldOut = lines.find(
    (item) => packOf(item).variant.stock.quantity > 0,
  )!;
  const [back, below, costless, resized, ...rest] = lines.filter(
    (item) => item !== soldOut,
  ) as [
    SupplierItemRecord,
    SupplierItemRecord,
    SupplierItemRecord,
    SupplierItemRecord,
    ...SupplierItemRecord[],
  ];
  // The file before said that the supplier had none of these two.
  back.quantity = 0;
  below.quantity = -3;
  const pack = resized.packSize!;
  const larger = { value: pack.value + 5, unit: pack.unit };
  const article = (sku: string, product: string, changes: Cells = {}) => ({
    sku,
    product,
    on_hand: "6.0",
    unit: "Units",
    cost_eur: "1.10",
    vat_rate_pct: "7.0",
    ...changes,
  });
  const rows: Cells[] = [
    rowOf(back, { on_hand: "12.0" }),
    rowOf(below, { on_hand: "9.0" }),
    rowOf(soldOut, { on_hand: "0.0" }),
    rowOf(costless, { cost_eur: "" }),
    rowOf(resized, {
      product: `[${resized.supplierSku}] ${resized.name.replace(
        `${pack.value}${pack.unit}`,
        `${larger.value}${larger.unit}`,
      )}`,
    }),
    ...rest.map((item) => rowOf(item)),
    article("ID9101", "TRS: 500g Moong Dal Test", { on_hand: "20.0" }),
    article("ID9102", "Prestige: Idli Stand Test For 3 ltr Cooker (12 piece)"),
    // The supplier has none of it: it is imported, and not listed.
    article("ID9103", "TRS: 250g Urad Dal Test", { on_hand: "0.0" }),
    article("ID9104", "Heera: 400g Poha Test", { cost_eur: "" }),
    article("ID9105", "Bakul: Topi Test"),
    article("ID9106", "Dabur: 5x70ml Rose Water Test"),
    article("ID9107", "Deep: 12oz Mango Pulp Test"),
  ];
  return { rows, back, below, soldOut, costless, resized, larger };
}

const NEW_SKUS = ["ID9101", "ID9102", "ID9104", "ID9105", "ID9106", "ID9107"];

/** The Supplier SKUs a table of the preview lists, in its order. */
const skusOf = (table: HTMLElement, column = 1) =>
  bodyRows(table).map(
    (row) => within(row).getAllByRole("cell")[column]?.textContent,
  );

describe("what the API marks", () => {
  it("shows the rows in stock only, with the numbers of the summary for the others", async () => {
    const { rows } = marks();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    // The panel asks for the rows in stock: the other way is never sent.
    const body = bodyOf(posts(PREVIEW)[0]);
    expect(Object.keys(body).sort()).toEqual(["fileName", "rows"]);
    expect(body.includeOutOfStock).toBeUndefined();
    expect(
      wizard().getByText(
        "Only products the supplier has in stock are shown. 2 rows without stock are imported as usual and not listed; 1 of our products goes to stock 0.",
      ),
    ).toBeInTheDocument();
    // Neither the product that is sold out nor the article without stock
    // is on a tab.
    expect(wizard().queryByText(/ID9103/)).not.toBeInTheDocument();
    expect(wizard().queryByText(/Urad Dal Test/)).not.toBeInTheDocument();

    expect(tile("In stock at supplier")).toHaveTextContent("22");
    expect(tile("New products")).toHaveTextContent("6");
    expect(tile("Back in stock")).toHaveTextContent("2");
    expect(tile("Missing buying price")).toHaveTextContent("2");
    expect(tile("Missing buying price")).toHaveTextContent(
      "2 without a price entered",
    );
    expect(
      within(screen.getByLabelText("What changes")).getByText(
        "Pack size changes",
      ).parentElement,
    ).toHaveTextContent("1");
  });

  it("leaves the line about hidden rows out when the file has none", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(scenario().rows));
    expect(
      screen.queryByText(/Only products the supplier has in stock/),
    ).not.toBeInTheDocument();
  });

  it('lists the new articles under "New Products" with what the import does with each', async () => {
    const { rows, back, below } = marks();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    await user.click(screen.getByRole("tab", { name: /^New Products\s*6$/ }));
    const table = screen.getByRole("table", { name: "New products" });
    expect(headersOf(table)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Available stock",
      "Buying price",
    ]);
    expect(skusOf(table).sort()).toEqual(NEW_SKUS);
    // A product that is back in stock is not new.
    expect(skusOf(table)).not.toContain(back.supplierSku);
    expect(skusOf(table)).not.toContain(below.supplierSku);

    expect(cellsOf(table, "ID9101")).toEqual([
      "TRS: 500g Moong Dal TestNew draft",
      "ID9101",
      "20",
      "€1.10",
    ]);
    // Two sizes in the name: a person decides, and the row says so.
    expect(cellsOf(table, "ID9102")).toEqual([
      "Prestige: Idli Stand Test For 3 ltr Cooker (12 piece)Needs review",
      "ID9102",
      "6",
      "€1.10",
    ]);
    // No buying price in the file: a dash, not a price of the panel's.
    expect(cellsOf(table, "ID9104")).toEqual([
      "Heera: 400g Poha TestNeeds review",
      "ID9104",
      "6",
      "–",
    ]);
    // What the name says about its size, in the supplier's own wording.
    expect(cellsOf(table, "ID9105")[0]).toBe(
      "Bakul: Topi TestNew draftNo pack size stated; sold by the piece",
    );
    expect(cellsOf(table, "ID9106")[0]).toBe(
      "Dabur: 5x70ml Rose Water TestNew draftMultipack; pack size is the total content · supplier: 5x70ml",
    );
    expect(cellsOf(table, "ID9107")[0]).toBe(
      "Deep: 12oz Mango Pulp TestNew draftPack size converted from oz / lb / fl oz · supplier: 12oz",
    );
  });

  it('lists the products that are available again under "Back in Stock", with the stock of before as it was', async () => {
    const { rows, back, below } = marks();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    await user.click(screen.getByRole("tab", { name: /^Back in Stock\s*2$/ }));
    expect(
      screen.getByText(
        "These products had no stock in the previous supplier file and are available again.",
      ),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Products back in stock" });
    expect(headersOf(table)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Previous stock",
      "New stock",
      "Buying price",
    ]);
    expect(skusOf(table).sort()).toEqual(
      [back.supplierSku, below.supplierSku].sort(),
    );
    expect(cellsOf(table, back.supplierSku!).slice(1)).toEqual([
      back.supplierSku,
      "0",
      "12",
      formatCost(packOf(back).variant.cost),
    ]);
    // What the supplier writes for less than none is shown as it is.
    expect(cellsOf(table, below.supplierSku!).slice(1)).toEqual([
      below.supplierSku,
      "-3",
      "9",
      formatCost(packOf(below).variant.cost),
    ]);
  });

  it("takes a buying price typed by hand, in cents, with the preview and the import", async () => {
    const { rows, costless } = marks();
    const current = packOf(costless).variant.cost;
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    await user.click(
      screen.getByRole("tab", { name: /^Missing Buying Price\s*2 of 2$/ }),
    );
    const table = screen.getByRole("table", {
      name: "Rows without a buying price",
    });
    expect(headersOf(table)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Available stock",
      "Current buying price",
      "Buying price (€)",
    ]);
    expect(skusOf(table).sort()).toEqual(
      [costless.supplierSku, "ID9104"].sort(),
    );
    expect(cellsOf(table, costless.supplierSku!).slice(1, 4)).toEqual([
      costless.supplierSku,
      String(costless.quantity),
      formatCost(current),
    ]);
    expect(cellsOf(table, "ID9104").slice(1, 4)).toEqual(["ID9104", "6", "–"]);
    // Nothing is filled in: not the price the product has now either.
    expect(priceField(costless.name).value).toBe("");
    expect(priceField("Heera: 400g Poha Test").value).toBe("");
    expect(priceField(costless.name)).not.toBeRequired();
    expect(
      screen.getByText(
        "Rows without a price are imported as before: an existing product keeps its buying price, a new article waits in the review list.",
      ),
    ).toBeInTheDocument();
    const refresh = screen.getByRole("button", { name: "Update the preview" });
    expect(refresh).toBeDisabled();

    // 0 is not a price: the field says so, and the import does not go on.
    await user.type(priceField(costless.name), "0");
    expect(screen.getByText("A price above 0, in euros")).toBeInTheDocument();
    const next = wizard().getByRole("button", { name: "Continue" });
    expect(next).toBeDisabled();
    expect(refresh).toBeDisabled();
    await user.clear(priceField(costless.name));
    expect(next).toBeEnabled();

    await user.type(priceField("Heera: 400g Poha Test"), "1.29");
    // Typing calls nothing.
    expect(posts(PREVIEW)).toHaveLength(1);
    await user.click(refresh);
    await screen.findByRole("tab", {
      name: /^Missing Buying Price\s*1 of 2$/,
    });
    expect(posts(PREVIEW)).toHaveLength(2);
    const again = bodyOf(posts(PREVIEW)[1]);
    expect(Object.keys(again).sort()).toEqual([
      "buyingPrices",
      "fileName",
      "rows",
    ]);
    expect(again.buyingPrices).toEqual([{ supplierSku: "ID9104", cost: 129 }]);
    expect(again.rows).toEqual(bodyOf(posts(PREVIEW)[0]).rows);
    // The row shows what the import does with it now, and why.
    expect(cellsOf(table, "ID9104")[0]).toBe(
      "Heera: 400g Poha TestNew draftBuying price entered by hand",
    );
    expect(priceField("Heera: 400g Poha Test").value).toBe("1.29");
    expect(priceField(costless.name).value).toBe("");

    // The empty field does not stand in the way of the import.
    await user.click(next);
    await screen.findByRole("heading", { name: "Confirm the import" });
    // The preview in view has the price already: it is not asked for again.
    expect(posts(PREVIEW)).toHaveLength(2);
    const lists = within(screen.getByLabelText("The lists of this import"));
    for (const [label, value] of [
      ["New products", "6"],
      ["Back in stock", "2"],
      ["Missing products", "0"],
      ["Missing buying prices (1 entered)", "2"],
    ] as const) {
      expect(lists.getByText(label).parentElement).toHaveTextContent(value);
    }
    expect(
      lists.getByText(
        "After the import these lists are saved with status Pending, so you can work through them and mark each product as completed.",
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.click(
      screen.getByRole("checkbox", { name: "I have reviewed the changes" }),
    );
    await user.click(screen.getByRole("button", { name: "Import now" }));
    expect(await screen.findByText("Import finished")).toBeInTheDocument();
    const sent = bodyOf(posts(IMPORT)[0]);
    expect(Object.keys(sent).sort()).toEqual([
      "buyingPrices",
      "fileName",
      "rows",
    ]);
    expect(sent.buyingPrices).toEqual([{ supplierSku: "ID9104", cost: 129 }]);

    // The new article has the typed price; the product without an answer
    // keeps the one it had.
    const created = db()
      .products.flatMap((product) => product.variants)
      .find((variant) => variant.supplierSku === "ID9104")!;
    expect(created.cost).toBe(129);
    expect(packOf(costless).variant.cost).toBe(current);

    // The lists of the upload are saved as pending, and shown at once.
    const upload = db().supplierImports.at(-1)!;
    const saved = db().supplierImportTasks.filter(
      (entry) => entry.importId === upload.id,
    );
    expect(saved.every((entry) => entry.status === "pending")).toBe(true);
    const of = (kind: string) =>
      saved.filter((entry) => entry.kind === kind).length;
    expect(of("new_product")).toBe(6);
    expect(of("back_in_stock")).toBe(2);
    expect(of("missing_product")).toBe(0);
    expect(of("missing_buying_price")).toBe(2);
    const tabs = within(
      await screen.findByRole("tablist", { name: "The lists of the upload" }),
    );
    for (const name of [
      /^New Products\s*6$/,
      /^Back in Stock\s*2$/,
      /^Missing Products\s*0$/,
      /^Missing Buying Price\s*2$/,
      /^Price Changes$/,
    ]) {
      expect(await tabs.findByRole("tab", { name })).toBeInTheDocument();
    }
  });

  it("previews with the typed prices before the confirmation when they are not in the preview yet", async () => {
    const { rows } = marks();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));
    await user.click(
      screen.getByRole("tab", { name: /^Missing Buying Price/ }),
    );
    // A comma is a decimal point; four decimals of a cent are kept.
    await user.type(priceField("Heera: 400g Poha Test"), "0,662258");
    await user.click(wizard().getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Confirm the import" });
    expect(posts(PREVIEW)).toHaveLength(2);
    expect(bodyOf(posts(PREVIEW)[1]).buyingPrices).toEqual([
      { supplierSku: "ID9104", cost: 66.2258 },
    ]);
    expect(
      within(screen.getByLabelText("The lists of this import")).getByText(
        "Missing buying prices (1 entered)",
      ),
    ).toBeInTheDocument();
  });

  it("shows a pack size the supplier changed as before and after, and filters to those rows", async () => {
    const { rows, resized, larger } = marks();
    const { variant } = packOf(resized);
    const before = variant.packSize.label;
    const price = variant.regularPrice;
    const after = packLabel(larger.value, larger.unit);
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));

    const table = screen.getByRole("table", { name: "Updates" });
    const cells = cellsOf(table, resized.supplierSku!);
    expect(cells[8]).toBe(`${before}${after}`);
    expect(cells[9]).toBe("Supplier changed the pack size; ours is updated");
    // The size is the API's: nothing on the row can be edited.
    const row = within(table).getByText(resized.supplierSku!).closest("tr")!;
    expect(within(row).queryByRole("textbox")).not.toBeInTheDocument();
    expect(bodyRows(table).length).toBeGreaterThan(1);

    await user.click(
      screen.getByRole("checkbox", { name: "Pack size changed (1)" }),
    );
    expect(skusOf(table)).toEqual([resized.supplierSku]);

    await user.click(wizard().getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Confirm the import" });
    expect(
      within(screen.getByLabelText("What will be written")).getByText(
        "1 pack size takes the supplier's new size. Their selling prices stay as they are.",
      ),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("checkbox", { name: "I have reviewed the changes" }),
    );
    await user.click(screen.getByRole("button", { name: "Import now" }));
    expect(await screen.findByText("Import finished")).toBeInTheDocument();
    const now = packOf(resized).variant;
    expect(now.packSize.label).toBe(after);
    expect(now.regularPrice).toBe(price);
  });

  it("names the new notes and reasons, and no longer knows the ones that are gone", () => {
    for (const [note, text] of [
      ["sold_by_piece", "No pack size stated; sold by the piece"],
      ["multipack_total", "Multipack; pack size is the total content"],
      ["size_converted", "Pack size converted from oz / lb / fl oz"],
      ["cost_entered", "Buying price entered by hand"],
      ["size_replaced", "Supplier changed the pack size; ours is updated"],
      [
        "name_changed",
        "Supplier renamed this article; linked to the existing product",
      ],
      [
        "size_differs",
        "The name states another pack size; ours is kept, please check",
      ],
    ] as const) {
      expect(SUPPLY_ROW_NOTES).toContain(note);
      expect(noteLabel(note)).toBe(text);
    }
    expect(problemLabel("multipack")).toBe(
      "Multipack: content of the packs is not clear",
    );
    expect(problemLabel("size_ambiguous")).toBe(
      "Several pack sizes in the name",
    );
    const gone = ["no_size", "size_guessed", "size_unit_unsupported"];
    for (const problem of gone) {
      expect(SUPPLIER_ITEM_PROBLEMS).not.toContain(problem);
    }
    // No line of the demo data waits for one of them.
    expect(db().supplierItems.flatMap((item) => item.problems)).not.toEqual(
      expect.arrayContaining(gone),
    );
  });
});

describe("step 3: the pack sizes the file lacks", () => {
  it("does not go on while one field is empty, and takes 0 as a number", async () => {
    const { rows, gone } = scenario();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));
    await toMissingStep(user);

    expect(
      screen.getByText(
        "These products of the shop are not in the uploaded file. Enter the stock each of them should have from now on. Nothing is set to zero and nothing is kept without your entry. The products are not deleted, and their prices, pictures and other data do not change.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "These products are not deleted, unpublished or set to zero. They get the stock you enter.",
      ),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", {
      name: "Products of the shop that are not in the uploaded file",
    });
    expect(headersOf(table)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Previous supplier stock",
      "Current Radhe Foods stock",
      "New stock",
    ]);
    expect(cellsOf(table, gone[0]!.name).slice(1, 4)).toEqual([
      gone[0]!.supplierSku,
      String(gone[0]!.quantity),
      String(packOf(gone[0]!).variant.stock.quantity),
    ]);
    // Nothing is filled in by the panel.
    expect(stockField(gone[0]!).value).toBe("");
    expect(stockField(gone[1]!).value).toBe("");
    expect(stockField(gone[0]!)).toBeRequired();
    const next = wizard().getByRole("button", { name: "Continue" });
    expect(next).toBeDisabled();
    expect(screen.getByText("0 of 2 entered")).toBeInTheDocument();

    await user.type(stockField(gone[0]!), "5");
    expect(screen.getByText("1 of 2 entered")).toBeInTheDocument();
    expect(next).toBeDisabled();

    // Not a whole number: still no entry.
    await user.type(stockField(gone[1]!), "2.5");
    expect(next).toBeDisabled();
    expect(
      screen.getByText("A whole number from 0 to 1,000,000"),
    ).toBeInTheDocument();
    await user.clear(stockField(gone[1]!));
    await user.type(stockField(gone[1]!), "0");
    expect(screen.getByText("2 of 2 entered")).toBeInTheDocument();
    expect(next).toBeEnabled();
    // Still only the one preview: typing calls nothing.
    expect(posts(PREVIEW)).toHaveLength(1);
    expect(writes()).toEqual([]);
  });

  it("fills only the empty fields, after a confirmation that names their number", async () => {
    const { rows, gone } = scenario();
    const current = packOf(gone[1]!).variant.stock.quantity;
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));
    await toMissingStep(user);
    await user.type(stockField(gone[0]!), "7");

    await user.click(
      screen.getByRole("button", {
        name: "Fill empty fields with the current stock",
      }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "Fill 1 empty field with the current stock?",
    );
    // Nothing is filled before the answer.
    expect(stockField(gone[1]!).value).toBe("");
    await user.click(
      within(dialog).getByRole("button", { name: "Fill 1 field" }),
    );
    await waitFor(() =>
      expect(stockField(gone[1]!).value).toBe(String(current)),
    );
    expect(stockField(gone[0]!).value).toBe("7");
    // No field is empty any more: the helpers have nothing to do.
    expect(
      screen.getByRole("button", { name: "Fill empty fields with 0" }),
    ).toBeDisabled();

    await user.clear(stockField(gone[1]!));
    await user.click(
      screen.getByRole("button", { name: "Fill empty fields with 0" }),
    );
    const zero = await screen.findByRole("alertdialog");
    expect(zero).toHaveTextContent("Fill 1 empty field with 0?");
    await user.click(
      within(zero).getByRole("button", { name: "Fill 1 field" }),
    );
    await waitFor(() => expect(stockField(gone[1]!).value).toBe("0"));
    expect(stockField(gone[0]!).value).toBe("7");
  });

  it("keeps what was typed when another file is chosen", async () => {
    const { rows, gone } = scenario();
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));
    await toMissingStep(user);
    await user.type(stockField(gone[0]!), "9");
    await user.click(
      screen.getByRole("button", { name: "Back to the preview" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Choose another file" }),
    );
    await check(user, fileOf(rows, "namaste_stock_2027-01-02.csv"));
    // The first look at a file never carries a stock.
    expect(bodyOf(posts(PREVIEW)[1]).missingStock).toBeUndefined();
    await toMissingStep(user);
    expect(stockField(gone[0]!).value).toBe("9");
    expect(stockField(gone[1]!).value).toBe("");
  });
});

describe("step 4: the import", () => {
  /** Through the steps to the confirmation: 5 for the first missing pack size, 0 for the second. */
  async function toConfirmStep(user: UserEvent) {
    const all = scenario();
    await check(user, fileOf(all.rows));
    await toMissingStep(user);
    await user.type(stockField(all.gone[0]!), "5");
    await user.type(stockField(all.gone[1]!), "0");
    await user.click(wizard().getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Confirm the import" });
    return all;
  }

  it("previews again with the stock of every missing pack size, then imports once", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const { rows, gone, first } = await toConfirmStep(user);
    const before = packOf(first).variant.regularPrice;
    const stock = [
      { itemId: gone[0]!.id, quantity: 5 },
      { itemId: gone[1]!.id, quantity: 0 },
    ];

    expect(posts(PREVIEW)).toHaveLength(2);
    expect(bodyOf(posts(PREVIEW)[1]).missingStock).toEqual(stock);
    expect(bodyOf(posts(PREVIEW)[1]).rows).toEqual(
      bodyOf(posts(PREVIEW)[0]).rows,
    );
    // Nothing is written before the button.
    expect(writes()).toEqual([]);

    const written = within(screen.getByLabelText("What will be written"));
    expect(
      written.getByText("1 new pack size in 1 new product, created as drafts."),
    ).toBeInTheDocument();
    expect(
      written.getByText(
        "1 pack size updated: 1 stock change, 1 buying price change, 0 barcode changes.",
      ),
    ).toBeInTheDocument();
    expect(written.getByText(/^2 missing pack sizes:/)).toBeInTheDocument();
    expect(
      written.getByText("1 supplier price change will be listed as Pending."),
    ).toBeInTheDocument();
    expect(
      written.getByText("No selling price, sale price or discount is changed."),
    ).toBeInTheDocument();
    const left = within(screen.getByLabelText("What will not be imported"));
    expect(
      left.getByText("1 row that wait in the review list"),
    ).toBeInTheDocument();
    expect(
      left.getByText("2 rows of 1 SKU that is in the file more than once"),
    ).toBeInTheDocument();
    expect(left.getByText("1 row with an error")).toBeInTheDocument();

    const button = screen.getByRole("button", { name: "Import now" });
    expect(button).toBeDisabled();
    await user.click(
      screen.getByRole("checkbox", { name: "I have reviewed the changes" }),
    );
    // Two quick clicks are one request.
    await user.dblClick(button);

    expect(await screen.findByText("Import finished")).toBeInTheDocument();
    expect(posts(IMPORT)).toHaveLength(1);
    const body = bodyOf(posts(IMPORT)[0]);
    expect(Object.keys(body).sort()).toEqual([
      "fileName",
      "missingStock",
      "rows",
    ]);
    expect(body.rows).toEqual(bodyOf(posts(PREVIEW)[0]).rows);
    expect(body.rows.map((row) => row.sku)).toEqual(
      rows.map((row) => row.sku ?? ""),
    );
    expect(body.fileName).toBe(FILE_NAME);
    expect(body.missingStock).toEqual(stock);

    // 5 gives 5, 0 gives 0; the buffer is not taken off.
    expect(packOf(gone[0]!).variant.stock.quantity).toBe(5);
    expect(packOf(gone[1]!).variant.stock.quantity).toBe(0);
    // The buying price follows the file; the selling price is what it was.
    const { variant, product } = packOf(first);
    expect(variant.cost).toBe(280);
    expect(variant.stock.quantity).toBe(8);
    expect(variant.regularPrice).toBe(before);
    // The product is in the list of supplier price changes, pending.
    const upload = db().supplierImports.at(-1)!;
    expect(upload.fileName).toBe(FILE_NAME);
    expect(
      db().supplierPriceChanges.filter((entry) => entry.importId === upload.id),
    ).toEqual([
      expect.objectContaining({
        productId: product.id,
        variantId: variant.id,
        oldCost: 264,
        newCost: 280,
        status: "pending",
      }),
    ]);
    // The row with the SKU twice is not imported; the others are.
    const skus = db().supplierItems.map((item) => item.supplierSku);
    expect(skus).not.toContain("ID9003");
    expect(skus).toContain("ID9001");
    expect(skus).toContain("ID9002");
    const draft = db().products.find((entry) =>
      entry.variants.some((pack) => pack.supplierSku === "ID9001"),
    )!;
    expect(draft.status).toBe("draft");
    expect(
      db().categories.find((entry) => entry.id === draft.categoryId)?.name.en,
    ).toBe("Unsorted");

    // The result: its tiles, where to go next, and the history read again.
    expect(tile("Updated")).toHaveTextContent("1");
    expect(
      screen.getByRole("link", { name: "Supplier Price Changes (1)" }),
    ).toHaveAttribute("href", "/catalogue/supplier-price-changes");
    expect(
      screen.getByRole("button", { name: "Review list" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(screen.getByRole("table", { name: HISTORY })).getByText(
          FILE_NAME,
        ),
      ).toBeInTheDocument(),
    );
    await user.click(
      screen.getByRole("button", { name: "Import another file" }),
    );
    expect(
      await screen.findByLabelText("Choose the supplier's .csv file"),
    ).toBeInTheDocument();
  });

  it("goes back to the missing pack sizes when the API asks for a stock", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await toConfirmStep(user);
    const uploads = db().supplierImports.length;
    // The shop follows one more line since the preview: the file lacks it.
    const taken = new Set(linked().map((item) => item.variantId));
    const other = db()
      .products.flatMap((product) =>
        product.variants.map((variant) => ({ product, variant })),
      )
      .find(({ variant }) => !taken.has(variant.id))!;
    const added: SupplierItemRecord = {
      ...linked()[0]!,
      id: "aaaaaaaaaaaaaaaaaaaaaaaa",
      supplierSku: "ID8001",
      name: "Extra: a line since the preview",
      productId: other.product.id,
      variantId: other.variant.id,
    };
    db().supplierItems.push(added);

    await user.click(
      screen.getByRole("checkbox", { name: "I have reviewed the changes" }),
    );
    await user.click(screen.getByRole("button", { name: "Import now" }));

    expect(
      await screen.findByRole("heading", { name: MISSING_STEP }),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was imported");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "1 product that is not in the uploaded file has no stock entered yet.",
    );
    // The field the API named is marked; what was typed is still there.
    expect(stockField(added)).toBeInvalid();
    expect(stockField(added).value).toBe("");
    expect(screen.getByText("No stock entered")).toBeInTheDocument();
    expect(screen.getByText("2 of 3 entered")).toBeInTheDocument();
    expect(wizard().getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(posts(IMPORT)).toHaveLength(1);
    expect(db().supplierImports).toHaveLength(uploads);
  });

  it("imports a file that lacks nothing without the step for missing pack sizes", async () => {
    const rows = linked().map((item) => rowOf(item));
    rows[0] = rowOf(linked()[0]!, { on_hand: "30.0" });
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    await check(user, fileOf(rows));
    expect(tile("Missing")).toHaveTextContent("0");
    await user.click(wizard().getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Confirm the import" });
    expect(posts(PREVIEW)).toHaveLength(1);
    await user.click(
      screen.getByRole("checkbox", { name: "I have reviewed the changes" }),
    );
    await user.click(screen.getByRole("button", { name: "Import now" }));
    expect(await screen.findByText("Import finished")).toBeInTheDocument();
    expect(bodyOf(posts(IMPORT)[0]).missingStock).toBeUndefined();
    expect(packOf(linked()[0]!).variant.stock.quantity).toBe(25);
  });
});

describe("the history", () => {
  it('lists the uploads and offers "Take back" on the newest one only', async () => {
    const [old, taken, newest] = db().supplierImports;
    const removed = db().supplierPriceChanges.filter(
      (entry) => entry.importId === newest!.id,
    ).length;
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });

    const table = await screen.findByRole("table", { name: HISTORY });
    const rowOfUpload = (name: string) =>
      within(table).getByText(name).closest("tr")!;
    await waitFor(() =>
      expect(within(table).getAllByRole("row")).toHaveLength(4),
    );
    // An upload of before 2027 recorded no supplier price changes: a dash.
    const oldCells = within(rowOfUpload(old!.fileName!)).getAllByRole("cell");
    expect(oldCells[3]).toHaveTextContent("5,402");
    expect(oldCells[6]).toHaveTextContent("–");
    expect(rowOfUpload(taken!.fileName!)).toHaveTextContent(/Taken back on/);
    expect(rowOfUpload(newest!.fileName!)).not.toHaveTextContent(/Taken back/);
    expect(
      within(rowOfUpload(newest!.fileName!)).getAllByRole("cell")[6],
    ).toHaveTextContent("4");

    const buttons = screen.getAllByRole("button", {
      name: /^Take back the upload/,
    });
    expect(buttons).toHaveLength(1);
    expect(rowOfUpload(newest!.fileName!)).toContainElement(buttons[0]!);

    await user.click(buttons[0]!);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "Stock, buying prices and barcodes go back to what they were before this upload; what was sold since stays sold. Selling prices were not changed and are not touched. The supplier price changes this upload listed are removed. Its lists of new products, back-in-stock products, missing products and missing buying prices are removed as well. Products this upload created stay as drafts. This can be done once and only for the newest upload.",
    );
    // Nothing is taken back before the answer.
    expect(writes()).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Take back" }));

    expect(
      await screen.findByText("The upload was taken back"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        new RegExp(
          `${removed} supplier price changes were removed from the list`,
        ),
      ),
    ).toBeInTheDocument();
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST /v1/admin/supply/imports/${newest!.id}/revert`,
    ]);
    await waitFor(() =>
      expect(rowOfUpload(newest!.fileName!)).toHaveTextContent(/Taken back on/),
    );
    // Once, and only for the newest upload: no button is left.
    expect(
      screen.queryByRole("button", { name: /^Take back the upload/ }),
    ).not.toBeInTheDocument();
    // Its lists went with it.
    expect(
      db().supplierImportTasks.filter((entry) => entry.importId === newest!.id),
    ).toEqual([]);
    await waitFor(() =>
      expect(rowOfUpload(newest!.fileName!)).toHaveTextContent(
        "Pending 0 · Completed 0",
      ),
    );
  });

  it("shows how far the lists of an upload are worked through, and opens them", async () => {
    const [old, , newest] = db().supplierImports;
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: HISTORY });
    const rowOfUpload = (name: string) =>
      within(table).getByText(name).closest("tr")!;
    await waitFor(() =>
      expect(within(table).getAllByRole("row")).toHaveLength(4),
    );
    expect(rowOfUpload(newest!.fileName!)).toHaveTextContent(
      "Pending 9 · Completed 1",
    );
    expect(rowOfUpload(old!.fileName!)).toHaveTextContent(
      "Pending 0 · Completed 0",
    );
    // Every upload opens its lists; none is open before the click.
    expect(
      screen.getAllByRole("button", { name: /^Open the lists of the upload/ }),
    ).toHaveLength(3);
    expect(
      screen.queryByRole("region", { name: "The lists of the upload" }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: `Open the lists of the upload ${newest!.fileName}`,
      }),
    );
    const lists = within(
      await screen.findByRole("region", { name: "The lists of the upload" }),
    );
    // The upload is in the address: a refresh shows its lists again.
    expect(testNavigation.location).toContain(`lists=${newest!.id}`);
    for (const name of [
      /^New Products\s*3$/,
      /^Back in Stock\s*2$/,
      /^Missing Products\s*2$/,
      /^Missing Buying Price\s*2$/,
      /^Price Changes$/,
    ]) {
      expect(await lists.findByRole("tab", { name })).toBeInTheDocument();
    }
    const open = await lists.findByRole("table", {
      name: "New Products, pending, newest first",
    });
    await waitFor(() => expect(bodyRows(open)).toHaveLength(3));
    // The lists are asked of the API for this upload, and nothing is written.
    expect(
      api.calls.some(
        (call) =>
          call.method === "GET" &&
          call.path.startsWith("/v1/admin/supply/tasks?") &&
          call.path.includes(`importId=${newest!.id}`) &&
          call.path.includes("kind=new_product"),
      ),
    ).toBe(true);
    expect(writes()).toEqual([]);

    await user.click(lists.getByRole("button", { name: "Close the lists" }));
    expect(
      screen.queryByRole("region", { name: "The lists of the upload" }),
    ).not.toBeInTheDocument();
    expect(testNavigation.location).not.toContain("lists=");
  });

  it("counts an entry as completed in the history once it is marked", async () => {
    const newest = db().supplierImports.at(-1)!;
    const { user } = renderPanel(<SupplierImportView />, {
      path: `${PAGE}?lists=${newest.id}`,
    });
    const table = await screen.findByRole("table", { name: HISTORY });
    const open = await screen.findByRole("table", {
      name: "New Products, pending, newest first",
    });
    await waitFor(() => expect(bodyRows(open)).toHaveLength(3));
    await user.click(
      within(bodyRows(open)[0]!).getByRole("button", {
        name: /^Mark as completed/,
      }),
    );
    await waitFor(() => expect(bodyRows(open)).toHaveLength(2));
    // One request, with the status and nothing else.
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: "PATCH",
      body: { status: "completed" },
    });
    expect(writes()[0]?.path).toMatch(
      /^\/v1\/admin\/supply\/tasks\/[0-9a-f]+$/,
    );
    // The history was read again: it counts what the API counts.
    await waitFor(() =>
      expect(
        within(table).getByText(newest.fileName!).closest("tr"),
      ).toHaveTextContent("Pending 8 · Completed 2"),
    );
  });

  it("shows the lists of the upload the address names", async () => {
    const newest = db().supplierImports.at(-1)!;
    renderPanel(<SupplierImportView />, {
      path: `${PAGE}?lists=${newest.id}`,
    });
    const lists = within(
      await screen.findByRole("region", { name: "The lists of the upload" }),
    );
    expect(
      await lists.findByRole("tab", { name: /^New Products\s*3$/ }),
    ).toBeInTheDocument();
  });
});

describe("what a role may do", () => {
  it("shows the page without anything that writes to a role that only reads", async () => {
    renderPanel(<SupplierImportView />, {
      path: PAGE,
      permissions: ["catalog.read"],
    });
    expect(
      await screen.findByRole("heading", { name: "Supplier CSV Import" }),
    ).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: HISTORY });
    await waitFor(() =>
      expect(within(table).getAllByRole("row")).toHaveLength(4),
    );
    expect(screen.getByText("You can look, not upload")).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Choose the supplier's .csv file"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check file" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Take back/ }),
    ).not.toBeInTheDocument();
  });

  it("does not show the page to a role without the catalogue", async () => {
    renderPanel(<SupplierImportView />, {
      path: PAGE,
      permissions: ["orders.read"],
    });
    expect(
      await screen.findByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("table", { name: HISTORY }),
    ).not.toBeInTheDocument();
  });
});
