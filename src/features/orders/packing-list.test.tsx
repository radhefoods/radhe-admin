// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderRecord } from "../../../mocks/db.ts";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type { OrderStatus } from "@/lib/api/types";
import { API_URL, installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { OrderView } from "./order-view";
import { hasPackingList } from "./packing-list";

// The packing list of an order (9): a PDF for the people who pack it,
// fetched with the session and shown in the viewer of the panel. An order
// that waits for its payment or was cancelled has none.

vi.setConfig({ testTimeout: 40_000 });

let api: TestApi;
const objectUrls: Blob[] = [];

function inStatus(status: OrderStatus): OrderRecord {
  const order = api.mock.db().orders.find((entry) => entry.status === status);
  if (!order) throw new Error(`The demo data has no ${status} order`);
  return order;
}

const open = async (order: OrderRecord, permissions?: string[]) => {
  const view = renderPanel(<OrderView />, {
    params: { id: order.id },
    permissions,
  });
  await screen.findByRole("heading", {
    level: 1,
    name: new RegExp(order.orderNumber),
  });
  return view;
};

const packingList = () =>
  screen.queryByRole("button", { name: "Packing list" });

const requests = () =>
  api.calls.filter((call) => call.path.includes("/packing-list"));

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  // jsdom has no object URLs: the file is caught on the way.
  Object.assign(URL, {
    createObjectURL: (blob: Blob) => {
      objectUrls.push(blob);
      return `blob:packing-list-${objectUrls.length}`;
    },
    revokeObjectURL: () => undefined,
  });
});

afterEach(() => {
  objectUrls.length = 0;
});

describe("the packing list of an order", () => {
  it("is there for every order that is or was to be packed", () => {
    expect(
      (
        [
          "pending_payment",
          "confirmed",
          "processing",
          "dispatched",
          "delivered",
          "cancelled",
          "returned",
        ] as const
      ).filter(hasPackingList),
    ).toEqual([
      "confirmed",
      "processing",
      "dispatched",
      "delivered",
      "returned",
    ]);
  });

  it("opens the PDF of a confirmed order in the viewer", async () => {
    const order = inStatus("confirmed");
    const { user } = await open(order);
    await user.click(screen.getByRole("button", { name: "Packing list" }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: `Packing list ${order.orderNumber}`,
      }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "What goes into the parcel and what it weighs. No prices, no contact details.",
    );
    expect(
      within(dialog).getByTitle(`PDF of Packing list ${order.orderNumber}`),
    ).toHaveAttribute("src", "blob:packing-list-1");
    expect(objectUrls[0]?.type).toBe("application/pdf");
    // One request, with the session, for the English file the API defaults to.
    expect(requests()).toEqual([
      {
        method: "GET",
        path: `/v1/admin/orders/${order.id}/packing-list`,
        body: undefined,
      },
    ]);
    expect(
      within(dialog).getByRole("link", { name: "Open in a new tab" }),
    ).toHaveAttribute("href", "blob:packing-list-1");
  });

  it("saves the file as packing-list-<order number>.pdf", async () => {
    const order = inStatus("processing");
    const { user } = await open(order);
    await user.click(screen.getByRole("button", { name: "Packing list" }));
    const dialog = await screen.findByRole("dialog");

    const saved: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        saved.push(this.download);
      });
    await user.click(within(dialog).getByRole("button", { name: "Download" }));
    expect(saved).toEqual([`packing-list-${order.orderNumber}.pdf`]);
    click.mockRestore();
  });

  it("is offered for a dispatched, a delivered and a returned order too", async () => {
    for (const status of ["dispatched", "delivered", "returned"] as const) {
      const view = await open(inStatus(status));
      expect(packingList()).toBeInTheDocument();
      view.unmount();
    }
  });

  it("is hidden for an order that waits for its payment and for a cancelled one", async () => {
    for (const status of ["pending_payment", "cancelled"] as const) {
      const view = await open(inStatus(status));
      expect(packingList()).not.toBeInTheDocument();
      view.unmount();
    }
    expect(requests()).toEqual([]);
  });

  it("needs no more than the right to read orders", async () => {
    await api.signIn("viewer");
    const order = inStatus("confirmed");
    const { user } = await open(order, ["orders.read"]);
    // The reader cannot move the order on, and still gets its packing list.
    for (const step of screen.getAllByRole("button", { name: /^Mark / })) {
      expect(step).toBeDisabled();
    }
    expect(screen.getByRole("button", { name: "Packing list" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Packing list" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      `Packing list ${order.orderNumber}`,
    );
  });

  it("says in words when the API has nothing to pack", async () => {
    // The order was cancelled meanwhile, on a page that still shows it confirmed.
    const order = inStatus("confirmed");
    const { user, unhandled } = await open(order);
    order.status = "cancelled";
    await user.click(screen.getByRole("button", { name: "Packing list" }));
    // The refusal is reported once, as the message of the panel for its code.
    await waitFor(() => expect(unhandled).toHaveLength(1));
    expect(unhandled[0]).toMatchObject({
      status: 409,
      code: "ORDER_NOT_PACKABLE",
      details: { status: "cancelled" },
    });
    expect(errorMessage(unhandled[0])).toBe(
      "This order has nothing to pack: it waits for its payment or was cancelled.",
    );
    expect(requests()).toHaveLength(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(objectUrls).toEqual([]);
  });
});

describe("the packing list as the API answers it", () => {
  const ask = (order: OrderRecord, query = "") =>
    fetch(`${API_URL}/v1/admin/orders/${order.id}/packing-list${query}`);

  it("answers a PDF named after the order, shown or saved", async () => {
    const order = inStatus("confirmed");
    const shown = await ask(order);
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toBe("application/pdf");
    expect(shown.headers.get("content-disposition")).toBe(
      `inline; filename="packing-list-${order.orderNumber}.pdf"`,
    );
    expect(shown.headers.get("cache-control")).toBe("private, no-store");
    const text = new TextDecoder("latin1").decode(await shown.arrayBuffer());
    expect(text.startsWith("%PDF-")).toBe(true);
    // What goes into the parcel, and nothing about money.
    expect(text).toContain(`Packing list ${order.orderNumber}`);
    expect(text).toContain(order.items[0]!.sku);
    expect(text).not.toMatch(/\d[.,]\d{2} ?(|EUR)/);

    const saved = await ask(order, "?download=true&locale=de");
    expect(saved.headers.get("content-disposition")).toBe(
      `attachment; filename="packing-list-${order.orderNumber}.pdf"`,
    );
    expect(
      new TextDecoder("latin1").decode(await saved.arrayBuffer()),
    ).toContain(`Packliste ${order.orderNumber}`);
  });

  it("refuses an order that has nothing to pack, with its status", async () => {
    for (const status of ["pending_payment", "cancelled"] as const) {
      const refused = await ask(inStatus(status));
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        error: { code: "ORDER_NOT_PACKABLE", details: { status } },
      });
    }
    expect(
      errorMessage(
        new ApiError({
          status: 409,
          code: "ORDER_NOT_PACKABLE",
          message: "The order has nothing to pack.",
          details: { status: "cancelled" },
        }),
      ),
    ).toBe(
      "This order has nothing to pack: it waits for its payment or was cancelled.",
    );
  });

  it("answers the other refusals the documentation names", async () => {
    const order = inStatus("confirmed");
    expect((await ask(order, "?locale=fr")).status).toBe(400);
    expect((await ask(order, "?download=yes")).status).toBe(400);
    const missing = await fetch(
      `${API_URL}/v1/admin/orders/66f0000000000000000fffff/packing-list`,
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      error: { code: "ORDER_NOT_FOUND" },
    });
  });
});
