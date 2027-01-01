// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import type { SupplierItemRecord } from "../../../mocks/modules/supply-import.ts";
import { SupplierImportView } from "./supplier-import-view";

// Catalogue → Supplier CSV Import (51), against the mock API: the checks
// of the browser, the preview, the stock of the pack sizes the file lacks,
// the one request of the import, the history with "Take back", and what a
// role without `catalog.manage` sees.

const PAGE = "/catalogue/supplier-import";
const PREVIEW = "/v1/admin/supply/import/preview";
const IMPORT = "/v1/admin/supply/import";
const FILE_NAME = "namaste_stock_2027-01-01.csv";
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
 * fourteen that stay, a new pack size, a name that cannot be read, a SKU
 * twice, a row without a SKU. Two pack sizes of the shop are not in it.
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
      product: "Bakul: Topi Test",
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

/** From the preview to the step that asks for the stock of the missing pack sizes. */
async function toMissingStep(user: UserEvent) {
  await user.click(wizard().getByRole("button", { name: "Continue" }));
  await screen.findByRole("heading", {
    name: "Missing SKUs – Action Required",
  });
}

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
      ["Missing", 2],
    ] as const) {
      expect(
        screen.getByRole("tab", {
          name: new RegExp(`^${name}\\s*${total}$`),
        }),
      ).toBeInTheDocument();
    }

    await user.click(screen.getByRole("tab", { name: /^New/ }));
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
    expect(waiting).toHaveTextContent("No pack size in the name");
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

    await user.click(screen.getByRole("tab", { name: /^Missing/ }));
    const missing = screen.getByRole("table", {
      name: "Products of the shop that are not in the file",
    });
    for (const item of gone) {
      expect(within(missing).getByText(item.name)).toBeInTheDocument();
    }
    expect(within(missing).getAllByText("Not entered yet")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Enter the stock" }));
    expect(
      await screen.findByRole("heading", {
        name: "Missing SKUs – Action Required",
      }),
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
      await screen.findByRole("heading", {
        name: "Missing SKUs – Action Required",
      }),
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
      "Stock, buying prices and barcodes go back to what they were before this upload; what was sold since stays sold. Selling prices were not changed and are not touched. The supplier price changes this upload listed are removed. Products this upload created stay as drafts. This can be done once and only for the newest upload.",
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
