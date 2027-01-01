import { describe, expect, it } from "vitest";
import { SUPPLY_IMPORT_LIMITS } from "@/lib/api/types";
import {
  missingColumns,
  parseSupplierCsv,
  readSupplierFile,
} from "./supplier-file";

// The checks of the browser before anything is sent (51), and that the
// rows stay the text of the file.

const NAME = "namaste_stock_2027-01-01.csv";
const file = (text: string, name = NAME) =>
  new File([text], name, { type: "text/csv" });

describe("the checks before any call", () => {
  it("takes the supplier's file and keeps every cell as its text", async () => {
    const read = await readSupplierFile(
      file(
        [
          "sku,product,category,on_hand,unit,cost_eur,vat_rate_pct,barcode",
          'ID7547,"[ID7547] AB: 100g Black Pepper Powder",Spices,13.0,Units,1.29,7.0,0036000291452',
          "ID7548,  padded name  ,Spices,0.0,Units,,19.0,No Barcode",
        ].join("\n"),
      ),
    );
    expect(read).toEqual({
      ok: true,
      file: {
        name: NAME,
        columns: [
          "sku",
          "product",
          "category",
          "on_hand",
          "unit",
          "cost_eur",
          "vat_rate_pct",
          "barcode",
        ],
        rows: [
          {
            sku: "ID7547",
            product: "[ID7547] AB: 100g Black Pepper Powder",
            category: "Spices",
            on_hand: "13.0",
            unit: "Units",
            cost_eur: "1.29",
            vat_rate_pct: "7.0",
            barcode: "0036000291452",
          },
          {
            sku: "ID7548",
            product: "  padded name  ",
            category: "Spices",
            on_hand: "0.0",
            unit: "Units",
            cost_eur: "",
            vat_rate_pct: "19.0",
            barcode: "No Barcode",
          },
        ],
      },
    });
  });

  it("takes the byte order mark off the first column name", () => {
    const read = parseSupplierCsv(
      "\uFEFFsku,product,on_hand\nID1,Name,1",
      NAME,
    );
    expect(read.ok && read.file.columns).toEqual(["sku", "product", "on_hand"]);
    expect(read.ok && read.file.rows).toEqual([
      { sku: "ID1", product: "Name", on_hand: "1" },
    ]);
  });

  it("accepts the column names whatever their case", () => {
    expect(missingColumns(["SKU", " Product ", "On_Hand"])).toEqual([]);
    const read = parseSupplierCsv("SKU,Product,ON_HAND\nID1,Name,1", NAME);
    // The names go on as the file writes them.
    expect(read.ok && read.file.rows[0]).toEqual({
      SKU: "ID1",
      Product: "Name",
      ON_HAND: "1",
    });
  });

  it("refuses the file of before, and names the missing columns", () => {
    const read = parseSupplierCsv(
      "product,category,quantity,cost_eur\nAB: 100g Pepper,Spices,3,1.29",
      NAME,
    );
    expect(read).toEqual({
      ok: false,
      reason:
        "This is not the supplier file in the new format. Missing columns: sku, on_hand. Only the file with the sku column is accepted.",
    });
  });

  it("refuses a name that does not end in .csv", async () => {
    const read = await readSupplierFile(file("sku,product,on_hand", "a.xlsx"));
    expect(read.ok).toBe(false);
    expect(!read.ok && read.reason).toContain("Only a .csv file is accepted");
  });

  it("refuses an empty file and a file with only a header row", async () => {
    expect(await readSupplierFile(file(""))).toEqual({
      ok: false,
      reason: "The file is empty.",
    });
    expect(await readSupplierFile(file("  \n \n"))).toEqual({
      ok: false,
      reason: "The file is empty.",
    });
    expect(await readSupplierFile(file("sku,product,on_hand\n\n"))).toEqual({
      ok: false,
      reason: "The file has a header row and no data row.",
    });
  });

  it("refuses what is not a CSV", async () => {
    // A workbook saved under a .csv name: not text.
    const binary = await readSupplierFile(file("PK\u0003\u0004\u0000\u0000"));
    expect(!binary.ok && binary.reason).toContain("This is not a CSV file");
    const quotes = parseSupplierCsv(
      'sku,product,on_hand\nID1,"never closed,1\nID2,Name,2',
      NAME,
    );
    expect(!quotes.ok && quotes.reason).toContain("cannot be read as CSV");
    const wide = parseSupplierCsv(
      "sku,product,on_hand\nID1,Name,1,extra",
      NAME,
    );
    expect(!wide.ok && wide.reason).toContain("more cells than the header row");
  });

  it("refuses more than 20,000 rows and takes exactly 20,000", () => {
    const rows = (count: number) =>
      ["sku,product,on_hand"]
        .concat(Array.from({ length: count }, (_, at) => `ID${at},Name,1`))
        .join("\n");
    const most = parseSupplierCsv(rows(SUPPLY_IMPORT_LIMITS.rows), NAME);
    expect(most.ok && most.file.rows).toHaveLength(20_000);
    const more = parseSupplierCsv(rows(SUPPLY_IMPORT_LIMITS.rows + 1), NAME);
    expect(more).toEqual({
      ok: false,
      reason:
        "The file has 20,001 rows: more than the 20,000 one upload takes.",
    });
  });

  it("refuses a file larger than 7 MB before it reads it", async () => {
    const large = file("sku,product,on_hand\n" + "x".repeat(7 * 1024 * 1024));
    const read = await readSupplierFile(large);
    expect(!read.ok && read.reason).toContain("larger than 7 MB");
  });

  it("skips rows that are empty throughout, and only those", () => {
    const read = parseSupplierCsv(
      "sku,product,on_hand\nID1,One,1\n,,\n\nID2,Two,2\n",
      NAME,
    );
    expect(read.ok && read.file.rows.map((row) => row.sku)).toEqual([
      "ID1",
      "ID2",
    ]);
  });
});
