// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { OrderRecord } from "../../../mocks/db.ts";
import { SidebarNav } from "@/components/shell/sidebar";
import { OrderView } from "@/features/orders/order-view";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type { CursorResult, Withdrawal } from "@/lib/api/types";
import { formatDateTime, formatDateTimeSeconds } from "@/lib/format/dates";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import {
  NOTHING_CHANGED,
  isEmailAddress,
  linkActions,
  linkedHow,
  linkedOf,
} from "./rules";
import { WithdrawalsView } from "./withdrawals-view";

// Declarations of withdrawal (43), against the mock API: the card
// "Withdrawal declared" on the page of an order, the list with its filters
// and the count of the menu, the details of a declaration, and linking,
// changing and removing a link by hand.

const PAGE = "/withdrawals";
const BASE = "/v1/admin/withdrawals";
const LIST = "Withdrawal declarations, newest first";
const WAITING = `${BASE}/count?linked=false`;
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
    const notice = await screen.findByText("2 declarations without an order");
    expect(reads(WAITING).length).toBeGreaterThan(0);
    expect(notice).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show them" }));
    await waitFor(async () => expect(await rows()).toHaveLength(2));
    expect(paths()).toContain(`${BASE}?linked=false&limit=25`);
    for (const row of await rows()) {
      expect(row).toHaveTextContent("No order");
    }
    // The notice has said what it had to say.
    expect(
      screen.queryByText("2 declarations without an order"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Order/ }));
    await user.click(
      await screen.findByRole("menuitem", { name: "With an order" }),
    );
    await waitFor(async () =>
      expect(await rows()).toHaveLength(
        records().length - withoutOrder().length,
      ),
    );
    expect(paths()).toContain(`${BASE}?linked=true&limit=25`);
    expect(paths()).toContain(`${BASE}/count?linked=true`);
    for (const row of await rows()) {
      expect(row).not.toHaveTextContent("No order");
    }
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

describe("the count at the menu entry", () => {
  const entry = () => screen.findByRole("link", { name: /^Withdrawals/ });

  it("shows how many declarations have no order", async () => {
    renderPanel(<SidebarNav />, { path: PAGE });
    await entry();
    await waitFor(
      () =>
        expect(
          screen.getByRole("link", { name: /^Withdrawals/ }),
        ).toHaveTextContent(`Withdrawals${withoutOrder().length}waiting`),
      { timeout: 5000 },
    );
    expect(await entry()).toHaveAttribute("href", PAGE);
    expect(reads(WAITING)).toHaveLength(1);
  });

  it("shows no count when every declaration has its order", async () => {
    const linked = record("manual").order!;
    for (const waiting of withoutOrder()) waiting.order = { ...linked };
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
  });

  it("has a sentence for every error of the calls", () => {
    const text = (status: number, code: string) =>
      errorMessage(new ApiError({ status, code, message: "" }));
    expect(text(409, "WITHDRAWAL_LINK_FIXED")).toBe(LINK_FIXED);
    expect(text(404, "WITHDRAWAL_NOT_FOUND")).toBe(
      "This withdrawal declaration does not exist any more.",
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
    ).toEqual([null, null]);
    expect(await total("?linked=false")).toBe(2);
    expect(await total("?linked=true")).toBe(records().length - 2);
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
    expect(await total("?linked=false")).toBe(1);
    const removed = await api.request<{ withdrawal: Withdrawal }>(
      "PUT",
      `${BASE}/${declared.id}/order`,
      { orderId: null },
    );
    expect(removed.withdrawal.order).toBeNull();
    expect(await total("?linked=false")).toBe(2);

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
