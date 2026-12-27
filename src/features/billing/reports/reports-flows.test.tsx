// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillingDatevPreview,
  BillingEur,
  BillingOss,
  BillingThresholds,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { billingMoney, billingNumber } from "../format";
import { BillingReportsView } from "./reports-view";

// The page shows what the API answers: every expectation is read through
// the API in the test, not taken from the demo data.

let api: TestApi;

vi.setConfig({ testTimeout: 30_000 });

const BASE = "/v1/admin/billing";

const writes = () => api.calls.filter((call) => call.method !== "GET");

/** The range the page starts with: this year up to today. */
function range() {
  const to = berlinDay();
  return { from: `${to.slice(0, 4)}-01-01`, to };
}

const queryOf = (path: string) => new URL(path, "http://x").searchParams;

const money = (cents: number) => billingMoney(cents, "en");

function expectShown(text: string) {
  expect(screen.getAllByText(text).length).toBeGreaterThan(0);
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  // jsdom has no object URLs: a download is saved from one.
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
});

describe("the reports", () => {
  it("shows the profit on the cash basis as the API answers it", async () => {
    const { from, to } = range();
    const answered = await api.request<BillingEur>(
      "GET",
      `${BASE}/reports/eur?from=${from}&to=${to}`,
    );
    api.calls.length = 0;
    renderPanel(<BillingReportsView />, { path: "/billing/reports" });

    await screen.findByText("Total income");
    for (const amount of [
      answered.income.sales.net,
      answered.income.vatReceived,
      answered.income.total,
      answered.expenses.paymentFees,
      answered.expenses.inputVatPaid,
      answered.expenses.total,
      answered.profit,
    ]) {
      expectShown(money(amount));
    }
    for (const row of answered.expenses.byCategory) {
      const expenses = within(
        screen.getByRole("table", { name: "Expenses in the range" }),
      );
      const cell = expenses.getByText(row.name.en);
      const line = cell.closest("tr");
      if (!line) throw new Error(`No row for ${row.category}`);
      expect(
        within(line).getAllByText(money(row.amount)).length,
      ).toBeGreaterThan(0);
    }
    // The page asked for the range it shows, and for nothing that changes.
    const asked = api.calls.find((call) =>
      call.path.startsWith(`${BASE}/reports/eur`),
    );
    expect(queryOf(asked?.path ?? "").get("from")).toBe(from);
    expect(queryOf(asked?.path ?? "").get("to")).toBe(to);
    expect(writes()).toEqual([]);
  });

  it("shows the limits of the year with their state", async () => {
    const answered = await api.request<BillingThresholds>(
      "GET",
      `${BASE}/reports/thresholds`,
    );
    const STATE = {
      ok: "Within the limit",
      warning: "Close to the limit",
      exceeded: "Limit passed",
    } as const;
    renderPanel(<BillingReportsView />, {
      path: "/billing/reports?view=thresholds",
    });

    await screen.findByText("Turnover of the year");
    for (const threshold of [answered.turnover, answered.oss]) {
      expectShown(money(threshold.value));
      expectShown(money(threshold.limit));
      expectShown(`${billingNumber(threshold.percent, "en")} %`);
      expectShown(STATE[threshold.state]);
    }
    // What follows from a passed limit is for the tax adviser.
    expect(
      screen.getByText(/for the tax adviser to confirm/),
    ).toBeInTheDocument();
  });

  it("shows the sales to other EU countries, and the OSS return of a quarter", async () => {
    const answered = await api.request<BillingOss>(
      "GET",
      `${BASE}/reports/oss?quarter=4`,
    );
    api.calls.length = 0;
    renderPanel(<BillingReportsView />, {
      path: "/billing/reports?view=oss&quarter=4",
    });

    await screen.findByRole("table", {
      name: `Net sales to consumers in other EU countries in ${answered.year}, by country`,
    });
    expectShown(money(answered.tracking.value));
    const asked = api.calls.find((call) =>
      call.path.startsWith(`${BASE}/reports/oss`),
    );
    expect(queryOf(asked?.path ?? "").get("quarter")).toBe("4");
    if (answered.report) {
      const report = within(
        await screen.findByRole("table", {
          name: `Figures of the OSS return ${answered.report.period}`,
        }),
      );
      expect(
        report.getAllByText(money(answered.report.vat)).length,
      ).toBeGreaterThan(0);
    }
  });

  it("downloads the CSV of the chosen type and range", async () => {
    const { from, to } = range();
    const { user, unhandled } = renderPanel(<BillingReportsView />, {
      path: "/billing/reports?view=exports",
    });

    const type = await screen.findByLabelText("What");
    await user.selectOptions(type, "expenses");
    await waitFor(() => expect(type).toHaveValue("expenses"));
    api.calls.length = 0;
    await user.click(screen.getByRole("button", { name: "Download CSV" }));

    await waitFor(() =>
      expect(
        api.calls.some((call) => call.path.startsWith(`${BASE}/exports/csv`)),
      ).toBe(true),
    );
    const asked = api.calls.find((call) =>
      call.path.startsWith(`${BASE}/exports/csv`),
    );
    const query = queryOf(asked?.path ?? "");
    expect(asked?.method).toBe("GET");
    expect(query.get("type")).toBe("expenses");
    expect(query.get("from")).toBe(from);
    expect(query.get("to")).toBe(to);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    expect(unhandled).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it("shows what the DATEV file would hold before it is downloaded", async () => {
    const { from, to } = range();
    const answered = await api.request<BillingDatevPreview>(
      "GET",
      `${BASE}/exports/datev/preview?from=${from}&to=${to}`,
    );
    const { user } = renderPanel(<BillingReportsView />, {
      path: "/billing/reports?view=exports",
    });

    await screen.findByText(
      answered.ready
        ? "Nothing is missing: the file is complete."
        : "Something is missing, named below. The file can still be downloaded.",
    );
    expectShown(billingNumber(answered.bookings, "en"));
    if (answered.skipped.length > 0) {
      const skipped = within(
        screen.getByRole("table", {
          name: "Bookings the DATEV file leaves out",
        }),
      );
      for (const row of answered.skipped) {
        expect(skipped.getAllByText(row.label).length).toBeGreaterThan(0);
      }
    }

    api.calls.length = 0;
    await user.click(
      screen.getByRole("button", { name: "Download DATEV file" }),
    );
    await waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.method === "GET" &&
            call.path.startsWith(`${BASE}/exports/datev?`),
        ),
      ).toBe(true),
    );
  });

  it("shows every report with billing.read only: nothing here changes anything", async () => {
    const answered = await api.request<BillingThresholds>(
      "GET",
      `${BASE}/reports/thresholds`,
    );
    api.calls.length = 0;
    renderPanel(<BillingReportsView />, {
      path: "/billing/reports?view=thresholds",
      permissions: ["billing.read"],
    });

    await screen.findByText("Turnover of the year");
    expectShown(money(answered.turnover.value));
    expect(writes()).toEqual([]);
  });

  it("names the VAT on the fees in the EÜR without adding it to a total", async () => {
    const { from, to } = range();
    const answered = await api.request<BillingEur>(
      "GET",
      `${BASE}/reports/eur?from=${from}&to=${to}`,
    );
    const feesVat = answered.expenses.paymentFeesVat;
    if (!feesVat || feesVat.vatOwed === 0) {
      throw new Error("No fee of the payment provider in the demo year");
    }
    renderPanel(<BillingReportsView />, { path: "/billing/reports" });

    await screen.findByText("Total income");
    expectShown(
      `VAT on fees (§ 13b): owed ${money(feesVat.vatOwed)}, deducted ${money(feesVat.inputVat)}`,
    );
    expectShown(money(answered.expenses.total));
    expect(writes()).toEqual([]);
  });
});
