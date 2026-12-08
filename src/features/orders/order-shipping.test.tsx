// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderRecord } from "../../../mocks/db.ts";
import {
  DEFAULT_SHIPPING,
  orderShippingOf,
  shippingOf,
} from "../../../mocks/shipping.ts";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { OrderView } from "./order-view";

// The boxes of an order (34): the record of how its delivery fee came
// about, shown as the API has it and never calculated again. Since
// 2026-12-08 a pack weighs what its pack size says; an order from before
// keeps the figures it was placed with.

vi.setConfig({ testTimeout: 40_000 });

let api: TestApi;

function find(
  predicate: (order: OrderRecord) => boolean,
  what: string,
): OrderRecord {
  const order = api.mock.db().orders.find(predicate);
  if (!order) throw new Error(`The demo data has no ${what}`);
  return order;
}

const RULES = { ...DEFAULT_SHIPPING, enabled: true };

/**
 * Makes an order of the demo one that was placed under the box rules of
 * today: 64 euros of goods in two boxes, 25 kg and 16 kg. The first line is
 * sold by the piece and counts with the weight of the rules (0.5 kg a
 * pack); the second weighs what its pack size says.
 */
function placedByTheBox(order: OrderRecord, freeByCode = false): void {
  const quote = shippingOf(
    {
      lines: [
        { quantity: 2, unitWeight: 500, estimated: true },
        { quantity: 8, unitWeight: 5000 },
      ],
      orderValue: 6400,
      freeByCode,
    },
    RULES,
  );
  order.shipping = orderShippingOf(quote, RULES);
  order.items[0]!.packSize = { value: 6, unit: "pcs", label: "6 pcs" };
  order.items[0]!.unitWeight = 500;
  order.items[0]!.weightEstimated = true;
  if (order.items[1]) {
    order.items[1].packSize = { value: 5, unit: "kg", label: "5 kg" };
    order.items[1].unitWeight = 5000;
    order.items[1].weightEstimated = false;
  }
}

/** The rules of a shop before 2026-12-08: the box itself weighed 500 g. */
const RULES_BEFORE = {
  ...RULES,
  boxTareWeight: 500,
  estimate: { packagingPercent: 5, defaultWeight: 500 },
};

/**
 * Makes an order of the demo one from before 2026-12-08: two boxes of
 * 21.55 kg and 20.5 kg, a kilogram of it the boxes themselves, the first
 * pack size without a shipping weight on record then.
 */
function placedBefore(order: OrderRecord): void {
  const quote = shippingOf(
    {
      lines: [
        { quantity: 1, unitWeight: 21050, estimated: true },
        { quantity: 4, unitWeight: 5000 },
      ],
      orderValue: 6400,
    },
    RULES_BEFORE,
  );
  order.shipping = orderShippingOf(quote, RULES_BEFORE);
  order.items[0]!.packSize = { value: 20, unit: "kg", label: "20 kg" };
  order.items[0]!.unitWeight = 21050;
  order.items[0]!.weightEstimated = true;
  if (order.items[1]) {
    order.items[1].packSize = { value: 5, unit: "kg", label: "5 kg" };
    order.items[1].unitWeight = 5000;
    order.items[1].weightEstimated = false;
  }
}

const open = async (order: OrderRecord) => {
  const view = renderPanel(<OrderView />, { params: { id: order.id } });
  await screen.findByRole("heading", {
    level: 1,
    name: new RegExp(order.orderNumber),
  });
  return view;
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the boxes of an order", () => {
  it("shows how the delivery fee came about, box by box", async () => {
    const order = find(
      (entry) => entry.discount === null && entry.items.length >= 2,
      "order of two lines without a code",
    );
    placedByTheBox(order);
    await open(order);

    const boxes = screen.getByRole("region", { name: "Boxes" });
    expect(boxes).toHaveTextContent(
      "2 boxes · 41 kg · 1 free, 1 paid at €4.99",
    );
    expect(boxes).toHaveTextContent(
      "Delivery fee €4.99, for goods worth €64.00 after discount code and coins.",
    );
    expect(
      within(boxes)
        .getAllByRole("listitem")
        .filter((item) => /^(Box|Parcel) \d/.test(item.textContent ?? ""))
        .map((item) => item.textContent),
    ).toEqual(["Box 125 kgFree", "Box 216 kg€4.99"]);
    // "Estimated" is a pack sold by the piece today, counted with the
    // weight of the order's own rules.
    expect(within(boxes).getByText("Weight partly estimated")).toBeVisible();
    expect(boxes).toHaveTextContent(
      "Includes packs sold by the piece, counted with 0.5 kg each.",
    );
    expect(boxes).not.toHaveTextContent("no shipping weight");
    // Packaging is not added: no row for it, and no weight of the box itself.
    expect(boxes).not.toHaveTextContent(/packaging/i);
    expect(boxes).not.toHaveTextContent("the box itself");
    expect(
      within(boxes).queryByText("Free delivery by code"),
    ).not.toBeInTheDocument();
    // The rules are the order's own.
    expect(boxes).toHaveTextContent(
      "The rules when the order was placed: One box free per €39.00 of goods; a box up to 25 kg. Goods up to €20.00: €6.99 per paid box. Goods above €20.00: €4.99 per paid box.",
    );

    // What one pack weighed stands at its line.
    const items = within(
      screen.getByRole("table", { name: `Items of ${order.orderNumber}` }),
    );
    // The article number is still found by itself, with the weight after it.
    expect(items.getByText(order.items[0]!.sku)).toHaveTextContent(
      `${order.items[0]!.sku} · 0.5 kg each (sold by the piece)`,
    );
    expect(items.getByText(order.items[1]!.sku).textContent).toBe(
      `${order.items[1]!.sku} · 5 kg each`,
    );
  });

  it("shows an order from before 2026-12-08 as it was stored, packaging included", async () => {
    const order = find(
      (entry) => entry.discount === null && entry.items.length >= 2,
      "order of two lines without a code",
    );
    placedBefore(order);
    await open(order);

    const boxes = screen.getByRole("region", { name: "Boxes" });
    // The weights of then: the goods and the boxes themselves.
    expect(boxes).toHaveTextContent(
      "2 boxes · 42.05 kg · 1 free, 1 paid at €4.99",
    );
    expect(boxes).toHaveTextContent(
      "Of the weight, 41.05 kg are goods and 1 kg packaging.",
    );
    expect(
      within(boxes)
        .getAllByRole("listitem")
        .filter((item) => /^(Box|Parcel) \d/.test(item.textContent ?? ""))
        .map((item) => item.textContent),
    ).toEqual(["Box 121.55 kgFree", "Box 220.5 kg€4.99"]);
    // The rules are those of the order, the box itself included.
    expect(boxes).toHaveTextContent(
      "One box free per €39.00 of goods; a box up to 25 kg, 0.5 kg of it the box itself.",
    );
    // "Estimated" meant "no shipping weight on record" then.
    expect(within(boxes).getByText("Weight partly estimated")).toBeVisible();
    expect(boxes).toHaveTextContent(
      "A pack size had no shipping weight on record when the order was placed.",
    );
    expect(boxes).not.toHaveTextContent("sold by the piece");
    const items = within(
      screen.getByRole("table", { name: `Items of ${order.orderNumber}` }),
    );
    expect(items.getByText(order.items[0]!.sku)).toHaveTextContent(
      `${order.items[0]!.sku} · 21.05 kg each (estimated)`,
    );
  });

  it("has both kinds in the demo: an order of today and one from before", () => {
    const recorded = api.mock
      .db()
      .orders.filter((entry) => entry.shipping != null);
    const today = recorded.filter(
      (entry) => entry.shipping!.weight.packaging === 0,
    );
    const before = recorded.filter(
      (entry) => entry.shipping!.weight.packaging > 0,
    );
    expect(today).toHaveLength(1);
    expect(before).toHaveLength(1);
    expect(today[0]!.shipping!.weight.total).toBe(
      today[0]!.shipping!.weight.goods,
    );
    expect(today[0]!.shipping!.rules.boxTareWeight).toBe(0);
    expect(before[0]!.shipping!.rules.boxTareWeight).toBe(500);
    expect(before[0]!.shipping!.rules.estimate.packagingPercent).toBe(5);
    expect(before[0]!.items.every((item) => item.weightEstimated)).toBe(true);
  });

  it("is a record: today's rules and the calculator have no say in it", async () => {
    const order = find(
      (entry) => entry.discount === null && entry.items.length >= 2,
      "order of two lines without a code",
    );
    placedByTheBox(order);
    // The rules changed after the order was placed.
    api.mock.db().settings.shipping = {
      ...RULES,
      freeThresholdPerBox: 9900,
      maxBoxWeight: 30000,
      feeTiers: [{ upTo: null, fee: 999 }],
    };
    await open(order);
    const boxes = screen.getByRole("region", { name: "Boxes" });
    expect(boxes).toHaveTextContent(
      "2 boxes · 41 kg · 1 free, 1 paid at €4.99",
    );
    expect(boxes).toHaveTextContent("One box free per €39.00 of goods");
    expect(boxes).not.toHaveTextContent("€99.00");
    // Nothing is asked of the calculator or of the settings.
    expect(
      api.calls.filter(
        (call) =>
          call.path.startsWith("/v1/admin/shipping") ||
          call.path.startsWith("/v1/admin/settings"),
      ),
    ).toEqual([]);
  });

  it("says when a code made the delivery free, and what it saved", async () => {
    const order = find(
      (entry) => entry.discount === null && entry.items.length >= 2,
      "order of two lines without a code",
    );
    placedByTheBox(order, true);
    order.discount = {
      code: "FREESHIP",
      type: "free_delivery",
      value: 0,
      amount: 0,
      state: "used",
    };
    await open(order);

    const boxes = screen.getByRole("region", { name: "Boxes" });
    expect(boxes).toHaveTextContent("2 boxes · 41 kg · 2 free by code");
    expect(within(boxes).getByText("Free delivery by code")).toBeVisible();
    expect(boxes).toHaveTextContent(
      "Without the code the delivery would have cost €4.99.",
    );
    const code = screen.getByRole("region", { name: "Discount code" });
    expect(code).toHaveTextContent("FREESHIP");
    expect(code).toHaveTextContent("Free delivery · €4.99 of delivery saved");
    expect(code).not.toHaveTextContent("off the goods");
  });

  it("shows nothing of it on an order that paid the flat fee", async () => {
    const order = find(
      (entry) => entry.discount === null && entry.items.length >= 1,
      "order without a code",
    );
    // A free-delivery code under the flat fee: free, with nothing recorded to say what it saved.
    order.discount = {
      code: "FREESHIP",
      type: "free_delivery",
      value: 0,
      amount: 0,
      state: "used",
    };
    await open(order);
    expect(
      screen.queryByRole("region", { name: "Boxes" }),
    ).not.toBeInTheDocument();
    const code = screen.getByRole("region", { name: "Discount code" });
    expect(code).toHaveTextContent("Free delivery");
    expect(code).not.toHaveTextContent("saved");
    const items = screen.getByRole("table", {
      name: `Items of ${order.orderNumber}`,
    });
    expect(items).not.toHaveTextContent("kg each");
  });
});
