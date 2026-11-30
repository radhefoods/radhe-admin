// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { NotificationsView } from "@/features/notifications/notifications-view";
import type { StockAlertSettings } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { BackInStockView } from "./back-in-stock-view";

// Communication → Back in stock (35), against the mock API: the summary,
// the demand with "Notify now", the requests with their detail and
// "Cancel", the rules, and "Check now". The feature is on in the demo data;
// the tests that need it off switch it off first.

const PAGE = "/communication/back-in-stock";
const DEMAND = "What customers wait for, the most wanted first";
const REQUESTS = "Requests to be told when a pack size is back, newest first";

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const paths = () => api.calls.map((call) => call.path);

function variantOf(variantId: string) {
  for (const product of db().products) {
    const variant = product.variants.find((entry) => entry.id === variantId);
    if (variant) return { product, variant };
  }
  throw new Error("The demo data has no such pack size");
}

const packName = (variantId: string) => {
  const { product, variant } = variantOf(variantId);
  return `${product.name.en} (${variant.packSize.label})`;
};

const waiting = (variantId?: string) =>
  db().stockAlerts.filter(
    (alert) =>
      alert.status === "active" &&
      (!variantId || alert.variantId === variantId),
  );

/** The pack size most customers wait for: sold out in the demo data. */
function soldOut(): string {
  const alert = waiting().find(
    (entry) => variantOf(entry.variantId).variant.stock.quantity === 0,
  );
  if (!alert) throw new Error("Nobody waits for a sold-out pack size");
  return alert.variantId;
}

/** A pack size that came back while customers still wait for it. */
function cameBack(): string {
  const alert = waiting().find(
    (entry) => variantOf(entry.variantId).variant.stock.quantity > 0,
  );
  if (!alert) throw new Error("Nobody waits for a pack size that is back");
  return alert.variantId;
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the summary", () => {
  it("shows who waits and how the emails went", async () => {
    renderPanel(<BackInStockView />, { path: PAGE });
    const tile = await screen.findByText("Customers waiting");
    expect(tile.parentElement).toHaveTextContent(String(waiting().length));
    const sent = db().notifications.filter(
      (entry) => entry.type === "back_in_stock" && entry.status === "sent",
    ).length;
    expect(screen.getByText("Emails sent").parentElement).toHaveTextContent(
      String(sent),
    );
    // The failed ones are sent again in the log of messages.
    expect(
      screen.getByRole("link", { name: "Show them, to send again" }),
    ).toHaveAttribute(
      "href",
      "/communication/notifications?type=back_in_stock&status=failed",
    );
    expect(paths()).toContain("/v1/admin/stock-alerts/summary");
    expect(
      screen.queryByText("Switched off: customers cannot ask"),
    ).not.toBeInTheDocument();
  });

  it("says that it is switched off, and still shows what waits", async () => {
    db().stockAlertSettings.enabled = false;
    renderPanel(<BackInStockView />, { path: PAGE });
    expect(
      await screen.findByText("Switched off: customers cannot ask"),
    ).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: DEMAND });
    expect(
      await within(table).findByRole("link", {
        name: packName(soldOut()),
      }),
    ).toBeInTheDocument();
  });
});

describe("the demand", () => {
  it("lists the pack sizes most wanted first, with how they stand now", async () => {
    renderPanel(<BackInStockView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: DEMAND });
    const top = soldOut();
    const link = await within(table).findByRole("link", {
      name: packName(top),
    });
    // A row leads to the requests of its pack size.
    expect(link).toHaveAttribute(
      "href",
      `${PAGE}?tab=requests&variantId=${top}`,
    );
    const rows = within(table).getAllByRole("row");
    // The header, then the most wanted pack size.
    expect(rows[1]).toContainElement(link);
    expect(rows[1]).toHaveTextContent(String(waiting(top).length));
    expect(rows[1]).toHaveTextContent("Not available");

    const back = within(table)
      .getByText(variantOf(cameBack()).variant.sku)
      .closest("tr")!;
    expect(back).toHaveTextContent("Back in stock");
  });

  it("adds the pack sizes nobody waits for any more", async () => {
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: DEMAND });
    await within(table).findAllByRole("link");
    expect(within(table).queryByText("RF-GONE-250G")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("switch", {
        name: "Show pack sizes nobody waits for any more",
      }),
    );
    await waitFor(() =>
      expect(
        paths().some(
          (path) =>
            path.startsWith("/v1/admin/stock-alerts/demand?") &&
            path.includes("waitingOnly=false"),
        ),
      ).toBe(true),
    );
    expect(testNavigation.location).toBe(`${PAGE}?waitingOnly=false`);
    // A pack size that left the catalogue keeps the SKU the request remembers.
    const gone = (await within(table).findByText("RF-GONE-250G")).closest(
      "tr",
    )!;
    expect(gone).toHaveTextContent("No longer in the catalogue");
  });

  it("tells the customers of a pack size that is back, by hand", async () => {
    const variantId = cameBack();
    const before = waiting(variantId).length;
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: DEMAND });
    await user.click(
      await within(table).findByRole("button", {
        name: `Notify now: ${packName(variantId)}`,
      }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(packName(variantId));
    expect(dialog).toHaveTextContent("Customers waiting");
    await user.click(
      within(dialog).getByRole("button", { name: "Notify now" }),
    );

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `/v1/admin/stock-alerts/variants/${variantId}/notify`,
          body: undefined,
        },
      ]),
    );
    expect(
      await screen.findByText(
        `${before} of ${before} customers are being told.`,
      ),
    ).toBeInTheDocument();
    expect(waiting(variantId)).toHaveLength(0);
    const told = db().stockAlerts.filter(
      (alert) => alert.variantId === variantId && alert.status === "notified",
    );
    expect(told).toHaveLength(before);
    expect(told.every((alert) => alert.trigger === "manual")).toBe(true);
    // One email per request, in the log of messages.
    expect(
      told.every((alert) =>
        db().notifications.some(
          (entry) =>
            entry.id === alert.notificationId && entry.type === "back_in_stock",
        ),
      ),
    ).toBe(true);
  });

  it("does not offer it for a pack size that cannot be ordered", async () => {
    renderPanel(<BackInStockView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: DEMAND });
    expect(
      await within(table).findByRole("button", {
        name: `Notify now: ${packName(soldOut())}`,
      }),
    ).toBeDisabled();
  });

  it("shows the refusal of the API when the pack size sold out meanwhile", async () => {
    const variantId = cameBack();
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: DEMAND });
    await user.click(
      await within(table).findByRole("button", {
        name: `Notify now: ${packName(variantId)}`,
      }),
    );
    const dialog = await screen.findByRole("alertdialog");
    // Somebody bought the last units while the dialog was open.
    variantOf(variantId).variant.stock.quantity = 0;
    await user.click(
      within(dialog).getByRole("button", { name: "Notify now" }),
    );
    expect(
      await within(dialog).findByText(
        "This pack size cannot be ordered, so nobody is told about it.",
      ),
    ).toBeInTheDocument();
    expect(waiting(variantId).length).toBeGreaterThan(0);
  });

  it("says so when nobody is waiting", async () => {
    for (const alert of db().stockAlerts) {
      if (alert.status === "active") alert.status = "cancelled";
    }
    renderPanel(<BackInStockView />, { path: PAGE });
    expect(
      await screen.findByText("Nobody is waiting for a product."),
    ).toBeInTheDocument();
  });
});

describe("the requests", () => {
  it("start on the requests that wait, with their count", async () => {
    renderPanel(<BackInStockView />, { path: `${PAGE}?tab=requests` });
    const table = await screen.findByRole("table", { name: REQUESTS });
    const [first] = waiting();
    await within(table).findByRole("button", {
      name: `Open the request of ${first!.email}`,
    });
    expect(paths()).toContain("/v1/admin/stock-alerts?status=active&limit=50");
    expect(paths()).toContain("/v1/admin/stock-alerts/count?status=active");
    expect(within(table).getAllByRole("row")).toHaveLength(
      waiting().length + 1,
    );
  });

  it("narrow to the pack size a row of the demand led to", async () => {
    const variantId = cameBack();
    renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=requests&variantId=${variantId}`,
    });
    const table = await screen.findByRole("table", { name: REQUESTS });
    await waitFor(() =>
      expect(within(table).getAllByRole("row")).toHaveLength(
        waiting(variantId).length + 1,
      ),
    );
    expect(paths()).toContain(
      `/v1/admin/stock-alerts?status=active&variantId=${variantId}&limit=50`,
    );
    expect(
      screen.getByRole("button", { name: "Remove the filter Pack size" }),
    ).toBeInTheDocument();
  });

  it("show the consent and the email of one request", async () => {
    const told = db().stockAlerts.find(
      (alert) => alert.status === "notified" && alert.trigger === "manual",
    );
    if (!told) throw new Error("No request was told by hand in the demo data");
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=requests&status=notified`,
    });
    const table = await screen.findByRole("table", { name: REQUESTS });
    await user.click(
      await within(table).findByRole("button", {
        name: `Open the request of ${told.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(testNavigation.location).toContain(`request=${told.id}`);
    await waitFor(() =>
      expect(paths()).toContain(`/v1/admin/stock-alerts/${told.id}`),
    );
    expect(dialog).toHaveTextContent(told.email);
    expect(dialog).toHaveTextContent("Agreed to the email");
    expect(dialog).toHaveTextContent(
      "Not needed: the account proves the address",
    );
    expect(dialog).toHaveTextContent("By hand");
    expect(
      within(dialog).getByRole("link", { name: "Open the message" }),
    ).toHaveAttribute(
      "href",
      `/communication/notifications/${told.notificationId}`,
    );
    // A request that was told cannot be taken back.
    expect(
      within(dialog).queryByRole("button", { name: "Cancel the request" }),
    ).not.toBeInTheDocument();
  });

  it("take a waiting request back, with a reason", async () => {
    const target = waiting().find(
      (alert) =>
        waiting().filter((other) => other.email === alert.email).length === 1,
    );
    if (!target) throw new Error("No waiting request with its own address");
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=requests`,
    });
    const table = await screen.findByRole("table", { name: REQUESTS });
    await user.click(
      await within(table).findByRole("button", {
        name: `Cancel the request of ${target.email}`,
      }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(target.email);
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Reason/ }),
      "Asked by phone to be taken off",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Cancel the request" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `/v1/admin/stock-alerts/${target.id}/cancel`,
          body: { reason: "Asked by phone to be taken off" },
        },
      ]),
    );
    expect(
      await screen.findByText("The request is cancelled"),
    ).toBeInTheDocument();
    const stored = db().stockAlerts.find((alert) => alert.id === target.id);
    expect(stored).toMatchObject({
      status: "cancelled",
      closedByRole: "admin",
      closeReason: "Asked by phone to be taken off",
    });
  });

  it("offer no action to an admin who may only read", async () => {
    renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=requests`,
      permissions: ["notifications.read"],
    });
    const table = await screen.findByRole("table", { name: REQUESTS });
    await within(table).findAllByRole("button", {
      name: /^Open the request of/,
    });
    expect(
      within(table).queryByRole("button", { name: /^Cancel the request of/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check now" })).toBeDisabled();
  });
});

describe("the rules", () => {
  it("save all six at once, and warn when visitors need not confirm", async () => {
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=rules`,
    });
    const stock = await screen.findByLabelText(
      "Stock from which customers are told",
    );
    expect(stock).toHaveValue("1");
    await user.clear(stock);
    await user.type(stock, "3");
    expect(
      screen.queryByText("Anybody can enter anybody's address"),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("switch", {
        name: "Visitors confirm their address first",
      }),
    );
    expect(
      await screen.findByText("Anybody can enter anybody's address"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [call] = writes();
    expect(call!.method).toBe("PUT");
    expect(call!.path).toBe("/v1/admin/stock-alerts/settings");
    const expected: StockAlertSettings = {
      enabled: true,
      automatic: true,
      guestConfirmation: false,
      minStock: 3,
      perUnit: 0,
      expireAfterDays: 180,
    };
    expect(call!.body).toEqual(expected);
    expect(db().stockAlertSettings).toEqual(expected);
    expect(await screen.findByText("Rules saved")).toBeInTheDocument();
  });

  it("refuse a number the API would refuse, at its field", async () => {
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=rules`,
    });
    const stock = await screen.findByLabelText(
      "Stock from which customers are told",
    );
    await user.clear(stock);
    await user.type(stock, "0");
    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    expect(
      await screen.findByText("Between 1 and 10,000."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("are locked for an admin who may only read", async () => {
    renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=rules`,
      permissions: ["notifications.read"],
    });
    expect(
      await screen.findByLabelText("Stock from which customers are told"),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Save the rules" }),
    ).toBeDisabled();
  });
});

describe("check now", () => {
  const figure = (section: HTMLElement, label: string) =>
    within(section).getByText(label).nextElementSibling;

  it("runs what the shop does every five minutes and shows the five numbers", async () => {
    const back = cameBack();
    const queued = waiting(back).length;
    const checked = new Set(waiting().map((alert) => alert.variantId)).size;
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    await user.click(await screen.findByRole("button", { name: "Check now" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: "/v1/admin/stock-alerts/run",
          body: undefined,
        },
      ]),
    );
    const section = await screen.findByRole("status", {
      name: "The last check",
    });
    expect(figure(section, "Pack sizes checked")).toHaveTextContent(
      String(checked),
    );
    expect(figure(section, "Back")).toHaveTextContent("1");
    expect(figure(section, "Emails queued")).toHaveTextContent(String(queued));
    expect(figure(section, "Requests lapsed")).toHaveTextContent("0");
    expect(figure(section, "Requests closed")).toHaveTextContent("0");
    expect(waiting(back)).toHaveLength(0);
  });

  it("says why nothing is queued while it is switched off", async () => {
    db().stockAlertSettings.enabled = false;
    const before = waiting().length;
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    await screen.findByText("Switched off: customers cannot ask");
    await user.click(screen.getByRole("button", { name: "Check now" }));
    const section = await screen.findByRole("status", {
      name: "The last check",
    });
    expect(figure(section, "Emails queued")).toHaveTextContent("0");
    expect(section).toHaveTextContent(
      "Back-in-stock emails are switched off, so a check queues nothing.",
    );
    expect(waiting()).toHaveLength(before);
  });
});

describe("the log of messages", () => {
  it("names the back-in-stock emails and filters by them", async () => {
    renderPanel(<NotificationsView />, {
      path: "/communication/notifications?type=back_in_stock&status=failed",
    });
    const table = await screen.findByRole("table", {
      name: "Messages to customers, newest first",
    });
    expect(
      await within(table).findByRole("link", { name: "Back in stock" }),
    ).toBeInTheDocument();
    expect(paths()).toContain(
      "/v1/admin/notifications?status=failed&type=back_in_stock&limit=50",
    );
  });
});
