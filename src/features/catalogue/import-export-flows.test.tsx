// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { ImportExportDialog } from "./import-export-dialog";

let api: TestApi;

const csv = (name: string, lines: string[]) =>
  new File([lines.join("\n")], name, { type: "text/csv" });

/** The requests that change something. */
const writes = () => api.calls.filter((call) => call.method !== "GET");

const fileInput = () => screen.getByLabelText("Choose a .csv or .xlsx file");

function open(type: "categories" | "products", permissions?: string[]) {
  return renderPanel(
    <ImportExportDialog type={type} open onOpenChange={() => undefined} />,
    { path: `/catalogue/${type}`, permissions },
  );
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  api.calls.length = 0;
});

describe("importing a spreadsheet", () => {
  it("checks the file as soon as it is chosen, lists the changes of an update, and writes on confirmation", async () => {
    const db = api.mock.db();
    const parent = db.categories.find((entry) => entry.parentId === null)!;
    const { user } = open("categories");

    await user.upload(
      fileInput(),
      csv("categories.csv", [
        "slug_en,name_en,name_de,parent_slug,colour",
        `sprouted-lentils,Sprouted Lentils,Gekeimte Linsen,${parent.slug.en},red`,
        `${parent.slug.en},${parent.name.en} and more,,,`,
        "no-name,,,,",
      ]),
    );
    expect(await screen.findByText("categories.csv")).toBeInTheDocument();
    expect(screen.getByText("3 rows, 5 columns")).toBeInTheDocument();

    // The preview runs by itself, with existing records left alone.
    const preview = await screen.findByRole("region", {
      name: "Categories: preview",
    });
    expect(writes().map((call) => call.path)).toEqual([
      "/v1/admin/catalog/import/preview",
    ]);
    expect(writes()[0]?.body).toMatchObject({ existing: "skip" });
    expect(preview).toHaveTextContent("Create 1");
    expect(preview).toHaveTextContent("Skip 1");
    expect(preview).toHaveTextContent("Problems 1");
    expect(preview).toHaveTextContent("Ignored: colour");
    expect(preview).toHaveTextContent("name_en is required for a new category");
    expect(
      db.categories.some((entry) => entry.slug.en === "sprouted-lentils"),
    ).toBe(false);

    // Choosing to update the matches previews again and names each change.
    await user.click(
      screen.getByRole("radio", { name: /Update them with the file/ }),
    );
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.body).toMatchObject({ existing: "update" });
    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "Categories: preview" }),
      ).toHaveTextContent("Update 1"),
    );
    const row = screen
      .getAllByRole("row")
      .find((entry) => entry.textContent?.includes(`${parent.slug.en}`));
    expect(row).toHaveTextContent("name");

    await user.click(
      screen.getByRole("button", { name: /^Import: create 1, update 1/ }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Import 2 rows?");
    await user.click(within(dialog).getByRole("button", { name: "Import" }));

    await screen.findByRole("region", { name: "Categories: result" });
    expect(
      writes()
        .map((call) => call.path)
        .at(-1),
    ).toBe("/v1/admin/catalog/import");
    const created = db.categories.find(
      (entry) => entry.slug.en === "sprouted-lentils",
    );
    expect(created?.parentId).toBe(parent.id);
    expect(created?.name.de).toBe("Gekeimte Linsen");
    expect(parent.name.en).toMatch(/and more$/);
    expect(screen.getAllByText("Categories imported").length).toBeGreaterThan(
      0,
    );
    expect(
      screen.getByRole("button", { name: "Import another file" }),
    ).toBeInTheDocument();
  });

  it("writes products with their prices in cents and VAT in hundredths, and leaves a row with a problem out", async () => {
    const db = api.mock.db();
    const category = db.categories[0]!;
    const { user } = open("products");
    await user.upload(
      fileInput(),
      csv("products.csv", [
        "sku,name_en,category_slug,pack_value,pack_unit,regular_price,vat_rate,status",
        `RF-SPROUT-1,Sprouted Moong,${category.slug.en},1,kg,3.49,7,active`,
        `RF-SPROUT-BAD,Odd Sprouts,${category.slug.en},1,bag,2.00,7,`,
      ]),
    );
    const preview = await screen.findByRole("region", {
      name: "Products: preview",
    });
    expect(preview).toHaveTextContent(
      'pack_unit: "bag" must be one of g, kg, ml, l, pcs',
    );
    await user.click(screen.getByRole("button", { name: /^Import: create 1/ }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await screen.findByRole("region", { name: "Products: result" });
    const moong = db.products.find((entry) =>
      entry.variants.some((variant) => variant.sku === "RF-SPROUT-1"),
    );
    expect(moong?.categoryId).toBe(category.id);
    expect(moong?.variants[0]?.regularPrice).toBe(349);
    expect(moong?.vatRate).toBe(700);
    expect(moong?.status).toBe("active");
    expect(
      db.products.some((entry) =>
        entry.variants.some((variant) => variant.sku === "RF-SPROUT-BAD"),
      ),
    ).toBe(false);
  });

  it("makes one product of the rows that share a slug, each row a pack size", async () => {
    const db = api.mock.db();
    const category = db.categories[0]!;
    const { user } = open("products");
    await user.upload(
      fileInput(),
      csv("products.csv", [
        "sku,name_en,slug_en,category_slug,pack_value,pack_unit,regular_price,vat_rate,stock_quantity",
        `RF-JAG-1,Jaggery,jaggery,${category.slug.en},500,g,2.49,7,20`,
        `RF-JAG-5,,jaggery,,1,kg,4.49,,8`,
      ]),
    );
    const preview = await screen.findByRole("region", {
      name: "Products: preview",
    });
    expect(preview).toHaveTextContent("Create 2");
    expect(preview).toHaveTextContent("adds a pack size to the product");
    await user.click(screen.getByRole("button", { name: /^Import: create 2/ }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await screen.findByRole("region", { name: "Products: result" });
    const jaggery = db.products.find((entry) => entry.slug.en === "jaggery");
    expect(jaggery?.variants.map((variant) => variant.sku)).toEqual([
      "RF-JAG-1",
      "RF-JAG-5",
    ]);
    expect(jaggery?.variants.map((variant) => variant.stock.quantity)).toEqual([
      20, 8,
    ]);
  });

  it("says where an import stopped, that the rows before are written, and that importing again is safe", async () => {
    const db = api.mock.db();
    const category = db.categories[0]!;
    const { user } = open("products");
    // The base slug of the second product is the URL of the first one's
    // pack size: it fails while writing, which the preview cannot see for
    // products that do not exist yet.
    await user.upload(
      fileInput(),
      csv("products.csv", [
        "sku,name_en,slug_en,category_slug,pack_value,pack_unit,regular_price,vat_rate",
        `RF-TWIN-1,Twin Dal,twin-dal,${category.slug.en},1,kg,3.00,7`,
        `RF-TWIN-2,Twin Dal Kilo,twin-dal-1kg,${category.slug.en},500,g,3.50,7`,
        `RF-AFTER-1,Later Dal,later-dal,${category.slug.en},1,kg,4.00,7`,
      ]),
    );
    await screen.findByRole("region", { name: "Products: preview" });
    await user.click(screen.getByRole("button", { name: /^Import: create 3/ }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Import" }));

    const stopped = await screen.findByText(/The import stopped at row 2/, {
      selector: "p",
    });
    expect(stopped.closest("[role='alert']")).toHaveTextContent(
      /import it again/,
    );
    const has = (sku: string) =>
      db.products.some((entry) =>
        entry.variants.some((variant) => variant.sku === sku),
      );
    expect(has("RF-TWIN-1")).toBe(true);
    expect(has("RF-TWIN-2")).toBe(false);
    expect(has("RF-AFTER-1")).toBe(false);
    const result = screen.getByRole("region", { name: "Products: result" });
    expect(result).toHaveTextContent(
      "Another product uses this slug, or the URL of one of its pack sizes.",
    );
    expect(result).toHaveTextContent(
      "Not written: the import stopped earlier.",
    );
  });

  it("refuses a sheet with more rows than one import takes, before asking the API", async () => {
    const { user } = open("categories");
    const lines = ["slug_en,name_en"];
    for (let index = 0; index < 2001; index += 1)
      lines.push(`c-${index},Category ${index}`);
    await user.upload(fileInput(), csv("many.csv", lines));
    expect(
      await screen.findByText(
        /2,001 rows: more than the 2,000 one import takes/,
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
  });

  it("offers only the export to an admin who may not manage the catalogue", async () => {
    open("products", ["catalog.read"]);
    expect(await screen.findByRole("tab", { name: "Export" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Import" })).toBeDisabled();
  });
});

describe("exporting", () => {
  it("asks the API for the rows and hands a CSV file to the browser", async () => {
    const saved: { name: string; text: string }[] = [];
    // jsdom has no object URLs: the file's text is caught on the way.
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        void blob.text().then((text) => saved.push({ name: "", text }));
        return "blob:test";
      },
      revokeObjectURL: () => undefined,
    });
    const clicks = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        const last = saved[saved.length - 1];
        if (last) last.name = this.download;
      });
    const { user } = open("products");
    await user.click(await screen.findByRole("tab", { name: "Export" }));
    await user.click(screen.getByRole("radio", { name: /CSV/ }));
    await user.click(
      screen.getByRole("button", { name: "Download products as CSV" }),
    );
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        "/v1/admin/catalog/export?type=products",
      ),
    );
    await waitFor(() => expect(clicks).toHaveBeenCalled());
    await waitFor(() => expect(saved[0]?.text).toContain("sku,gtin,name_en"));
    expect(
      (
        await screen.findAllByText(
          /radhe-products-\d{4}-\d{2}-\d{2}\.csv saved/,
        )
      ).length,
    ).toBeGreaterThan(0);
    clicks.mockRestore();
  });
});

describe("shipping in a sheet", () => {
  // One column of the pack size belongs to shipping (34): `ships_separately`.
  // `shipping_weight_kg` is gone since 2026-12-08: a pack weighs what its
  // pack size says.
  const stored = (sku: string) => {
    for (const product of api.mock.db().products) {
      const variant = product.variants.find((entry) => entry.sku === sku);
      if (variant) return variant;
    }
    throw new Error(`No pack size ${sku} in the mock`);
  };

  it("names its one column where the columns and the file are explained", async () => {
    const { user } = open("products");
    await user.click(await screen.findByText("Columns and rules"));
    expect(
      screen.getByText(/^ships_separately takes yes or no/),
    ).toHaveTextContent(
      "What a pack weighs for the delivery is its pack size: there is no column for it.",
    );
    // Nothing explains the column that is gone.
    expect(screen.queryByText(/shipping_weight_kg/)).not.toBeInTheDocument();
    expect(screen.queryByText(/shipping weight/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Export" }));
    expect(
      screen.getByText(/whether the pack ships as a parcel of its own/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/shipping weight/)).not.toBeInTheDocument();
  });

  it("imports a file from before: the old column is named as unknown, the mark is set", async () => {
    const sku = api.mock.db().products[0]!.variants[0]!.sku;
    const { user } = open("products");
    await user.upload(
      fileInput(),
      csv("weights.csv", [
        "sku,shipping_weight_kg,ships_separately",
        `${sku},"5,1",yes`,
      ]),
    );
    await screen.findByRole("region", { name: "Products: preview" });
    await user.click(
      screen.getByRole("radio", { name: /Update them with the file/ }),
    );
    const preview = await screen.findByRole("region", {
      name: "Products: preview",
    });
    await waitFor(() => expect(preview).toHaveTextContent("Update 1"));
    // The preview names the one change, and the column the import ignores.
    expect(preview).toHaveTextContent("shipsSeparately");
    expect(preview).not.toHaveTextContent("shippingWeight");
    expect(preview).toHaveTextContent("Ignored: shipping_weight_kg");

    await user.click(screen.getByRole("button", { name: /^Import: / }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await screen.findByRole("region", { name: "Products: result" });
    expect(stored(sku).shipsSeparately).toBe(true);
    // No weight is kept on a pack size.
    expect(stored(sku)).not.toHaveProperty("shippingWeight");
  });

  it("exports the one column and imports it again unchanged", async () => {
    const sku = api.mock.db().products[0]!.variants[0]!.sku;
    stored(sku).shipsSeparately = true;
    const sheet = await api.request<{
      columns: string[];
      rows: Record<string, string>[];
    }>("GET", "/v1/admin/catalog/export?type=products");
    const at = sheet.columns.indexOf("low_stock_threshold");
    expect(sheet.columns.slice(at, at + 3)).toEqual([
      "low_stock_threshold",
      "ships_separately",
      "storage_type",
    ]);
    expect(sheet.columns).not.toContain("shipping_weight_kg");
    const row = sheet.rows.find((entry) => entry.sku === sku)!;
    expect(row).not.toHaveProperty("shipping_weight_kg");
    expect(row.ships_separately).toBe("yes");

    const again = await api.request<{
      products: { summary: { unchanged: number; update: number } };
    }>("POST", "/v1/admin/catalog/import/preview", {
      products: [row],
      existing: "update",
    });
    expect(again.products.summary).toMatchObject({ unchanged: 1, update: 0 });
  });

  it("has no such column in the example file", async () => {
    const { readFileSync } = await import("node:fs");
    const [header, ...rows] = readFileSync(
      "public/templates/products-example.csv",
      "utf8",
    )
      .trim()
      .split("\n");
    const columns = header!.split(",");
    expect(columns).not.toContain("shipping_weight_kg");
    expect(columns).toContain("ships_separately");
    expect(rows.length).toBeGreaterThan(0);
  });
});
