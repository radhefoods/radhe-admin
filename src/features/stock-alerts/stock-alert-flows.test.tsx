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

/** A pack size that came back while customers still wait for it: no email yet. */
function cameBack(): string {
  const alert = waiting().find(
    (entry) =>
      variantOf(entry.variantId).variant.stock.quantity > 0 &&
      waiting(entry.variantId).every((other) => !other.notificationId),
  );
  if (!alert) throw new Error("Nobody waits for a pack size that is back");
  return alert.variantId;
}

const emailOf = (alert: { notificationId: string | null }) =>
  db().notifications.find((entry) => entry.id === alert.notificationId);

/** A request that still waits because its email failed, or is on its way. */
function waitingWith(status: "failed" | "queued") {
  const alert = waiting().find((entry) => emailOf(entry)?.status === status);
  if (!alert) throw new Error(`No waiting request with a ${status} email`);
  return alert;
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
    // A request is deleted when its email was sent: how many customers
    // were told is the number of emails, not of requests.
    expect(sent).toBeGreaterThan(0);
    expect(
      db().stockAlerts.filter((alert) => alert.status === "notified"),
    ).toHaveLength(0);
    const told = screen.getByText("Customers told").parentElement;
    expect(told).toHaveTextContent(String(sent));
    expect(
      screen.getByRole("link", { name: "Show the emails" }),
    ).toHaveAttribute(
      "href",
      "/communication/notifications?type=back_in_stock",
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
    // A request that ended before 26 Dec 2026 and is still on record: the
    // only kind that does not wait any more.
    const ended = db().stockAlerts.find(
      (alert) => alert.sku === "RF-GONE-250G",
    );
    if (!ended) throw new Error("The demo data lacks the gone pack size");
    ended.status = "cancelled";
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
      await screen.findByText(`${before} emails are being sent.`),
    ).toBeInTheDocument();
    // The requests go on waiting until the email provider has taken the
    // emails: one email per request, in the queue of messages.
    const asked = waiting(variantId);
    expect(asked).toHaveLength(before);
    expect(asked.every((alert) => alert.trigger === "manual")).toBe(true);
    expect(
      asked.every((alert) => {
        const email = emailOf(alert);
        return email?.type === "back_in_stock" && email.status === "queued";
      }),
    ).toBe(true);

    const emails = asked.map((alert) => alert.notificationId);

    // A few seconds later the page reads again by itself: the emails are
    // sent, and the requests are deleted with that. Nobody waits for the
    // pack size, and nothing of the requests is left but their emails.
    const row = within(table).getByRole("button", {
      name: `Notify now: ${packName(variantId)}`,
    });
    await waitFor(() => expect(row).not.toBeInTheDocument(), {
      timeout: 6000,
    });
    expect(
      db().stockAlerts.filter((alert) => alert.variantId === variantId),
    ).toHaveLength(0);
    expect(
      db().notifications.filter(
        (entry) => emails.includes(entry.id) && entry.status === "sent",
      ),
    ).toHaveLength(before);
  });

  it("sends a failed email again, and counts the ones still on their way", async () => {
    const failed = waitingWith("failed");
    const pending = waitingWith("queued");
    expect(pending.variantId).toBe(failed.variantId);
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: DEMAND });
    await user.click(
      await within(table).findByRole("button", {
        name: `Notify now: ${packName(failed.variantId)}`,
      }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "An email that failed before is sent again.",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Notify now" }),
    );
    // All four numbers of the answer make the sentence.
    expect(
      await screen.findByText(
        "1 failed email is being sent again, 1 is still on its way from before.",
      ),
    ).toBeInTheDocument();
    expect(emailOf(failed)).toMatchObject({ status: "queued", attempts: 0 });
    expect(failed.trigger).toBe("manual");
    // No second email for the request whose first is still in the queue.
    expect(
      db().notifications.filter((entry) => entry.to === pending.email),
    ).toHaveLength(1);
  });

  it("does not call it sent when every email is still on its way", async () => {
    const variantId = cameBack();
    const before = waiting(variantId).length;
    await api.request(
      "POST",
      `/v1/admin/stock-alerts/variants/${variantId}/notify`,
    );
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    const table = await screen.findByRole("table", { name: DEMAND });
    await user.click(
      await within(table).findByRole("button", {
        name: `Notify now: ${packName(variantId)}`,
      }),
    );
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Notify now",
      }),
    );
    expect(
      await screen.findByText(`${before} are still on their way from before.`),
    ).toBeInTheDocument();
    expect(
      db().notifications.filter(
        (entry) =>
          entry.type === "back_in_stock" &&
          waiting(variantId).some((alert) => alert.notificationId === entry.id),
      ),
    ).toHaveLength(before);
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

  it("show the consent of one request", async () => {
    const asked = waiting().find((alert) => alert.customerId !== null);
    if (!asked) throw new Error("No customer waits in the demo data");
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=requests`,
    });
    const table = await screen.findByRole("table", { name: REQUESTS });
    await user.click(
      await within(table).findByRole("button", {
        name: `Open the request of ${asked.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(testNavigation.location).toContain(`request=${asked.id}`);
    await waitFor(() =>
      expect(paths()).toContain(`/v1/admin/stock-alerts/${asked.id}`),
    );
    expect(dialog).toHaveTextContent(asked.email);
    expect(dialog).toHaveTextContent("Agreed to the email");
    expect(dialog).toHaveTextContent(
      "Not needed: the account proves the address",
    );
    // Said with the status: the request is gone once its email was sent.
    expect(dialog).toHaveTextContent(
      "It is deleted as soon as its email was sent.",
    );
    // A request that waits can be taken back.
    expect(
      within(dialog).getByRole("button", { name: "Cancel the request" }),
    ).toBeEnabled();
  });

  it("say that a failed email is sent again with “Notify now”", async () => {
    const failed = waitingWith("failed");
    const hint =
      "The email failed. “Notify now” on this pack size sends it again.";
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=requests`,
    });
    const table = await screen.findByRole("table", { name: REQUESTS });
    const open = await within(table).findByRole("button", {
      name: `Open the request of ${failed.email}`,
    });
    const row = open.closest("tr") as HTMLElement;
    // The request still waits; only its email failed.
    expect(row).toHaveTextContent("Waiting");
    expect(row).toHaveTextContent("Failed");
    expect(row).toHaveTextContent(hint);
    // One request has the hint: an email on its way has none.
    expect(within(table).getAllByText(hint)).toHaveLength(1);

    await user.click(open);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(hint);
    expect(dialog).toHaveTextContent("No: the email failed");
  });

  it("offer only the requests that wait, also for an old link to the told ones", async () => {
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=requests&status=notified`,
    });
    const table = await screen.findByRole("table", { name: REQUESTS });
    await within(table).findAllByRole("button", {
      name: /^Open the request of/,
    });
    // `notified` is no status of the list any more: it starts on the
    // requests that wait.
    const asked = paths().filter((path) =>
      path.startsWith("/v1/admin/stock-alerts?"),
    );
    expect(asked.length).toBeGreaterThan(0);
    for (const path of asked) {
      expect(new URL(path, "http://x").searchParams.get("status")).toBe(
        "active",
      );
    }
    await user.click(screen.getByRole("button", { name: /^Status/ }));
    await screen.findByRole("menuitem", { name: "Waiting" });
    expect(
      screen.getByRole("menuitem", { name: "Not confirmed" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "All" })).toBeInTheDocument();
    for (const name of ["Told", "Cancelled", "Expired"]) {
      expect(screen.queryByRole("menuitem", { name })).not.toBeInTheDocument();
    }
  });

  it("take a waiting request back, which deletes it", async () => {
    const target = waiting().find(
      (alert) =>
        alert.customerId === null &&
        waiting().filter((other) => other.email === alert.email).length === 1,
    );
    if (!target) throw new Error("No waiting visitor with their own address");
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
    expect(dialog).toHaveTextContent("Cancel and delete this request?");
    expect(dialog).toHaveTextContent(target.email);
    // A visitor's address is kept nowhere else: it goes with the request.
    expect(dialog).toHaveTextContent(
      "The request is deleted, and the email address with it",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Reason/ }),
      "Asked by phone to be taken off",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Cancel and delete" }),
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
      await screen.findByText("The request is cancelled and deleted"),
    ).toBeInTheDocument();
    // Gone from the records, and from the list.
    expect(
      db().stockAlerts.find((alert) => alert.id === target.id),
    ).toBeUndefined();
    await waitFor(() =>
      expect(
        within(table).queryByRole("button", {
          name: `Cancel the request of ${target.email}`,
        }),
      ).not.toBeInTheDocument(),
    );
  });

  it("say that a customer keeps the account, and treat a request that is gone already as done", async () => {
    const target = waiting().find(
      (alert) =>
        alert.customerId !== null &&
        waiting().filter((other) => other.email === alert.email).length === 1,
    );
    if (!target) throw new Error("No customer with one waiting request");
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
    expect(dialog).toHaveTextContent(
      "The request is deleted. The account and its email address stay.",
    );
    // Its email was sent meanwhile: the request is gone before the click.
    const stored = db().stockAlerts;
    stored.splice(stored.indexOf(target), 1);
    await user.click(
      within(dialog).getByRole("button", { name: "Cancel and delete" }),
    );

    // `404 STOCK_ALERT_NOT_FOUND`: no error, the row simply leaves.
    expect(
      await screen.findByText("The request was gone already"),
    ).toBeInTheDocument();
    expect(writes().map((call) => call.path)).toEqual([
      `/v1/admin/stock-alerts/${target.id}/cancel`,
    ]);
    await waitFor(() =>
      expect(
        within(table).queryByRole("button", {
          name: `Cancel the request of ${target.email}`,
        }),
      ).not.toBeInTheDocument(),
    );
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
  it("save all six at once, with the confirmation of visitors always on", async () => {
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=rules`,
    });
    const stock = await screen.findByLabelText(
      "Stock from which customers are told",
    );
    expect(stock).toHaveValue("1");
    await user.clear(stock);
    await user.type(stock, "3");
    // A fixed line, not a switch.
    expect(
      screen.getByText("Visitors always confirm their address"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /confirm/i }),
    ).not.toBeInTheDocument();
    const days = screen.getByLabelText("Days until a request is deleted");
    expect(days).toHaveValue("180");
    expect(
      screen.getByText(
        "A request is deleted as soon as its email was sent, when the customer unsubscribes, and after this many days at the latest.",
      ),
    ).toBeInTheDocument();
    await user.clear(days);
    await user.type(days, "365");

    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [call] = writes();
    expect(call!.method).toBe("PUT");
    expect(call!.path).toBe("/v1/admin/stock-alerts/settings");
    const expected: StockAlertSettings = {
      enabled: true,
      automatic: true,
      guestConfirmation: true,
      minStock: 3,
      perUnit: 0,
      expireAfterDays: 365,
    };
    expect(call!.body).toEqual(expected);
    expect(db().stockAlertSettings).toEqual(expected);
    expect(await screen.findByText("Rules saved")).toBeInTheDocument();
  });

  it('take 1 to 365 days, and no "never"', async () => {
    const { user } = renderPanel(<BackInStockView />, {
      path: `${PAGE}?tab=rules`,
    });
    const days = await screen.findByLabelText(
      "Days until a request is deleted",
    );
    for (const refused of ["0", "366"]) {
      await user.clear(days);
      await user.type(days, refused);
      await user.click(screen.getByRole("button", { name: "Save the rules" }));
      expect(await screen.findByText("Between 1 and 365.")).toBeInTheDocument();
      await waitFor(() => expect(days).toHaveAttribute("aria-invalid", "true"));
    }
    expect(writes()).toHaveLength(0);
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

  it("runs what the shop does every five minutes and shows its numbers", async () => {
    // A request that ended before 26 Dec 2026 and is still on record.
    const old = db().stockAlerts.find((alert) => alert.status === "active");
    if (!old) throw new Error("Nobody waits in the demo data");
    db().stockAlerts.push({
      ...old,
      id: "66ff000000000000000000aa",
      status: "expired",
      email: "ended.before@example.com",
      customerId: null,
      notificationId: null,
    });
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
    // Two pack sizes are back; only the one without emails gets new ones.
    // A failed email is not sent again by a run, one on its way not twice.
    expect(figure(section, "Back")).toHaveTextContent("2");
    expect(figure(section, "Emails queued")).toHaveTextContent(String(queued));
    // Deleted, each kind by its name: none waited too long, one pack size
    // left the catalogue, one request had ended long ago.
    expect(figure(section, "Deleted: waited too long")).toHaveTextContent("0");
    expect(figure(section, "Deleted: pack size gone")).toHaveTextContent("1");
    expect(figure(section, "Old finished requests deleted")).toHaveTextContent(
      "1",
    );
    expect(
      db().stockAlerts.every(
        (alert) => alert.status === "active" || alert.status === "unconfirmed",
      ),
    ).toBe(true);
    expect(
      waiting(back).every((alert) => emailOf(alert)?.status === "queued"),
    ).toBe(true);
    expect(waiting(back).every((alert) => alert.trigger === "automatic")).toBe(
      true,
    );
  });

  it("says that nothing was checked while it is switched off", async () => {
    db().stockAlertSettings.enabled = false;
    const before = waiting().length;
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    await screen.findByText("Switched off: customers cannot ask");
    await user.click(screen.getByRole("button", { name: "Check now" }));
    const section = await screen.findByRole("status", {
      name: "The last check",
    });
    // The sentence stands in place of the five numbers.
    expect(section).toHaveTextContent(/^Nothing was checked at /);
    expect(section).toHaveTextContent("Back-in-stock emails are switched off.");
    expect(within(section).queryByText("Emails queued")).toBeNull();
    expect(waiting()).toHaveLength(before);
  });

  it("says that nothing was checked while the emails are not sent by themselves", async () => {
    db().stockAlertSettings.automatic = false;
    const back = cameBack();
    const { user } = renderPanel(<BackInStockView />, { path: PAGE });
    // Said on the page without pressing anything, with the way to the rules.
    const notice = (
      await screen.findByText("Automatic sending is off")
    ).closest('[role="status"]') as HTMLElement;
    expect(notice).toHaveTextContent(
      "Customers are told only when you press “Notify now”.",
    );
    await user.click(screen.getByRole("button", { name: "Check now" }));
    const section = await screen.findByRole("status", {
      name: "The last check",
    });
    expect(section).toHaveTextContent(
      "The emails are not sent automatically, so nothing was checked. Switch on “Send by themselves when a pack size is back” in the rules, or use “Notify now”.",
    );
    expect(within(section).queryByText("Emails queued")).toBeNull();
    expect(waiting(back).every((alert) => !alert.notificationId)).toBe(true);

    await user.click(
      within(notice).getByRole("button", { name: "Open the rules" }),
    );
    expect(testNavigation.location).toContain("tab=rules");
  });

  it("shows no such notice while the emails go out by themselves", async () => {
    renderPanel(<BackInStockView />, { path: PAGE });
    await screen.findByText("Customers waiting");
    expect(
      screen.queryByText("Automatic sending is off"),
    ).not.toBeInTheDocument();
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
