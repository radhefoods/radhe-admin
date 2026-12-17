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

  it("asks again for B2B and for B2C and shows their income and unpaid invoices", async () => {
    const b2b = await dashboardOf("?segment=b2b");
    api.calls.length = 0;
    const { user } = renderPanel(<BillingDashboardView />, {
      path: "/billing",
    });
    await screen.findByRole("heading", { name: en.dashboard.title });

    const all = screen.getByRole("button", {
      name: en.dashboard.segmentName.all,
    });
    expect(all).toHaveAttribute("aria-pressed", "true");
    await user.click(
      screen.getByRole("button", { name: en.dashboard.segmentName.b2b }),
    );
    await waitFor(() =>
      expect(reads().at(-1)?.path).toBe(`${BASE}?segment=b2b`),
    );
    expect(testNavigation.location).toBe("/billing?segment=b2b");
    expect(
      (await screen.findAllByText(billingMoney(b2b.income.total, "en"))).length,
    ).toBeGreaterThan(0);
    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: en.dashboard.showUnpaid }),
      ).toHaveAttribute(
        "href",
        "/billing/documents?kind=invoice&payment=open&customerType=b2b",
      ),
    );

    await user.click(
      screen.getByRole("button", { name: en.dashboard.segmentName.b2c }),
    );
    await waitFor(() =>
      expect(reads().at(-1)?.path).toBe(`${BASE}?segment=b2c`),
    );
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
      screen.getByRole("button", { name: de.dashboard.segmentName.all }),
    ).toBeInTheDocument();
  });
});
