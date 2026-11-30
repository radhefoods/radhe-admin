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
// about, shown as the API has it and never calculated again.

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
 * Makes an order of the demo one that was placed under the box rules:
 * 64 euros of goods in two boxes, 21.05 kg and 20 kg, the first pack size
 * without a shipping weight on record.
 */
function placedByTheBox(order: OrderRecord, freeByCode = false): void {
  const quote = shippingOf(
    {
      lines: [
        { quantity: 1, unitWeight: 21050, estimated: true },
        { quantity: 4, unitWeight: 5000 },
      ],
      orderValue: 6400,
      freeByCode,
    },
    RULES,
  );
  order.shipping = orderShippingOf(quote, RULES);
  order.items[0]!.unitWeight = 21050;
  order.items[0]!.weightEstimated = true;
  if (order.items[1]) {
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
      "2 boxes · 41.05 kg · 1 free, 1 paid at €4.99",
    );
    expect(boxes).toHaveTextContent(
      "Delivery fee €4.99, for goods worth €64.00 after discount code and coins.",
    );
    expect(
      within(boxes)
        .getAllByRole("listitem")
        .filter((item) => /^(Box|Parcel) \d/.test(item.textContent ?? ""))
        .map((item) => item.textContent),
    ).toEqual(["Box 121.05 kgFree", "Box 220 kg€4.99"]);
    expect(within(boxes).getByText("Weight partly estimated")).toBeVisible();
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
      `${order.items[0]!.sku} · 21.05 kg each (estimated)`,
    );
    expect(items.getByText(order.items[1]!.sku).textContent).toBe(
      `${order.items[1]!.sku} · 5 kg each`,
    );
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
      "2 boxes · 41.05 kg · 1 free, 1 paid at €4.99",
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
    expect(boxes).toHaveTextContent("2 boxes · 41.05 kg · 2 free by code");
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
