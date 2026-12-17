// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillingNumbering,
  BillingRegisterPage,
  BillingRegisterRow,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { billingMoney, billingNumber } from "../format";
import { BillingRegisterView } from "./register-view";

// The page shows what the API answers: every expectation is read through
// the API in the test, not taken from the demo data.

let api: TestApi;

vi.setConfig({ testTimeout: 30_000 });

const BASE = "/v1/admin/billing/register";
const READ_ONLY = ["billing.read"];

const writes = () => api.calls.filter((call) => call.method !== "GET");

const registerOf = (query = "") =>
  api.request<BillingRegisterPage>("GET", `${BASE}${query}`);

const table = async () =>
  within(
    await screen.findByRole("table", {
      name: "Invoices of the webshop and of billing",
    }),
  );

/** The row of a document, found by the button of its PDF. */
const rowOf = async (document: BillingRegisterRow) => {
  const button = await (
    await table()
  ).findByRole("button", { name: `Show the PDF of ${document.number}` });
  const row = button.closest("tr");
  if (!row) throw new Error(`No row for ${document.number}`);
  return { button, row: within(row) };
};

/** The three sums of the register, as the page names them. */
const sums = async () =>
  within(
    await screen.findByRole("region", {
      name: "Sums of everything the filters match",
    }),
  );

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  // jsdom has no object URLs: a PDF is shown from one.
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
});

describe("the invoice register", () => {
  it("shows the rows and the sums as the API answers them", async () => {
    const answered = await registerOf();
    api.calls.length = 0;
    renderPanel(<BillingRegisterView />, { path: "/billing/register" });

    const shown = await sums();
    for (const amount of [
      answered.sums.net,
      answered.sums.vat,
      answered.sums.gross,
    ]) {
      expect(
        shown.getAllByText(billingMoney(amount, "en")).length,
      ).toBeGreaterThan(0);
    }
    for (const document of answered.items) {
      const { row } = await rowOf(document);
      expect(
        row.getAllByText(billingMoney(document.gross, "en")).length,
      ).toBeGreaterThan(0);
      const link = row.queryByRole("link", {
        name: `Open the document ${document.number}`,
      });
      // A document of billing leads to its page; an invoice of the shop does not.
      if (document.source === "billing") {
        expect(link).toHaveAttribute(
          "href",
          `/billing/documents/${document.id}`,
        );
      } else {
        expect(link).not.toBeInTheDocument();
      }
    }
    expect(writes()).toEqual([]);
  });

  it("asks again with a filter and shows the sums of that answer", async () => {
    const { user } = renderPanel(<BillingRegisterView />, {
      path: "/billing/register",
    });
    await table();
    api.calls.length = 0;

    await user.click(screen.getByRole("button", { name: "Source" }));
    await user.click(await screen.findByRole("menuitem", { name: "Webshop" }));

    await waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.path.startsWith(`${BASE}?`) &&
            new URL(call.path, "http://x").searchParams.get("source") ===
              "shop",
        ),
      ).toBe(true),
    );
    const answered = await registerOf("?source=shop");
    const shown = await sums();
    await waitFor(() =>
      expect(
        shown.getAllByText(billingMoney(answered.sums.gross, "en")).length,
      ).toBeGreaterThan(0),
    );
    for (const document of answered.items) {
      expect(document.source).toBe("shop");
      await rowOf(document);
    }
  });

  it("fetches the PDF of a row from the side that issued it", async () => {
    const answered = await registerOf("?limit=100");
    for (const source of ["shop", "billing"] as const) {
      const document = answered.items.find((item) => item.source === source);
      if (!document) continue;
      api.calls.length = 0;
      const { user, unmount } = renderPanel(<BillingRegisterView />, {
        path: `/billing/register?source=${source}&q=${encodeURIComponent(
          document.number,
        )}`,
      });
      const { button } = await rowOf(document);
      await user.click(button);

      const path =
        source === "shop"
          ? `/v1/admin/invoices/${document.id}/pdf`
          : `/v1/admin/billing/documents/${document.id}/pdf`;
      await waitFor(() =>
        expect(api.calls.some((call) => call.path === path)).toBe(true),
      );
      unmount();
    }
  });

  it("shows the numbering check of a year as the API answers it", async () => {
    const answered = await api.request<BillingNumbering>(
      "GET",
      `${BASE}/numbering`,
    );
    api.calls.length = 0;
    renderPanel(<BillingRegisterView />, {
      path: "/billing/register?view=numbering",
    });

    const series = within(
      await screen.findByRole("table", {
        name: `Number series of ${answered.year}`,
      }),
    );
    for (const row of answered.series) {
      const cell = series.getByText(row.prefix);
      const line = cell.closest("tr");
      if (!line) throw new Error(`No row for ${row.prefix}`);
      expect(
        within(line).getAllByText(billingNumber(row.count, "en")).length,
      ).toBeGreaterThan(0);
      if (row.count > 0) {
        expect(
          within(line).getByText(
            row.gapless ? "Without a gap" : "Not without a gap",
          ),
        ).toBeInTheDocument();
      }
    }
    expect(writes()).toEqual([]);
  });

  it("shows everything with billing.read only; the shop's PDF needs payments.read", async () => {
    const answered = await registerOf();
    api.calls.length = 0;
    renderPanel(<BillingRegisterView />, {
      path: "/billing/register",
      permissions: READ_ONLY,
    });

    const shown = await sums();
    expect(
      shown.getAllByText(billingMoney(answered.sums.gross, "en")).length,
    ).toBeGreaterThan(0);
    for (const document of answered.items) {
      const { button } = await rowOf(document);
      if (document.source === "shop") expect(button).toBeDisabled();
      else expect(button).toBeEnabled();
    }
    expect(writes()).toEqual([]);
  });
});
