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

// The shipping weight of a pack size and whether it ships as a parcel of
// its own (documentation, 34): typed in kilograms on the product page,
// sent as whole grams in the calls the form already makes.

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
    shippingWeight: 5100,
    shipsSeparately: false,
    images: [],
    createdAt: "2026-11-10T08:00:00.000Z",
    ...overrides,
  };
}

describe("the row of a pack size", () => {
  it("shows the weight in kilograms, and nothing while none is on record", () => {
    expect(variantRow(variant()).shippingWeight).toBe("5.1");
    expect(variantRow(variant()).shipsSeparately).toBe(false);
    expect(variantRow(variant({ shippingWeight: null })).shippingWeight).toBe(
      "",
    );
    expect(variantRow(variant({ shipsSeparately: true })).shipsSeparately).toBe(
      true,
    );
    // A new row: not weighed yet, and it travels with the other goods.
    expect(emptyVariantRow().shippingWeight).toBe("");
    expect(emptyVariantRow().shipsSeparately).toBe(false);
  });

  it("stays whole against an API that does not send the two fields yet", () => {
    const older = variant() as Partial<ProductVariant>;
    delete older.shippingWeight;
    delete older.shipsSeparately;
    const row = variantRow(older as ProductVariant);
    expect(row.shippingWeight).toBe("");
    expect(row.shipsSeparately).toBe(false);
    // Nothing typed, nothing sent.
    expect(toVariantPatch(row, older as ProductVariant)).toEqual({});
  });

  it("sends a new pack size its weight in whole grams, and the mark only when it is set", () => {
    const row = {
      ...emptyVariantRow("kg"),
      packSize: { value: "5", unit: "kg" as const },
      regularPrice: "24.99",
    };
    expect(toVariantInput(row)).toEqual({
      packSize: { value: 5, unit: "kg" },
      regularPrice: 2499,
    });
    expect(
      toVariantInput({ ...row, shippingWeight: "5,1", shipsSeparately: true }),
    ).toEqual({
      packSize: { value: 5, unit: "kg" },
      regularPrice: 2499,
      shippingWeight: 5100,
      shipsSeparately: true,
    });
  });

  it("sends a change of a saved pack size, and null for an emptied weight", () => {
    const saved = variant();
    const row = variantRow(saved);
    expect(toVariantPatch(row, saved)).toEqual({});
    expect(toVariantPatch({ ...row, shippingWeight: "5.25" }, saved)).toEqual({
      shippingWeight: 5250,
    });
    // The same weight typed another way is no change.
    expect(toVariantPatch({ ...row, shippingWeight: "5,100" }, saved)).toEqual(
      {},
    );
    expect(toVariantPatch({ ...row, shippingWeight: "" }, saved)).toEqual({
      shippingWeight: null,
    });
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

  it("refuses a weight the API would refuse", () => {
    const schema = productSchema({ creating: true });
    const problems = (shippingWeight: string) => {
      const values = productDefaults();
      values.name.en = "Basmati Rice";
      values.categoryId = "66f000000000000000000001";
      values.vatRate = "7";
      values.variants = [
        {
          ...emptyVariantRow(),
          packSize: { value: "5", unit: "kg" },
          regularPrice: "24.99",
          shippingWeight,
        },
      ];
      const result = schema.safeParse(values);
      return result.success
        ? []
        : result.error.issues.map(
            (issue) => `${issue.path.join(".")}: ${issue.message}`,
          );
    };
    expect(problems("")).toEqual([]);
    expect(problems("5.1")).toEqual([]);
    expect(problems("0")).toEqual([
      "variants.0.shippingWeight: At least 0.001 kg. Leave the field empty for no weight.",
    ]);
    expect(problems("5.1234")).toEqual([
      "variants.0.shippingWeight: Kilograms with at most three decimals. Example: 5.1",
    ]);
    expect(problems("1001")).toEqual([
      "variants.0.shippingWeight: At most 1,000 kg.",
    ]);
  });

  it("puts a refusal of the API at the field of its row", () => {
    expect(variantFieldAliases(2)).toMatchObject({
      shippingWeight: "variants.2.shippingWeight",
      "variants.2.shippingWeight": "variants.2.shippingWeight",
      shipsSeparately: "variants.2.shipsSeparately",
    });
  });
});

describe("the product page", () => {
  let api: TestApi;
  let products: ProductSummary[];

  // The page of a product is a long form with its panels.
  vi.setConfig({ testTimeout: 40_000 });

  const field = (name: string) => {
    const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (!found) throw new Error(`No field "${name}" on the page`);
    return found;
  };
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

  it("saves the weight of a pack size in grams, the mark with it, and removes it again", async () => {
    const dal = products.find((entry) => entry.name.en === "Toor Dal");
    if (!dal) throw new Error('No product "Toor Dal" in the demo data');
    const kilo = dal.variants[0]!;
    const { user } = renderPanel(<ProductView />, {
      path: `/catalogue/products/${dal.id}`,
      params: { id: dal.id },
    });
    const weight = await waitFor(() => field("variants.0.shippingWeight"));
    // Not weighed yet: empty, and the hint says what counts meanwhile.
    expect(weight).toHaveValue("");
    expect(weight).toHaveAccessibleDescription(
      "With its packaging. Empty: estimated from the pack size.",
    );

    // Zero is no weight: said at the field, nothing is asked.
    await user.type(weight, "0");
    await user.click(saveButton());
    expect(
      await screen.findByText(
        "At least 0.001 kg. Leave the field empty for no weight.",
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.clear(weight);
    await user.type(weight, "1,06");
    await user.click(
      screen.getAllByRole("checkbox", {
        name: "Ships as a parcel of its own",
      })[0]!,
    );
    await user.click(saveButton());
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `/v1/admin/products/${dal.id}/variants/${kilo.id}`,
          body: { shippingWeight: 1060, shipsSeparately: true },
        },
      ]),
    );
    expect(stored(dal.id, kilo.id)).toMatchObject({
      shippingWeight: 1060,
      shipsSeparately: true,
    });
    await waitFor(() => expect(saveButton()).toBeDisabled());
    expect(field("variants.0.shippingWeight")).toHaveValue("1.06");

    // An emptied field removes the weight: it is estimated again.
    await user.clear(field("variants.0.shippingWeight"));
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.body).toEqual({ shippingWeight: null });
    expect(stored(dal.id, kilo.id).shippingWeight).toBeNull();
  });
});
