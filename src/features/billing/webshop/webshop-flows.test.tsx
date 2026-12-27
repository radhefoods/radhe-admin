// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillingInvoiceCheck,
  BillingSettingsResult,
  BillingShopOrderRow,
  BillingShopOrdersPage,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { billingMoney, billingNumber } from "../format";
import { BillingWebshopView } from "./webshop-view";

// The page shows what the API answers: every expectation is read through
// the API in the test, not taken from the demo data.

let api: TestApi;

vi.setConfig({ testTimeout: 30_000 });

const BASE = "/v1/admin/billing/shop";
const READ_ONLY = ["billing.read", "orders.read"];

const writes = () => api.calls.filter((call) => call.method !== "GET");

const ordersOf = (query = "") =>
  api.request<BillingShopOrdersPage>("GET", `${BASE}/orders${query}`);

const ISSUE_NAME: Record<BillingShopOrderRow["issues"][number], string> = {
  invoice_missing: "Invoice missing",
  cancellation_invoice_missing: "Cancellation invoice missing",
  refund_due: "Refund due",
};

const table = async () =>
  within(
    await screen.findByRole("table", { name: "Paid orders of the webshop" }),
  );

const rowOf = async (order: BillingShopOrderRow) => {
  const link = await (
    await table()
  ).findByRole("link", { name: `Open the order ${order.orderNumber}` });
  const row = link.closest("tr");
  if (!row) throw new Error(`No row for ${order.orderNumber}`);
  return { link, row: within(row) };
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the webshop in the books", () => {
  it("shows the summary and the orders as the API answers them", async () => {
    const answered = await ordersOf();
    api.calls.length = 0;
    renderPanel(<BillingWebshopView />, { path: "/billing/webshop" });

    await table();
    const { summary } = answered;
    for (const amount of [
      summary.payments.amount,
      summary.refunds.amount,
      summary.fees.amount,
      summary.payout,
    ]) {
      // The table stands (as a skeleton) before the answer is there: wait for the figures.
      expect(
        (await screen.findAllByText(billingMoney(amount, "en"))).length,
      ).toBeGreaterThan(0);
    }
    expect(
      screen.getAllByText(billingNumber(summary.attention, "en")).length,
    ).toBeGreaterThan(0);

    for (const order of answered.items) {
      const { link, row } = await rowOf(order);
      expect(link).toHaveAttribute("href", `/orders/${order.orderId}`);
      expect(
        row.getAllByText(billingMoney(order.paid, "en")).length,
      ).toBeGreaterThan(0);
      for (const issue of order.issues) {
        expect(row.getByText(ISSUE_NAME[issue])).toBeInTheDocument();
      }
    }
    expect(writes()).toEqual([]);
  });

  it("asks only for the orders that need a look", async () => {
    const { user } = renderPanel(<BillingWebshopView />, {
      path: "/billing/webshop",
    });
    await table();
    api.calls.length = 0;

    await user.click(screen.getByRole("button", { name: /Show/ }));
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Only orders that need a look",
      }),
    );

    await waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.path.startsWith(`${BASE}/orders?`) &&
            new URL(call.path, "http://x").searchParams.get("state") ===
              "attention",
        ),
      ).toBe(true),
    );
    const answered = await ordersOf("?state=attention");
    for (const order of answered.items) {
      expect(order.issues.length).toBeGreaterThan(0);
      await rowOf(order);
    }
  });

  it("issues the cancellation invoice of an order that lacks one", async () => {
    const attention = await ordersOf("?state=attention&limit=100");
    const order = attention.items.find((item) =>
      item.issues.includes("cancellation_invoice_missing"),
    );
    api.calls.length = 0;
    const { user, unhandled } = renderPanel(<BillingWebshopView />, {
      path: `/billing/webshop?state=attention${
        order ? `&orderNumber=${encodeURIComponent(order.orderNumber)}` : ""
      }`,
    });
    await table();

    if (!order) {
      // The API names no such order: the action is offered nowhere.
      expect(
        screen.queryByRole("button", {
          name: /^Issue the cancellation invoice/,
        }),
      ).not.toBeInTheDocument();
      return;
    }

    const { row } = await rowOf(order);
    await user.click(
      row.getByRole("button", {
        name: `Issue the cancellation invoice of the order ${order.orderNumber}`,
      }),
    );
    const confirm = within(await screen.findByRole("alertdialog"));
    expect(confirm.getByText(/cannot be taken back/)).toBeInTheDocument();
    await user.click(
      confirm.getByRole("button", { name: "Issue cancellation invoice" }),
    );

    await waitFor(() =>
      expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
        `POST ${BASE}/orders/${order.orderId}/cancellation-invoice`,
      ]),
    );
    // The books follow: the order no longer lacks its cancellation invoice.
    await waitFor(async () => {
      const after = await ordersOf(
        `?orderNumber=${encodeURIComponent(order.orderNumber)}`,
      );
      expect(after.items[0]?.issues ?? []).not.toContain(
        "cancellation_invoice_missing",
      );
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: `Issue the cancellation invoice of the order ${order.orderNumber}`,
        }),
      ).not.toBeInTheDocument(),
    );
    expect(unhandled).toEqual([]);
  });

  it("shows the invoice check as the API answers it", async () => {
    const answered = await api.request<BillingInvoiceCheck>(
      "GET",
      `${BASE}/invoice-check`,
    );
    api.calls.length = 0;
    renderPanel(<BillingWebshopView />, {
      path: "/billing/webshop?view=check",
    });

    const missing = within(
      await screen.findByRole("table", {
        name: "Missing details of the invoices of the webshop",
      }),
    );
    for (const count of [
      answered.checked,
      answered.complete,
      answered.incomplete,
    ]) {
      expect(
        screen.getAllByText(billingNumber(count, "en")).length,
      ).toBeGreaterThan(0);
    }
    expect(missing.getAllByRole("row").length).toBeGreaterThan(0);
    if (answered.documents.length > 0) {
      const documents = within(
        screen.getByRole("table", {
          name: "Incomplete invoices and credit notes of the webshop",
        }),
      );
      for (const document of answered.documents) {
        expect(documents.getByText(document.number)).toBeInTheDocument();
      }
    }
    expect(
      api.calls.some((call) => call.path.startsWith(`${BASE}/invoice-check`)),
    ).toBe(true);
    expect(writes()).toEqual([]);
  });

  it("shows everything and changes nothing with billing.read only", async () => {
    const answered = await ordersOf("?state=attention&limit=100");
    api.calls.length = 0;
    renderPanel(<BillingWebshopView />, {
      path: "/billing/webshop?state=attention",
      permissions: READ_ONLY,
    });

    await table();
    for (const order of answered.items.slice(0, 24)) {
      const { row } = await rowOf(order);
      if (order.issues.includes("cancellation_invoice_missing")) {
        expect(
          row.getByRole("button", {
            name: `Issue the cancellation invoice of the order ${order.orderNumber}`,
          }),
        ).toBeDisabled();
      }
    }
    expect(writes()).toEqual([]);
  });

  it("shows the VAT on the fee as a reverse charge, and hides it while the fee has no VAT", async () => {
    const answered = await ordersOf();
    // The demo data treats the fee as a reverse charge and knows fees.
    const feesVat = answered.summary.feesVat;
    expect(feesVat?.treatment).toBe("reverse_charge");
    const withFee = answered.items.find(
      (order) => order.fee !== null && (order.feeVat ?? 0) > 0,
    );
    if (!feesVat || !withFee) throw new Error("No order with a fee");

    const first = renderPanel(<BillingWebshopView />, {
      path: "/billing/webshop",
    });
    const shown = await table();
    await shown.findByRole("columnheader", {
      name: "VAT on fee (reverse charge)",
    });
    const { row } = await rowOf(withFee);
    expect(
      row.getAllByText(billingMoney(withFee.feeVat, "en")).length,
    ).toBeGreaterThan(0);
    // The sum is the one of the answer, named as a reverse charge.
    const tile = screen.getByText("VAT on fees (reverse charge)").parentElement;
    if (!tile) throw new Error("No tile for the VAT on fees");
    expect(tile).toHaveTextContent(billingMoney(feesVat.vatOwed, "en"));
    expect(tile).toHaveTextContent(billingMoney(feesVat.inputVat, "en"));
    // The VAT on the fee moves no money: the payout is the answer's.
    expect(
      screen.getAllByText(billingMoney(answered.summary.payout, "en")).length,
    ).toBeGreaterThan(0);
    first.unmount();

    const { settings } = await api.request<BillingSettingsResult>(
      "GET",
      "/v1/admin/billing/settings",
    );
    await api.request("PUT", "/v1/admin/billing/settings", {
      ...settings,
      paymentFees: { ...settings.paymentFees, treatment: "no_vat" },
    });
    const without = await ordersOf();
    expect(without.summary.feesVat?.treatment).toBe("no_vat");

    renderPanel(<BillingWebshopView />, { path: "/billing/webshop" });
    await rowOf(withFee);
    expect(
      screen.queryByRole("columnheader", {
        name: "VAT on fee (reverse charge)",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("VAT on fees (reverse charge)"),
    ).not.toBeInTheDocument();
  });
});
