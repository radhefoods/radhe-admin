// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PageResult, ProductSummary } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { ProductNewView } from "./product-new-view";
import {
  PRODUCT_SECTIONS,
  sectionsWith,
  unsavedSections,
  type ProductSectionId,
} from "./product-sections";
import { ProductView } from "./product-view";

let api: TestApi;
let products: ProductSummary[];

// The page of a product is a long form with its panels.
vi.setConfig({ testTimeout: 30_000 });

const IDS = PRODUCT_SECTIONS.map((section) => section.id);

function product(name: string): ProductSummary {
  const found = products.find((entry) => entry.name.en === name);
  if (!found) throw new Error(`No product "${name}" in the demo data`);
  return found;
}

const record = (id: string) => {
  const found = api.mock.db().products.find((entry) => entry.id === id);
  if (!found) throw new Error(`No product ${id} in the mock`);
  return found;
};

const writes = () => api.calls.filter((call) => call.method !== "GET");

function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

const saveButton = () =>
  screen.getByText("Save changes", { selector: "button" });

/** The card of a section, by the id the "Jump to" links go to. */
function card(id: ProductSectionId): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`No section "${id}" on the page`);
  return found;
}

/** The header of a section: the button that opens and shuts it. */
function header(id: ProductSectionId): HTMLButtonElement {
  const found = card(id).querySelector<HTMLButtonElement>("h2 > button");
  if (!found) throw new Error(`The section "${id}" has no header button`);
  return found;
}

const isOpen = (id: ProductSectionId) =>
  header(id).getAttribute("aria-expanded") === "true";

/** What a section folds away. */
function content(id: ProductSectionId): HTMLElement {
  const found = document.getElementById(
    header(id).getAttribute("aria-controls") ?? "",
  );
  if (!found) throw new Error(`The section "${id}" has no content`);
  return found;
}

/** The line under the title of a section. */
const summary = (id: ProductSectionId) =>
  document.getElementById(header(id).getAttribute("aria-describedby") ?? "")
    ?.textContent ?? "";

const openOnes = () => IDS.filter(isOpen);

function renderProduct(id: string, permissions?: string[]) {
  return renderPanel(<ProductView />, {
    path: `/catalogue/products/${id}`,
    params: { id },
    permissions,
  });
}

/** The page of a product, once its form is there. */
async function openProduct(name: string, permissions?: string[]) {
  const item = product(name);
  const view = renderProduct(item.id, permissions);
  await waitFor(() => field("name.en"));
  return { ...view, item };
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  products = (
    await api.request<PageResult<ProductSummary>>(
      "GET",
      "/v1/admin/products?limit=100&sort=sku",
    )
  ).items;
  api.calls.length = 0;
});

describe("where the fields of the product form sit", () => {
  it("names the sections of the fields with a problem, in the order of the form", () => {
    expect(
      sectionsWith({ slug: {}, name: {}, variants: [], root: {} }),
    ).toEqual(["basics", "pack-sizes", "seo"]);
    expect(sectionsWith({})).toEqual([]);
  });

  it("counts a field as unsaved only where something in it changed", () => {
    expect(
      unsavedSections({
        name: { en: false, de: false },
        food: { origin: true },
        variants: [{ regularPrice: false }, { regularPrice: true }],
        tags: false,
      }),
    ).toEqual(["pack-sizes", "food"]);
  });
});

describe("the sections of the page of a product", () => {
  it("are all shut when the page opens, each with its name and a line about what it holds", async () => {
    await openProduct("Toor Dal");
    expect(openOnes()).toEqual([]);
    for (const { id, label } of PRODUCT_SECTIONS) {
      const region = card(id);
      expect(region).toHaveAccessibleName(label);
      expect(within(region).getByRole("heading", { level: 2 })).toBe(
        header(id).parentElement,
      );
      expect(header(id)).toHaveAccessibleName(label);
      // Folded away: there, and out of reach.
      expect(content(id)).toHaveAttribute("inert");
      expect(content(id)).not.toHaveAttribute("data-open");
      expect(summary(id)).not.toBe("");
    }
    expect(summary("basics")).toMatch(/^Toor Dal · /);
    expect(summary("pack-sizes")).toMatch(/1 kg.* · VAT 7 %$/);
    expect(summary("status")).toMatch(/^Active · Available/);
    expect(summary("texts")).toMatch(/^English \d of 4 · German \d of 4$/);
  });

  it("opens and shuts one by its header and leaves the others alone", async () => {
    const { user } = await openProduct("Toor Dal");
    await user.click(header("texts"));
    expect(openOnes()).toEqual(["texts"]);
    expect(content("texts")).not.toHaveAttribute("inert");
    expect(content("texts")).toHaveAttribute("data-open");

    await user.click(header("basics"));
    expect(openOnes()).toEqual(["basics", "texts"]);

    await user.click(header("texts"));
    expect(openOnes()).toEqual(["basics"]);
    expect(content("texts")).toHaveAttribute("inert");
  });

  it("keeps what was typed in a section that is shut, says that it is not saved, and saves it", async () => {
    const { user, item } = await openProduct("Toor Dal");
    await user.click(header("basics"));
    expect(
      within(header("basics")).queryByText("Unsaved"),
    ).not.toBeInTheDocument();
    await user.clear(field("brand"));
    await user.type(field("brand"), "Radhe Select");
    await user.click(header("basics"));

    expect(openOnes()).toEqual([]);
    expect(field("brand")).toHaveValue("Radhe Select");
    expect(within(header("basics")).getByText("Unsaved")).toBeInTheDocument();
    expect(
      within(header("texts")).queryByText("Unsaved"),
    ).not.toBeInTheDocument();
    // The line of the shut section follows what was typed.
    expect(summary("basics")).toMatch(/ · Radhe Select$/);

    await user.click(saveButton());
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `/v1/admin/products/${item.id}`,
          body: { brand: "Radhe Select" },
        },
      ]),
    );
    await waitFor(() =>
      expect(
        within(header("basics")).queryByText("Unsaved"),
      ).not.toBeInTheDocument(),
    );
    // Saving opens nothing.
    expect(openOnes()).toEqual([]);
  });

  it("opens the section of a field the form refuses, and can be shut again", async () => {
    const { user } = await openProduct("Toor Dal");
    await user.click(header("basics"));
    await user.clear(field("name.en"));
    await user.click(header("basics"));
    expect(openOnes()).toEqual([]);

    await user.click(saveButton());
    await waitFor(() => expect(openOnes()).toEqual(["basics"]));
    expect(field("name.en")).toHaveAttribute("aria-invalid", "true");
    expect(field("name.en")).toHaveFocus();
    expect(
      within(header("basics")).getByText("Needs attention"),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    // Shut by hand it stays shut, and its header keeps saying so …
    await user.click(header("basics"));
    expect(openOnes()).toEqual([]);
    expect(
      within(header("basics")).getByText("Needs attention"),
    ).toBeInTheDocument();
    // … until the next save that is refused.
    await user.click(saveButton());
    await waitFor(() => expect(openOnes()).toEqual(["basics"]));
  });

  it("opens the section of a field the API refuses", async () => {
    const { user, item } = await openProduct("Toor Dal");
    const taken = record(product("Basmati Rice").id).slug.en;
    await user.click(header("seo"));
    await user.clear(field("slug.en"));
    await user.type(field("slug.en"), taken);
    await user.click(header("seo"));
    expect(openOnes()).toEqual([]);

    await user.click(saveButton());
    await waitFor(() => expect(openOnes()).toEqual(["seo"]));
    expect(field("slug.en")).toHaveAttribute("aria-invalid", "true");
    expect(
      within(header("seo")).getByText("Needs attention"),
    ).toBeInTheDocument();
    expect(record(item.id).slug.en).not.toBe(taken);
  });

  it("opens the pack sizes when the API says something about one of them", async () => {
    const rice = product("Basmati Rice");
    const five = rice.variants.find((entry) => entry.packSize.label === "5 kg");
    if (!five) throw new Error("No 5 kg of Basmati Rice in the demo data");
    // A delivered order holds the pack size: the API will not remove it.
    const order = api.mock
      .db()
      .orders.find((entry) => entry.status === "delivered");
    const first = order?.items[0];
    if (!order || !first) throw new Error("No delivered order with an item");
    order.items.push({
      ...first,
      productId: rice.id,
      variantId: five.id,
      sku: five.sku,
    });

    const { user } = await openProduct("Basmati Rice");
    await user.click(header("pack-sizes"));
    await user.click(
      screen.getByRole("button", { name: "Remove the pack size 5 kg" }),
    );
    await user.click(header("pack-sizes"));
    expect(openOnes()).toEqual([]);

    await user.click(saveButton());
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Save and remove 5 kg",
      }),
    );
    await waitFor(() => expect(openOnes()).toEqual(["pack-sizes"]));
    expect(
      screen.getByText(
        "The pack size is part of an order and cannot be removed. Disable it instead.",
      ),
    ).toBeInTheDocument();
  });

  it("opens them all with one button and shuts them all again", async () => {
    const { user } = await openProduct("Toor Dal");
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(openOnes()).toEqual(IDS);
    // One shut by hand: the button offers to open the rest again.
    await user.click(header("food"));
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(openOnes()).toEqual(IDS);

    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(openOnes()).toEqual([]);
    expect(
      screen.getByRole("button", { name: "Expand all" }),
    ).toBeInTheDocument();
  });

  it("opens a section that is jumped to", async () => {
    const { user } = await openProduct("Toor Dal");
    const jump = screen.getByRole("navigation", {
      name: "Parts of this page",
    });
    const link = within(jump).getByRole("link", { name: "Food information" });
    expect(link).toHaveAttribute("href", "#food");
    await user.click(link);
    expect(openOnes()).toEqual(["food"]);
    // A part beside the form has nothing to open.
    await user.click(within(jump).getByRole("link", { name: "Stock" }));
    expect(openOnes()).toEqual(["food"]);
  });

  it("lets a role that may only read open a section and look at it", async () => {
    const { user } = await openProduct("Toor Dal", ["catalog.read"]);
    expect(openOnes()).toEqual([]);
    expect(header("basics")).toBeEnabled();
    await user.click(header("basics"));
    expect(openOnes()).toEqual(["basics"]);
    expect(field("name.en")).toBeDisabled();
    expect(
      within(card("basics")).getByRole("group", { name: "Basics" }),
    ).toBeDisabled();
  });
});

describe("the sections of the page of a new product", () => {
  it("are all shut, and the ones with something missing open when the product is created", async () => {
    const { user } = renderPanel(<ProductNewView />, {
      path: "/catalogue/products/new",
    });
    const create = await screen.findByText("Create product", {
      selector: "button",
    });
    expect(openOnes()).toEqual([]);
    expect(summary("basics")).toBe("No name yet · No category yet");
    expect(summary("food")).toBe("Nothing filled in yet");
    // Nothing is called unsaved on a product that does not exist yet.
    await user.click(header("basics"));
    await user.type(field("brand"), "Radhe");
    expect(
      within(header("basics")).queryByText("Unsaved"),
    ).not.toBeInTheDocument();
    await user.click(header("basics"));

    await user.click(create);
    await waitFor(() => expect(openOnes()).toEqual(["basics", "pack-sizes"]));
    expect(field("name.en")).toHaveFocus();
    expect(field("brand")).toHaveValue("Radhe");
    expect(writes()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(openOnes()).toEqual(IDS);
  });
});
