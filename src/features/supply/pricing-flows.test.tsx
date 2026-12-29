// @vitest-environment jsdom
import { configure, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  marginOfPrice,
  priceFromCost as mockPrice,
} from "../../../mocks/pricing.ts";
import { CategoriesView } from "@/features/catalogue/categories-view";
import { ProductNewView } from "@/features/catalogue/product-new-view";
import { ProductView } from "@/features/catalogue/product-view";
import { OrderCostsSection } from "@/features/settings/order-costs-section";
import { PricingSection } from "@/features/settings/pricing-section";
import { SettingsFrame } from "@/features/settings/settings-frame";
import type { PriceRule } from "@/lib/api/types";
import { formatExact, formatFine } from "@/features/finance/profit-format";
import { formatMoney } from "@/lib/format/money";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";

// The pages of a product and of the settings are long, and the machine may
// be busy with other work.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 40_000 });

let api: TestApi;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

const SHOP: PriceRule = { fulfilmentPercent: 10, marginPercent: 40 };

/** What the form asked the price calculation: a question, nothing is saved by it. */
const calculations = () =>
  api.calls.filter((call) => call.path.endsWith("/price-calculation"));

const writes = () =>
  api.calls.filter(
    (call) => call.method !== "GET" && !calculations().includes(call),
  );

function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

/** A product of the demo data as the mock stores it. */
function record(name: string) {
  const found = api.mock.db().products.find((entry) => entry.name.en === name);
  if (!found) throw new Error(`No product "${name}" in the demo data`);
  return found;
}

function renderPricing(permissions?: string[]) {
  return renderPanel(
    <SettingsFrame>
      <PricingSection />
    </SettingsFrame>,
    { path: "/settings/pricing", permissions },
  );
}

function renderProduct(name: string) {
  const { id } = record(name);
  return renderPanel(<ProductView />, {
    path: `/catalogue/products/${id}`,
    params: { id },
  });
}

/** The row of a pack size in the form of a product. */
function packRow(label: string): HTMLElement {
  const table = screen.getByRole("list", { name: "Pack sizes" });
  const row = Array.from(table.children).find(
    (child) => child.getAttribute("aria-label") === label,
  );
  if (!(row instanceof HTMLElement)) throw new Error(`No pack size ${label}`);
  return row;
}

/** The amount next to a label of one of the lists of the pricing block. */
function valueOf(list: HTMLElement, label: string | RegExp): string {
  const term = within(list).getByText(label, { selector: "dt" });
  return term.closest("div")?.querySelector("dd")?.textContent ?? "";
}

describe("Settings: pricing and supplier", () => {
  it("shows the rule of the shop with an example that follows the inputs", async () => {
    const { user } = renderPricing();
    await screen.findByRole("button", { name: "Save the pricing" });
    expect(field("fulfilmentPercent")).toHaveValue("10");
    expect(field("marginPercent")).toHaveValue("40");
    expect(field("safetyUnits")).toHaveValue("5");
    // Nothing of the rule of before is on the page.
    expect(document.querySelector('[name="extraPercent"]')).toBeNull();
    expect(document.querySelector('[name="extraAmount"]')).toBeNull();
    expect(document.querySelector('[name="markupPercent"]')).toBeNull();
    expect(
      screen.getByText(
        /Fulfilment and margin are shares of the result: price without VAT = buying price ÷ \(1 − fulfilment\) ÷ \(1 − margin\)\./,
      ),
    ).toBeInTheDocument();

    // The owner's example: 100.00 → 111.11 → 185.18 → 198.14 at 7 %.
    const example = screen.getByLabelText("Example of a calculated price");
    expect(
      [...example.querySelectorAll("dt")].map((term) => [
        term.textContent,
        term.closest("div")?.querySelector("dd")?.textContent,
      ]),
    ).toEqual([
      ["Buying price", "€100.00"],
      ["Fulfilment (10 %)", "€11.11"],
      ["Buying cost without VAT", "€111.11"],
      ["VAT of the supplier (7 %)", "€7.78"],
      ["Paid to the supplier", "€118.89"],
      ["Margin (40 %)", "€74.07"],
      ["Price without VAT", "€185.18"],
      ["VAT (7 %)", "€12.96"],
      ["Selling price", "€198.14"],
      ["VAT to pay", "€5.18"],
    ]);

    await user.clear(field("marginPercent"));
    await user.type(field("marginPercent"), "50");
    const typed = mockPrice(10_000, { ...SHOP, marginPercent: 50 }, 700);
    const now = screen.getByLabelText("Example of a calculated price");
    // Half of the price without VAT is the margin.
    expect(valueOf(now, "Margin (50 %)")).toBe("€111.11");
    expect(valueOf(now, "Price without VAT")).toBe("€222.22");
    expect(valueOf(now, "Selling price")).toBe(formatMoney(typed.price));
    expect(writes()).toEqual([]);
  });

  it("asks before a changed rule is saved, and says how many prices changed", async () => {
    const masala = record("Garam Masala").variants[0]!;
    expect(masala.priceMode).toBe("auto");
    const before = masala.regularPrice;
    const byHand = record("Basmati Rice").variants[0]!;
    const byHandPrice = byHand.regularPrice;

    const { user } = renderPricing();
    const save = await screen.findByRole("button", {
      name: "Save the pricing",
    });
    await user.clear(field("marginPercent"));
    await user.type(field("marginPercent"), "45");
    await user.click(save);

    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Change the price rule of the shop?",
      }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Margin").nextSibling).toHaveTextContent(
      "40 % → 45 %",
    );
    // Only what changed is listed.
    expect(within(dialog).queryByText("Fulfilment")).toBeNull();
    expect(writes()).toEqual([]);

    await user.click(
      within(dialog).getByRole("button", {
        name: "Save and recalculate the prices",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    // The brand list is not sent: it stays as it is.
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/supply/settings",
      body: {
        safetyUnits: 5,
        pricing: { fulfilmentPercent: 10, marginPercent: 45 },
        publishCheck: true,
      },
    });
    // The three demo products whose price follows the buying price.
    expect(
      await screen.findByText("3 calculated prices changed."),
    ).toBeInTheDocument();
    expect(masala.regularPrice).toBe(
      mockPrice(masala.cost!, { ...SHOP, marginPercent: 45 }, 700).price,
    );
    expect(masala.regularPrice).not.toBe(before);
    // A price set by hand stays.
    expect(byHand.regularPrice).toBe(byHandPrice);
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("saves the safety buffer and the check before activation without asking", async () => {
    const { user } = renderPricing();
    const save = await screen.findByRole("button", {
      name: "Save the pricing",
    });
    await user.clear(field("safetyUnits"));
    await user.type(field("safetyUnits"), "8");
    await user.click(
      screen.getByRole("switch", { name: "Check before activation" }),
    );
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(writes()[0]?.body).toEqual({
      safetyUnits: 8,
      pricing: SHOP,
      publishCheck: false,
    });
    expect(
      await screen.findByText("No calculated price changed."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Applies from the next upload of the supplier's file/),
    ).toBeInTheDocument();
  });

  it("does not send a value the API would refuse", async () => {
    const { user } = renderPricing();
    const save = await screen.findByRole("button", {
      name: "Save the pricing",
    });
    // A share of 100 % has no price.
    await user.clear(field("marginPercent"));
    await user.type(field("marginPercent"), "100");
    await user.click(save);
    expect(
      await screen.findByText("A margin must be below 100 %."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The example follows once both values are complete."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.clear(field("marginPercent"));
    await user.type(field("marginPercent"), "40.123");
    await user.click(save);
    expect(
      await screen.findByText(
        "A percentage from 0 to 99.99 with at most two decimals. Example: 40",
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("saves the brand list by itself, with the rule as it is saved", async () => {
    const { user } = renderPricing();
    const save = await screen.findByRole("button", {
      name: "Save the brand list",
    });
    expect(save).toBeDisabled();
    expect(screen.getByLabelText("Prefix of AB")).toHaveValue("AB");
    expect(screen.getByLabelText("Brand of AB")).toHaveValue("AliBaba");
    // An empty brand says the prefix is not a brand.
    expect(screen.getByLabelText("Brand of NW Pooja")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Add a prefix" }));
    await user.type(screen.getByLabelText("Prefix of the new prefix"), "ab");
    expect(
      screen.getByText("This prefix is in the list already."),
    ).toBeInTheDocument();
    expect(save).toBeDisabled();

    const prefix = screen.getByLabelText("Prefix of ab");
    await user.clear(prefix);
    await user.type(prefix, "Hald");
    await user.type(screen.getByLabelText("Brand of Hald"), "Haldiram");
    await user.click(screen.getByRole("button", { name: "Remove KRG" }));
    expect(save).toBeEnabled();
    await user.click(save);

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/supply/settings",
      body: {
        safetyUnits: 5,
        pricing: SHOP,
        brands: [
          { prefix: "Hald", name: "Haldiram" },
          { prefix: "AB", name: "AliBaba" },
          { prefix: "Britania", name: "Britannia" },
          { prefix: "NW Pooja", name: "" },
        ],
      },
    });
    expect(await screen.findByText("Brand list saved")).toBeInTheDocument();
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("is read-only for a role that may only read the catalogue, with its tab alone", async () => {
    renderPricing(["catalog.read"]);
    const save = await screen.findByRole("button", {
      name: "Save the pricing",
    });
    expect(save).toBeDisabled();
    expect(field("marginPercent")).toBeDisabled();
    expect(
      screen.getAllByLabelText(
        'Your role does not include "Catalogue: manage".',
      ).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "Add a prefix" }),
    ).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", {
      name: "Sections of the shop settings",
    });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/settings/pricing"]);
    expect(api.calls.map((call) => call.path)).toEqual([
      "/v1/admin/supply/settings",
    ]);
  });

  it("stays shut without the right to read the catalogue", async () => {
    renderPricing(["settings.read", "finance.read"]);
    expect(
      await screen.findByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(
      api.calls.some((call) => call.path.startsWith("/v1/admin/supply")),
    ).toBe(false);
  });

  it("is linked from the order costs", async () => {
    renderPanel(
      <SettingsFrame>
        <OrderCostsSection />
      </SettingsFrame>,
      { path: "/settings/order-costs" },
    );
    await screen.findByRole("button", { name: "Save the order costs" });
    // The sentence under the form, not the tab of the same name.
    const sentence = screen
      .getByText(/Product prices are calculated on the page/)
      .closest("li") as HTMLElement;
    expect(
      within(sentence).getByRole("link", { name: "Pricing & supplier" }),
    ).toHaveAttribute("href", "/settings/pricing");
  });
});

describe("the pricing of a product", () => {
  it("shows how the price of a pack size is calculated and what it earns", async () => {
    const masala = record("Garam Masala").variants[0]!;
    const steps = mockPrice(masala.cost!, SHOP, 700);
    expect(steps.price).toBe(masala.regularPrice);
    renderProduct("Garam Masala");
    const panel = await screen.findByRole("region", { name: "Pricing" });
    const calculation = await within(panel).findByLabelText(
      "How the price is calculated",
    );
    expect(
      within(panel).getByText("Follows the buying price"),
    ).toBeInTheDocument();
    // Every step in its order, with the figures the API answers.
    expect(
      [...calculation.querySelectorAll("dt")].map((term) => [
        term.textContent,
        term.closest("div")?.querySelector("dd")?.textContent,
      ]),
    ).toEqual([
      ["Buying price", formatExact(steps.cost)],
      ["Fulfilment (10 %, the shop)", formatExact(steps.fulfilment)],
      ["Buying cost without VAT", formatExact(steps.buyingTotal)],
      [
        "VAT of the supplier (7 %, the rate of the product)",
        formatExact(steps.supplierVat),
      ],
      ["Paid to the supplier", formatExact(steps.supplierPayment)],
      ["Margin (40 %, the shop)", formatExact(steps.margin)],
      ["Price without VAT", formatExact(steps.net)],
      ["VAT (7 %)", formatExact(steps.vat)],
      ["Calculated price", formatMoney(masala.regularPrice)],
    ]);
    const earns = within(panel).getByLabelText(
      "What customers pay and what it earns",
    );
    expect(valueOf(earns, "Customers pay now")).toBe(
      formatMoney(masala.regularPrice),
    );
    // 40 % of the price without VAT, give or take the rounding to the cent.
    expect(valueOf(earns, "Margin really made")).toMatch(/^(39|40)(\.\d+)? %$/);
    expect(valueOf(earns, "VAT to pay")).toBe(formatFine(steps.netVat));
    // The markup on the costs is not shown any more.
    expect(within(earns).queryByText(/markup/i)).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("says when a price is set by hand, and when no buying price is known", async () => {
    const view = renderProduct("Basmati Rice");
    let panel = await screen.findByRole("region", { name: "Pricing" });
    expect(
      await within(panel).findByText("Price set by hand"),
    ).toBeInTheDocument();
    view.unmount();

    renderProduct("Jaggery Powder");
    panel = await screen.findByRole("region", { name: "Pricing" });
    expect(
      await within(panel).findByText(/No buying price is known/),
    ).toBeInTheDocument();
    expect(
      within(panel).queryByLabelText("How the price is calculated"),
    ).toBeNull();
  });

  it("lets a product set its own margin, and the calculated price follows", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { user } = renderProduct("Garam Masala");
    const panel = await screen.findByRole("region", { name: "Pricing" });
    const form = await within(panel).findByRole("form", {
      name: "Price rule of this product",
    });
    // Under an empty field: what counts instead, and who sets it.
    expect(
      await within(form).findByText("Empty: 40 % from the shop."),
    ).toBeInTheDocument();
    const save = within(form).getByRole("button", {
      name: "Save the price rule",
    });
    expect(save).toBeDisabled();

    await user.type(field("marginPercent"), "50");
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}`,
      body: { pricing: { marginPercent: 50 } },
    });
    const price = mockPrice(
      masala.cost!,
      { ...SHOP, marginPercent: 50 },
      700,
    ).price;
    expect(masala.regularPrice).toBe(price);
    // The block is loaded again with the product.
    await waitFor(() =>
      expect(
        valueOf(
          within(panel).getByLabelText("How the price is calculated"),
          "Margin (50 %, this product)",
        ),
      ).not.toBe(""),
    );
    expect(
      valueOf(
        within(panel).getByLabelText("How the price is calculated"),
        "Calculated price",
      ),
    ).toBe(formatMoney(price));

    // Emptied again: the override is removed with `null`.
    api.calls.length = 0;
    await user.clear(field("marginPercent"));
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ pricing: null });
    expect(product.pricing).toBeNull();
  });

  it("does not store a value that only repeats the shop", async () => {
    const product = record("Garam Masala");
    const { user } = renderProduct("Garam Masala");
    const panel = await screen.findByRole("region", { name: "Pricing" });
    const form = await within(panel).findByRole("form", {
      name: "Price rule of this product",
    });
    await within(form).findByText("Empty: 40 % from the shop.");
    const save = within(form).getByRole("button", {
      name: "Save the price rule",
    });

    // The value of the shop, typed: the field says that it is not kept.
    await user.type(field("marginPercent"), "40");
    expect(
      await within(form).findByText(
        "The same as the shop: it is not stored, and the value keeps following.",
      ),
    ).toBeInTheDocument();
    await user.click(save);
    expect(await screen.findByText("Nothing to save")).toBeInTheDocument();
    expect(writes()).toEqual([]);
    expect(product.pricing).toBeNull();

    // With a value of its own next to it, only that one is sent.
    await user.type(field("marginPercent"), "40");
    await user.type(field("fulfilmentPercent"), "12");
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      pricing: { fulfilmentPercent: 12 },
    });
    expect(product.pricing).toEqual({ fulfilmentPercent: 12 });
  });
});

describe("the buying price and the price mode of a pack size", () => {
  const saveButton = () =>
    screen.getByText("Save changes", { selector: "button" });

  it("hands a price set by hand to the calculation, without sending a price", async () => {
    const product = record("Basmati Rice");
    const one = product.variants.find(
      (entry) => entry.packSize.label === "1 kg",
    )!;
    expect(one.priceMode).toBe("manual");
    const { user } = renderProduct("Basmati Rice");
    await waitFor(() => field("variants.0.regularPrice"));
    const row = packRow("1 kg");
    expect(field("variants.0.regularPrice")).not.toHaveAttribute("readonly");

    await user.click(
      within(row).getByRole("switch", {
        name: "Price follows the buying price",
      }),
    );
    // The price follows the calculation now, and can still be typed.
    expect(field("variants.0.regularPrice")).not.toHaveAttribute("readonly");
    const price = mockPrice(one.cost!, SHOP, 700).price;
    expect(
      await within(row).findByText(
        `Calculated. After saving: about ${formatMoney(price)}.`,
      ),
    ).toBeInTheDocument();

    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${one.id}`,
      body: { priceMode: "auto" },
    });
    expect(one.regularPrice).toBe(price);
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue(
        (price / 100).toFixed(2),
      ),
    );
  });

  it("sends a new buying price alone, and the API calculates the price", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.cost"));
    expect(field("variants.0.regularPrice")).not.toHaveAttribute("readonly");

    await user.clear(field("variants.0.cost"));
    await user.type(field("variants.0.cost"), "1.50");
    const price = mockPrice(150, SHOP, 700).price;
    expect(
      await screen.findByText(
        `Calculated. After saving: about ${formatMoney(price)}.`,
      ),
    ).toBeInTheDocument();
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${masala.id}`,
      body: { cost: 150 },
    });
    expect(masala.regularPrice).toBe(price);
  });

  it("takes the pack size back from the calculation with the price as typed", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.cost"));
    await user.click(
      screen.getByRole("switch", { name: "Price follows the buying price" }),
    );
    expect(field("variants.0.regularPrice")).not.toHaveAttribute("readonly");
    await user.clear(field("variants.0.regularPrice"));
    await user.type(field("variants.0.regularPrice"), "3.49");
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      priceMode: "manual",
      regularPrice: 349,
    });
    expect(masala.priceMode).toBe("manual");
    expect(masala.regularPrice).toBe(349);
  });

  it("creates a pack size whose price is calculated from its buying price", async () => {
    const { user } = renderPanel(<ProductNewView />, {
      path: "/catalogue/products/new",
    });
    await screen.findByText("Create product", { selector: "button" });
    await user.type(field("name.en"), "Fennel Seeds");
    const select = document.querySelector<HTMLSelectElement>(
      '[name="categoryId"]',
    );
    const option = select?.options[1];
    if (!select || !option) throw new Error("No category to choose");
    await user.selectOptions(select, option.value);
    await user.type(field("variants.0.packSize.value"), "100");
    await user.type(field("vatRate"), "7");
    await user.type(field("variants.0.cost"), "1.38");
    await user.click(
      screen.getByRole("switch", { name: "Price follows the buying price" }),
    );
    // The rule of the shop: 1.38 at 7 % gives 1.53, then 2.55, then 2.73.
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue("2.73"),
    );
    expect(field("variants.0.regularPrice")).toHaveAttribute("readonly");

    await user.click(
      screen.getByText("Create product", { selector: "button" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    const body = writes()[0]?.body as { variants: unknown[] };
    expect(body.variants).toEqual([
      {
        packSize: { value: 100, unit: "g" },
        regularPrice: 273,
        cost: 138,
        priceMode: "auto",
      },
    ]);
    const created = record("Fennel Seeds").variants[0]!;
    expect(created.priceMode).toBe("auto");
    expect(created.cost).toBe(138);
    expect(created.regularPrice).toBe(273);
  });
});

describe("the price rule of a category", () => {
  it("sets a margin and the kind of goods for a category, and the prices below follow", async () => {
    const category = api.mock
      .db()
      .categories.find((entry) => entry.name.en === "Ground Spices");
    if (!category) throw new Error("No category Ground Spices");
    const masala = record("Garam Masala").variants[0]!;
    expect(record("Garam Masala").categoryId).toBe(category.id);

    const { user } = renderPanel(<CategoriesView />);
    await user.click(
      await screen.findByRole("button", { name: "Actions for Ground Spices" }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    const section = within(dialog).getByRole("region", {
      name: "Prices and kind of goods",
    });
    expect(
      await within(section).findByText("Empty: 40 % from the shop."),
    ).toBeInTheDocument();
    await user.type(field("pricing.marginPercent"), "45");
    await user.click(
      within(section).getByRole("switch", { name: "Goods that are not food" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/categories/${category.id}`,
      body: { nonFood: true, pricing: { marginPercent: 45 } },
    });
    expect(category.nonFood).toBe(true);
    expect(category.pricing).toEqual({ marginPercent: 45 });
    expect(masala.regularPrice).toBe(
      mockPrice(masala.cost!, { ...SHOP, marginPercent: 45 }, 700).price,
    );
    expect(
      await screen.findByText(
        "The prices below it that follow a buying price were calculated again.",
      ),
    ).toBeInTheDocument();
  });
});

describe("the price rule of a pack size", () => {
  const saveButton = () =>
    screen.getByText("Save changes", { selector: "button" });

  /** A field of the price rule in the row of a pack size. */
  function ruleField(row: HTMLElement, name: string): HTMLInputElement {
    const found = row.querySelector<HTMLInputElement>(
      `[name$=".priceRule.${name}"]`,
    );
    if (!found) throw new Error(`No field "${name}" in the row`);
    return found;
  }

  it("lets a pack size set its own fulfilment and margin, and its price follows", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    expect(masala.priceRule).toBeNull();
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.priceRule.marginPercent"));
    const row = packRow(masala.packSize.label);
    // Under an empty field: what the pack size follows, and who sets it.
    expect(
      await within(row).findByText("Empty: 40 % from the shop."),
    ).toBeInTheDocument();
    expect(
      within(row).getByText("Empty: 10 % from the shop."),
    ).toBeInTheDocument();
    expect(within(row).queryByText("Own price rule")).toBeNull();
    expect(
      within(row).queryByRole("button", { name: /Follow the product/ }),
    ).toBeNull();

    await user.type(ruleField(row, "fulfilmentPercent"), "12");
    await user.type(ruleField(row, "marginPercent"), "30");
    const own = { fulfilmentPercent: 12, marginPercent: 30 };
    const price = mockPrice(masala.cost!, own, 700).price;
    expect(price).not.toBe(masala.regularPrice);
    // The API answers the price the typed margin gives: it stands in the field.
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue(
        (price / 100).toFixed(2),
      ),
    );
    expect(calculations().at(-1)?.body).toEqual({ priceRule: own });
    expect(writes()).toEqual([]);

    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    // The rule alone: no price is sent for a pack size in auto.
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${masala.id}`,
      body: { priceRule: { fulfilmentPercent: 12, marginPercent: 30 } },
    });
    expect(masala.priceRule).toEqual({
      fulfilmentPercent: 12,
      marginPercent: 30,
    });
    expect(masala.regularPrice).toBe(price);
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue(
        (price / 100).toFixed(2),
      ),
    );
    expect(
      await within(packRow(masala.packSize.label)).findByText("Own price rule"),
    ).toBeInTheDocument();

    // The pricing block is loaded again and names the pack size as the source.
    const panel = screen.getByRole("region", { name: "Pricing" });
    await waitFor(() =>
      expect(
        valueOf(
          within(panel).getByLabelText("How the price is calculated"),
          "Margin (30 %, this pack size)",
        ),
      ).not.toBe(""),
    );
    const calculation = within(panel).getByLabelText(
      "How the price is calculated",
    );
    expect(valueOf(calculation, "Fulfilment (12 %, this pack size)")).not.toBe(
      "",
    );
    expect(valueOf(calculation, "Calculated price")).toBe(formatMoney(price));
    expect(within(panel).getByText("Own price rule")).toBeInTheDocument();

    // "Follow the product" empties the two fields; saving removes the rule.
    api.calls.length = 0;
    await user.click(
      within(packRow(masala.packSize.label)).getByRole("button", {
        name: `Follow the product: ${masala.packSize.label}`,
      }),
    );
    expect(field("variants.0.priceRule.fulfilmentPercent")).toHaveValue("");
    expect(field("variants.0.priceRule.marginPercent")).toHaveValue("");
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ priceRule: null });
    expect(masala.priceRule).toBeNull();
    expect(masala.regularPrice).toBe(mockPrice(masala.cost!, SHOP, 700).price);
    await waitFor(() =>
      expect(
        within(packRow(masala.packSize.label)).queryByText("Own price rule"),
      ).toBeNull(),
    );
  });

  it("says that the rule of a price set by hand only changes the profit shown", async () => {
    const product = record("Basmati Rice");
    const big = product.variants.find(
      (entry) => entry.packSize.label === "10 kg",
    )!;
    expect(big.priceMode).toBe("manual");
    expect(big.priceRule).toEqual({ fulfilmentPercent: 12, marginPercent: 30 });
    const priceBefore = big.regularPrice;

    const { user } = renderProduct("Basmati Rice");
    await waitFor(() => field("variants.0.priceRule.marginPercent"));
    const row = packRow("10 kg");
    expect(within(row).getByText("Own price rule")).toBeInTheDocument();
    expect(ruleField(row, "fulfilmentPercent")).toHaveValue("12");
    expect(ruleField(row, "marginPercent")).toHaveValue("30");
    // The fields of the rule of before are gone from the row.
    expect(row.querySelector('[name$=".priceRule.extraPercent"]')).toBeNull();
    expect(row.querySelector('[name$=".priceRule.extraAmount"]')).toBeNull();
    expect(
      within(row).getByText(
        "The price of this pack size is set by hand. Its rule does not change the price, only the profit shown.",
      ),
    ).toBeInTheDocument();
    // The other pack sizes follow the product and say nothing of the kind.
    expect(within(packRow("1 kg")).queryByText("Own price rule")).toBeNull();
    expect(
      within(packRow("1 kg")).queryByText(/Its rule does not change the price/),
    ).toBeNull();

    // The pricing block shows the rule of the pack size that is chosen.
    const panel = await screen.findByRole("region", { name: "Pricing" });
    await within(panel).findByLabelText("How the price is calculated");
    expect(within(panel).queryByText("Own price rule")).toBeNull();
    await user.selectOptions(within(panel).getByLabelText("Pack size"), big.id);
    const calculation = await within(panel).findByLabelText(
      "How the price is calculated",
    );
    expect(valueOf(calculation, "Fulfilment (12 %, this pack size)")).not.toBe(
      "",
    );
    expect(valueOf(calculation, "Margin (30 %, this pack size)")).not.toBe("");
    expect(within(panel).getByText("Own price rule")).toBeInTheDocument();
    expect(
      within(panel).getByText(/its price is set by\s+hand/),
    ).toBeInTheDocument();

    // One value emptied: the value the pack size keeps is sent, the price stays.
    await user.clear(ruleField(row, "marginPercent"));
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${big.id}`,
      body: { priceRule: { fulfilmentPercent: 12 } },
    });
    expect(big.priceRule).toEqual({ fulfilmentPercent: 12 });
    expect(big.regularPrice).toBe(priceBefore);
    expect(big.priceMode).toBe("manual");
  });

  it("creates a pack size with a rule of its own, priced by it", async () => {
    const { user } = renderPanel(<ProductNewView />, {
      path: "/catalogue/products/new",
    });
    await screen.findByText("Create product", { selector: "button" });
    await user.type(field("name.en"), "Fennel Seeds");
    const select = document.querySelector<HTMLSelectElement>(
      '[name="categoryId"]',
    );
    const option = select?.options[1];
    if (!select || !option) throw new Error("No category to choose");
    await user.selectOptions(select, option.value);
    await user.type(field("variants.0.packSize.value"), "100");
    await user.type(field("vatRate"), "7");
    await user.type(field("variants.0.cost"), "1.38");
    await user.click(
      screen.getByRole("switch", { name: "Price follows the buying price" }),
    );
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue("2.73"),
    );
    await user.type(field("variants.0.priceRule.marginPercent"), "45");
    const price = mockPrice(138, { ...SHOP, marginPercent: 45 }, 700).price;
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue(
        (price / 100).toFixed(2),
      ),
    );

    await user.click(
      screen.getByText("Create product", { selector: "button" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    const body = writes()[0]?.body as { variants: unknown[] };
    expect(body.variants).toEqual([
      {
        packSize: { value: 100, unit: "g" },
        regularPrice: price,
        cost: 138,
        priceMode: "auto",
        priceRule: { marginPercent: 45 },
      },
    ]);
    const created = record("Fennel Seeds").variants[0]!;
    expect(created.priceRule).toEqual({ marginPercent: 45 });
    expect(created.regularPrice).toBe(price);
  });

  it("does not send a value the API would refuse", async () => {
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.priceRule.marginPercent"));
    await user.type(field("variants.0.priceRule.marginPercent"), "100");
    await user.click(saveButton());
    expect(
      await screen.findByText("A margin must be below 100 %."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("does not store a value that only repeats the product", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.priceRule.marginPercent"));
    const row = packRow(masala.packSize.label);
    await within(row).findByText("Empty: 40 % from the shop.");

    // The margin of the shop, typed into the row: said, and not sent.
    await user.type(ruleField(row, "marginPercent"), "40");
    expect(
      await within(row).findByText(
        "The same as the shop: it is not stored, and the value keeps following.",
      ),
    ).toBeInTheDocument();
    await user.type(ruleField(row, "fulfilmentPercent"), "12");
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${masala.id}`,
      body: { priceRule: { fulfilmentPercent: 12 } },
    });
    expect(masala.priceRule).toEqual({ fulfilmentPercent: 12 });
  });

  it("takes the VAT rate of the supplier next to the buying price, and removes it again", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const priceBefore = masala.regularPrice;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.costVatRate"));
    const row = packRow(masala.packSize.label);
    const rate = within(row).getByRole("textbox", {
      name: /VAT of the supplier/,
    });
    // None on record: empty, and the rate of the product counts.
    expect(rate).toHaveValue("");
    const panel = screen.getByRole("region", { name: "Pricing" });
    await within(panel).findByText(
      "VAT of the supplier (7 %, the rate of the product)",
    );

    await user.type(rate, "19");
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${masala.id}`,
      body: { costVatRate: 1900 },
    });
    expect(masala.costVatRate).toBe(1900);
    // It changes no price: only what the supplier is paid and the VAT to pay.
    expect(masala.regularPrice).toBe(priceBefore);
    const steps = mockPrice(masala.cost!, SHOP, 700, 1900);
    await waitFor(() =>
      expect(
        valueOf(
          within(panel).getByLabelText("How the price is calculated"),
          "VAT of the supplier (19 %)",
        ),
      ).toBe(formatExact(steps.supplierVat)),
    );
    expect(
      valueOf(
        within(panel).getByLabelText("How the price is calculated"),
        "Paid to the supplier",
      ),
    ).toBe(formatExact(steps.supplierPayment));

    // Emptied again: removed with `null`.
    api.calls.length = 0;
    await waitFor(() =>
      expect(field("variants.0.costVatRate")).toHaveValue("19"),
    );
    await user.clear(field("variants.0.costVatRate"));
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ costVatRate: null });
    expect(masala.costVatRate).toBeNull();
  });

  it("is read-only for a role that may only read the catalogue", async () => {
    const { id } = record("Basmati Rice");
    renderPanel(<ProductView />, {
      path: `/catalogue/products/${id}`,
      params: { id },
      permissions: ["catalog.read"],
    });
    await waitFor(() => field("variants.0.priceRule.marginPercent"));
    const row = packRow("10 kg");
    expect(ruleField(row, "marginPercent")).toHaveValue("30");
    expect(ruleField(row, "marginPercent")).toBeDisabled();
    expect(
      within(row).queryByRole("button", { name: /Follow the product/ }),
    ).toBeNull();
  });
});

describe("regular price and margin of a pack size that follows the buying price", () => {
  const NOTE =
    "Changing the price changes the margin of this pack size. The buying price, fulfilment and VAT stay as they are.";
  const saveButton = () =>
    screen.getByText("Save changes", { selector: "button" });
  const euros = (cents: number) => (cents / 100).toFixed(2);
  const calculationPath = (productId: string, variantId: string) =>
    `/v1/admin/products/${productId}/variants/${variantId}/price-calculation`;

  type User = ReturnType<typeof renderProduct>["user"];
  async function retype(user: User, input: HTMLInputElement, text: string) {
    await user.clear(input);
    await user.type(input, text);
  }

  /** A price no margin gives, with the nearest one the calculation has. */
  function unreachable(cost: number, from: number) {
    for (let asked = from; asked < from + 300; asked += 1) {
      const found = marginOfPrice(cost, SHOP.fulfilmentPercent, 700, asked);
      if (found && found.price !== asked) return { asked, ...found };
    }
    throw new Error("Every price has a margin here");
  }

  it("takes a typed regular price, shows the margin of the answer and saves both", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { cost, costVatRate } = masala;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.regularPrice"));
    const row = packRow(masala.packSize.label);
    // The switch is on, and the price is an input like any other.
    expect(
      within(row).getByRole("switch", {
        name: "Price follows the buying price",
      }),
    ).toBeChecked();
    expect(field("variants.0.regularPrice")).not.toHaveAttribute("readonly");
    expect(within(row).getByText(NOTE)).toBeInTheDocument();
    expect(
      within(row).queryByText("Calculated from the buying price."),
    ).toBeNull();

    const price = mockPrice(cost!, { ...SHOP, marginPercent: 45 }, 700).price;
    const found = marginOfPrice(cost!, SHOP.fulfilmentPercent, 700, price)!;
    expect(found.price).toBe(price);
    await retype(user, field("variants.0.regularPrice"), euros(price));
    await waitFor(() =>
      expect(field("variants.0.priceRule.marginPercent")).toHaveValue(
        String(found.marginPercent),
      ),
    );
    // Only the price is asked about: nothing of the buying price or the rule.
    expect(calculations().at(-1)).toEqual({
      method: "POST",
      path: calculationPath(product.id, masala.id),
      body: { regularPrice: price },
    });
    // The question saved nothing.
    expect(writes()).toEqual([]);
    expect(masala.priceRule).toBeNull();
    expect(within(row).getByText(NOTE)).toBeInTheDocument();

    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    // The price with the mode, and no buying price, fulfilment or VAT.
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${masala.id}`,
      body: { priceMode: "auto", regularPrice: price },
    });
    expect(masala.priceMode).toBe("auto");
    expect(masala.regularPrice).toBe(price);
    expect(masala.priceRule).toEqual({ marginPercent: found.marginPercent });
    expect(masala.cost).toBe(cost);
    expect(masala.costVatRate).toBe(costVatRate);
    expect(product.vatRate).toBe(700);
    expect(product.pricing).toBeNull();
    expect(api.mock.db().supplySettings.pricing).toEqual(SHOP);

    // The form shows what the answer holds: switch, price and margin.
    const saved = await waitFor(() => {
      const now = packRow(masala.packSize.label);
      expect(within(now).getByText("Own price rule")).toBeInTheDocument();
      return now;
    });
    expect(
      within(saved).getByRole("switch", {
        name: "Price follows the buying price",
      }),
    ).toBeChecked();
    expect(field("variants.0.regularPrice")).toHaveValue(euros(price));
    expect(field("variants.0.priceRule.marginPercent")).toHaveValue(
      String(found.marginPercent),
    );
  });

  it("takes a typed margin, shows the price of the answer and sends the rule alone", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.priceRule.marginPercent"));
    const price = mockPrice(
      masala.cost!,
      { ...SHOP, marginPercent: 30 },
      700,
    ).price;
    expect(price).not.toBe(masala.regularPrice);

    await user.type(field("variants.0.priceRule.marginPercent"), "30");
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue(euros(price)),
    );
    expect(calculations().at(-1)).toEqual({
      method: "POST",
      path: calculationPath(product.id, masala.id),
      body: { priceRule: { marginPercent: 30 } },
    });
    expect(writes()).toEqual([]);

    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    // The margin was changed last: the rule, and no regular price.
    expect(writes()[0]?.body).toEqual({ priceRule: { marginPercent: 30 } });
    expect(masala.priceRule).toEqual({ marginPercent: 30 });
    expect(masala.regularPrice).toBe(price);
    expect(masala.priceMode).toBe("auto");
  });

  it("never sends a margin typed earlier together with a later regular price", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.priceRule.marginPercent"));
    await user.type(field("variants.0.priceRule.marginPercent"), "30");
    const byMargin = mockPrice(
      masala.cost!,
      { ...SHOP, marginPercent: 30 },
      700,
    );
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue(
        euros(byMargin.price),
      ),
    );

    // Then a price: it leads now, and the margin field follows the answer.
    const price = mockPrice(
      masala.cost!,
      { ...SHOP, marginPercent: 45 },
      700,
    ).price;
    const found = marginOfPrice(
      masala.cost!,
      SHOP.fulfilmentPercent,
      700,
      price,
    )!;
    await retype(user, field("variants.0.regularPrice"), euros(price));
    await waitFor(() =>
      expect(field("variants.0.priceRule.marginPercent")).toHaveValue(
        String(found.marginPercent),
      ),
    );
    expect(calculations().at(-1)?.body).toEqual({ regularPrice: price });

    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      priceMode: "auto",
      regularPrice: price,
    });
    expect(masala.regularPrice).toBe(price);
    expect(masala.priceRule).toEqual({ marginPercent: found.marginPercent });
  });

  it("puts the nearest price into the field when no margin gives the one typed", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const { asked, price, marginPercent } = unreachable(
      masala.cost!,
      masala.regularPrice + 20,
    );
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.regularPrice"));
    const row = packRow(masala.packSize.label);

    await retype(user, field("variants.0.regularPrice"), euros(asked));
    await waitFor(() =>
      expect(field("variants.0.priceRule.marginPercent")).toHaveValue(
        String(marginPercent),
      ),
    );
    // While the field has the cursor it keeps what was typed.
    expect(field("variants.0.regularPrice")).toHaveValue(euros(asked));

    await user.tab();
    await waitFor(() =>
      expect(field("variants.0.regularPrice")).toHaveValue(euros(price)),
    );
    expect(
      within(row).getByText(
        `No margin gives exactly ${formatMoney(asked)}. The nearest price is ${formatMoney(price)}.`,
      ),
    ).toBeInTheDocument();

    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      priceMode: "auto",
      regularPrice: price,
    });
    expect(masala.regularPrice).toBe(price);
    expect(masala.priceRule).toEqual({ marginPercent });
  });

  it("says the lowest price when the one typed is below what the pack costs", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    const before = masala.regularPrice;
    const lowest = mockPrice(
      masala.cost!,
      { ...SHOP, marginPercent: 0 },
      700,
    ).price;
    const message = `This price is below what the pack costs. The lowest price is ${formatMoney(lowest)}. To sell for less, switch off 'Price follows the buying price'.`;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.regularPrice"));
    const row = packRow(masala.packSize.label);

    await retype(user, field("variants.0.regularPrice"), euros(lowest - 1));
    expect(await within(row).findByText(message)).toBeInTheDocument();
    // The margin stays as it was: empty, following the shop.
    expect(field("variants.0.priceRule.marginPercent")).toHaveValue("");

    // The save is refused with the same words, and nothing is stored.
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      priceMode: "auto",
      regularPrice: lowest - 1,
    });
    expect(
      await within(packRow(masala.packSize.label)).findByText(message),
    ).toBeInTheDocument();
    expect(masala.regularPrice).toBe(before);
    expect(masala.priceRule).toBeNull();

    // The lowest price itself has a margin: none.
    await retype(user, field("variants.0.regularPrice"), euros(lowest));
    await waitFor(() =>
      expect(field("variants.0.priceRule.marginPercent")).toHaveValue("0"),
    );
    expect(
      within(packRow(masala.packSize.label)).queryByText(message),
    ).toBeNull();
  });

  it("leaves the margin alone for a pack size without a buying price", async () => {
    const product = record("Garam Masala");
    const masala = product.variants[0]!;
    masala.cost = null;
    const { user } = renderProduct("Garam Masala");
    await waitFor(() => field("variants.0.regularPrice"));
    const row = packRow(masala.packSize.label);
    expect(
      within(row).getByText(
        "Calculated, but there is no buying price yet: it stays as it is.",
      ),
    ).toBeInTheDocument();

    await retype(user, field("variants.0.regularPrice"), "3.49");
    await waitFor(() =>
      expect(calculations().at(-1)?.body).toEqual({ regularPrice: 349 }),
    );
    expect(field("variants.0.priceRule.marginPercent")).toHaveValue("");

    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      priceMode: "auto",
      regularPrice: 349,
    });
    // Stored as sent, and the pack size keeps following.
    expect(masala.regularPrice).toBe(349);
    expect(masala.priceMode).toBe("auto");
    expect(masala.priceRule).toBeNull();
  });

  it("changes the margin of that one pack size and nothing of the others", async () => {
    const product = record("Basmati Rice");
    const one = product.variants.find(
      (entry) => entry.packSize.label === "1 kg",
    )!;
    one.priceMode = "auto";
    const others = () =>
      JSON.stringify(product.variants.filter((entry) => entry !== one));
    const before = others();
    const { cost, costVatRate } = one;
    const { user } = renderProduct("Basmati Rice");
    await waitFor(() => field("variants.0.regularPrice"));

    const price = mockPrice(cost!, { ...SHOP, marginPercent: 45 }, 700).price;
    const found = marginOfPrice(cost!, SHOP.fulfilmentPercent, 700, price)!;
    await retype(user, field("variants.0.regularPrice"), euros(price));
    await waitFor(() =>
      expect(field("variants.0.priceRule.marginPercent")).toHaveValue(
        String(found.marginPercent),
      ),
    );
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/products/${product.id}/variants/${one.id}`,
      body: { priceMode: "auto", regularPrice: price },
    });
    expect(one.regularPrice).toBe(price);
    expect(one.priceRule).toEqual({ marginPercent: found.marginPercent });
    expect(one.cost).toBe(cost);
    expect(one.costVatRate).toBe(costVatRate);
    expect(others()).toBe(before);
  });

  it("asks nothing and keeps the price the admin's while the switch is off", async () => {
    const product = record("Basmati Rice");
    const one = product.variants.find(
      (entry) => entry.packSize.label === "1 kg",
    )!;
    expect(one.priceMode).toBe("manual");
    const { user } = renderProduct("Basmati Rice");
    await waitFor(() => field("variants.0.regularPrice"));
    expect(within(packRow("1 kg")).queryByText(NOTE)).toBeNull();

    await retype(user, field("variants.0.regularPrice"), "4.49");
    await user.tab();
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ regularPrice: 449 });
    expect(calculations()).toEqual([]);
    expect(one.priceMode).toBe("manual");
    expect(one.regularPrice).toBe(449);
  });
});
