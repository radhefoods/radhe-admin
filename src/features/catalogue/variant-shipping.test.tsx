// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PageResult,
  ProductSummary,
  ProductVariant,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import {
  emptyVariantRow,
  productDefaults,
  productSchema,
  toVariantInput,
  toVariantPatch,
  variantFieldAliases,
  variantRow,
} from "./product-schema";
import { ProductView } from "./product-view";

// Whether a pack size ships as a parcel of its own (documentation, 34):
// the one field of a pack size that belongs to shipping. What a pack
// weighs is its pack size since 2026-12-08: the form has no field "Shipping
// weight", and nothing about a weight is sent.

function variant(overrides: Partial<ProductVariant> = {}): ProductVariant {
  return {
    id: "66f200000000000000000042",
    sku: "RF-00042",
    gtin: null,
    packSize: { value: 5, unit: "kg", label: "5 kg" },
    slug: { en: "basmati-rice-5kg", de: null },
    displayName: { en: "Basmati Rice (5 kg)", de: null },
    pricing: {
      currency: "EUR",
      price: 2499,
      regularPrice: 2499,
      salePrice: null,
      onSale: false,
      discountPercent: null,
      discountAmount: null,
      automaticDiscount: null,
      lowestPriorPrice: null,
      vatIncluded: true,
      vatRate: 700,
      vatPercent: 7,
      vatAmount: 163,
      basePrice: { amount: 500, per: "kg" },
    },
    cost: null,
    costVatRate: null,
    priceMode: "manual",
    priceRule: null,
    isEnabled: true,
    isDefault: true,
    stock: { quantity: 40, lowStockThreshold: null, isLow: false },
    shipsSeparately: false,
    images: [],
    createdAt: "2026-11-10T08:00:00.000Z",
    ...overrides,
  };
}

describe("the row of a pack size", () => {
  it("holds the mark, and no weight", () => {
    expect(variantRow(variant()).shipsSeparately).toBe(false);
    expect(variantRow(variant({ shipsSeparately: true })).shipsSeparately).toBe(
      true,
    );
    // A new row travels with the other goods.
    expect(emptyVariantRow().shipsSeparately).toBe(false);
    expect(Object.keys(variantRow(variant()))).not.toContain("shippingWeight");
    expect(Object.keys(emptyVariantRow())).not.toContain("shippingWeight");
  });

  it("stays whole against an API that does not send the mark", () => {
    const older = variant() as Partial<ProductVariant>;
    delete older.shipsSeparately;
    const row = variantRow(older as ProductVariant);
    expect(row.shipsSeparately).toBe(false);
    // Nothing typed, nothing sent.
    expect(toVariantPatch(row, older as ProductVariant)).toEqual({});
  });

  it("ignores a weight an API from before still answers", () => {
    const before = {
      ...variant(),
      shippingWeight: 5100,
    } as ProductVariant;
    const row = variantRow(before);
    expect(Object.keys(row)).not.toContain("shippingWeight");
    expect(toVariantPatch(row, before)).toEqual({});
  });

  it("sends a new pack size the mark only when it is set, and never a weight", () => {
    const row = {
      ...emptyVariantRow("kg"),
      packSize: { value: "5", unit: "kg" as const },
      regularPrice: "24.99",
    };
    expect(toVariantInput(row)).toEqual({
      packSize: { value: 5, unit: "kg" },
      regularPrice: 2499,
    });
    expect(toVariantInput({ ...row, shipsSeparately: true })).toEqual({
      packSize: { value: 5, unit: "kg" },
      regularPrice: 2499,
      shipsSeparately: true,
    });
  });

  it("sends a change of the mark of a saved pack size", () => {
    const saved = variant();
    const row = variantRow(saved);
    expect(toVariantPatch(row, saved)).toEqual({});
    expect(toVariantPatch({ ...row, shipsSeparately: true }, saved)).toEqual({
      shipsSeparately: true,
    });
    expect(
      toVariantPatch(
        {
          ...variantRow(variant({ shipsSeparately: true })),
          shipsSeparately: false,
        },
        variant({ shipsSeparately: true }),
      ),
    ).toEqual({ shipsSeparately: false });
  });

  it("has no weight in the schema of the form", () => {
    const schema = productSchema({ creating: true });
    const values = productDefaults();
    values.name.en = "Basmati Rice";
    values.categoryId = "66f000000000000000000001";
    values.vatRate = "7";
    values.variants = [
      {
        ...emptyVariantRow(),
        packSize: { value: "5", unit: "kg" },
        regularPrice: "24.99",
      },
    ];
    const result = schema.safeParse(values);
    expect(result.success).toBe(true);
    expect(
      Object.keys(result.success ? (result.data.variants[0] ?? {}) : {}),
    ).not.toContain("shippingWeight");
  });

  it("puts a refusal of the API at the field of its row", () => {
    const aliases = variantFieldAliases(2);
    expect(aliases).toMatchObject({
      shipsSeparately: "variants.2.shipsSeparately",
    });
    expect(Object.keys(aliases).join(" ")).not.toContain("shippingWeight");
  });
});

describe("the product page", () => {
  let api: TestApi;
  let products: ProductSummary[];

  // The page of a product is a long form with its panels.
  vi.setConfig({ testTimeout: 40_000 });

  const saveButton = () =>
    screen.getByText("Save changes", { selector: "button" });
  const writes = () => api.calls.filter((call) => call.method !== "GET");
  const stored = (productId: string, variantId: string) => {
    const found = api.mock
      .db()
      .products.find((entry) => entry.id === productId)
      ?.variants.find((entry) => entry.id === variantId);
    if (!found) throw new Error(`No pack size ${variantId} in the mock`);
    return found;
  };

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

  it("has no field for a weight, and saves the mark alone", async () => {
    const dal = products.find((entry) => entry.name.en === "Toor Dal");
    if (!dal) throw new Error('No product "Toor Dal" in the demo data');
    const kilo = dal.variants[0]!;
    const { user } = renderPanel(<ProductView />, {
      path: `/catalogue/products/${dal.id}`,
      params: { id: dal.id },
    });
    const mark = () =>
      screen.getAllByRole("checkbox", {
        name: "Ships as a parcel of its own",
      })[0]!;
    await screen.findAllByRole("checkbox", {
      name: "Ships as a parcel of its own",
    });
    expect(mark()).not.toBeChecked();
    // What a pack weighs is its pack size: nothing is entered.
    expect(
      document.querySelector('[name="variants.0.shippingWeight"]'),
    ).toBeNull();
    expect(screen.queryByText(/Shipping weight/)).not.toBeInTheDocument();

    await user.click(mark());
    await user.click(saveButton());
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `/v1/admin/products/${dal.id}/variants/${kilo.id}`,
          body: { shipsSeparately: true },
        },
      ]),
    );
    expect(stored(dal.id, kilo.id).shipsSeparately).toBe(true);
    expect(stored(dal.id, kilo.id)).not.toHaveProperty("shippingWeight");
    await waitFor(() => expect(saveButton()).toBeDisabled());
    // It comes back as it was saved.
    expect(mark()).toBeChecked();

    await user.click(mark());
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.body).toEqual({ shipsSeparately: false });
    expect(stored(dal.id, kilo.id).shipsSeparately).toBe(false);
  });
});
