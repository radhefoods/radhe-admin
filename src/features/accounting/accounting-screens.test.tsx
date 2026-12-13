// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import type { AccountingDocument, CursorResult } from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { AccessView } from "./access/access-view";
import { CashFlowView } from "./cash-flow/cash-flow-view";
import { ClosingView } from "./closing/closing-view";
import { CostsView } from "./costs/costs-view";
import { ExpensesView } from "./costs/expenses-view";
import { PurchasesView } from "./costs/purchases-view";
import { DashboardView } from "./dashboard/dashboard-view";
import { DocumentReviewView } from "./documents/document-review-view";
import { DocumentsView } from "./documents/documents-view";
import { InventoryView } from "./inventory/inventory-view";
import { MarketingView } from "./marketing/marketing-view";
import { PaymentsView } from "./payments/payments-view";
import { ProfitLossView } from "./profit-loss/profit-loss-view";
import { RefundsView } from "./refunds/refunds-view";
import { ReportsView } from "./reports/reports-view";
import { SalesInvoicesView } from "./sales/sales-invoices-view";
import { AccountingSettingsView } from "./settings/settings-view";
import { TaxCalendarView } from "./tax/tax-calendar-view";
import { VatView } from "./vat/vat-view";

// The check the brief asks for, on every screen: the owner sees the screen
// with its actions; a tax adviser without grants reads it, sees no button
// that changes anything, and sends nothing but reads.

const BASE = "/v1/admin/accounting";

/** `YYYY-MM` of the month before the running one, in German time. */
function lastMonth(): string {
  const [year = 1970, month = 1] = berlinDay(new Date()).split("-").map(Number);
  return month === 1
    ? `${year - 1}-12`
    : `${year}-${String(month - 1).padStart(2, "0")}`;
}

interface Section {
  title: string;
  path: string;
  view: ReactElement;
  /** The owner sees at least one button that changes the books. */
  changes: boolean;
}

const SECTIONS: Section[] = [
  {
    title: "Accounting Dashboard",
    path: "/accounting",
    view: <DashboardView />,
    changes: false,
  },
  {
    title: "Sales Invoices",
    path: "/accounting/sales-invoices",
    view: <SalesInvoicesView />,
    changes: true,
  },
  {
    title: "Invoices & Documents",
    path: "/accounting/documents",
    view: <DocumentsView />,
    changes: true,
  },
  {
    title: "Purchase Invoices",
    path: "/accounting/purchases",
    view: <PurchasesView />,
    changes: true,
  },
  {
    title: "Business Expenses",
    path: "/accounting/expenses",
    view: <ExpensesView />,
    changes: true,
  },
  {
    title: "Delivery and Supplier Costs",
    path: "/accounting/costs",
    view: <CostsView />,
    changes: true,
  },
  {
    title: "Marketing",
    path: "/accounting/marketing",
    view: <MarketingView />,
    changes: true,
  },
  {
    title: "Payments & Transactions",
    path: "/accounting/payments",
    view: <PaymentsView />,
    changes: true,
  },
  {
    title: "Refunds & Credit Notes",
    path: "/accounting/refunds",
    view: <RefundsView />,
    changes: false,
  },
  {
    title: "VAT / Umsatzsteuer",
    path: "/accounting/vat",
    view: <VatView />,
    changes: false,
  },
  {
    title: "Profit & Loss",
    path: "/accounting/profit-loss",
    view: <ProfitLossView />,
    changes: false,
  },
  {
    title: "Inventory Valuation",
    path: "/accounting/inventory",
    view: <InventoryView />,
    changes: true,
  },
  {
    title: "Cash Flow",
    path: "/accounting/cash-flow",
    view: <CashFlowView />,
    changes: false,
  },
  {
    title: "Tax Calendar & Payments",
    path: "/accounting/tax-calendar",
    view: <TaxCalendarView />,
    changes: true,
  },
  {
    title: "Monthly Accounting Closing",
    // The month before this one: it is over, so it can be closed.
    path: `/accounting/closing?month=${lastMonth()}`,
    view: <ClosingView />,
    changes: true,
  },
  {
    title: "Reports & CA Export",
    path: "/accounting/reports",
    view: <ReportsView />,
    changes: false,
  },
  {
    title: "Steuerberater Access",
    path: "/accounting/access",
    view: <AccessView />,
    changes: true,
  },
  {
    title: "Accounting Settings",
    path: "/accounting/settings",
    view: <AccountingSettingsView />,
    changes: true,
  },
];

/** What a tax adviser may always do: such a button changes nothing in the books. */
const ALWAYS = ["accounting.read", "accounting.export"];

let api: TestApi;

/** Waits until the screen has stopped asking the API. */
async function settled() {
  let seen = -1;
  let quiet = 0;
  await waitFor(
    () => {
      if (api.calls.length === seen) quiet += 1;
      else quiet = 0;
      seen = api.calls.length;
      expect(quiet).toBeGreaterThanOrEqual(3);
    },
    { timeout: 15_000, interval: 60 },
  );
}

/** The permissions of the buttons on the screen that change something. */
function changing(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-permission]")]
    .map((button) => button.dataset.permission ?? "")
    .filter((permission) => !ALWAYS.includes(permission));
}

const failures = () =>
  screen.queryAllByText(/could not be (loaded|opened)|is not open to you/i);

beforeEach(() => {
  api = installTestApi();
});

describe.each(SECTIONS)("$title", ({ title, path, view, changes }) => {
  it("shows the owner the screen with its actions", async () => {
    await api.signIn("owner");
    const { unhandled } = renderPanel(view, { path });
    expect(
      await screen.findByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await settled();
    expect(failures()).toEqual([]);
    expect(unhandled).toEqual([]);
    expect(api.calls.every((call) => call.method === "GET")).toBe(true);
    if (changes) expect(changing().length).toBeGreaterThan(0);
  });

  it("lets a tax adviser without grants read it and change nothing", async () => {
    await api.signIn("adviser");
    const { unhandled } = renderPanel(view, {
      path,
      role: "steuerberater",
      permissions: ["accounting.read", "accounting.export"],
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await settled();
    expect(failures()).toEqual([]);
    expect(unhandled).toEqual([]);
    expect(changing()).toEqual([]);
    expect(api.calls.every((call) => call.method === "GET")).toBe(true);
    // Nothing of the panel outside Tax & Accounting is asked for.
    expect(
      api.calls
        .map((call) => call.path)
        .filter((called) => !called.startsWith(BASE)),
    ).toEqual([]);
  });
});

describe("the review screen of a document", () => {
  async function firstDocument(status: string) {
    const list = await api.request<CursorResult<AccountingDocument>>(
      "GET",
      `${BASE}/documents?status=${status}&limit=1`,
    );
    const found = list.items[0];
    if (!found) throw new Error(`No document is ${status}`);
    return found;
  }

  it("shows the owner the document with its actions", async () => {
    await api.signIn("owner");
    const found = await firstDocument("pending_review");
    const { unhandled } = renderPanel(<DocumentReviewView />, {
      path: `/accounting/documents/${found.id}`,
      params: { id: found.id },
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: found.reference }),
    ).toBeVisible();
    await settled();
    expect(unhandled).toEqual([]);
    expect(changing()).toContain("accounting.approve");
    expect(api.calls.every((call) => call.method === "GET")).toBe(true);
  });

  it("lets a tax adviser without grants read it and change nothing", async () => {
    await api.signIn("adviser");
    const found = await firstDocument("pending_review");
    const { unhandled } = renderPanel(<DocumentReviewView />, {
      path: `/accounting/documents/${found.id}`,
      params: { id: found.id },
      role: "steuerberater",
      permissions: ["accounting.read", "accounting.export"],
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: found.reference }),
    ).toBeVisible();
    await settled();
    expect(unhandled).toEqual([]);
    expect(changing()).toEqual([]);
    expect(
      screen.getAllByRole("button", { name: /Request permission/ }).length,
    ).toBeGreaterThan(0);
    expect(api.calls.every((call) => call.method === "GET")).toBe(true);
  });
});

describe("an employee who is neither the owner nor a tax adviser", () => {
  it("is told that Tax & Accounting is not open, whatever the role allows", async () => {
    await api.signIn("viewer");
    renderPanel(<DashboardView />, { path: "/accounting" });
    expect(
      await screen.findByText("Tax & Accounting is not open to you"),
    ).toBeVisible();
    await settled();
    expect(api.calls.map((call) => call.path)).toEqual([`${BASE}/access/me`]);
  });
});
