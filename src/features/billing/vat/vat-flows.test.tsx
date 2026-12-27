// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillingVatPeriodRow,
  BillingVatPeriods,
  BillingVatReturn,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { billingDay, billingEuros, billingMoney } from "../format";
import { BillingVatReturnView } from "./vat-return-view";
import { BillingVatReturnsView } from "./vat-returns-view";

// The pages show what the API answers: every expectation is read through
// the API in the test, not taken from the demo data.

let api: TestApi;

vi.setConfig({ testTimeout: 30_000 });

const BASE = "/v1/admin/billing/vat-returns";
const READ_ONLY = ["billing.read"];

const writes = () => api.calls.filter((call) => call.method !== "GET");

const pathOf = (period: string) => `${BASE}/${encodeURIComponent(period)}`;

const periodsOf = (year?: number) =>
  api.request<BillingVatPeriods>(
    "GET",
    year === undefined ? BASE : `${BASE}?year=${year}`,
  );

const returnOf = (period: string) =>
  api.request<BillingVatReturn>("GET", pathOf(period));

/**
 * The newest period that is over, not filed. Only the newest filed period
 * can be opened again, so this is the one a test can file and reopen.
 */
async function newestOverPeriod(): Promise<BillingVatPeriodRow> {
  const { year } = await periodsOf();
  const over = [
    ...(await periodsOf(year - 1)).periods,
    ...(await periodsOf(year)).periods,
  ].filter((period) => period.complete);
  const newest = over.at(-1);
  if (!newest) throw new Error("No period that is over in the demo data");
  if (newest.filedAt !== null) {
    await api.request("POST", `${pathOf(newest.period)}/reopen`, {
      reason: "Arranged by the test",
    });
  }
  api.calls.length = 0;
  return newest;
}

function renderReturn(period: string, permissions?: string[]) {
  return renderPanel(<BillingVatReturnView />, {
    path: `/billing/vat-returns/${encodeURIComponent(period)}`,
    // The route hands the segment over as the address has it.
    params: { period: encodeURIComponent(period) },
    permissions,
  });
}

const linesOf = async (period: string) =>
  within(
    await screen.findByRole("table", {
      name: `Lines of the VAT return ${period}`,
    }),
  );

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the VAT return periods of a year", () => {
  it("lists the periods the API answers, each with a link to its return", async () => {
    const answered = await periodsOf();
    renderPanel(<BillingVatReturnsView />, { path: "/billing/vat-returns" });

    const table = within(
      await screen.findByRole("table", {
        name: `VAT return periods of ${answered.year}`,
      }),
    );
    for (const period of answered.periods) {
      const link = await table.findByRole("link", {
        name: `Open the VAT return ${period.period}`,
      });
      expect(link).toHaveAttribute(
        "href",
        `/billing/vat-returns/${encodeURIComponent(period.period)}`,
      );
      const row = link.closest("tr");
      if (!row) throw new Error(`No row for ${period.period}`);
      expect(
        within(row).getByText(billingDay(period.dueDate, "en")),
      ).toBeInTheDocument();
    }
    expect(writes()).toEqual([]);
  });

  it("asks for the year before when stepping back", async () => {
    const answered = await periodsOf();
    api.calls.length = 0;
    const { user } = renderPanel(<BillingVatReturnsView />, {
      path: "/billing/vat-returns",
    });
    await screen.findByRole("table", {
      name: `VAT return periods of ${answered.year}`,
    });

    await user.click(screen.getByRole("button", { name: "The year before" }));

    await screen.findByRole("table", {
      name: `VAT return periods of ${answered.year - 1}`,
    });
    expect(
      api.calls.some(
        (call) => call.path === `${BASE}?year=${answered.year - 1}`,
      ),
    ).toBe(true);
  });
});

describe("one VAT return", () => {
  it("shows the figures as the API answers them", async () => {
    const { period } = await newestOverPeriod();
    const answered = await returnOf(period);
    api.calls.length = 0;
    renderReturn(period);

    const lines = await linesOf(period);
    for (const line of answered.figures.lines) {
      expect(lines.getAllByText(line.label.en).length).toBeGreaterThan(0);
      if (line.baseEuro !== undefined) {
        expect(
          lines.getAllByText(billingEuros(line.baseEuro, "en")).length,
        ).toBeGreaterThan(0);
      }
      if (line.tax !== undefined) {
        expect(
          lines.getAllByText(billingMoney(line.tax, "en")).length,
        ).toBeGreaterThan(0);
      }
    }
    expect(
      screen.getAllByText(billingMoney(answered.figures.payable, "en")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(
        "Copy these figures into ELSTER. Nothing is sent from here.",
      ),
    ).toBeInTheDocument();
    // Looking at a return changes nothing.
    expect(writes()).toEqual([]);
  });

  it("marks the return as filed and opens it again with a reason", async () => {
    const { period } = await newestOverPeriod();
    const { user, unhandled } = renderReturn(period);
    await linesOf(period);

    await user.click(screen.getByRole("button", { name: "Mark as filed" }));
    const confirm = within(await screen.findByRole("alertdialog"));
    // The confirmation says that the period is closed afterwards.
    expect(confirm.getByText(/the period is closed/)).toBeInTheDocument();
    await user.click(confirm.getByRole("button", { name: "Mark as filed" }));

    await waitFor(() =>
      expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
        `POST ${pathOf(period)}/file`,
      ]),
    );
    const filed = await returnOf(period);
    expect(filed.filedAt).not.toBeNull();
    // The page follows the answer: the return can now be opened again.
    const reopen = await screen.findByRole("button", { name: "Open again" });
    expect(
      screen.queryByRole("button", { name: "Mark as filed" }),
    ).not.toBeInTheDocument();

    api.calls.length = 0;
    await user.click(reopen);
    const ask = within(await screen.findByRole("alertdialog"));
    // Without a reason the period stays closed.
    expect(ask.getByRole("button", { name: "Open again" })).toBeDisabled();
    await user.type(
      ask.getByLabelText(/Why it is opened again/),
      "A receipt of November arrived late",
    );
    await user.click(ask.getByRole("button", { name: "Open again" }));

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${pathOf(period)}/reopen`,
          body: { reason: "A receipt of November arrived late" },
        },
      ]),
    );
    expect((await returnOf(period)).filedAt).toBeNull();
    await screen.findByRole("button", { name: "Mark as filed" });
    expect(unhandled).toEqual([]);
  });

  it("shows everything and changes nothing with billing.read only", async () => {
    const { period } = await newestOverPeriod();
    const answered = await returnOf(period);
    api.calls.length = 0;
    const { user } = renderReturn(period, READ_ONLY);

    await linesOf(period);
    expect(
      screen.getAllByText(billingMoney(answered.figures.payable, "en")).length,
    ).toBeGreaterThan(0);
    const button = screen.getByRole("button", { name: "Mark as filed" });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("says how much of Kennzahl 46 and 67 comes from the fees of the payment provider", async () => {
    const { year } = await periodsOf();
    const periods = [
      ...(await periodsOf(year - 1)).periods,
      ...(await periodsOf(year)).periods,
    ];
    let found: BillingVatReturn | undefined;
    for (const { period } of periods.reverse()) {
      const answered = await returnOf(period);
      if ((answered.figures.paymentFees?.vatOwed ?? 0) > 0) {
        found = answered;
        break;
      }
    }
    if (!found?.figures.paymentFees) {
      throw new Error("No period with a fee of the payment provider");
    }
    const fees = found.figures.paymentFees;
    api.calls.length = 0;
    renderReturn(found.period);

    await linesOf(found.period);
    const info = within(
      screen.getByRole("region", { name: "Payment provider fees" }),
    );
    expect(info.getByText(/Reverse charge/)).toBeInTheDocument();
    for (const [label, cents] of [
      ["Base", fees.base],
      ["VAT owed (Kennzahl 46)", fees.vatOwed],
      ["Input VAT (Kennzahl 67)", fees.inputVat],
    ] as const) {
      const value = info.getByText(label).nextElementSibling;
      expect(value).toHaveTextContent(billingMoney(cents, "en"));
    }
    // What is payable is the figure of the answer: nothing is added here.
    expect(
      screen.getAllByText(billingMoney(found.figures.payable, "en")).length,
    ).toBeGreaterThan(0);
    expect(writes()).toEqual([]);
  });
});
