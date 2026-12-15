// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProductView } from "@/features/catalogue/product-view";
import type {
  AutomaticDiscount,
  AutomaticDiscountPreview,
  AutomaticDiscountSaved,
  PageResult,
  PriceChange,
  ProductDetail,
  ProductSummary,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { AutomaticDiscountNewView, AutomaticDiscountView } from "./rule-view";
import { AutomaticDiscountsView } from "./rules-view";

let api: TestApi;
let rules: AutomaticDiscount[];
let products: ProductSummary[];

vi.setConfig({ testTimeout: 30_000 });

const BASE = "/v1/admin/automatic-discounts";
const READ_ONLY = ["discounts.read", "catalog.read"];

/** The requests that change something; a preview changes nothing. */
const writes = () =>
  api.calls.filter(
    (call) => call.method !== "GET" && !call.path.startsWith(`${BASE}/preview`),
  );

const previews = () =>
  api.calls.filter(
    (call) => call.method === "POST" && call.path.startsWith(`${BASE}/preview`),
  );

function rule(name: string): AutomaticDiscount {
  const found = rules.find((entry) => entry.name === name);
  if (!found) throw new Error(`No rule "${name}" in the demo data`);
  return found;
}

function product(name: string): ProductSummary {
  const found = products.find((entry) => entry.name.en === name);
  if (!found) throw new Error(`No product "${name}" in the demo data`);
  return found;
}

const detail = async (id: string) =>
  (
    await api.request<{ product: ProductDetail }>(
      "GET",
      `/v1/admin/products/${id}`,
    )
  ).product;

const packOf = (item: ProductDetail | ProductSummary, label: string) => {
  const found = item.variants.find((entry) => entry.packSize.label === label);
  if (!found) throw new Error(`No pack size ${label}`);
  return found;
};

const stored = (id: string) =>
  api.mock.db().automaticDiscounts.find((entry) => entry.id === id);

/** A field of a form by the name the form gives it. */
function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

function renderRule(id: string, permissions?: string[]) {
  return renderPanel(<AutomaticDiscountView />, {
    path: `/catalogue/automatic-discounts/${id}`,
    params: { id },
    permissions,
  });
}

const table = async () =>
  within(await screen.findByRole("table", { name: "Automatic discounts" }));

const rowOf = async (name: string) => {
  const link = await (await table()).findByRole("link", { name });
  const row = link.closest("tr");
  if (!row) throw new Error(`No row for ${name}`);
  return within(row);
};

/** The rows of one product in the preview. */
const previewOf = async (name: string) => {
  const preview = within(
    await screen.findByRole("table", {
      name: "Products and prices of the rule",
    }),
  );
  const cell = await preview.findByText(name);
  const body = cell.closest("tbody");
  if (!body) throw new Error(`No rows for ${name}`);
  return within(body);
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  rules = (
    await api.request<PageResult<AutomaticDiscount>>("GET", `${BASE}?limit=100`)
  ).items;
  products = (
    await api.request<PageResult<ProductSummary>>(
      "GET",
      "/v1/admin/products?limit=100",
    )
  ).items;
  api.calls.length = 0;
});

describe("the rules of the shop, as the mock API keeps them", () => {
  it("takes the percentage off the regular price, leaves an excluded pack size alone and keeps a lower sale price", async () => {
    const tea = await detail(product("Premium Leaf Tea").id);
    const week = rule("Wagh Bakri tea week");
    // 10 % off 3.99, rounded down to the cent.
    expect(packOf(tea, "250 g").pricing).toMatchObject({
      regularPrice: 399,
      salePrice: null,
      price: 359,
      onSale: true,
      automaticDiscount: { ruleId: week.id, percent: 10 },
    });
    // Excluded by the rule: its price is the regular price.
    expect(packOf(tea, "500 g").pricing).toMatchObject({
      price: 749,
      automaticDiscount: null,
    });
    // 10 % off 13.99 is 12.59; the sale price of 12.49 is lower and stays.
    expect(packOf(tea, "1 kg").pricing).toMatchObject({
      salePrice: 1249,
      price: 1249,
      automaticDiscount: null,
    });
    expect(week.applied).toEqual({ products: 2, variants: 2 });

    const preview = await api.request<AutomaticDiscountPreview>(
      "GET",
      `${BASE}/${week.id}/preview`,
    );
    expect(preview.summary).toEqual({
      products: 2,
      variants: 4,
      discounted: 2,
      excluded: 1,
      salePriceLower: 1,
      otherRule: 0,
    });
    expect(
      preview.items
        .find((item) => item.id === tea.id)
        ?.variants.map((variant) => [variant.packSize.label, variant.outcome]),
    ).toEqual([
      ["250 g", "discounted"],
      ["500 g", "excluded_variant"],
      ["1 kg", "sale_price_lower"],
    ]);
  });

  it("gives the higher of two rules, never the sum, and gives the price back when a rule is switched off or deleted", async () => {
    const chai = product("Masala Chai");
    const category = (await detail(chai.id)).categoryId;
    // A second rule on the same product: 25 % on its category.
    const second = await api.request<AutomaticDiscountSaved>("POST", BASE, {
      name: "Tea month",
      percent: 25,
      categoryIds: [category],
    });
    expect(second.prices.variants).toBeGreaterThan(0);
    // 25 % off 4.49, not 35 %.
    expect(packOf(await detail(chai.id), "250 g").pricing).toMatchObject({
      price: 336,
      automaticDiscount: { ruleId: second.automaticDiscount.id, percent: 25 },
    });
    // The preview of the weaker rule says who keeps the pack size.
    const weaker = await api.request<AutomaticDiscountPreview>(
      "GET",
      `${BASE}/${rule("Wagh Bakri tea week").id}/preview?outcome=other_rule`,
    );
    expect(
      weaker.items
        .flatMap((item) => item.variants)
        .find((variant) => variant.id === packOf(chai, "250 g").id),
    ).toMatchObject({
      outcome: "other_rule",
      otherRuleId: second.automaticDiscount.id,
    });

    // Switched off: the weaker rule gives the price again.
    await api.request("PATCH", `${BASE}/${second.automaticDiscount.id}`, {
      isActive: false,
    });
    expect(packOf(await detail(chai.id), "250 g").pricing.price).toBe(404);
    // Both gone: the regular price, and the history names what a rule did.
    await api.request("DELETE", `${BASE}/${second.automaticDiscount.id}`);
    await api.request("DELETE", `${BASE}/${rule("Wagh Bakri tea week").id}`);
    expect(packOf(await detail(chai.id), "250 g").pricing).toMatchObject({
      price: 449,
      onSale: false,
      automaticDiscount: null,
    });
    const history = await api.request<{ items: PriceChange[] }>(
      "GET",
      `/v1/admin/products/${chai.id}/variants/${packOf(chai, "250 g").id}/price-history`,
    );
    expect(
      history.items
        .slice(0, 3)
        .map((entry) => [entry.price, entry.automaticDiscountId]),
    ).toEqual([
      [449, null],
      [404, rule("Wagh Bakri tea week").id],
      [336, second.automaticDiscount.id],
    ]);
  });

  it("keeps the sale-price field of a product with an automatic discount empty when the product is saved", async () => {
    const chai = product("Masala Chai");
    const variant = packOf(chai, "250 g");
    const saved = await api.request<{ product: ProductDetail }>(
      "PATCH",
      `/v1/admin/products/${chai.id}/variants/${variant.id}`,
      { shipsSeparately: true },
    );
    expect(packOf(saved.product, "250 g").pricing).toMatchObject({
      salePrice: null,
      price: 404,
      automaticDiscount: { percent: 10 },
    });
  });

  it("refuses a rule without a brand or category, an unknown entry and an end before the start", async () => {
    // The test API throws what the answer said: `POST … answered 400: {…}`.
    const refusal = async (body: Record<string, unknown>) =>
      api.request("POST", BASE, { name: "Test", percent: 10, ...body }).then(
        () => null,
        (error: Error) => {
          const answer = JSON.parse(
            error.message.slice(error.message.indexOf("{")),
          ) as { error: { code: string; details: unknown } };
          return [answer.error.code, answer.error.details];
        },
      );
    expect(await refusal({})).toEqual([
      "AUTOMATIC_DISCOUNT_INVALID",
      { field: "scope" },
    ]);
    const unknown = "0123456789abcdef01234567";
    expect(await refusal({ categoryIds: [unknown] })).toEqual([
      "AUTOMATIC_DISCOUNT_INVALID",
      { field: "categoryIds", ids: [unknown] },
    ]);
    expect(
      await refusal({ brands: ["TRS"], excludedVariantIds: [unknown] }),
    ).toEqual([
      "AUTOMATIC_DISCOUNT_INVALID",
      { field: "excludedVariantIds", ids: [unknown] },
    ]);
    expect(
      await refusal({
        brands: ["TRS"],
        startsAt: "2027-01-02T00:00:00.000Z",
        endsAt: "2027-01-01T00:00:00.000Z",
      }),
    ).toEqual(["AUTOMATIC_DISCOUNT_INVALID", { field: "endsAt" }]);
  });
});

describe("the list of automatic discounts", () => {
  it("shows each rule with its discount, scope, state and reach, and filters through the API", async () => {
    const { user } = renderPanel(<AutomaticDiscountsView />, {
      path: "/catalogue/automatic-discounts",
    });
    const week = await rowOf("Wagh Bakri tea week");
    expect(week.getByText("−10 %")).toBeInTheDocument();
    expect(week.getByText("Wagh Bakri")).toBeInTheDocument();
    expect(week.getByText("Active")).toBeInTheDocument();
    expect(
      week.getByText("Applied to 2 pack sizes of 2 products"),
    ).toBeInTheDocument();
    expect(week.getByText(/^From .* until /)).toBeInTheDocument();
    expect(
      week.getByRole("switch", { name: "Wagh Bakri tea week is switched on" }),
    ).toBeChecked();

    const diwali = await rowOf("Diwali sweets");
    expect(diwali.getByText("Scheduled")).toBeInTheDocument();
    expect(diwali.getByText("Sweets · Haldiram's")).toBeInTheDocument();
    expect(
      diwali.getByText("Applied to 0 pack sizes of 0 products"),
    ).toBeInTheDocument();
    expect(
      (await rowOf("MDH spices")).getByText("Inactive"),
    ).toBeInTheDocument();
    expect(
      (await rowOf("Mango season")).getByText("Expired"),
    ).toBeInTheDocument();

    api.calls.length = 0;
    await user.click(screen.getByRole("button", { name: /^State/ }));
    await user.click(screen.getByRole("menuitem", { name: "Scheduled" }));
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        `${BASE}?status=scheduled&page=1&limit=24`,
      ),
    );
    await waitFor(async () =>
      expect((await table()).queryByText("MDH spices")).not.toBeInTheDocument(),
    );
    expect((await table()).getByText("Diwali sweets")).toBeInTheDocument();
  });

  it("switches a rule off with isActive alone, and the prices of the shop follow", async () => {
    const week = rule("Wagh Bakri tea week");
    const { user } = renderPanel(<AutomaticDiscountsView />, {
      path: "/catalogue/automatic-discounts",
    });
    await user.click(
      (await rowOf("Wagh Bakri tea week")).getByRole("switch", {
        name: "Wagh Bakri tea week is switched on",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `${BASE}/${week.id}`,
      body: { isActive: false },
    });
    expect(
      await screen.findByText("Wagh Bakri tea week is switched off"),
    ).toBeInTheDocument();
    expect(screen.getByText(/2 prices updated\.$/)).toBeInTheDocument();
    expect(
      await (await rowOf("Wagh Bakri tea week")).findByText("Inactive"),
    ).toBeInTheDocument();
    expect(
      packOf(await detail(product("Masala Chai").id), "250 g").pricing,
    ).toMatchObject({ price: 449, automaticDiscount: null });
  });

  it("deletes a rule after a confirmation, and loads the list again when a rule is gone", async () => {
    const mdh = rule("MDH spices");
    const { user } = renderPanel(<AutomaticDiscountsView />, {
      path: "/catalogue/automatic-discounts",
    });
    await user.click(
      (await rowOf("MDH spices")).getByRole("button", {
        name: "Delete the rule MDH spices",
      }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(
      dialog.getByText("Delete the automatic discount MDH spices?"),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    await user.click(dialog.getByRole("button", { name: "Delete the rule" }));
    await waitFor(() => expect(stored(mdh.id)).toBeUndefined());
    expect(writes()[0]).toMatchObject({
      method: "DELETE",
      path: `${BASE}/${mdh.id}`,
    });
    await waitFor(async () =>
      expect((await table()).queryByText("MDH spices")).not.toBeInTheDocument(),
    );

    // Another admin deleted a rule meanwhile: the switch says so and the list follows.
    const mango = rule("Mango season");
    api.mock.db().automaticDiscounts = api.mock
      .db()
      .automaticDiscounts.filter((entry) => entry.id !== mango.id);
    await user.click(
      (await rowOf("Mango season")).getByRole("switch", {
        name: "Mango season is switched on",
      }),
    );
    expect(
      await screen.findByText(
        "This automatic discount does not exist (any more).",
      ),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(
        (await table()).queryByText("Mango season"),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows the rules to a reader and lets them change nothing", async () => {
    renderPanel(<AutomaticDiscountsView />, {
      path: "/catalogue/automatic-discounts",
      permissions: READ_ONLY,
    });
    const week = await rowOf("Wagh Bakri tea week");
    expect(
      week.getByRole("switch", { name: "Wagh Bakri tea week is switched on" }),
    ).toBeDisabled();
    expect(
      week.queryByRole("button", { name: /Delete the rule/ }),
    ).not.toBeInTheDocument();
    expect(
      week.queryByRole("link", { name: /Edit the rule/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New rule" })).toBeDisabled();
  });
});

describe("a new automatic discount", () => {
  it("needs a brand or category, previews what it would do, excludes from a row and creates the rule", async () => {
    const besan = product("Besan Gram Flour");
    const pack = packOf(besan, "1 kg");
    const { user } = renderPanel(<AutomaticDiscountNewView />, {
      path: "/catalogue/automatic-discounts/new",
    });
    // Nothing chosen: the form says what is missing and cannot be saved.
    expect(
      screen.getByText("Choose at least one brand or category."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create the rule" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/^Choose a brand or a category, and the percentage/),
    ).toBeInTheDocument();
    // The four rules of the shop stand next to the fields.
    expect(
      screen.getByText("Exclusions always win over brands and categories."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^If several automatic discounts apply to a pack size/),
    ).toBeInTheDocument();

    await user.type(field("name"), "TRS week");
    await user.type(field("percent"), "20");
    await user.click(screen.getByRole("button", { name: "Brands" }));
    await user.click(await screen.findByRole("option", { name: /^TRS/ }));
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("button", { name: "Remove the brand TRS" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create the rule" }),
    ).toBeEnabled();

    // The preview follows the form after a short pause.
    const rows = await previewOf("Besan Gram Flour");
    expect(previews().at(-1)).toMatchObject({
      path: `${BASE}/preview?page=1&limit=10`,
      body: {
        percent: 20,
        categoryIds: [],
        brands: ["TRS"],
        excludedProductIds: [],
        excludedVariantIds: [],
      },
    });
    // 20 % off 3.99, rounded down.
    expect(rows.getByText("€3.19")).toBeInTheDocument();
    expect(rows.getByText("Gets the discount")).toBeInTheDocument();
    expect(screen.getByTestId("preview-summary")).toHaveTextContent(
      /pack sizes get the discount · 0 excluded · 0 keep a lower sale price · 0 have a higher automatic discount, of \d+ products\./,
    );

    // A row leaves its pack size out: the form holds it, the preview follows.
    await user.click(
      rows.getByRole("button", {
        name: "Exclude the pack size 1 kg of Besan Gram Flour",
      }),
    );
    // The form holds it as a chip; the row offers to take it in again.
    expect(
      screen.getByRole("button", {
        name: "Remove Besan Gram Flour, 1 kg from the excluded pack sizes",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Include the pack size 1 kg of Besan Gram Flour again",
      }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(previews().at(-1)?.body).toMatchObject({
        excludedVariantIds: [pack.id],
      }),
    );
    expect(
      await (await previewOf("Besan Gram Flour")).findByText("Excluded"),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Create the rule" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: BASE,
      body: {
        name: "TRS week",
        percent: 20,
        isActive: true,
        brands: ["TRS"],
        excludedVariantIds: [pack.id],
      },
    });
    expect(
      await screen.findByText(/^Saved\. \d+ prices updated\.$/),
    ).toBeInTheDocument();
    const created = api.mock
      .db()
      .automaticDiscounts.find((entry) => entry.name === "TRS week");
    await waitFor(() =>
      expect(testNavigation.location).toBe(
        `/catalogue/automatic-discounts/${created?.id}`,
      ),
    );
  });

  it("keeps the page from an admin without discounts.manage", async () => {
    renderPanel(<AutomaticDiscountNewView />, {
      path: "/catalogue/automatic-discounts/new",
      permissions: READ_ONLY,
    });
    expect(
      screen.queryByRole("button", { name: "Create the rule" }),
    ).toBeNull();
    expect(api.calls).toHaveLength(0);
  });
});

describe("the page of an automatic discount", () => {
  it("fills the form from the rule, previews the saved rule, and saves only what changed", async () => {
    const week = rule("Wagh Bakri tea week");
    const { user } = renderRule(week.id);
    await screen.findByRole("heading", {
      level: 1,
      name: "Wagh Bakri tea week",
    });
    expect(field("name")).toHaveValue("Wagh Bakri tea week");
    expect(field("percent")).toHaveValue("10");
    expect(
      screen.getByRole("button", { name: "Remove the brand Wagh Bakri" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Remove Premium Leaf Tea, 500 g from the excluded pack sizes",
      }),
    ).toBeInTheDocument();
    expect(field("startsAt").value).not.toBe("");
    expect(field("endsAt").value).not.toBe("");

    // The rule as it is saved: its own preview, every outcome named.
    const tea = await previewOf("Premium Leaf Tea");
    expect(api.calls.map((call) => `${call.method} ${call.path}`)).toContain(
      `GET ${BASE}/${week.id}/preview?page=1&limit=10`,
    );
    expect(previews()).toHaveLength(0);
    expect(tea.getByText("Gets the discount")).toBeInTheDocument();
    expect(tea.getByText("Excluded")).toBeInTheDocument();
    expect(tea.getByText("Sale price is lower")).toBeInTheDocument();
    expect(screen.getByTestId("preview-summary")).toHaveTextContent(
      "2 pack sizes get the discount · 1 excluded · 1 keeps a lower sale price · 0 have a higher automatic discount, of 2 products.",
    );
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    // A changed form is previewed as it stands, with the rule named.
    await user.clear(field("percent"));
    await user.type(field("percent"), "15");
    await waitFor(() =>
      expect(previews().at(-1)?.body).toMatchObject({
        percent: 15,
        ruleId: week.id,
        brands: ["Wagh Bakri"],
      }),
    );
    // The filter by outcome is the API's.
    await user.click(screen.getByRole("button", { name: /^Outcome/ }));
    await user.click(
      screen.getByRole("menuitem", { name: "Sale price is lower" }),
    );
    await waitFor(() =>
      expect(previews().at(-1)?.path).toBe(
        `${BASE}/preview?page=1&limit=10&outcome=sale_price_lower`,
      ),
    );

    await user.clear(field("endsAt"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `${BASE}/${week.id}`,
      body: { percent: 15, endsAt: null },
    });
    // Three prices: the two the rule held, and the 1 kg pack, where 15 % off
    // 13.99 (11.89) is now lower than its sale price of 12.49.
    expect(
      await screen.findByText("Saved. 3 prices updated."),
    ).toBeInTheDocument();
    expect(stored(week.id)).toMatchObject({ percent: 15, endsAt: null });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save changes" }),
      ).toBeDisabled(),
    );
  });

  it("sends a changed list whole, and puts a refusal of the API on the field it belongs to", async () => {
    const week = rule("Wagh Bakri tea week");
    const chai = product("Masala Chai");
    const { user } = renderRule(week.id);
    await screen.findByRole("heading", {
      level: 1,
      name: "Wagh Bakri tea week",
    });

    // The panel's own checks come first and nothing is sent.
    await user.clear(field("percent"));
    await user.type(field("percent"), "96");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Between 1 and 95 percent."),
    ).toBeInTheDocument();
    await user.clear(field("percent"));
    await user.type(field("percent"), "10");
    await user.clear(field("endsAt"));
    await user.type(field("endsAt"), "2020-01-01T10:00");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("The end must be after the start."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Discard changes" }));

    // A product is excluded through the search of the catalogue.
    await user.click(
      screen.getByRole("button", { name: /^Excluded products/ }),
    );
    await user.type(
      await screen.findByPlaceholderText("Name or article number"),
      "Masala",
    );
    await user.click(
      await screen.findByRole("option", { name: /^Masala Chai/ }),
    );
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("button", {
        name: "Remove Masala Chai from the excluded products",
      }),
    ).toBeInTheDocument();
    // A second brand: both lists go whole, nothing else is sent.
    await user.click(screen.getByRole("button", { name: "Brands" }));
    await user.click(await screen.findByRole("option", { name: /^Amul/ }));
    await user.keyboard("{Escape}");

    // The product was deleted meanwhile: the API names the list.
    api.mock.db().products = api.mock
      .db()
      .products.filter((entry) => entry.id !== chai.id);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `${BASE}/${week.id}`,
      body: {
        brands: ["Wagh Bakri", "Amul"],
        excludedProductIds: [chai.id],
      },
    });
    // The field says it; the preview, refused for the same reason, says it too.
    const refusals = await screen.findAllByText(
      "A selected entry no longer exists.",
    );
    expect(refusals.some((entry) => entry.id.endsWith("-error"))).toBe(true);
    expect(stored(week.id)?.brands).toEqual(["Wagh Bakri"]);
  });

  it("deletes the rule after a confirmation and goes back to the list", async () => {
    const week = rule("Wagh Bakri tea week");
    const { user } = renderRule(week.id);
    await screen.findByRole("heading", {
      level: 1,
      name: "Wagh Bakri tea week",
    });
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Delete the rule" }));
    await waitFor(() => expect(stored(week.id)).toBeUndefined());
    await waitFor(() =>
      expect(testNavigation.location).toBe("/catalogue/automatic-discounts"),
    );
    expect(
      packOf(await detail(product("Masala Chai").id), "250 g").pricing.price,
    ).toBe(449);
  });

  it("shows the rule and its preview to a reader and lets them change nothing", async () => {
    const week = rule("Wagh Bakri tea week");
    renderRule(week.id, READ_ONLY);
    await screen.findByRole("heading", {
      level: 1,
      name: "Wagh Bakri tea week",
    });
    expect(field("name")).toBeDisabled();
    expect(field("percent")).toBeDisabled();
    const tea = await previewOf("Premium Leaf Tea");
    expect(tea.getByText("Sale price is lower")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Exclude the / }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Include the .* again$/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(writes()).toHaveLength(0);
  });

  it("says so when the rule does not exist", async () => {
    renderRule("0123456789abcdef01234567");
    expect(
      await screen.findByText("This automatic discount does not exist"),
    ).toBeInTheDocument();
  });
});

describe("a product with an automatic discount", () => {
  it("shows the price the customer pays with a badge that leads to the rule, and leaves the sale-price field alone", async () => {
    const week = rule("Wagh Bakri tea week");
    const chai = product("Masala Chai");
    renderPanel(<ProductView />, {
      path: `/catalogue/products/${chai.id}`,
      params: { id: chai.id },
    });
    await screen.findByRole("heading", { level: 1, name: "Masala Chai" });
    const badge = await screen.findByRole("link", {
      name: "Automatic discount −10 %",
    });
    expect(badge).toHaveAttribute(
      "href",
      `/catalogue/automatic-discounts/${week.id}`,
    );
    expect(screen.getByText(/Now €4\.04/)).toBeInTheDocument();
    // The sale of the pack size is what the admin entered: none.
    expect(field("variants.0.saleMode")).toHaveValue("none");
    expect(document.querySelector('[name="variants.0.salePrice"]')).toBeNull();
    // The history names what the rule did.
    expect(
      await within(
        screen.getByRole("region", { name: "Price history" }),
      ).findByText("Automatic discount"),
    ).toBeInTheDocument();
  });
});
