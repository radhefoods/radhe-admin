// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UiTextProvider } from "@/components/ui/text";
import type { BillingDashboard } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import {
  billingDay,
  billingMoney,
  billingMonth,
  billingNumber,
} from "../format";
import { BILLING_LANGUAGE_KEY, type BillingLanguage } from "../language";
import { BILLING_TEXT } from "../text";
import { billingUiText } from "../use-billing";
import { BillingDashboardView } from "./dashboard-view";

// The dashboard shows what `GET /dashboard` answers: every figure a test
// expects is read through the API in the test.

let api: TestApi;

vi.setConfig({ testTimeout: 30_000 });

const BASE = "/v1/admin/billing/dashboard";
const en = BILLING_TEXT.en;
const de = BILLING_TEXT.de;

const dashboardOf = (query = "") =>
  api.request<BillingDashboard>("GET", `${BASE}${query}`);

const reads = () =>
  api.calls.filter(
    (call) => call.method === "GET" && call.path.startsWith(BASE),
  );

/** The sentence of a warning, as section 17 of the contract words it. */
function warningText(
  warning: BillingDashboard["warnings"][number],
  language: BillingLanguage,
): string {
  const w = BILLING_TEXT[language].errors.warning;
  switch (warning.code) {
    case "turnover_threshold":
    case "oss_threshold":
      return w[warning.code](
        billingNumber(warning.details.percent, language),
        billingMoney(warning.details.limit, language),
      );
    case "vat_return_due":
    case "vat_return_overdue":
      return w[warning.code](
        warning.details.period,
        billingDay(warning.details.dueDate, language),
      );
    case "company_details_missing":
      return w.company_details_missing(
        warning.details.missing
          .map((detail) => BILLING_TEXT[language].errors.companyDetail[detail])
          .join(", "),
      );
    default:
      return w[warning.code];
  }
}

beforeEach(async () => {
  window.localStorage.setItem(BILLING_LANGUAGE_KEY, "en");
  api = installTestApi();
  await api.signIn();
});

describe("the dashboard of billing", () => {
  it("shows the figures, the warnings and the months of the answer", async () => {
    const data = await dashboardOf();
    api.calls.length = 0;
    renderPanel(<BillingDashboardView />, { path: "/billing" });

    expect(
      await screen.findByRole("heading", { name: en.dashboard.title }),
    ).toBeInTheDocument();
    const money = (cents: number) => billingMoney(cents, "en");
    for (const cents of [
      data.income.total,
      data.expenses.total,
      data.unpaid.amount,
      (data.vat.due ?? data.vat.current).payable,
    ]) {
      expect((await screen.findAllByText(money(cents))).length).toBeGreaterThan(
        0,
      );
    }
    expect(
      screen.getByText(
        en.dashboard.incomeDetail(
          money(data.income.sales),
          money(data.income.other),
        ),
      ),
    ).toBeInTheDocument();
    // The period that is still to be filed comes before the running one.
    const period = (data.vat.due ?? data.vat.current).period;
    expect(
      screen.getByText(
        data.vat.due
          ? en.dashboard.vatDue(period)
          : en.dashboard.vatCurrent(period),
      ),
    ).toBeInTheDocument();
    for (const warning of data.warnings) {
      expect(screen.getByText(warningText(warning, "en"))).toBeInTheDocument();
    }
    for (const row of data.series) {
      // The chart carries its numbers as a table of its own: the month may stand twice.
      expect(
        screen.getAllByRole("rowheader", {
          name: billingMonth(row.month, "en"),
        }).length,
      ).toBeGreaterThan(0);
    }
    // One request, without a range: the API decides what "this month" is.
    expect(reads().map((call) => call.path)).toEqual([BASE]);
  });

  it("carries no segment in its address, its request and its links", async () => {
    const data = await dashboardOf();
    api.calls.length = 0;
    renderPanel(<BillingDashboardView />, { path: "/billing" });
    await screen.findByRole("heading", { name: en.dashboard.title });

    expect(
      (await screen.findAllByText(billingMoney(data.income.total, "en")))
        .length,
    ).toBeGreaterThan(0);
    // Billing sells to consumers only: there is no kind of customer to choose.
    for (const name of ["All", "B2B", "B2C"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(
      screen.getByRole("link", { name: en.dashboard.showUnpaid }),
    ).toHaveAttribute("href", "/billing/documents?kind=invoice&payment=open");
    expect(testNavigation.location).not.toContain("segment");
    expect(reads().length).toBeGreaterThan(0);
    for (const call of reads()) {
      expect(call.path).not.toContain("segment");
    }
  });

  it("does not read a segment from an address of the time before", async () => {
    renderPanel(<BillingDashboardView />, { path: "/billing?segment=b2b" });
    await screen.findByRole("heading", { name: en.dashboard.title });

    // The API refuses a parameter it does not know: the request has none.
    await waitFor(() => expect(reads().length).toBeGreaterThan(0));
    expect(reads().map((call) => call.path)).toEqual([BASE]);
    expect(
      await screen.findByRole("link", { name: en.dashboard.showUnpaid }),
    ).toHaveAttribute("href", "/billing/documents?kind=invoice&payment=open");
  });

  it("asks the API for the range in the address", async () => {
    const data = await dashboardOf();
    api.calls.length = 0;
    renderPanel(<BillingDashboardView />, {
      path: `/billing?from=${data.from}&to=${data.to}`,
    });
    await screen.findByRole("heading", { name: en.dashboard.title });

    await waitFor(() => expect(reads().length).toBeGreaterThan(0));
    expect(reads().map((call) => call.path)).toEqual([
      `${BASE}?from=${data.from}&to=${data.to}`,
    ]);
  });

  it("speaks German when the browser remembers German", async () => {
    window.localStorage.setItem(BILLING_LANGUAGE_KEY, "de");
    const data = await dashboardOf();
    renderPanel(
      <UiTextProvider text={billingUiText("de")}>
        <BillingDashboardView />
      </UiTextProvider>,
      { path: "/billing", permissions: ["billing.read"] },
    );
    expect(
      await screen.findByRole("heading", { name: de.dashboard.title }),
    ).toBeInTheDocument();
    expect(
      (await screen.findAllByText(de.dashboard.income)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(billingMoney(data.income.total, "de")).length,
    ).toBeGreaterThan(0);
    for (const warning of data.warnings) {
      expect(screen.getByText(warningText(warning, "de"))).toBeInTheDocument();
    }
    expect(
      screen.getByRole("link", { name: de.dashboard.showUnpaid }),
    ).toHaveAttribute("href", "/billing/documents?kind=invoice&payment=open");
  });

  it("names the VAT on the fees under the figures, as owed and deducted", async () => {
    const year = (await dashboardOf()).to.slice(0, 4);
    const query = `?from=${year}-01-01&to=${year}-12-31`;
    const data = await dashboardOf(query);
    const feesVat = data.expenses.paymentFeesVat;
    if (!feesVat || feesVat.vatOwed === 0) {
      throw new Error("No fee of the payment provider in the demo year");
    }
    renderPanel(<BillingDashboardView />, { path: `/billing${query}` });

    const money = (cents: number) => billingMoney(cents, "en");
    expect(
      await screen.findByText(
        en.common.feesVat.line(money(feesVat.vatOwed), money(feesVat.inputVat)),
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(en.common.feesVat.note)).toBeInTheDocument();
    // Owed and deducted: the total of the expenses is the answer's, unchanged.
    expect(
      screen.getAllByText(money(data.expenses.total)).length,
    ).toBeGreaterThan(0);
  });
});
