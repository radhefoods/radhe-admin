// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { SupplierImportView } from "./supplier-import-view";

// Catalogue → Supplier CSV Import → Review list (31, 52), against the mock
// API: the tabs the counts give, the filter for what the supplier has in
// stock, the form of a line, and the decisions.

const PAGE = "/catalogue/supplier-import?tab=review";
const LINES = "Lines of the supplier's file";
/** The line whose name states two sizes, and the one without any. */
const AMBIGUOUS = "Prestige: Idli Stand For 3 ltr Cooker (12 piece)";
const BY_THE_PIECE = "Bakul: Topi";

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const lineOf = (supplierSku: string) => {
  const item = db().supplierItems.find(
    (entry) => entry.supplierSku === supplierSku,
  );
  if (!item) throw new Error(`The demo data has no line ${supplierSku}`);
  return item;
};

const dataRows = (table: HTMLElement) =>
  within(table).getAllByRole("row").slice(1);

async function openLine(
  user: ReturnType<typeof renderPanel>["user"],
  name: string,
) {
  await user.click(
    await screen.findByRole("button", { name: `Open the line ${name}` }),
  );
  return screen.findByRole("dialog");
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the list", () => {
  it("shows the waiting lines with what was read, and a tab per reason", async () => {
    renderPanel(<SupplierImportView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: LINES });
    await waitFor(() => expect(dataRows(table)).toHaveLength(8));
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Supplier SKU",
      "Name",
      "What was read",
      "Buying price",
      "Quantity",
      "VAT",
      "Problems",
      "Barcode",
    ]);
    const row = within(table).getByText("ID1007").closest("tr")!;
    expect(row).toHaveTextContent(AMBIGUOUS);
    expect(row).toHaveTextContent(
      "Prestige · Idli Stand For 3 ltr Cooker (12 piece) · —",
    );
    expect(row).toHaveTextContent("€0.99");
    expect(row).toHaveTextContent("7 %");
    expect(row).toHaveTextContent("Several pack sizes in the name");
    // An article without a size is one piece: the list says what it will be.
    expect(within(table).getByText("ID1038").closest("tr")!).toHaveTextContent(
      "Bakul · Topi · 1 pcs",
    );

    const tabs = within(
      screen.getByRole("navigation", { name: "The lines by reason" }),
    );
    for (const name of [
      // Nine lines wait; the supplier has eight of them in stock.
      /^Waiting\s*9 · 8 in stock$/,
      /^Several pack sizes in the name\s*1$/,
      /^Multipack: content of the packs is not clear\s*1$/,
      /^No buying price\s*1$/,
      /^No VAT rate\s*2$/,
      /^Name under more than one SKU\s*2$/,
      /^May be a new name\s*1$/,
      /^Second listing\s*1$/,
      /^Missing\s*0$/,
      /^Alcohol\s*1$/,
    ]) {
      expect(tabs.getByRole("button", { name })).toBeInTheDocument();
    }
    // The reasons the API no longer gives have no tab.
    for (const name of [
      /No pack size in the name/,
      /Pack size not at the start/,
      /Unit of the pack size not supported/,
      /^Multipack\s*\d+$/,
    ]) {
      expect(tabs.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(
      screen.getByRole("tab", { name: /^Review list\s*9 · 8 in stock$/ }),
    ).toBeInTheDocument();
  });

  it("shows what the supplier has in stock until the filter is switched off", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: LINES });
    await waitFor(() => expect(dataRows(table)).toHaveLength(8));
    const filter = screen.getByRole("checkbox", {
      name: "In stock at supplier",
    });
    expect(filter).toBeChecked();
    const lists = () =>
      api.calls.filter((call) =>
        call.path.startsWith("/v1/admin/supply/items?"),
      );
    expect(lists().every((call) => call.path.includes("inStock=true"))).toBe(
      true,
    );
    // The supplier has none of this one at the moment.
    expect(within(table).queryByText("ID1031")).not.toBeInTheDocument();

    await user.click(filter);
    await waitFor(() => expect(dataRows(table)).toHaveLength(9));
    expect(within(table).getByText("ID1031")).toBeInTheDocument();
    expect(lists().at(-1)?.path).not.toContain("inStock");
    expect(testNavigation.location).toBe(
      "/catalogue/supplier-import?tab=review&stock=all",
    );
    // Nothing is written by a filter.
    expect(writes()).toEqual([]);

    await user.click(filter);
    await waitFor(() => expect(dataRows(table)).toHaveLength(8));
    expect(testNavigation.location).toBe(
      "/catalogue/supplier-import?tab=review",
    );
  });

  it("filters by a reason and keeps it in the address", async () => {
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: LINES });
    await user.click(
      await screen.findByRole("button", {
        name: /^Name under more than one SKU/,
      }),
    );
    await waitFor(() => expect(dataRows(table)).toHaveLength(2));
    expect(table).toHaveTextContent("ID1044");
    expect(table).toHaveTextContent("ID1045");
    expect(testNavigation.location).toBe(
      "/catalogue/supplier-import?tab=review&list=problem%3Aduplicate_name",
    );
    expect(
      api.calls.some((call) =>
        call.path.includes("state=review&problem=duplicate_name"),
      ),
    ).toBe(true);
  });
});

describe("one line", () => {
  it("saves what the name does not say, and only that", async () => {
    const item = lineOf("ID1007");
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const dialog = await openLine(user, AMBIGUOUS);
    // No pack size yet: the line cannot become a draft.
    expect(
      within(dialog).queryByRole("button", { name: "Create as draft" }),
    ).not.toBeInTheDocument();
    // The file states the buying price and the VAT rate itself.
    expect(within(dialog).getByLabelText(/^Buying price/)).toBeDisabled();
    expect(within(dialog).getByLabelText(/^VAT/)).toBeDisabled();
    // The supplier's category, expiry date and selling price have no field.
    expect(
      within(dialog).queryByLabelText(/category|expiry|selling/i),
    ).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/^Pack size/), "250");
    await user.click(
      within(dialog).getByRole("button", { name: "Save the line" }),
    );
    await waitFor(() =>
      expect(item.overrides).toEqual({
        packSize: { value: 250, unit: "g" },
      }),
    );
    expect(writes()).toEqual([
      {
        method: "PATCH",
        path: `/v1/admin/supply/items/${item.id}`,
        body: { packSize: { value: 250, unit: "g" } },
      },
    ]);

    // Complete now: it can be created as a draft, with its buying price.
    await user.click(
      await within(dialog).findByRole("button", { name: "Create as draft" }),
    );
    await waitFor(() => expect(item.state).toBe("linked"));
    expect(writes()[1]).toEqual({
      method: "POST",
      path: `/v1/admin/supply/items/${item.id}/resolve`,
      body: { as: "new" },
    });
    const product = db().products.find((entry) => entry.id === item.productId)!;
    expect(product.status).toBe("draft");
    expect(product.variants[0]?.supplierSku).toBe("ID1007");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("says that an article without a pack size will be sold by the piece", async () => {
    const item = lineOf("ID1038");
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const dialog = await openLine(user, BY_THE_PIECE);
    expect(dialog).toHaveTextContent(
      "Bakul · Topi · No pack size stated; will be sold by the piece (1 pc)",
    );
    // The piece is the API's reading: nothing is saved for it by the panel.
    expect(item.overrides).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("shows the supplier's wording of a size beside the pack size it gave", async () => {
    // Five bottles of 70 ml: the pack size is their content together.
    Object.assign(lineOf("ID1020"), {
      name: "Heera: 5x70ml Rose Water",
      title: "Rose Water",
      packSize: { value: 350, unit: "ml" },
    });
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const dialog = await openLine(user, "Heera: 5x70ml Rose Water");
    expect(dialog).toHaveTextContent("350 ml · supplier: 5x70ml");
    expect(dialog).not.toHaveTextContent("sold by the piece");
  });

  it("offers both decisions for a line that may be a new name", async () => {
    const item = lineOf("ID1050");
    const other = db().supplierItems.find(
      (entry) => entry.id === item.renameOf,
    )!;
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const dialog = await openLine(user, item.name);
    expect(
      within(dialog).getByRole("button", { name: "Create as draft" }),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", {
        name: `Same product as ${other.name}`,
      }),
    );
    await waitFor(() => expect(item.state).toBe("linked"));
    expect(writes()).toEqual([
      {
        method: "POST",
        path: `/v1/admin/supply/items/${item.id}/resolve`,
        body: { as: "same" },
      },
    ]);
    expect(item.variantId).toBe(other.variantId ?? item.variantId);
  });

  it("asks for a decision per line when a name stands under more than one SKU", async () => {
    const item = lineOf("ID1044");
    const target = db().products[14]!;
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    // Two lines carry the name: the one with this SKU is opened.
    const cell = await screen.findByText("ID1044");
    await user.click(
      within(cell.closest("tr")!).getByRole("button", {
        name: "Open the line Annam: 1kg Idli Rice",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(
      "The supplier lists this name under more than one SKU. Decide for each line what it is.",
    );
    expect(
      within(dialog).getByRole("button", { name: "Create as draft" }),
    ).toBeInTheDocument();
    // "Same product as …" through the search of the catalogue.
    await user.type(
      within(dialog).getByLabelText(/^Another pack size of the shop/),
      target.name.en,
    );
    const variant = target.variants[0]!;
    await user.click(
      await within(dialog).findByRole("button", {
        name: `Same product as ${target.name.en}, ${variant.packSize.label}`,
      }),
    );
    await waitFor(() => expect(item.state).toBe("linked"));
    expect(writes()).toEqual([
      {
        method: "POST",
        path: `/v1/admin/supply/items/${item.id}/resolve`,
        body: { as: "same", variantId: variant.id },
      },
    ]);
    expect(variant.supplierSku).toBe("ID1044");
  });

  it("offers one button for a second listing", async () => {
    const item = lineOf("ID1061");
    const other = db().supplierItems.find(
      (entry) => entry.id === item.renameOf,
    )!;
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const dialog = await openLine(user, item.name);
    expect(dialog).toHaveTextContent(
      `Second listing of ${other.name}; the shop follows that line`,
    );
    expect(
      within(dialog).queryByRole("button", { name: "Create as draft" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /^Same product as/ }),
    ).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Follow this line instead" }),
    );
    await waitFor(() => expect(item.state).toBe("linked"));
    expect(writes()[0]?.body).toEqual({ as: "same" });
    // The line the shop followed before waits as the second listing now.
    expect(other.state).toBe("review");
    expect(other.problems).toEqual(["duplicate_listing"]);
  });

  it("shows the API's sentence when a line belongs to a pack size already", async () => {
    const item = lineOf("ID1050");
    const { user } = renderPanel(<SupplierImportView />, { path: PAGE });
    const dialog = await openLine(user, item.name);
    // Another admin decided it in the meantime.
    item.state = "linked";
    await user.click(
      within(dialog).getByRole("button", { name: "Create as draft" }),
    );
    expect(
      await screen.findByText(
        /This line belongs to a pack size of the shop already/,
      ),
    ).toBeInTheDocument();
    // The list was read again: the line is not among the waiting ones.
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: `Open the line ${item.name}` }),
    ).not.toBeInTheDocument();
  });

  it("shows a line without its form and decisions to a role that only reads", async () => {
    const { user } = renderPanel(<SupplierImportView />, {
      path: PAGE,
      permissions: ["catalog.read"],
    });
    const dialog = await openLine(user, BY_THE_PIECE);
    expect(dialog).toHaveTextContent("No VAT rate");
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(expect.arrayContaining(["Close"]));
    expect(
      within(dialog).queryByRole("button", {
        name: /draft|Same product|Follow|Save/,
      }),
    ).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });
});
