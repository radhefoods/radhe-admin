// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { OrderRecord } from "../../../mocks/db.ts";
import { SidebarNav } from "@/components/shell/sidebar";
import { typeLabel } from "@/features/notifications/labels";
import { OrderView } from "@/features/orders/order-view";
import { ReturnView } from "@/features/returns/return-view";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type {
  CursorResult,
  Withdrawal,
  WithdrawalDetail,
} from "@/lib/api/types";
import {
  formatDateTime,
  formatDateTimeSeconds,
  formatDay,
} from "@/lib/format/dates";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import {
  ASSESSMENT_NOTE,
  NOTHING_CHANGED,
  inTimeOf,
  isEmailAddress,
  linkActions,
  linkedHow,
  linkedOf,
  waitsFor,
} from "./rules";
import { WithdrawalsView } from "./withdrawals-view";

// Declarations of withdrawal (43), against the mock API: the card
// "Withdrawal declared" on the page of an order, the list with its filters
// and the count of the menu, the details of a declaration, and linking,
// changing and removing a link by hand; and since 2026-12-26 the status of
// a declaration, its dates, and the decision of the shop: accept with a
// way to settle, reject with a reason, mark as completed.

const PAGE = "/withdrawals";
const BASE = "/v1/admin/withdrawals";
const LIST = "Withdrawal declarations, newest first";
// The number at the menu entry: the declarations that wait for a decision.
const WAITING = `${BASE}/count?status=received`;
const LINK_FIXED =
  "This declaration was linked by the order number and email address the customer gave. That link cannot be changed.";

let api: TestApi;
const db = () => api.mock.db();
const records = () => db().withdrawals;
const record = (how: "automatic" | "manual") => {
  const found = records().find((entry) => entry.order?.how === how);
  if (!found) throw new Error(`The demo data has no ${how} declaration`);
  return found;
};
const withoutOrder = () => records().filter((entry) => entry.order === null);
const statusOf = (entry: { status?: string }) => entry.status ?? "received";
/** The declarations that wait for the decision of the shop. */
const toDecide = () =>
  records().filter((entry) => statusOf(entry) === "received");
/** Of those, the ones nobody linked to an order yet. */
const unlinked = () => toDecide().filter((entry) => entry.order === null);
const named = (name: string) => {
  const found = records().find((entry) => entry.name === name);
  if (!found) throw new Error(`The demo data has no declaration of ${name}`);
  return found;
};
const order = (id: string): OrderRecord => {
  const found = db().orders.find((entry) => entry.id === id);
  if (!found) throw new Error("The demo data has no such order");
  return found;
};
const writes = () => api.calls.filter((call) => call.method !== "GET");
const paths = () => api.calls.map((call) => decodeURIComponent(call.path));
const reads = (path: string) =>
  api.calls.filter((call) => call.method === "GET" && call.path === path);

type User = ReturnType<typeof renderPanel>["user"];

async function openOrder(id: string, permissions?: string[]) {
  const view = renderPanel(<OrderView />, { params: { id }, permissions });
  await screen.findByRole("heading", {
    level: 1,
    name: new RegExp(order(id).orderNumber),
  });
  // The page of the order asks for its declarations.
  await waitFor(() =>
    expect(paths()).toContain(`${BASE}?orderId=${id}&limit=100`),
  );
  return view;
}

const card = () => screen.findByRole("region", { name: "Withdrawal declared" });

function renderList(permissions?: string[]) {
  return renderPanel(<WithdrawalsView />, { path: PAGE, permissions });
}

const table = () => screen.findByRole("table", { name: LIST });

/** The rows of the list once it has loaded, without the header. */
const rows = async () => {
  const list = await table();
  await within(list).findAllByRole("button", { name: /^Open the declaration/ });
  return within(list).getAllByRole("row").slice(1);
};

async function openDeclaration(user: User, name: string) {
  await user.click(
    await within(await table()).findByRole("button", {
      name: `Open the declaration of ${name}`,
    }),
  );
  return screen.findByRole("dialog");
}

async function closeDialog(user: User) {
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the card on the page of an order", () => {
  it("shows what the customer declared, as written, and changes nothing", async () => {
    const declared = record("automatic");
    await openOrder(declared.order!.orderId);
    const region = await card();

    expect(region).toHaveTextContent(
      formatDateTimeSeconds(declared.receivedAt),
    );
    expect(formatDateTimeSeconds(declared.receivedAt)).toMatch(
      /\d{2}:\d{2}:\d{2} CES?T$/,
    );
    expect(region).toHaveTextContent(declared.name);
    // As written: not the number of the order.
    expect(declared.orderNumber).not.toBe(declared.order!.orderNumber);
    expect(within(region).getByText(declared.orderNumber)).toBeInTheDocument();
    expect(region).toHaveTextContent(declared.email);
    // The goods keep their line breaks.
    const goods = within(region).getByText(/Basmati Rice/);
    expect(goods.textContent).toBe(declared.items);
    expect(goods).toHaveClass("whitespace-pre-line");
    expect(region).toHaveTextContent("Linked automatically");
    expect(region).toHaveTextContent(NOTHING_CHANGED);

    // The card informs: it has no button at all for this declaration.
    expect(within(region).queryByRole("button")).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("shows nothing on an order without a declaration", async () => {
    const linked = new Set(records().map((entry) => entry.order?.orderId));
    const plain = db().orders.find((entry) => !linked.has(entry.id))!;
    await openOrder(plain.id);
    // The answer is in: the rest of the page is there, the card is not.
    await screen.findByRole("heading", { name: "Customer" });
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: "Withdrawal declared" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(NOTHING_CHANGED)).not.toBeInTheDocument();
  });

  it("leaves the goods out when the customer named none", async () => {
    const declared = record("automatic");
    declared.items = null;
    await openOrder(declared.order!.orderId);
    const region = await card();
    expect(within(region).queryByText("Goods")).not.toBeInTheDocument();
    expect(within(region).getByText("Email address")).toBeInTheDocument();
  });

  it("names who linked a declaration by hand, and removes that link after a question", async () => {
    const declared = record("manual");
    const orderId = declared.order!.orderId;
    const { user } = await openOrder(orderId);
    const region = await card();
    expect(region).toHaveTextContent(
      `Linked by Vrushabh Vasoya on ${formatDateTime(declared.order!.at)}`,
    );

    await user.click(
      within(region).getByRole("button", {
        name: `Remove the link of the declaration of ${declared.name}`,
      }),
    );
    let confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("Remove the link to this order?");
    expect(confirm).toHaveTextContent(declared.order!.orderNumber);
    await user.click(
      within(confirm).getByRole("button", { name: "Keep the link" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toEqual([]);

    await user.click(
      within(region).getByRole("button", {
        name: `Remove the link of the declaration of ${declared.name}`,
      }),
    );
    confirm = await screen.findByRole("alertdialog");
    await user.click(
      within(confirm).getByRole("button", { name: "Remove the link" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/${declared.id}/order`,
          body: { orderId: null },
        },
      ]),
    );
    expect(await screen.findByText("The link is removed")).toBeInTheDocument();
    // The declaration is kept and has no order; the card leaves the page.
    expect(named(declared.name).order).toBeNull();
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: "Withdrawal declared" }),
      ).not.toBeInTheDocument(),
    );
    // The order itself is as it was.
    expect(order(orderId).status).toMatch(/delivered|dispatched/);
  });

  it("offers no button to an admin who may only read orders", async () => {
    const declared = record("manual");
    await openOrder(declared.order!.orderId, ["orders.read"]);
    const region = await card();
    expect(region).toHaveTextContent("Linked by Vrushabh Vasoya");
    expect(within(region).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("the list of declarations", () => {
  it("lists every declaration, newest first, with its order or No order", async () => {
    renderList();
    const list = await rows();
    const newestFirst = [...records()].sort((a, b) =>
      a.receivedAt < b.receivedAt ? 1 : -1,
    );
    expect(list).toHaveLength(newestFirst.length);
    expect(
      list.map(
        (row) => within(row).getByRole("button", { name: /^Open/ }).textContent,
      ),
    ).toEqual(newestFirst.map((entry) => entry.name));

    const columns = within(screen.getByRole("table", { name: LIST }))
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(columns).toEqual([
      "Received",
      "Name",
      "Order number as written",
      "Email address",
      "Order",
      "Status",
    ]);

    const automatic = record("automatic");
    const manual = record("manual");
    const rowOf = (name: string) =>
      list[newestFirst.findIndex((entry) => entry.name === name)]!;
    // The linked order is a link to its page.
    expect(
      within(rowOf(automatic.name)).getByRole("link", {
        name: automatic.order!.orderNumber,
      }),
    ).toHaveAttribute("href", `/orders/${automatic.order!.orderId}`);
    expect(rowOf(automatic.name)).not.toHaveTextContent("manual");
    expect(rowOf(automatic.name)).toHaveTextContent(automatic.orderNumber);
    expect(rowOf(automatic.name)).toHaveTextContent(automatic.email);
    expect(rowOf(automatic.name)).toHaveTextContent(
      formatDateTime(automatic.receivedAt),
    );
    // A link made by hand says so.
    expect(rowOf(manual.name)).toHaveTextContent(
      `${manual.order!.orderNumber}manual`,
    );
    for (const waiting of withoutOrder()) {
      expect(rowOf(waiting.name)).toHaveTextContent("No order");
      expect(within(rowOf(waiting.name)).queryByRole("link")).toBeNull();
    }
    expect(
      await screen.findByText(`${records().length} declarations, that is all`),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("says how many wait for an order and filters by the order", async () => {
    const { user } = renderList();
    await rows();
    expect(unlinked()).toHaveLength(2);
    const title = "2 declarations to decide without an order";
    const notice = (await screen.findByText(title)).closest(
      "[role=status]",
    ) as HTMLElement;
    expect(paths()).toContain(`${BASE}/count?status=received&linked=false`);
    expect(notice).toHaveTextContent("an acceptance needs one");

    await user.click(within(notice).getByRole("button", { name: "Show them" }));
    await waitFor(async () => expect(await rows()).toHaveLength(2));
    expect(paths()).toContain(`${BASE}?status=received&linked=false&limit=25`);
    for (const row of await rows()) {
      expect(row).toHaveTextContent("No order");
      expect(row).toHaveTextContent("To decide");
    }
    // The notice has said what it had to say.
    expect(screen.queryByText(title)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Order/ }));
    await user.click(
      await screen.findByRole("menuitem", { name: "With an order" }),
    );
    await waitFor(async () =>
      expect(await rows()).toHaveLength(toDecide().length - unlinked().length),
    );
    expect(paths()).toContain(`${BASE}?status=received&linked=true&limit=25`);
    expect(paths()).toContain(`${BASE}/count?status=received&linked=true`);
    for (const row of await rows()) {
      expect(row).not.toHaveTextContent("No order");
    }
  });

  it("shows the status of every declaration, says how many wait, and filters by status", async () => {
    const { user } = renderList();
    const list = await rows();
    const newestFirst = [...records()].sort((a, b) =>
      a.receivedAt < b.receivedAt ? 1 : -1,
    );
    const label = {
      received: "To decide",
      accepted: "Accepted",
      rejected: "Not accepted",
      completed: "Completed",
    } as Record<string, string>;
    newestFirst.forEach((entry, index) => {
      expect(list[index]).toHaveTextContent(label[statusOf(entry)]!);
    });
    for (const status of ["accepted", "rejected", "completed"]) {
      expect(records().some((entry) => entry.status === status)).toBe(true);
    }

    const title = `${toDecide().length} declarations to decide`;
    const notice = (await screen.findByText(title)).closest(
      "[role=status]",
    ) as HTMLElement;
    expect(reads(WAITING).length).toBeGreaterThan(0);
    await user.click(within(notice).getByRole("button", { name: "Show them" }));
    await waitFor(async () =>
      expect(await rows()).toHaveLength(toDecide().length),
    );
    expect(paths()).toContain(`${BASE}?status=received&limit=25`);
    expect(paths()).toContain(WAITING);
    expect(screen.queryByText(title)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Status/ }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Not accepted" }),
    );
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(paths()).toContain(`${BASE}?status=rejected&limit=25`);
    expect((await rows())[0]).toHaveTextContent("Karl Brandt");
  });

  it("finds the declarations of a whole email address, and asks for nothing less", async () => {
    const target = named("Jonas Becker");
    const { user } = renderList();
    await rows();
    const field = screen.getByRole("searchbox", {
      name: "Declarations of an email address",
    });

    await user.type(field, "jonas.becker");
    expect(
      await screen.findByText("This is not an email address"),
    ).toBeInTheDocument();
    expect(paths().some((path) => path.includes("email="))).toBe(false);

    // The address as typed, in any case: the API keeps it in lower case.
    await user.clear(field);
    await user.type(field, target.email.toUpperCase());
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect((await rows())[0]).toHaveTextContent(target.name);
    expect(paths()).toContain(`${BASE}?email=${target.email}&limit=25`);
    expect(paths()).toContain(`${BASE}/count?email=${target.email}`);
  });

  it("asks for nothing without the permission to read orders", () => {
    renderList(["catalog.read"]);
    expect(
      screen.getByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});

describe("the details of a declaration, and its link", () => {
  it("shows every field of a declaration without an order", async () => {
    const declared = named("Jonas Becker");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await waitFor(() => expect(paths()).toContain(`${BASE}/${declared.id}`));

    expect(dialog).toHaveTextContent("Withdrawal declaration");
    expect(dialog).toHaveTextContent(
      formatDateTimeSeconds(declared.receivedAt),
    );
    expect(dialog).toHaveTextContent(declared.name);
    expect(dialog).toHaveTextContent(declared.orderNumber);
    expect(dialog).toHaveTextContent(declared.email);
    expect(dialog).toHaveTextContent(declared.items!);
    expect(dialog).toHaveTextContent("English");
    expect(
      within(dialog).getByRole("button", { name: "Link to an order" }),
    ).toBeEnabled();
    expect(
      within(dialog).queryByRole("button", { name: "Remove link" }),
    ).not.toBeInTheDocument();

    // A declaration without goods says so.
    await closeDialog(user);
    const other = await openDeclaration(user, "Meera Iyer");
    expect(other).toHaveTextContent("Not said");
    expect(other).toHaveTextContent("German");
  });

  it("links a declaration to the order the admin finds, and refreshes the count", async () => {
    const declared = named("Jonas Becker");
    const target = order(record("automatic").order!.orderId);
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      within(dialog).getByRole("button", { name: "Link to an order" }),
    );

    // The search starts with what the customer wrote: a slip, so nothing.
    const field = within(dialog).getByRole("searchbox", {
      name: "Search the orders",
    });
    expect(field).toHaveValue(declared.orderNumber);
    expect(
      await within(dialog).findByText(/No order matches/),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.clear(field);
    await user.type(field, target.orderNumber);
    const found = await within(dialog).findByRole("list", {
      name: "Orders found",
    });
    expect(
      paths().some(
        (path) =>
          path.startsWith("/v1/admin/orders?") &&
          path.includes(`q=${target.orderNumber}`),
      ),
    ).toBe(true);
    const before = reads(WAITING).length;
    await user.click(
      within(found).getByRole("button", {
        name: `Link to ${target.orderNumber}`,
      }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/${declared.id}/order`,
          // The id of the order, not its number.
          body: { orderId: target.id },
        },
      ]),
    );
    expect(
      await screen.findByText(`Linked to ${target.orderNumber}`),
    ).toBeInTheDocument();

    // Back on the declaration, which shows what the answer holds.
    expect(
      await within(dialog).findByRole("link", { name: target.orderNumber }),
    ).toHaveAttribute("href", `/orders/${target.id}`);
    expect(dialog).toHaveTextContent("By hand, by Vrushabh Vasoya");
    expect(
      within(dialog).getByRole("button", { name: "Change order" }),
    ).toBeEnabled();
    expect(named(declared.name).order).toMatchObject({
      orderId: target.id,
      orderNumber: target.orderNumber,
      how: "manual",
    });
    // The count of the menu is asked again; one declaration still waits.
    await waitFor(() => expect(reads(WAITING).length).toBeGreaterThan(before));
    // The order itself was not touched.
    expect(order(target.id).status).toBe(target.status);
  });

  it("changes the order of a link made by hand, and removes the link", async () => {
    const declared = record("manual");
    const current = declared.order!.orderNumber;
    const target = order(record("automatic").order!.orderId);
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    expect(dialog).toHaveTextContent("By hand, by Vrushabh Vasoya");

    await user.click(
      within(dialog).getByRole("button", { name: "Change order" }),
    );
    // The order it has now is marked, and cannot be chosen again.
    const field = within(dialog).getByRole("searchbox", {
      name: "Search the orders",
    });
    expect(field).toHaveValue(current);
    const first = await within(dialog).findByRole("list", {
      name: "Orders found",
    });
    expect(first).toHaveTextContent("Linked now");
    expect(
      within(first).queryByRole("button", { name: `Link to ${current}` }),
    ).not.toBeInTheDocument();

    await user.clear(field);
    await user.type(field, target.orderNumber);
    await user.click(
      await within(dialog).findByRole("button", {
        name: `Link to ${target.orderNumber}`,
      }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/${declared.id}/order`,
          body: { orderId: target.id },
        },
      ]),
    );
    expect(
      await within(dialog).findByRole("link", { name: target.orderNumber }),
    ).toBeInTheDocument();

    // "Remove link" asks first, then the declaration waits for an order again.
    api.calls.length = 0;
    await user.click(
      within(dialog).getByRole("button", { name: "Remove link" }),
    );
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(target.orderNumber);
    expect(writes()).toEqual([]);
    await user.click(
      within(confirm).getByRole("button", { name: "Remove the link" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/${declared.id}/order`,
          body: { orderId: null },
        },
      ]),
    );
    expect(
      await screen.findByRole("button", { name: "Link to an order" }),
    ).toBeEnabled();
    expect(named(declared.name).order).toBeNull();
  });

  it("offers neither button on a link the customer's own words made", async () => {
    const declared = record("automatic");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    expect(dialog).toHaveTextContent(
      "Automatically, by the order number and the email address the customer gave",
    );
    expect(dialog).toHaveTextContent("This link cannot be changed");
    for (const name of ["Link to an order", "Change order", "Remove link"]) {
      expect(
        within(dialog).queryByRole("button", { name }),
      ).not.toBeInTheDocument();
    }
  });

  it("says in words why a fixed link was not changed", async () => {
    const declared = named("Jonas Becker");
    const fixed = record("automatic");
    const target = order(fixed.order!.orderId);
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      within(dialog).getByRole("button", { name: "Link to an order" }),
    );
    const field = within(dialog).getByRole("searchbox", {
      name: "Search the orders",
    });
    await user.clear(field);
    await user.type(field, target.orderNumber);
    const button = await within(dialog).findByRole("button", {
      name: `Link to ${target.orderNumber}`,
    });
    // Meanwhile the declaration found its order: the link is fixed now.
    declared.order = { ...fixed.order!, how: "automatic" };
    await user.click(button);

    const refusal = await within(dialog).findByRole("alert");
    expect(refusal).toHaveTextContent("The declaration was not linked");
    expect(refusal).toHaveTextContent(LINK_FIXED);
    expect(refusal).not.toHaveTextContent("Something went wrong");
    // The declaration is read again: it has its order, and no button.
    expect(
      await within(dialog).findByRole("link", {
        name: fixed.order!.orderNumber,
      }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(dialog).queryByRole("button", { name: "Link to an order" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("lets an admin who may only read see the declaration, not link it", async () => {
    const { user } = renderList(["orders.read"]);
    const dialog = await openDeclaration(user, "Jonas Becker");
    expect(
      within(dialog).getByRole("button", { name: "Link to an order" }),
    ).toBeDisabled();
    await closeDialog(user);
    const manual = await openDeclaration(user, record("manual").name);
    expect(
      within(manual).getByRole("button", { name: "Change order" }),
    ).toBeDisabled();
    expect(
      within(manual).getByRole("button", { name: "Remove link" }),
    ).toBeDisabled();
    expect(writes()).toEqual([]);
  });
});

describe("the decision of the shop", () => {
  const detail = async (id: string) => {
    const { withdrawal } = await api.request<{ withdrawal: WithdrawalDetail }>(
      "GET",
      `${BASE}/${id}`,
    );
    api.calls.length = 0;
    return withdrawal;
  };
  const owner = () =>
    db().admins.find((entry) => entry.email === "owner@radhefoods.de")!;
  /** The declaration that found its order by itself, with that order as wished. */
  const withOrder = (status: "delivered" | "dispatched") => {
    const declared = record("automatic");
    const target = order(declared.order!.orderId);
    target.status = status;
    if (status === "delivered") {
      target.delivery.deliveredAt ??= declared.receivedAt;
      for (const item of target.items) {
        item.deliveredQuantity = item.quantity;
        item.returnedQuantity = 0;
      }
      db().returns = db().returns.filter(
        (entry) => entry.orderId !== target.id,
      );
    } else {
      target.delivery.deliveredAt = null;
    }
    return { declared, target };
  };

  it("shows the order, the dates of the law and that nothing is decided yet", async () => {
    const { declared, target } = withOrder("delivered");
    const { assessment } = await detail(declared.id);
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await waitFor(() => expect(paths()).toContain(`${BASE}/${declared.id}`));
    const fact = (label: string) =>
      within(dialog).getByText(label).nextElementSibling as HTMLElement;

    expect(dialog).toHaveTextContent("To decide");
    const dates = await within(dialog).findByRole("region", {
      name: "The dates",
    });
    expect(fact("Delivered on").querySelector("time")).toHaveAttribute(
      "datetime",
      assessment!.deliveredOn,
    );
    expect(fact("Withdrawal period ends on")).toHaveTextContent(
      formatDay(assessment!.periodEndsOn, { weekday: true }),
    );
    expect(fact("Received on")).toHaveTextContent(
      formatDay(assessment!.receivedOn, { weekday: true }),
    );
    // Said in words, not by the colour of a mark.
    expect(fact("In time")).toHaveTextContent(
      assessment!.inTime ? "Yes" : "No",
    );
    expect(fact("Goods back by")).toHaveTextContent(
      formatDay(assessment!.returnDueOn, { weekday: true }),
    );
    expect(fact("Refund by")).toHaveTextContent(
      formatDay(assessment!.refundDueOn, { weekday: true }),
    );
    expect(dates).toHaveTextContent(ASSESSMENT_NOTE);
    expect(ASSESSMENT_NOTE).toBe(
      "Public holidays and excluded goods are not checked: the decision is yours.",
    );
    // How the order stands, with the link to its page.
    expect(fact("Order status")).toHaveTextContent("Delivered");
    expect(
      within(dialog).getByRole("link", { name: target.orderNumber }),
    ).toHaveAttribute("href", `/orders/${target.id}`);
    expect(
      within(dialog).getByRole("region", { name: "The decision" }),
    ).toHaveTextContent("Not decided yet.");
    expect(
      within(dialog).getByRole("button", { name: "Accept" }),
    ).toBeEnabled();
    expect(
      within(dialog).getByRole("button", { name: "Reject" }),
    ).toBeEnabled();
  });

  it("says that the period cannot be told without an order, and holds “Accept” back", async () => {
    const { user } = renderList();
    const dialog = await openDeclaration(user, "Jonas Becker");
    const inTime = (await within(dialog).findByText("In time"))
      .nextElementSibling as HTMLElement;
    expect(inTime).toHaveTextContent("Unknown");
    expect(inTime).toHaveTextContent("No order is linked");
    // An acceptance needs an order: the button says so and does nothing.
    const accept = within(dialog).getByRole("button", { name: "Accept" });
    expect(accept).toBeDisabled();
    expect(
      within(dialog).getByRole("group", {
        name: "Link the order first: an acceptance needs an order.",
      }),
    ).toContainElement(accept);
    expect(
      within(dialog).getByRole("button", { name: "Reject" }),
    ).toBeEnabled();
  });

  it("accepts and cancels the order, where the order can still be cancelled", async () => {
    const { declared, target } = withOrder("dispatched");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Accept" }),
    );
    const choice = await within(dialog).findByRole("radiogroup", {
      name: "How it is settled",
    });
    // Only what the API says is possible, and by hand always.
    expect(
      within(choice)
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("value")),
    ).toEqual(["order_cancelled", "manual"]);
    const submit = within(dialog).getByRole("button", {
      name: "Accept the withdrawal",
    });
    // Nothing is chosen for the admin.
    expect(submit).toBeDisabled();
    await user.click(
      within(choice).getByRole("radio", { name: "Cancel the order" }),
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Note to the customer/ }),
      "Nothing has to be sent back.",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Internal note/ }),
      "Stopped at the depot.",
    );
    expect(writes()).toEqual([]);
    await user.click(submit);

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/${declared.id}/accept`,
          body: {
            settlement: "order_cancelled",
            note: "Nothing has to be sent back.",
            internalNote: "Stopped at the depot.",
          },
        },
      ]),
    );
    expect(
      await screen.findByText("The withdrawal is accepted"),
    ).toBeInTheDocument();
    // Back on the declaration, as the API answered it.
    const decision = await within(dialog).findByRole("region", {
      name: "The decision",
    });
    expect(dialog).toHaveTextContent("Accepted");
    expect(decision).toHaveTextContent("The order was cancelled");
    expect(decision).toHaveTextContent(owner().name);
    expect(decision).toHaveTextContent("Nothing has to be sent back.");
    expect(decision).toHaveTextContent("Stopped at the depot.");
    expect(target.status).toBe("cancelled");
    expect(target.cancellation?.reason).toBe("customer_request");
    // The customer was told.
    expect(
      db().notifications.filter(
        (entry) =>
          entry.type === "withdrawal_accepted" && entry.to === declared.email,
      ),
    ).toHaveLength(1);
    // Decided: nothing is left to decide.
    for (const name of ["Accept", "Reject"]) {
      expect(
        within(dialog).queryByRole("button", { name }),
      ).not.toBeInTheDocument();
    }
  });

  it("accepts and opens a return for every unit the customer has, unless units are left out", async () => {
    const { declared, target } = withOrder("delivered");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Accept" }),
    );
    const choice = await within(dialog).findByRole("radiogroup", {
      name: "How it is settled",
    });
    expect(
      within(choice)
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("value")),
    ).toEqual(["return", "manual"]);
    await user.click(
      within(choice).getByRole("radio", { name: "Open a return" }),
    );
    const goods = await within(dialog).findByRole("group", {
      name: "Goods to take back",
    });
    const fields = await within(goods).findAllByRole("spinbutton");
    expect(fields).toHaveLength(target.items.length);
    // Everything is chosen from the start.
    fields.forEach((field, index) =>
      expect(field).toHaveValue(target.items[index]!.quantity),
    );
    const [line] = target.items;
    expect(fields[0]).toHaveAccessibleName(
      `Units of ${line!.displayName} to take back`,
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Accept the withdrawal" }),
    );
    // Untouched: the API takes every unit the customer still has.
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/${declared.id}/accept`,
          body: { settlement: "return" },
        },
      ]),
    );
    const opened = db().returns.find(
      (entry) => entry.withdrawalId === declared.id,
    )!;
    expect(opened).toMatchObject({ status: "approved", orderId: target.id });
    expect(opened.items.map((item) => item.quantity)).toEqual(
      target.items.map((item) => item.quantity),
    );
    expect(
      await screen.findByText(/^Return .+ is open\. The customer was told/),
    ).toHaveTextContent(opened.returnNumber);
    // The declaration shows its return and what it waits for.
    const decision = await within(dialog).findByRole("region", {
      name: "The decision",
    });
    expect(
      within(decision).getByRole("link", { name: opened.returnNumber }),
    ).toHaveAttribute("href", `/returns/${opened.id}`);
    expect(decision).toHaveTextContent(
      `Completes by itself when return ${opened.returnNumber} is completed.`,
    );
  });

  it("sends the units that were chosen when some are left with the customer", async () => {
    const { declared, target } = withOrder("delivered");
    const [line] = target.items;
    line!.quantity = 3;
    line!.deliveredQuantity = 3;
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Accept" }),
    );
    await user.click(
      await within(dialog).findByRole("radio", { name: "Open a return" }),
    );
    const field = await within(dialog).findByRole("spinbutton", {
      name: `Units of ${line!.displayName} to take back`,
    });
    expect(field).toHaveValue(3);
    await user.clear(field);
    await user.type(field, "1");
    await user.click(
      within(dialog).getByRole("button", { name: "Accept the withdrawal" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.body).toEqual({
      settlement: "return",
      items: target.items.map((item, index) => ({
        variantId: item.variantId,
        quantity: index === 0 ? 1 : item.quantity,
      })),
    });
  });

  it("keeps the answer of the API when settling fails, and decides nothing", async () => {
    const { declared, target } = withOrder("dispatched");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Accept" }),
    );
    await user.click(
      await within(dialog).findByRole("radio", { name: "Cancel the order" }),
    );
    // Meanwhile the parcel arrived: the order cannot be cancelled any more.
    target.status = "delivered";
    await user.click(
      within(dialog).getByRole("button", { name: "Accept the withdrawal" }),
    );
    const refusal = await within(dialog).findByRole("alert");
    expect(refusal).toHaveTextContent("The withdrawal was not accepted");
    expect(refusal).toHaveTextContent(
      "Nothing was decided and no email was sent.",
    );
    expect(statusOf(declared)).toBe("received");
    expect(
      db().notifications.some((entry) => entry.type === "withdrawal_accepted"),
    ).toBe(false);
    // The choice is still there to change.
    expect(
      within(dialog).getByRole("button", { name: "Accept the withdrawal" }),
    ).toBeEnabled();
  });

  it("settles by hand, and marks the withdrawal as completed afterwards", async () => {
    const { declared } = withOrder("delivered");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Accept" }),
    );
    await user.click(
      await within(dialog).findByRole("radio", { name: "Settle by hand" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Accept the withdrawal" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/${declared.id}/accept`,
          body: { settlement: "manual" },
        },
      ]),
    );
    const decision = await within(dialog).findByRole("region", {
      name: "The decision",
    });
    expect(decision).toHaveTextContent("By hand");
    expect(decision).toHaveTextContent("mark it as completed");

    await user.click(
      await within(dialog).findByRole("button", { name: "Mark as completed" }),
    );
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("Mark this withdrawal as completed?");
    expect(question).toHaveTextContent("No email is sent");
    await user.type(
      within(question).getByRole("textbox", { name: /^Internal note/ }),
      "Refunded by bank transfer.",
    );
    await user.click(
      within(question).getByRole("button", { name: "Mark as completed" }),
    );
    await waitFor(() =>
      expect(writes()[1]).toEqual({
        method: "POST",
        path: `${BASE}/${declared.id}/complete`,
        body: { internalNote: "Refunded by bank transfer." },
      }),
    );
    expect(
      await screen.findByText("The withdrawal is completed"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("region", { name: "The decision" }),
      ).toHaveTextContent("Completed by"),
    );
    expect(dialog).toHaveTextContent("Refunded by bank transfer.");
    expect(declared).toMatchObject({
      status: "completed",
      completedBy: owner().id,
    });
    expect(
      within(dialog).queryByRole("button", { name: "Mark as completed" }),
    ).not.toBeInTheDocument();
  });

  it("says that a withdrawal settled by a return completes itself", async () => {
    const { declared } = withOrder("delivered");
    await api.request("POST", `${BASE}/${declared.id}/accept`, {
      settlement: "return",
    });
    const opened = db().returns.find(
      (entry) => entry.withdrawalId === declared.id,
    )!;
    api.calls.length = 0;
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    const hint = await within(dialog).findByText("Not completed yet");
    expect(hint.closest("[role=status]")).toHaveTextContent(
      `Completes by itself when return ${opened.returnNumber} is completed.`,
    );
    // The button stays, for the case the shop settles it another way.
    expect(
      within(dialog).getByRole("button", { name: "Mark as completed" }),
    ).toBeEnabled();
    await closeDialog(user);

    // The goods are back: the declaration is completed when somebody looks.
    opened.status = "completed";
    opened.completedAt = new Date().toISOString();
    const settled = await detail(declared.id);
    expect(settled.status).toBe("completed");
    expect(settled.completedByAdmin).toBeNull();
    expect(settled.returnState).toMatchObject({
      id: opened.id,
      status: "completed",
    });
  });

  it("rejects with a reason, and asks for the note with “Other”", async () => {
    const declared = named("Meera Iyer");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Reject" }),
    );
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("Reject this withdrawal?");
    expect(question).toHaveTextContent("The customer is told by email");
    const reason = within(question).getByRole("combobox", { name: "Reason" });
    expect(
      within(reason)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      "Choose a reason",
      "Period expired",
      "Goods excluded from withdrawal",
      "Order not found",
      "Not a consumer contract",
      "Other",
    ]);
    const confirm = within(question).getByRole("button", {
      name: "Reject the withdrawal",
    });
    expect(confirm).toBeDisabled();
    await user.selectOptions(reason, "other");
    // "Other" tells the customer nothing by itself.
    expect(confirm).toBeDisabled();
    expect(question).toHaveTextContent("Required with “Other”");
    const note = within(question).getByRole("textbox", {
      name: /^Note to the customer/,
    });
    expect(note).toBeRequired();
    await user.type(note, "The goods were made to your order.");
    expect(confirm).toBeEnabled();
    await user.selectOptions(reason, "order_not_found");
    await user.clear(note);
    // With any other reason the note is optional again.
    expect(confirm).toBeEnabled();
    expect(writes()).toEqual([]);
    await user.click(confirm);

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/${declared.id}/reject`,
          body: { reason: "order_not_found" },
        },
      ]),
    );
    expect(
      await screen.findByText("The withdrawal is rejected"),
    ).toBeInTheDocument();
    const decision = await within(dialog).findByRole("region", {
      name: "The decision",
    });
    await waitFor(() => expect(decision).toHaveTextContent("Order not found"));
    expect(dialog).toHaveTextContent("Not accepted");
    expect(declared.status).toBe("rejected");
    expect(
      db().notifications.filter(
        (entry) =>
          entry.type === "withdrawal_rejected" && entry.to === declared.email,
      ),
    ).toHaveLength(1);
    // Decided without an order: it cannot be linked any more.
    expect(
      within(dialog).queryByRole("button", { name: "Link to an order" }),
    ).not.toBeInTheDocument();
  });

  it("reads the declaration again when it was decided meanwhile, and says so", async () => {
    const declared = named("Meera Iyer");
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    await user.click(
      await within(dialog).findByRole("button", { name: "Reject" }),
    );
    const question = await screen.findByRole("alertdialog");
    await user.selectOptions(
      within(question).getByRole("combobox", { name: "Reason" }),
      "period_expired",
    );
    // A colleague was faster.
    declared.status = "rejected";
    declared.decision = {
      outcome: "rejected",
      at: new Date().toISOString(),
      adminId: owner().id,
      reason: "order_not_found",
    };
    await user.click(
      within(question).getByRole("button", { name: "Reject the withdrawal" }),
    );
    const refusal = await within(dialog).findByRole("alert");
    expect(refusal).toHaveTextContent("The withdrawal changed in the meantime");
    expect(refusal).toHaveTextContent(
      "This withdrawal was decided already. The page shows it as it is now.",
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("region", { name: "The decision" }),
      ).toHaveTextContent("Order not found"),
    );
    expect(
      within(dialog).queryByRole("button", { name: "Reject" }),
    ).not.toBeInTheDocument();
    // No second email went out.
    expect(
      db().notifications.some((entry) => entry.type === "withdrawal_rejected"),
    ).toBe(false);
  });

  it("offers no change of the link once the declaration is decided", async () => {
    const declared = record("manual");
    declared.status = "accepted";
    declared.decision = {
      outcome: "accepted",
      at: new Date().toISOString(),
      adminId: owner().id,
      settlement: "manual",
    };
    const { user } = renderList();
    const dialog = await openDeclaration(user, declared.name);
    expect(dialog).toHaveTextContent(
      "The declaration is decided: its link cannot be changed any more.",
    );
    for (const name of ["Change order", "Remove link", "Link to an order"]) {
      expect(
        within(dialog).queryByRole("button", { name }),
      ).not.toBeInTheDocument();
    }
  });

  it("lets an admin who may only read see the decision, not decide", async () => {
    const { user } = renderList(["orders.read"]);
    const dialog = await openDeclaration(user, record("automatic").name);
    expect(
      await within(dialog).findByRole("button", { name: "Accept" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "Reject" }),
    ).toBeDisabled();
    await closeDialog(user);
    const accepted = records().find((entry) => entry.status === "accepted")!;
    const other = await openDeclaration(user, accepted.name);
    expect(
      await within(other).findByRole("button", { name: "Mark as completed" }),
    ).toBeDisabled();
    expect(other).toHaveTextContent(accepted.decision!.note!);
    expect(writes()).toEqual([]);
  });

  it("shows the status on the card of the order, with a link that opens the declaration", async () => {
    const declared = record("automatic");
    await openOrder(declared.order!.orderId);
    const region = await card();
    expect(region).toHaveTextContent("To decide");
    expect(
      within(region).getByRole("link", {
        name: `Open the declaration of ${declared.name}`,
      }),
    ).toHaveAttribute("href", `${PAGE}?withdrawal=${declared.id}`);
  });

  it("opens the declaration the address names", async () => {
    const declared = records().find((entry) => entry.status === "completed")!;
    renderPanel(<WithdrawalsView />, {
      path: `${PAGE}?withdrawal=${declared.id}`,
    });
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(paths()).toContain(`${BASE}/${declared.id}`));
    expect(dialog).toHaveTextContent(declared.name);
    expect(
      await within(dialog).findByRole("region", { name: "The decision" }),
    ).toHaveTextContent(`Completed by${owner().name}`);
  });

  it("tags a return that settles a withdrawal, with a link to the declaration", async () => {
    const { declared } = withOrder("delivered");
    await api.request("POST", `${BASE}/${declared.id}/accept`, {
      settlement: "return",
    });
    const opened = db().returns.find(
      (entry) => entry.withdrawalId === declared.id,
    )!;
    renderPanel(<ReturnView />, { params: { id: opened.id } });
    await screen.findByRole("heading", { level: 1, name: opened.returnNumber });
    const tag = await screen.findByRole("link", { name: "From a withdrawal" });
    expect(tag).toHaveAttribute("href", `${PAGE}?withdrawal=${declared.id}`);
    expect(
      screen.getByRole("link", { name: "Open the declaration" }),
    ).toHaveAttribute("href", `${PAGE}?withdrawal=${declared.id}`);
  });
});

describe("the count at the menu entry", () => {
  const entry = () => screen.findByRole("link", { name: /^Withdrawals/ });

  it("shows how many declarations wait for a decision", async () => {
    renderPanel(<SidebarNav />, { path: PAGE });
    await entry();
    expect(toDecide().length).toBeGreaterThan(unlinked().length);
    await waitFor(
      () =>
        expect(
          screen.getByRole("link", { name: /^Withdrawals/ }),
        ).toHaveTextContent(`Withdrawals${toDecide().length}waiting`),
      { timeout: 5000 },
    );
    expect(await entry()).toHaveAttribute("href", PAGE);
    expect(reads(WAITING)).toHaveLength(1);
  });

  it("shows no count when every declaration is decided", async () => {
    for (const waiting of toDecide()) {
      waiting.status = "rejected";
      waiting.decision = {
        outcome: "rejected",
        at: new Date().toISOString(),
        adminId: db().admins[0]!.id,
        reason: "period_expired",
      };
    }
    renderPanel(<SidebarNav />, { path: PAGE });
    await waitFor(() => expect(reads(WAITING)).toHaveLength(1), {
      timeout: 5000,
    });
    await screen.findByRole("link", { name: /^Orders/ });
    expect((await entry()).textContent).toBe("Withdrawals");
  });

  it("is not in the menu of a role that cannot read orders", () => {
    renderPanel(<SidebarNav />, { path: "/", permissions: ["catalog.read"] });
    expect(
      screen.queryByRole("link", { name: /^Withdrawals/ }),
    ).not.toBeInTheDocument();
    expect(reads(WAITING)).toHaveLength(0);
  });
});

describe("the rules of the declarations", () => {
  it("turns the filter into what the API takes", () => {
    expect(linkedOf(undefined)).toBeUndefined();
    expect(linkedOf("without")).toBe(false);
    expect(linkedOf("with")).toBe(true);
    expect(isEmailAddress("anna@example.com")).toBe(true);
    for (const text of ["anna", "anna@", "anna@example", "a b@example.com"]) {
      expect(isEmailAddress(text)).toBe(false);
    }
  });

  it("says how a declaration was linked, and what can be done about it", () => {
    const at = "2026-12-24T13:05:09.412Z";
    const base = { id: "a".repeat(24), orderNumber: "RF-1084", linkedAt: at };
    expect(linkedHow({ ...base, how: "automatic", linkedByAdmin: null })).toBe(
      "Linked automatically",
    );
    expect(
      linkedHow({
        ...base,
        how: "manual",
        linkedByAdmin: { id: "b".repeat(24), name: "Nisha Patel" },
      }),
    ).toBe("Linked by Nisha Patel on 24 Dec 2026, 14:05");
    // The admin is gone: the link stays one made by hand.
    expect(linkedHow({ ...base, how: "manual", linkedByAdmin: null })).toBe(
      "Linked by an admin on 24 Dec 2026, 14:05",
    );
    expect(linkActions({ order: null })).toBe("link");
    expect(
      linkActions({ order: { ...base, how: "manual", linkedByAdmin: null } }),
    ).toBe("change");
    expect(
      linkActions({
        order: { ...base, how: "automatic", linkedByAdmin: null },
      }),
    ).toBe("fixed");
    // Once the declaration is decided, no link is changed any more.
    for (const status of ["accepted", "rejected", "completed"] as const) {
      expect(linkActions({ order: null, status })).toBe("fixed");
      expect(
        linkActions({
          order: { ...base, how: "manual", linkedByAdmin: null },
          status,
        }),
      ).toBe("fixed");
    }
  });

  it("says “in time” in words, and what an accepted withdrawal waits for", () => {
    expect(inTimeOf({ inTime: true }).label).toBe("Yes");
    expect(inTimeOf({ inTime: false }).label).toBe("No");
    expect(inTimeOf({ inTime: null }).label).toBe("Unknown");
    const decision = {
      outcome: "accepted" as const,
      at: "2026-12-27T09:12:44.000Z",
      byAdmin: null,
      reason: null,
      note: null,
      return: null,
    };
    expect(
      waitsFor({
        order: null,
        returnState: null,
        decision: {
          ...decision,
          settlement: "return",
          return: { id: "c".repeat(24), returnNumber: "RF-1084-R1" },
        },
      }),
    ).toBe("Completes by itself when return RF-1084-R1 is completed.");
    expect(
      waitsFor({
        order: null,
        returnState: null,
        decision: { ...decision, settlement: "order_cancelled" },
      }),
    ).toContain("when nothing paid is left on the cancelled order");
    expect(
      waitsFor({
        order: null,
        returnState: null,
        decision: { ...decision, settlement: "manual" },
      }),
    ).toContain("mark it as completed");
  });

  it("names the emails of a decision, and the one that confirms a newsletter sign-up", () => {
    expect(typeLabel("withdrawal_accepted")).toBe("Withdrawal accepted");
    expect(typeLabel("withdrawal_rejected")).toBe("Withdrawal not accepted");
    expect(typeLabel("newsletter_confirm")).toBe(
      "Newsletter: confirm the address",
    );
  });

  it("has a sentence for every error of the calls", () => {
    const text = (status: number, code: string) =>
      errorMessage(new ApiError({ status, code, message: "" }));
    expect(text(409, "WITHDRAWAL_LINK_FIXED")).toBe(LINK_FIXED);
    expect(text(404, "WITHDRAWAL_NOT_FOUND")).toBe(
      "This withdrawal declaration does not exist any more.",
    );
    expect(text(409, "WITHDRAWAL_ALREADY_DECIDED")).toBe(
      "This withdrawal was decided already. The page shows it as it is now.",
    );
    expect(text(409, "WITHDRAWAL_ORDER_MISSING")).toBe(
      "This declaration belongs to no order. Link the order first, or settle by hand.",
    );
    expect(text(409, "WITHDRAWAL_NOT_ACCEPTED")).toBe(
      "Only an accepted withdrawal can be marked as completed.",
    );
    expect(text(404, "ORDER_NOT_FOUND")).toBe("This order does not exist.");
    expect(text(403, "ADMIN_PERMISSION_DENIED")).toBe(
      "Your role does not allow this.",
    );
  });
});

describe("the mock of the withdrawal calls", () => {
  const refusal = async (method: string, path: string, body?: unknown) => {
    try {
      await api.request(method, path, body);
    } catch (error) {
      return String(error);
    }
    throw new Error("The call was not refused");
  };
  const list = (query = "") =>
    api.request<CursorResult<Withdrawal>>("GET", `${BASE}${query}`);
  const total = async (query = "") =>
    (await api.request<{ total: number }>("GET", `${BASE}/count${query}`))
      .total;

  it("answers the declarations newest first, by page, with their filters", async () => {
    const all = await list();
    expect(all.nextCursor).toBeNull();
    expect(all.items.map((item) => item.receivedAt)).toEqual(
      records()
        .map((entry) => entry.receivedAt)
        .sort()
        .reverse(),
    );
    const first = await list("?limit=1");
    expect(first.items).toHaveLength(1);
    const second = await list(`?limit=1&cursor=${first.nextCursor}`);
    expect(second.items[0]!.id).toBe(all.items[1]!.id);

    expect(
      (await list("?linked=false")).items.map((item) => item.order),
    ).toEqual(withoutOrder().map(() => null));
    expect(await total("?linked=false")).toBe(withoutOrder().length);
    expect(await total("?linked=true")).toBe(
      records().length - withoutOrder().length,
    );
    // Both filters together: what waits for a decision and has no order.
    expect(await total("?status=received&linked=false")).toBe(2);
    expect(await total()).toBe(records().length);

    // The declarations of one order: `linked` is ignored with it.
    const manual = record("manual");
    const ofOrder = await list(
      `?orderId=${manual.order!.orderId}&linked=false`,
    );
    expect(ofOrder.items.map((item) => item.id)).toEqual([manual.id]);
    expect(ofOrder.items[0]!.order).toEqual({
      id: manual.order!.orderId,
      orderNumber: manual.order!.orderNumber,
      how: "manual",
      linkedByAdmin: { id: manual.order!.adminId, name: "Vrushabh Vasoya" },
      linkedAt: manual.order!.at,
    });
    // An automatic link names no admin.
    const automatic = record("automatic");
    const one = await api.request<{ withdrawal: Withdrawal }>(
      "GET",
      `${BASE}/${automatic.id}`,
    );
    expect(one.withdrawal.order).toMatchObject({
      how: "automatic",
      linkedByAdmin: null,
      linkedAt: automatic.receivedAt,
    });
    expect(one.withdrawal.items).toBe(automatic.items);

    // The exact address, in any case.
    expect(
      (await list("?email=JONAS.BECKER@example.com")).items.map(
        (item) => item.name,
      ),
    ).toEqual(["Jonas Becker"]);
    expect((await list("?email=nobody@example.com")).items).toEqual([]);
  });

  it("links by hand, moves and removes a link, and keeps an automatic one", async () => {
    const declared = named("Meera Iyer");
    const target = order(record("automatic").order!.orderId);
    const linked = await api.request<{ withdrawal: Withdrawal }>(
      "PUT",
      `${BASE}/${declared.id}/order`,
      { orderId: target.id },
    );
    expect(linked.withdrawal.order).toMatchObject({
      id: target.id,
      orderNumber: target.orderNumber,
      how: "manual",
      linkedByAdmin: { name: "Vrushabh Vasoya" },
    });
    expect(await total("?status=received&linked=false")).toBe(1);
    const removed = await api.request<{ withdrawal: Withdrawal }>(
      "PUT",
      `${BASE}/${declared.id}/order`,
      { orderId: null },
    );
    expect(removed.withdrawal.order).toBeNull();
    expect(await total("?status=received&linked=false")).toBe(2);

    const path = `${BASE}/${declared.id}/order`;
    expect(
      await refusal("PUT", `${BASE}/${record("automatic").id}/order`, {
        orderId: null,
      }),
    ).toContain("WITHDRAWAL_LINK_FIXED");
    expect(await refusal("PUT", path, { orderId: "f".repeat(24) })).toContain(
      "ORDER_NOT_FOUND",
    );
    expect(
      await refusal("PUT", `${BASE}/${"f".repeat(24)}/order`, {
        orderId: target.id,
      }),
    ).toContain("WITHDRAWAL_NOT_FOUND");
    expect(await refusal("GET", `${BASE}/${"f".repeat(24)}`)).toContain(
      "WITHDRAWAL_NOT_FOUND",
    );
    for (const body of [
      {},
      { orderId: target.orderNumber },
      { orderId: target.id, note: "x" },
    ]) {
      expect(await refusal("PUT", path, body)).toContain("VALIDATION_FAILED");
    }
    for (const query of ["?linked=maybe", "?email=jonas", "?orderId=RF-1084"]) {
      expect(await refusal("GET", `${BASE}${query}`)).toContain(
        "VALIDATION_FAILED",
      );
    }
  });

  it("decides once: accepts with a settlement, rejects with a reason, completes an accepted one", async () => {
    const waiting = named("Meera Iyer");
    // An acceptance needs an order.
    expect(
      await refusal("POST", `${BASE}/${waiting.id}/accept`, {
        settlement: "manual",
      }),
    ).toMatch(/answered 409.*WITHDRAWAL_ORDER_MISSING/);
    // "Other" needs the note, and an unknown reason is refused.
    expect(
      await refusal("POST", `${BASE}/${waiting.id}/reject`, {
        reason: "other",
      }),
    ).toMatch(/answered 400.*VALIDATION_FAILED/);
    expect(
      await refusal("POST", `${BASE}/${waiting.id}/reject`, {
        reason: "no_reason",
      }),
    ).toMatch(/answered 400.*VALIDATION_FAILED/);
    // Only an accepted one is completed.
    expect(await refusal("POST", `${BASE}/${waiting.id}/complete`, {})).toMatch(
      /answered 409.*WITHDRAWAL_NOT_ACCEPTED/,
    );

    const rejected = await api.request<{ withdrawal: WithdrawalDetail }>(
      "POST",
      `${BASE}/${waiting.id}/reject`,
      { reason: "other", note: "Made to order." },
    );
    expect(rejected.withdrawal).toMatchObject({
      status: "rejected",
      decision: {
        outcome: "rejected",
        reason: "other",
        note: "Made to order.",
      },
      possible: { cancelOrder: false, openReturn: false },
    });
    // Decided once: neither a second decision nor a link.
    for (const [path, body] of [
      ["accept", { settlement: "manual" }],
      ["reject", { reason: "period_expired" }],
    ] as const) {
      expect(
        await refusal("POST", `${BASE}/${waiting.id}/${path}`, body),
      ).toMatch(/answered 409.*WITHDRAWAL_ALREADY_DECIDED/);
    }
    expect(
      await refusal("PUT", `${BASE}/${waiting.id}/order`, {
        orderId: record("manual").order!.orderId,
      }),
    ).toMatch(/answered 409.*WITHDRAWAL_ALREADY_DECIDED/);

    // The counts follow the status.
    expect(await total("?status=received")).toBe(
      records().filter((entry) => (entry.status ?? "received") === "received")
        .length,
    );
    expect(await total("?status=rejected")).toBe(2);
    expect(await refusal("GET", `${BASE}?status=open`)).toMatch(
      /answered 400.*VALIDATION_FAILED/,
    );
  });

  it("works the dates out in the calendar of the shop, and says what is possible", async () => {
    const declared = record("automatic");
    const target = order(declared.order!.orderId);
    target.status = "delivered";
    // Delivered on a Wednesday: 14 days later is a Wednesday again.
    target.delivery.deliveredAt = "2026-12-02T10:00:00.000Z";
    declared.receivedAt = "2026-12-16T22:30:00.000Z";
    const first = await api.request<{ withdrawal: WithdrawalDetail }>(
      "GET",
      `${BASE}/${declared.id}`,
    );
    expect(first.withdrawal.assessment).toEqual({
      deliveredOn: "2026-12-02",
      periodEndsOn: "2026-12-16",
      // 12 months and 14 days; the 16th is a Thursday.
      longStopOn: "2027-12-16",
      inTime: true,
      receivedOn: "2026-12-16",
      // 14 days after the 16th is the 30th, a Wednesday.
      returnDueOn: "2026-12-30",
      refundDueOn: "2026-12-30",
    });
    expect(first.withdrawal.orderState).toEqual({
      orderStatus: "delivered",
      paymentStatus: target.paymentStatus,
      deliveredAt: "2026-12-02T10:00:00.000Z",
    });
    expect(first.withdrawal.possible!.cancelOrder).toBe(false);

    // A day late, and a period that ends on a Saturday moves to the Monday.
    target.delivery.deliveredAt = "2026-12-05T10:00:00.000Z";
    declared.receivedAt = "2026-12-22T08:00:00.000Z";
    const late = await api.request<{ withdrawal: WithdrawalDetail }>(
      "GET",
      `${BASE}/${declared.id}`,
    );
    expect(late.withdrawal.assessment).toMatchObject({
      periodEndsOn: "2026-12-21",
      inTime: false,
    });

    // Not delivered yet: the period has not begun, and it is in time.
    target.status = "dispatched";
    target.delivery.deliveredAt = null;
    const early = await api.request<{ withdrawal: WithdrawalDetail }>(
      "GET",
      `${BASE}/${declared.id}`,
    );
    expect(early.withdrawal.assessment).toMatchObject({
      deliveredOn: null,
      periodEndsOn: null,
      inTime: true,
    });
    expect(early.withdrawal.possible).toEqual({
      cancelOrder: true,
      openReturn: false,
    });
    // Without an order nothing can be said.
    const none = await api.request<{ withdrawal: WithdrawalDetail }>(
      "GET",
      `${BASE}/${named("Jonas Becker").id}`,
    );
    expect(none.withdrawal.assessment!.inTime).toBeNull();
    expect(none.withdrawal.orderState).toBeNull();
  });

  it("refuses a return for more than the customer has, and decides nothing", async () => {
    const declared = record("automatic");
    const target = order(declared.order!.orderId);
    target.status = "dispatched";
    expect(
      await refusal("POST", `${BASE}/${declared.id}/accept`, {
        settlement: "return",
      }),
    ).toMatch(/answered 409.*RETURN_NOT_POSSIBLE/);
    target.status = "delivered";
    for (const item of target.items) {
      item.deliveredQuantity = item.quantity;
      item.returnedQuantity = 0;
    }
    db().returns = db().returns.filter((entry) => entry.orderId !== target.id);
    const [line] = target.items;
    expect(
      await refusal("POST", `${BASE}/${declared.id}/accept`, {
        settlement: "return",
        items: [{ variantId: line!.variantId, quantity: line!.quantity + 1 }],
      }),
    ).toMatch(/answered 409.*RETURN_QUANTITY_INVALID/);
    expect(
      await refusal("POST", `${BASE}/${declared.id}/accept`, {
        settlement: "return",
        items: [{ variantId: "f".repeat(24), quantity: 1 }],
      }),
    ).toMatch(/answered 400.*ORDER_ITEM_NOT_FOUND/);
    expect(declared.status ?? "received").toBe("received");
    expect(db().returns.some((entry) => entry.withdrawalId)).toBe(false);
  });

  it("lets a role that reads orders read, not link", async () => {
    await api.signIn("viewer");
    expect((await list()).items).toHaveLength(records().length);
    expect(
      await refusal("PUT", `${BASE}/${named("Meera Iyer").id}/order`, {
        orderId: null,
      }),
    ).toContain("ADMIN_PERMISSION_DENIED");
  });
});
