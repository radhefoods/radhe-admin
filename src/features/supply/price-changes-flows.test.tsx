// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { visibleNavigation } from "@/components/shell/nav";
import { ProductView } from "@/features/catalogue/product-view";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { PriceChangesView } from "./price-changes-view";
import { UploadLists } from "./upload-lists";

// Catalogue → Supplier Price Changes (51), against the mock API: the list
// with its three tabs, the link to the product, and the status that only
// a person changes, one entry at a time. And the lists of an upload (52),
// which share the tabs and the control: new products, products back in
// stock, missing products, missing buying prices and its price changes.

const PAGE = "/catalogue/supplier-price-changes";
const PENDING = "Supplier price changes, pending, newest first";
const COMPLETED = "Supplier price changes, completed, newest first";
const ALL = "Supplier price changes, all, newest first";

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const statuses = () =>
  db().supplierPriceChanges.map((entry) => [entry.id, entry.status]);

/** The first pending entry of the demo data: a product that exists. */
function pendingEntry() {
  const entry = db().supplierPriceChanges.find(
    (candidate) =>
      candidate.status === "pending" &&
      candidate.supplierName === "India Gate: 1kg Basmati Rice",
  );
  if (!entry) throw new Error("The demo data has no such entry");
  return entry;
}

/** The table of the pending entries; a phone shows the same entries as cards beside it. */
const inPending = async () =>
  within(await screen.findByRole("table", { name: PENDING }));

const dataRows = (table: HTMLElement) =>
  within(table).getAllByRole("row").slice(1);

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the list", () => {
  it("opens on Pending, with exactly the four columns and the counts on the tabs", async () => {
    renderPanel(<PriceChangesView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: PENDING });
    const pending = db().supplierPriceChanges.filter(
      (entry) => entry.status === "pending",
    );
    await waitFor(() => expect(dataRows(table)).toHaveLength(pending.length));
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Product Name",
      "Old Supplier Price",
      "New Supplier Price",
      "Status",
    ]);
    expect(screen.getByRole("tab", { name: /^Pending\s*6$/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByRole("tab", { name: /^Completed\s*3$/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^All\s*9$/ })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Products whose supplier price changed in an import. Selling prices are not changed automatically: open the product, adjust what you want, then mark the entry as Completed.",
      ),
    ).toBeInTheDocument();
    // The page has no price field and nothing to apply.
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /apply/i }),
    ).not.toBeInTheDocument();
    expect(api.calls.some((call) => call.path.includes("status=pending"))).toBe(
      true,
    );
  });

  it("names the product with its pack size, links to it, and shows both prices and the status", async () => {
    const entry = pendingEntry();
    renderPanel(<PriceChangesView />, { path: PAGE });
    const link = await (
      await inPending()
    ).findByRole("link", {
      name: "Basmati Rice, 1 kg",
    });
    // A real link: it opens in a new tab like any other.
    expect(link).toHaveAttribute(
      "href",
      `/catalogue/products/${entry.productId}`,
    );
    const row = link.closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]).toHaveTextContent("RF-00001");
    expect(cells[0]).toHaveTextContent("Supplier SKU ID7001");
    expect(cells[0]).toHaveTextContent(/found on .+ in namaste_stock_.+\.csv/);
    expect(cells[1]).toHaveTextContent("€2.52");
    expect(cells[2]).toHaveTextContent("€2.64");
    expect(cells[3]).toHaveTextContent("Pending");
    expect(
      within(row).getByRole("button", { name: /^Mark as completed/ }),
    ).toBeInTheDocument();
  });

  it("shows the supplier's name without a link when the product is gone", async () => {
    renderPanel(<PriceChangesView />, { path: PAGE });
    const name = await (
      await inPending()
    ).findByText("Deep: 340g Mango Pickle Mild");
    const row = name.closest("tr")!;
    expect(within(row).queryByRole("link")).not.toBeInTheDocument();
    expect(row).toHaveTextContent("Product no longer exists");
    expect(row).toHaveTextContent("€1.89");
    expect(row).toHaveTextContent("€2.05");
  });

  it("says so when nothing is pending or completed", async () => {
    db().supplierPriceChanges.length = 0;
    const { user } = renderPanel(<PriceChangesView />, { path: PAGE });
    expect(
      await screen.findByText("No pending supplier price changes."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /^Completed/ }));
    expect(
      await screen.findByText("No completed supplier price changes yet."),
    ).toBeInTheDocument();
  });

  it("keeps the tab and the search in the address", async () => {
    const { user } = renderPanel(<PriceChangesView />, { path: PAGE });
    await screen.findByRole("table", { name: PENDING });
    await user.click(screen.getByRole("tab", { name: /^Completed/ }));
    await screen.findByRole("table", { name: COMPLETED });
    expect(testNavigation.location).toBe(`${PAGE}?tab=completed`);

    await user.click(screen.getByRole("tab", { name: /^All/ }));
    const table = await screen.findByRole("table", { name: ALL });
    await user.type(
      screen.getByRole("searchbox", {
        name: "Search the supplier price changes",
      }),
      "ID7002",
    );
    await waitFor(() => expect(dataRows(table)).toHaveLength(1));
    expect(table).toHaveTextContent("Basmati Rice, 5 kg");
    expect(testNavigation.location).toBe(`${PAGE}?tab=all&q=ID7002`);
  });

  it("opens on what the address says", async () => {
    renderPanel(<PriceChangesView />, {
      path: `${PAGE}?tab=completed&q=Poha`,
    });
    const table = await screen.findByRole("table", { name: COMPLETED });
    await waitFor(() => expect(dataRows(table)).toHaveLength(1));
    expect(table).toHaveTextContent("Poha Thick, 500 g");
    expect(table).toHaveTextContent(/by .+ on /);
  });
});

describe("the status", () => {
  it("is set by hand: Completed sends the status and nothing else, and the row moves", async () => {
    const entry = pendingEntry();
    const before = statuses();
    const { user } = renderPanel(<PriceChangesView />, { path: PAGE });
    const pending = await screen.findByRole("table", { name: PENDING });
    const link = await within(pending).findByRole("link", {
      name: "Basmati Rice, 1 kg",
    });
    // Nothing is marked by the page itself.
    expect(writes()).toEqual([]);
    expect(statuses()).toEqual(before);

    await user.click(
      within(link.closest("tr")!).getByRole("button", {
        name: /^Mark as completed/,
      }),
    );
    await waitFor(() =>
      expect(
        within(pending).queryByRole("link", { name: "Basmati Rice, 1 kg" }),
      ).not.toBeInTheDocument(),
    );
    expect(writes()).toEqual([
      {
        method: "PATCH",
        path: `/v1/admin/supply/price-changes/${entry.id}`,
        body: { status: "completed" },
      },
    ]);
    // Only this entry changed, and only its status.
    expect(statuses()).toEqual(
      before.map(([id, status]) => [
        id,
        id === entry.id ? "completed" : status,
      ]),
    );
    expect(entry.oldCost).toBe(252);
    expect(entry.newCost).toBe(264);
    expect(screen.getByRole("tab", { name: /^Pending\s*5$/ })).toBeVisible();

    await user.click(screen.getByRole("tab", { name: /^Completed\s*4$/ }));
    const completed = await screen.findByRole("table", { name: COMPLETED });
    const moved = await within(completed).findByRole("link", {
      name: "Basmati Rice, 1 kg",
    });
    const row = moved.closest("tr")!;
    expect(row).toHaveTextContent("Completed");
    expect(row).toHaveTextContent(/by .+ on /);

    // And back to Pending.
    await user.click(
      within(row).getByRole("button", { name: /^Mark as pending/ }),
    );
    await waitFor(() =>
      expect(
        within(completed).queryByRole("link", { name: "Basmati Rice, 1 kg" }),
      ).not.toBeInTheDocument(),
    );
    expect(writes()[1]).toEqual({
      method: "PATCH",
      path: `/v1/admin/supply/price-changes/${entry.id}`,
      body: { status: "pending" },
    });
    expect(entry.status).toBe("pending");
    expect(db().supplierPriceChanges).toHaveLength(before.length);
  });

  it("says so and reads the list again when the entry is gone", async () => {
    const entry = pendingEntry();
    const { user } = renderPanel(<PriceChangesView />, { path: PAGE });
    const link = await (
      await inPending()
    ).findByRole("link", {
      name: "Basmati Rice, 1 kg",
    });
    const all = db().supplierPriceChanges;
    all.splice(all.indexOf(entry), 1);
    await user.click(
      within(link.closest("tr")!).getByRole("button", {
        name: /^Mark as completed/,
      }),
    );
    expect(
      await screen.findByText("The status was not changed"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(screen.getByRole("table", { name: PENDING })).queryByRole(
          "link",
          { name: "Basmati Rice, 1 kg" },
        ),
      ).not.toBeInTheDocument(),
    );
  });

  it("does not change when the product is opened or saved", async () => {
    const entry = pendingEntry();
    const before = JSON.stringify(db().supplierPriceChanges);
    // Opening the product page asks nothing of the list.
    renderPanel(<ProductView />, {
      path: `/catalogue/products/${entry.productId}`,
      params: { id: entry.productId },
    });
    await screen.findAllByText(/RF-00001/);
    expect(
      api.calls.filter((call) => call.path.includes("/price-changes")),
    ).toEqual([]);
    // Saving the product, with another price, leaves every entry as it was.
    await api.request(
      "PATCH",
      `/v1/admin/products/${entry.productId}/variants/${entry.variantId}`,
      { regularPrice: 549 },
    );
    expect(JSON.stringify(db().supplierPriceChanges)).toBe(before);
  });
});

describe("the lists of an upload", () => {
  const TASKS = "/v1/admin/supply/tasks";
  const newest = () => db().supplierImports.at(-1)!;
  const tasks = (kind: string) =>
    db().supplierImportTasks.filter(
      (entry) => entry.importId === newest().id && entry.kind === kind,
    );
  const taskStatuses = () =>
    db().supplierImportTasks.map((entry) => [entry.id, entry.status]);
  /** The product and the pack size a line of the supplier's file belongs to. */
  function packOfTask(entry: { variantId: string | null }) {
    for (const product of db().products) {
      const variant = product.variants.find(
        (candidate) => candidate.id === entry.variantId,
      );
      if (variant) return { product, variant };
    }
    throw new Error("The demo data has no such pack size");
  }
  const labelOf = (entry: { variantId: string | null }) => {
    const { product, variant } = packOfTask(entry);
    return `${product.name.en}, ${variant.packSize.label}`;
  };
  const headersOf = (table: HTMLElement) =>
    within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
  const cellsOf = (table: HTMLElement, text: string) =>
    within(within(table).getByText(text).closest("tr")!)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
  const lists = () =>
    within(screen.getByRole("tablist", { name: "The lists of the upload" }));
  const tableOf = (kind: string, status = "pending") =>
    screen.findByRole("table", { name: `${kind}, ${status}, newest first` });

  it("shows the new products with their columns, and the pending number on every tab", async () => {
    const [first, done] = tasks("new_product");
    renderPanel(<UploadLists importId={newest().id} />);
    const table = await tableOf("New Products");
    await waitFor(() => expect(dataRows(table)).toHaveLength(3));
    for (const name of [
      /^New Products\s*3$/,
      /^Back in Stock\s*2$/,
      /^Missing Products\s*2$/,
      /^Missing Buying Price\s*2$/,
      /^Price Changes$/,
    ]) {
      expect(lists().getByRole("tab", { name })).toBeInTheDocument();
    }
    // Inside the list: what is pending, what is completed, and all of it.
    const status = within(
      screen.getByRole("tablist", { name: "New Products by status" }),
    );
    for (const name of [/^Pending\s*3$/, /^Completed\s*1$/, /^All\s*4$/]) {
      expect(status.getByRole("tab", { name })).toBeInTheDocument();
    }
    expect(headersOf(table)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Available stock",
      "Buying price",
      "Status",
    ]);
    // The list is asked of the API, for this upload and this kind.
    expect(
      api.calls.some(
        (call) =>
          call.path.startsWith(`${TASKS}?`) &&
          call.path.includes("kind=new_product") &&
          call.path.includes(`importId=${newest().id}`) &&
          call.path.includes("status=pending"),
      ),
    ).toBe(true);

    // A draft by now: its name with the pack size, linked to the product.
    const link = within(table).getByRole("link", { name: labelOf(first!) });
    expect(link).toHaveAttribute(
      "href",
      `/catalogue/products/${first!.productId}`,
    );
    const cells = cellsOf(table, first!.supplierSku!);
    expect(cells.slice(1, 4)).toEqual([
      first!.supplierSku,
      String(first!.supplierStock),
      `€${(first!.cost! / 100).toFixed(2)}`,
    ]);
    expect(cells[4]).toContain("Pending");
    // The one that is completed is not among the pending ones.
    expect(
      within(table).queryByText(done!.supplierSku!),
    ).not.toBeInTheDocument();

    // A line that still waits leads to the review list, on its Supplier SKU.
    expect(
      within(table).getByRole("link", {
        name: "Prestige: Idli Stand For 3 ltr Cooker (12 piece)",
      }),
    ).toHaveAttribute(
      "href",
      "/catalogue/supplier-import?tab=review&stock=all&q=ID1007",
    );
    // A line that is gone is plain text.
    const gone = within(table).getByText("Deep: 200g Khakhra Plain");
    expect(gone.closest("a")).toBeNull();
    expect(cellsOf(table, "ID6995").slice(1, 4)).toEqual([
      "ID6995",
      "6",
      "€1.45",
    ]);
    // Looking at a list writes nothing.
    expect(writes()).toEqual([]);
  });

  it("shows each of the other lists with its own columns", async () => {
    const { user } = renderPanel(<UploadLists importId={newest().id} />);
    await tableOf("New Products");

    await user.click(lists().getByRole("tab", { name: /^Back in Stock/ }));
    const back = await tableOf("Back in Stock");
    await waitFor(() => expect(dataRows(back)).toHaveLength(2));
    expect(headersOf(back)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Previous stock",
      "New stock",
      "Buying price",
      "Status",
    ]);
    const [fromNone, fromLess] = tasks("back_in_stock");
    expect(cellsOf(back, fromNone!.supplierSku!).slice(2, 4)).toEqual([
      "0",
      String(fromNone!.supplierStock),
    ]);
    // What the supplier wrote for less than none, as the number it is.
    expect(cellsOf(back, fromLess!.supplierSku!).slice(2, 4)).toEqual([
      "-3",
      String(fromLess!.supplierStock),
    ]);

    await user.click(lists().getByRole("tab", { name: /^Missing Products/ }));
    const missing = await tableOf("Missing Products");
    await waitFor(() => expect(dataRows(missing)).toHaveLength(2));
    expect(headersOf(missing)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Previous supplier stock",
      "Radhe Foods stock before the import",
      "Stock entered",
      "Stock now",
      "Status",
    ]);
    const lacked = tasks("missing_product")[1]!;
    expect(cellsOf(missing, lacked.supplierSku!).slice(2, 6)).toEqual([
      String(lacked.supplierStock),
      String(lacked.shopStock),
      String(lacked.enteredStock),
      String(packOfTask(lacked).variant.stock.quantity),
    ]);

    await user.click(
      lists().getByRole("tab", { name: /^Missing Buying Price/ }),
    );
    const costless = await tableOf("Missing Buying Price");
    await waitFor(() => expect(dataRows(costless)).toHaveLength(2));
    expect(headersOf(costless)).toEqual([
      "Product Name",
      "Supplier SKU",
      "Available stock",
      "Buying price entered",
      "Buying price now",
      "Status",
    ]);
    // Nothing was typed for this one, and it is no product yet: two dashes.
    expect(cellsOf(costless, "ID1020").slice(2, 5)).toEqual(["10", "–", "–"]);

    // The fifth list: the supplier price changes this upload found.
    await user.click(lists().getByRole("tab", { name: "Price Changes" }));
    const changes = await screen.findByRole("table", { name: PENDING });
    const found = db().supplierPriceChanges.filter(
      (entry) => entry.importId === newest().id && entry.status === "pending",
    );
    await waitFor(() => expect(dataRows(changes)).toHaveLength(found.length));
    expect(
      api.calls.some(
        (call) =>
          call.path.startsWith("/v1/admin/supply/price-changes?") &&
          call.path.includes(`importId=${newest().id}`),
      ),
    ).toBe(true);
    expect(writes()).toEqual([]);
  });

  it("is marked by hand: only the status is sent, the entry moves, and the counts follow", async () => {
    const entry = tasks("new_product")[0]!;
    const label = labelOf(entry);
    const before = taskStatuses();
    const product = JSON.stringify(packOfTask(entry).product);
    const { user, unmount } = renderPanel(
      <UploadLists importId={newest().id} />,
    );
    const pending = await tableOf("New Products");
    const link = await within(pending).findByRole("link", { name: label });
    // Nothing is marked by the list itself.
    expect(writes()).toEqual([]);
    expect(taskStatuses()).toEqual(before);

    await user.click(
      within(link.closest("tr")!).getByRole("button", {
        name: `Mark as completed: ${label}`,
      }),
    );
    await waitFor(() =>
      expect(
        within(pending).queryByRole("link", { name: label }),
      ).not.toBeInTheDocument(),
    );
    // The message names the entry (an earlier message may still be shown).
    expect(
      (await screen.findAllByText("Marked as completed")).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(writes()).toEqual([
      {
        method: "PATCH",
        path: `${TASKS}/${entry.id}`,
        body: { status: "completed" },
      },
    ]);
    // Only this entry changed, and only its status: the product is what it was.
    expect(taskStatuses()).toEqual(
      before.map(([id, status]) => [
        id,
        id === entry.id ? "completed" : status,
      ]),
    );
    expect(JSON.stringify(packOfTask(entry).product)).toBe(product);
    await waitFor(() =>
      expect(
        lists().getByRole("tab", { name: /^New Products\s*2$/ }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole("tab", { name: /^Pending\s*2$/ })).toBeVisible();

    await user.click(screen.getByRole("tab", { name: /^Completed\s*2$/ }));
    const completed = await tableOf("New Products", "completed");
    const moved = await within(completed).findByRole("link", { name: label });
    expect(moved.closest("tr")).toHaveTextContent("Completed");
    expect(moved.closest("tr")).toHaveTextContent(/by .+ on /);

    // After a reload the status is the one the API has: nothing was kept here.
    unmount();
    const again = renderPanel(<UploadLists importId={newest().id} />);
    const reloaded = await tableOf("New Products");
    await waitFor(() => expect(dataRows(reloaded)).toHaveLength(2));
    expect(
      within(reloaded).queryByRole("link", { name: label }),
    ).not.toBeInTheDocument();
    await again.user.click(
      screen.getByRole("tab", { name: /^Completed\s*2$/ }),
    );
    const row = (
      await within(await tableOf("New Products", "completed")).findByRole(
        "link",
        { name: label },
      )
    ).closest("tr")!;

    // And back to Pending.
    await again.user.click(
      within(row).getByRole("button", { name: `Mark as pending: ${label}` }),
    );
    await waitFor(() => expect(entry.status).toBe("pending"));
    expect(writes()[1]).toEqual({
      method: "PATCH",
      path: `${TASKS}/${entry.id}`,
      body: { status: "pending" },
    });
    expect(taskStatuses()).toEqual(before);
    expect(
      await screen.findByRole("tab", { name: /^Pending\s*3$/ }),
    ).toBeInTheDocument();
  });

  it("says so and reads the list again when the entry is gone", async () => {
    const entry = tasks("new_product")[0]!;
    const label = labelOf(entry);
    const { user } = renderPanel(<UploadLists importId={newest().id} />);
    const pending = await tableOf("New Products");
    const link = await within(pending).findByRole("link", { name: label });
    const all = db().supplierImportTasks;
    all.splice(all.indexOf(entry), 1);
    await user.click(
      within(link.closest("tr")!).getByRole("button", {
        name: `Mark as completed: ${label}`,
      }),
    );
    expect(
      (await screen.findAllByText("The status was not changed")).length,
    ).toBeGreaterThan(0);
    expect(writes()).toEqual([
      {
        method: "PATCH",
        path: `${TASKS}/${entry.id}`,
        body: { status: "completed" },
      },
    ]);
    await waitFor(() =>
      expect(
        within(pending).queryByRole("link", { name: label }),
      ).not.toBeInTheDocument(),
    );
  });

  it("is not changed by saving the product", async () => {
    const entry = tasks("new_product")[0]!;
    const before = JSON.stringify(db().supplierImportTasks);
    await api.request(
      "PATCH",
      `/v1/admin/products/${entry.productId}/variants/${entry.variantId}`,
      { regularPrice: 549 },
    );
    expect(JSON.stringify(db().supplierImportTasks)).toBe(before);
  });

  it("shows the status without its control to a role that only reads", async () => {
    renderPanel(<UploadLists importId={newest().id} />, {
      permissions: ["catalog.read"],
    });
    const table = await tableOf("New Products");
    await waitFor(() => expect(dataRows(table)).toHaveLength(3));
    expect(table).toHaveTextContent("Pending");
    expect(
      screen.queryByRole("button", { name: /^Mark as/ }),
    ).not.toBeInTheDocument();
  });
});

describe("what a role may do", () => {
  it("shows the status without its control to a role that only reads", async () => {
    renderPanel(<PriceChangesView />, {
      path: PAGE,
      permissions: ["catalog.read"],
    });
    const link = await (
      await inPending()
    ).findByRole("link", {
      name: "Basmati Rice, 1 kg",
    });
    expect(link.closest("tr")).toHaveTextContent("Pending");
    expect(
      screen.queryByRole("button", { name: /^Mark as/ }),
    ).not.toBeInTheDocument();
  });

  it("does not show the page, and asks nothing, without the catalogue", async () => {
    renderPanel(<PriceChangesView />, {
      path: PAGE,
      permissions: ["orders.read"],
    });
    expect(
      await screen.findByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(api.calls.filter((call) => call.path.includes("/supply/"))).toEqual(
      [],
    );
  });

  it("lists both pages in the menu with catalog.read, and not without", () => {
    const labels = (can: (permission: string) => boolean) =>
      visibleNavigation(can).flatMap((group) =>
        group.items.map((item) => `${group.label}: ${item.label}`),
      );
    const reader = labels((permission) => permission === "catalog.read");
    expect(reader).toContain("Catalogue: Supplier CSV Import");
    expect(reader).toContain("Catalogue: Supplier Price Changes");
    const other = labels((permission) => permission === "orders.read");
    expect(other).not.toContain("Catalogue: Supplier CSV Import");
    expect(other).not.toContain("Catalogue: Supplier Price Changes");
  });
});
