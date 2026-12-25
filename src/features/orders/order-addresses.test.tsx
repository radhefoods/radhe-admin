// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderRecord } from "../../../mocks/db.ts";
import type { InvoiceDetail, OrderDetail } from "@/lib/api/types";
import { addressLines } from "@/lib/format/names";
import { InvoiceView } from "@/features/payments/invoices";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { OrderView } from "./order-view";

// The two addresses of an order (45): where the goods go and who the
// invoice is made out to. The panel shows what the API answers and can
// change neither.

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

const withOneAddress = () =>
  find(
    (order) => !order.billingAddress && Boolean(order.deliveryAddress.phone),
    "order with one address and a phone number",
  );

/** An order with a billing address of its own, a company and a second line. */
const withTwoAddresses = () =>
  find(
    (order) =>
      Boolean(order.billingAddress?.company) &&
      Boolean(order.payment.invoiceId),
    "invoiced order with a billing address of its own",
  );

async function openOrder(order: OrderRecord) {
  const view = renderPanel(<OrderView />, { params: { id: order.id } });
  await screen.findByRole("heading", {
    level: 1,
    name: new RegExp(order.orderNumber),
  });
  return view;
}

/** The value beside a label of the "Delivery" card. */
function block(label: string): HTMLElement {
  const value = screen.getByText(label, { selector: "dt" }).nextElementSibling;
  if (!(value instanceof HTMLElement)) throw new Error(`No value of ${label}`);
  return value;
}

const linesOf = (element: HTMLElement) =>
  [...element.querySelectorAll("address > span")].map(
    (line) => line.textContent,
  );

async function openInvoice(id: string) {
  renderPanel(<InvoiceView />, { params: { id } });
  const invoice = api.mock.db().invoices.find((entry) => entry.id === id);
  if (!invoice) throw new Error("The demo data has no such invoice");
  await screen.findByRole("heading", { level: 1, name: invoice.number });
  return invoice;
}

/** The lines under a title of the document page. */
function party(title: string): (string | null)[] {
  const heading = screen.getByRole("heading", { level: 3, name: title });
  return [...(heading.parentElement?.querySelectorAll("span") ?? [])].map(
    (line) => line.textContent,
  );
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("what the API answers about the addresses of an order", () => {
  it("answers the delivery address as the billing address of an order with one address", async () => {
    const order = withOneAddress();
    const { order: answer } = await api.request<{ order: OrderDetail }>(
      "GET",
      `/v1/admin/orders/${order.id}`,
    );
    expect(answer.billingSameAsDelivery).toBe(true);
    expect(answer.billingAddress).toEqual(answer.deliveryAddress);
    expect(answer.billingAddress.phone).toBe(order.deliveryAddress.phone);
  });

  it("answers the customer's own billing address, without a phone number", async () => {
    const order = withTwoAddresses();
    const { order: answer } = await api.request<{ order: OrderDetail }>(
      "GET",
      `/v1/admin/orders/${order.id}`,
    );
    expect(answer.billingSameAsDelivery).toBe(false);
    expect(answer.billingAddress).toEqual(order.billingAddress);
    expect(answer.billingAddress).not.toHaveProperty("phone");
    expect(answer.deliveryAddress).toEqual(order.deliveryAddress);
  });

  it("makes the invoice out to the billing address and names where the goods went", async () => {
    const order = withTwoAddresses();
    const billing = order.billingAddress!;
    const { invoice } = await api.request<{ invoice: InvoiceDetail }>(
      "GET",
      `/v1/admin/invoices/${order.payment.invoiceId}`,
    );
    expect(invoice.customer).toMatchObject({
      name: `${billing.firstName} ${billing.lastName}`,
      company: billing.company,
      email: order.customer.email,
    });
    expect(invoice.customer.addressLines).toContain(
      `${billing.street} ${billing.houseNumber}`,
    );
    expect(invoice.deliveryAddress).toMatchObject({
      name: `${order.deliveryAddress.firstName} ${order.deliveryAddress.lastName}`,
    });
    expect(invoice.deliveryAddress?.addressLines).toContain(
      `${order.deliveryAddress.postalCode} ${order.deliveryAddress.city}`,
    );
    expect(invoice.deliveryAddress).not.toHaveProperty("email");

    const single = find(
      (entry) => !entry.billingAddress && Boolean(entry.payment.invoiceId),
      "invoiced order with one address",
    );
    const other = await api.request<{ invoice: InvoiceDetail }>(
      "GET",
      `/v1/admin/invoices/${single.payment.invoiceId}`,
    );
    expect(other.invoice.deliveryAddress).toBeNull();
  });
});

describe("the addresses on the order page", () => {
  it("writes an address as on a parcel, with the country last", () => {
    expect(
      addressLines({
        firstName: "Bina",
        lastName: "Payer",
        company: "Payer & Töchter",
        street: "Rechnungsweg",
        houseNumber: "7",
        additionalLine: "c/o Buchhaltung",
        postalCode: "80331",
        city: "München",
        countryCode: "DE",
      }),
    ).toEqual([
      "Payer & Töchter",
      "Bina Payer",
      "Rechnungsweg 7",
      "c/o Buchhaltung",
      "80331 München",
      "Germany",
    ]);
    // Neither a company nor a second line; a country without a word of its own.
    expect(
      addressLines({
        firstName: "Jonas",
        lastName: "Keller",
        street: "Lindenallee",
        houseNumber: "3",
        postalCode: "50667",
        city: "Köln",
        countryCode: "AT",
      }),
    ).toEqual(["Jonas Keller", "Lindenallee 3", "50667 Köln", "AT"]);
  });

  it("says that the billing address is the shipping address and does not repeat it", async () => {
    const order = withOneAddress();
    await openOrder(order);

    const shipping = block("Shipping address");
    expect(linesOf(shipping)).toEqual(addressLines(order.deliveryAddress));
    expect(
      within(shipping).getByRole("link", { name: order.deliveryAddress.phone }),
    ).toHaveAttribute("href", expect.stringMatching(/^tel:/));

    const billing = block("Billing address");
    expect(billing).toHaveTextContent(/^Same as shipping address$/);
    expect(billing.querySelector("address")).toBeNull();
    // The old single label is gone.
    expect(screen.queryByText("Address", { selector: "dt" })).toBeNull();
  });

  it("shows the billing address of its own beside the shipping address", async () => {
    const order = withTwoAddresses();
    const address = order.billingAddress!;
    await openOrder(order);

    const billing = block("Billing address");
    expect(linesOf(billing)).toEqual([
      address.company,
      `${address.firstName} ${address.lastName}`,
      `${address.street} ${address.houseNumber}`,
      address.additionalLine,
      `${address.postalCode} ${address.city}`,
      "Germany",
    ]);
    expect(screen.queryByText("Same as shipping address")).toBeNull();
    // A billing address has no phone number.
    expect(within(billing).queryByRole("link")).toBeNull();

    // The shipping address stays the one of the order.
    expect(linesOf(block("Shipping address"))).toEqual(
      addressLines(order.deliveryAddress),
    );
    // Nothing was sent: the panel cannot change an address.
    expect(api.calls.filter((call) => call.method !== "GET")).toEqual([]);
  });

  it("leaves the billing block out when the API sends no billing address", async () => {
    // An API from before 2026-12-25 knows neither field: the page says
    // nothing about a billing address then, and still opens.
    const order = withOneAddress();
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      async (...args: Parameters<typeof fetch>): Promise<Response> => {
        const response = await real(...args);
        if (!String(args[0]).endsWith(`/v1/admin/orders/${order.id}`)) {
          return response;
        }
        const data = (await response.json()) as {
          order: Partial<OrderDetail>;
        };
        delete data.order.billingAddress;
        delete data.order.billingSameAsDelivery;
        return new Response(JSON.stringify(data), {
          status: response.status,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    await openOrder(order);

    expect(linesOf(block("Shipping address"))).toEqual(
      addressLines(order.deliveryAddress),
    );
    expect(screen.queryByText("Billing address")).toBeNull();
    expect(screen.queryByText("Same as shipping address")).toBeNull();
  });
});

describe("the addresses on the page of an invoice", () => {
  it("shows the billing address and, when it is another one, where the goods went", async () => {
    const order = withTwoAddresses();
    const invoice = await openInvoice(order.payment.invoiceId!);

    expect(party("Billing address")).toEqual([
      invoice.customer.name,
      invoice.customer.company,
      ...invoice.customer.addressLines,
      invoice.customer.email,
    ]);
    expect(party("Shipping address")).toEqual([
      invoice.deliveryAddress!.name,
      ...invoice.deliveryAddress!.addressLines,
    ]);
    expect(party("Shipping address")).not.toEqual(
      party("Billing address").slice(0, -1),
    );
    expect(
      screen.queryByRole("heading", { level: 3, name: "Customer" }),
    ).toBeNull();
  });

  it("shows the address of the customer as the shipping address when the invoice names no other", async () => {
    const order = find(
      (entry) => !entry.billingAddress && Boolean(entry.payment.invoiceId),
      "invoiced order with one address",
    );
    const invoice = await openInvoice(order.payment.invoiceId!);
    expect(invoice.deliveryAddress).toBeNull();

    const billing = party("Billing address");
    expect(billing.at(-1)).toBe(invoice.customer.email);
    // The same name and lines, without the email address.
    expect(party("Shipping address")).toEqual(billing.slice(0, -1));
  });
});
