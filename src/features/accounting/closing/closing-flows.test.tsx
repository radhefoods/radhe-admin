// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  AccountingPeriodDetail,
  AccountingPeriodList,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { monthName } from "./closing-parts";
import { ClosingView } from "./closing-view";

const BASE = "/v1/admin/accounting";

let api: TestApi;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn("owner");
});

/** The months of the running year and of the one before, as the API lists them. */
async function months() {
  const now = await api.request<AccountingPeriodList>("GET", `${BASE}/periods`);
  const before = await api.request<AccountingPeriodList>(
    "GET",
    `${BASE}/periods?year=${now.year - 1}`,
  );
  return [...now.items, ...before.items];
}

async function detailOf(month: string) {
  return api.request<AccountingPeriodDetail>("GET", `${BASE}/periods/${month}`);
}

/** A month that is over, still open, and has open points. */
async function monthToClose(): Promise<AccountingPeriodDetail> {
  for (const row of await months()) {
    if (row.status !== "open" || !row.ended) continue;
    const detail = await detailOf(row.month);
    if (detail.outstanding > 0) return detail;
  }
  throw new Error("The mock has no ended open month with open points");
}

async function closedMonth(): Promise<AccountingPeriodDetail> {
  const row = (await months()).find((entry) => entry.status === "closed");
  if (!row) throw new Error("The mock has no closed month");
  return detailOf(row.month);
}

function open(month: string) {
  return renderPanel(<ClosingView />, {
    path: `/accounting/closing?month=${month}`,
  });
}

const sent = (method: string) =>
  api.calls.filter((call) => call.method === method);

describe("closing a month", () => {
  it("asks before closing a month with open points, and names them", async () => {
    const user = userEvent.setup();
    const month = await monthToClose();
    const name = monthName(month.month);
    open(month.month);

    await user.click(
      await screen.findByRole("button", { name: "Close month" }),
    );
    const first = await screen.findByRole("dialog", { name: `Close ${name}?` });
    await user.click(
      within(first).getByRole("button", { name: "Close month" }),
    );

    // The API refused for the open points: the dialog asks, nothing is closed.
    const asking = await screen.findByRole("dialog", { name: "Close anyway?" });
    const open_ = month.items.filter((item) => !item.done);
    for (const item of open_) {
      expect(within(asking).getByText(item.label)).toBeVisible();
    }
    expect(sent("POST")).toHaveLength(1);
    expect(sent("POST")[0]).toMatchObject({
      path: `${BASE}/periods/${month.month}/close`,
      body: {},
    });
    expect((await detailOf(month.month)).status).toBe("open");

    await user.click(
      within(asking).getByRole("button", { name: "Close anyway" }),
    );
    await waitFor(() => expect(sent("POST")).toHaveLength(2));
    expect(sent("POST")[1]).toMatchObject({
      path: `${BASE}/periods/${month.month}/close`,
      body: { acceptOpenPoints: true },
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect((await detailOf(month.month)).status).toBe("closed");
    expect(await screen.findByText("This month is closed")).toBeVisible();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Close month" }),
    ).not.toBeInTheDocument();
  });

  it("closes nothing when the person stops at the question", async () => {
    const user = userEvent.setup();
    const month = await monthToClose();
    open(month.month);

    await user.click(
      await screen.findByRole("button", { name: "Close month" }),
    );
    const first = await screen.findByRole("dialog");
    await user.click(
      within(first).getByRole("button", { name: "Close month" }),
    );
    const asking = await screen.findByRole("dialog", { name: "Close anyway?" });
    await user.click(within(asking).getByRole("button", { name: "Not now" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(sent("POST")).toHaveLength(1);
    expect((await detailOf(month.month)).status).toBe("open");
  });

  it("sends the note with the closing", async () => {
    const user = userEvent.setup();
    const month = await monthToClose();
    open(month.month);

    await user.click(
      await screen.findByRole("button", { name: "Close month" }),
    );
    const first = await screen.findByRole("dialog");
    await user.type(
      within(first).getByRole("textbox", { name: /Note/ }),
      "Bank statement follows",
    );
    await user.click(
      within(first).getByRole("button", { name: "Close month" }),
    );
    await screen.findByRole("dialog", { name: "Close anyway?" });
    expect(sent("POST")[0]?.body).toEqual({ note: "Bank statement follows" });
  });
});

describe("a closed month", () => {
  it("is locked and offers no way to tick a point", async () => {
    const month = await closedMonth();
    open(month.month);

    expect(await screen.findByText("This month is closed")).toBeVisible();
    expect(screen.getByText("Locked")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Close month" }),
    ).not.toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toEqual([]);
  });

  it("is reopened only with a reason", async () => {
    const user = userEvent.setup();
    const month = await closedMonth();
    const name = monthName(month.month);
    open(month.month);

    await user.click(await screen.findByRole("button", { name: "Reopen" }));
    const dialog = await screen.findByRole("dialog", {
      name: `Reopen ${name}?`,
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Reopen month" }),
    );
    expect(
      await within(dialog).findByText(/Say why the month is opened again/),
    ).toBeVisible();
    expect(sent("POST")).toEqual([]);

    await user.type(
      within(dialog).getByRole("textbox", { name: /Reason/ }),
      "A late credit note of the supplier",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Reopen month" }),
    );
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({
      path: `${BASE}/periods/${month.month}/reopen`,
      body: { note: "A late credit note of the supplier" },
    });
    await waitFor(async () =>
      expect((await detailOf(month.month)).status).toBe("open"),
    );
  });

  it("says that the month is closed when the API refuses a change for it", async () => {
    const month = await closedMonth();
    // What any screen gets for a change in a closed month.
    const response = await fetch(
      `http://localhost:3000${BASE}/periods/${month.month}/confirmations`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: month.items[0]?.key, done: true }),
      },
    );
    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      error: { code: string; details?: { months?: string[] } };
    };
    expect(body.error.code).toBe("ACCOUNTING_PERIOD_CLOSED");
    expect(body.error.details?.months).toContain(month.month);
  });
});

describe("the checklist", () => {
  it("ticks a point that is confirmed by hand", async () => {
    const user = userEvent.setup();
    const month = await monthToClose();
    const point = month.items.find(
      (item) => item.mode === "manual" && !item.done,
    );
    if (!point) throw new Error("The month has no open point to tick by hand");
    open(month.month);

    const row = (await screen.findByText(point.label)).closest("tr");
    if (!row) throw new Error("The point has no row");
    await user.click(within(row).getByRole("checkbox"));

    // With or without a question, the API is told that the point is done.
    const dialog = screen.queryByRole("dialog");
    if (dialog) {
      await user.click(within(dialog).getByRole("button", { name: "Confirm" }));
    }
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({
      path: `${BASE}/periods/${month.month}/confirmations`,
      body: { key: point.key, done: true },
    });
    const after = await detailOf(month.month);
    expect(after.items.find((item) => item.key === point.key)?.done).toBe(true);
    // The count of what is done is the API's, not one more than before.
    expect(after.completed).toBeGreaterThan(month.completed);
  });
});
