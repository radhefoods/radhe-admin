// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiscountCode, DiscountUse, PageResult } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { DiscountNewView, DiscountView } from "./discount-view";
import { DiscountsView } from "./discounts-view";

let api: TestApi;
let codes: DiscountCode[];

vi.setConfig({ testTimeout: 30_000 });

const READ_ONLY = ["discounts.read", "orders.read"];

/** The requests that change something. */
const writes = () => api.calls.filter((call) => call.method !== "GET");

function code(text: string): DiscountCode {
  const found = codes.find((entry) => entry.code === text);
  if (!found) throw new Error(`No discount code "${text}" in the demo data`);
  return found;
}

const stored = (id: string) =>
  api.mock.db().discountCodes.find((entry) => entry.id === id);

/** A field of a form by the name the form gives it. */
function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

function renderCode(id: string, permissions?: string[]) {
  return renderPanel(<DiscountView />, {
    path: `/catalogue/discounts/${id}`,
    params: { id },
    permissions,
  });
}

/** The next `PATCH` or `POST` of `path` is answered with this, in the API's error format. */
function refuseOnce(path: string, error: object) {
  const real = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? "GET";
      if (method === "GET" || !url.endsWith(path)) return real(input, init);
      vi.stubGlobal("fetch", real);
      return new Response(JSON.stringify({ error, requestId: "test" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

/** The field that adds email addresses to the list of a code. */
const entryField = () =>
  screen.getByRole("textbox", { name: /^Email addresses/ });

/** The address in a row of the list, counted from 1. */
const addressRow = (position: number) =>
  screen.getByRole("textbox", { name: `Email address ${position}` });

const STAFF_EMAILS = [
  "anna.schmidt@example.com",
  "gita.rao@example.com",
  "jonas.weber@example.com",
];

const table = async () =>
  within(await screen.findByRole("table", { name: "Discount codes" }));

const rowOf = async (text: string) => {
  const link = await (await table()).findByRole("link", { name: text });
  const row = link.closest("tr");
  if (!row) throw new Error(`No row for ${text}`);
  return within(row);
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  codes = (
    await api.request<PageResult<DiscountCode>>(
      "GET",
      "/v1/admin/discounts?limit=100",
    )
  ).items;
  api.calls.length = 0;
});

describe("the list of discount codes", () => {
  it("shows each code with its discount, state, uses and period, and filters through the API", async () => {
    const { user } = renderPanel(<DiscountsView />, {
      path: "/catalogue/discounts",
    });
    const diwali = await rowOf("DIWALI10");
    expect(diwali.getByText("10 %")).toBeInTheDocument();
    expect(diwali.getByText("Active")).toBeInTheDocument();
    const live = code("DIWALI10");
    // Paid orders of the limit, and the uses held at the payment page now.
    expect(live.reservedCount).toBeGreaterThan(0);
    expect(
      diwali.getByText(
        `${live.usedCount} of ${live.maxUses} · ${live.reservedCount} at checkout`,
      ),
    ).toBeInTheDocument();
    expect(diwali.queryByText(/pending/)).not.toBeInTheDocument();
    expect(diwali.getByText(/^Until /)).toBeInTheDocument();
    expect(
      diwali.getByRole("switch", { name: "DIWALI10 is switched on" }),
    ).toBeChecked();

    const spring = await rowOf("SPRING15");
    expect(spring.getByText("Expired")).toBeInTheDocument();
    const welcome = await rowOf("WELCOME5");
    expect(welcome.getByText("€5.00")).toBeInTheDocument();
    expect(welcome.getByText(/· unlimited/)).toBeInTheDocument();
    expect(
      (await rowOf("EARLYBIRD")).getByText("Exhausted"),
    ).toBeInTheDocument();
    expect((await rowOf("XMAS20")).getByText("Scheduled")).toBeInTheDocument();
    expect((await rowOf("STAFF50")).getByText("Inactive")).toBeInTheDocument();
    expect(
      (await rowOf("STAFF50")).getByRole("switch", {
        name: "STAFF50 is switched on",
      }),
    ).not.toBeChecked();

    api.calls.length = 0;
    await user.click(screen.getByRole("button", { name: /^State/ }));
    await user.click(screen.getByRole("menuitem", { name: "Expired" }));
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        "/v1/admin/discounts?status=expired&page=1&limit=24",
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: "DIWALI10" }),
      ).not.toBeInTheDocument(),
    );
    expect(testNavigation.location).toBe("/catalogue/discounts?status=expired");

    await user.type(
      screen.getByRole("searchbox", { name: "Search discount codes" }),
      "newsletter",
    );
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        "/v1/admin/discounts?q=newsletter&status=expired&page=1&limit=24",
      ),
    );
  });

  it("switches a code off at once and tells the API only that", async () => {
    const { user } = renderPanel(<DiscountsView />, {
      path: "/catalogue/discounts",
    });
    const row = await rowOf("DIWALI10");
    await user.click(
      row.getByRole("switch", { name: "DIWALI10 is switched on" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/discounts/${code("DIWALI10").id}`,
      body: { isActive: false },
    });
    expect(
      (await screen.findAllByText("DIWALI10 is switched off")).length,
    ).toBeGreaterThan(0);
    await waitFor(async () =>
      expect(
        (await rowOf("DIWALI10")).getByRole("switch", {
          name: "DIWALI10 is switched on",
        }),
      ).not.toBeChecked(),
    );
    expect((await rowOf("DIWALI10")).getByText("Inactive")).toBeInTheDocument();
    expect(stored(code("DIWALI10").id)?.isActive).toBe(false);
  });
});

describe("the page of a discount code", () => {
  it("shows the facts and every order made with the code, with its state", async () => {
    const diwali = code("DIWALI10");
    renderCode(diwali.id);
    await screen.findByRole("heading", { level: 1, name: /DIWALI10/ });
    const facts = within(screen.getByRole("region", { name: "Facts" }));
    expect(facts.getByText("Active")).toBeInTheDocument();
    expect(
      facts.getByText(`${diwali.remainingUses} of 100`),
    ).toBeInTheDocument();
    expect(facts.getByText("Vrushabh Vasoya")).toBeInTheDocument();
    // Orders paid with the code, and uses held at the payment page now.
    expect(facts.getByText("Paid orders").nextElementSibling).toHaveTextContent(
      String(diwali.usedCount),
    );
    const held = facts.getByText("At checkout now").nextElementSibling;
    expect(held).toHaveTextContent(String(diwali.reservedCount));
    expect(held).toHaveTextContent(
      "Held while a customer is at the payment page. Released by itself if the payment does not come.",
    );
    expect(facts.queryByText("Waiting for payment")).not.toBeInTheDocument();

    const uses = api.mock
      .db()
      .discountUses.filter((entry) => entry.codeId === diwali.id);
    expect(uses.length).toBeGreaterThan(2);
    const usesTable = within(
      await screen.findByRole("table", { name: "Uses of DIWALI10" }),
    );
    await waitFor(() =>
      expect(usesTable.getAllByRole("link", { name: /^RF-\d+$/ })).toHaveLength(
        uses.length,
      ),
    );
    const reserved = uses.find((entry) => entry.state === "reserved");
    const released = uses.find((entry) => entry.state === "released");
    const used = uses.find((entry) => entry.state === "used");
    expect(reserved && released && used).toBeTruthy();
    const rowFor = (orderNumber: string) => {
      const row = usesTable
        .getByRole("link", { name: orderNumber })
        .closest("tr");
      if (!row) throw new Error(`No row for ${orderNumber}`);
      return within(row);
    };
    expect(
      rowFor(reserved!.orderNumber).getByText("At checkout"),
    ).toBeInTheDocument();
    expect(
      rowFor(released!.orderNumber).getByText("Not paid"),
    ).toBeInTheDocument();
    expect(rowFor(used!.orderNumber).getByText("Paid")).toBeInTheDocument();
    expect(
      usesTable.getByRole("link", { name: used!.orderNumber }),
    ).toHaveAttribute("href", `/orders/${used!.orderId}`);
  });

  it("keeps the uses inside a narrow card: customer and times stand with the order and the state", async () => {
    const diwali = code("DIWALI10");
    const uses = (
      await api.request<PageResult<DiscountUse>>(
        "GET",
        `/v1/admin/discounts/${diwali.id}/uses?limit=25`,
      )
    ).items;
    const used = uses.find((entry) => entry.state === "used")!;
    const reserved = uses.find((entry) => entry.state === "reserved")!;
    expect(used.settledAt).toBeTruthy();
    expect(reserved.settledAt).toBeNull();

    renderCode(diwali.id);
    const usesTable = within(
      await screen.findByRole("table", { name: "Uses of DIWALI10" }),
    );
    const cellsOf = async (orderNumber: string) => {
      const link = await usesTable.findByRole("link", { name: orderNumber });
      return [...link.closest("tr")!.querySelectorAll("td")];
    };

    // The three columns that need a wide card follow the card, not the window.
    for (const name of ["Customer", "Ordered", "Settled"]) {
      expect(usesTable.getByRole("columnheader", { name })).toHaveClass(
        "hidden",
        "@3xl:table-cell",
      );
    }
    for (const name of ["Order", "Taken off", "State"]) {
      expect(usesTable.getByRole("columnheader", { name })).not.toHaveClass(
        "hidden",
      );
    }

    // What they hold stands in the other columns while the card is narrow.
    const [order, customer, , state, ordered, settled] = await cellsOf(
      used.orderNumber,
    );
    const address = within(order!).getByText(used.customer.email);
    expect(address).toHaveClass("truncate", "@3xl:hidden");
    expect(address).toHaveAttribute("title", used.customer.email);
    expect(within(order!).getByText("Ordered").parentElement).toHaveClass(
      "@3xl:hidden",
    );
    expect(order!.querySelector("time")).toHaveAttribute("datetime", used.at);
    expect(within(state!).getByText("Settled").parentElement).toHaveClass(
      "@3xl:hidden",
    );
    expect(state!.querySelector("time")).toHaveAttribute(
      "datetime",
      used.settledAt!,
    );
    for (const cell of [customer, ordered, settled]) {
      expect(cell).toHaveClass("hidden", "@3xl:table-cell");
    }

    // A use that waits for the payment has no time under its state.
    const waiting = (await cellsOf(reserved.orderNumber))[3]!;
    expect(within(waiting).getByText("At checkout")).toBeInTheDocument();
    expect(waiting.querySelector("time")).toBeNull();
  });

  it("keeps the text of a used code, saves only what changed, and clears an emptied field with null", async () => {
    const diwali = code("DIWALI10");
    const { user } = renderCode(diwali.id);
    await screen.findByRole("heading", { level: 1, name: /DIWALI10/ });
    expect(field("code")).toBeDisabled();
    expect(
      screen.getByText(/Orders were made with this code/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    await user.clear(field("note"));
    await user.type(field("note"), "Diwali newsletter, week two");
    await user.clear(field("maxUses"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/discounts/${diwali.id}`,
      body: { note: "Diwali newsletter, week two", maxUses: null },
    });
    expect(
      (await screen.findAllByText("DIWALI10 saved")).length,
    ).toBeGreaterThan(0);
    expect(stored(diwali.id)?.maxUses).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save changes" }),
      ).toBeDisabled(),
    );
    expect(
      within(screen.getByRole("region", { name: "Facts" })).getByText(
        "Unlimited",
      ),
    ).toBeInTheDocument();
  });

  it("puts a refusal of the API, and its own checks, on the field they belong to", async () => {
    const xmas = code("XMAS20");
    const { user } = renderCode(xmas.id);
    await screen.findByRole("heading", { level: 1, name: /XMAS20/ });
    expect(field("code")).toBeEnabled();

    // The panel's checks come first and nothing is sent.
    await user.clear(field("value"));
    await user.type(field("value"), "120");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Between 1 and 100 percent."),
    ).toBeInTheDocument();
    await user.clear(field("value"));
    await user.type(field("value"), "20");
    await user.clear(field("expiresAt"));
    await user.type(field("expiresAt"), "2020-01-01T10:00");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("The end must come after the start."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);

    // A code another one has: the API refuses, the field says so.
    await user.clear(field("expiresAt"));
    await user.type(field("expiresAt"), "2030-01-01T10:00");
    await user.clear(field("code"));
    await user.type(field("code"), "diwali10");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toMatchObject({ code: "DIWALI10" });
    expect(
      await screen.findByText("Another discount code has this text."),
    ).toBeInTheDocument();
    expect(stored(xmas.id)?.code).toBe("XMAS20");
  });

  it("deletes an unused code after a confirmation, and offers Switch off for a used one", async () => {
    const xmas = code("XMAS20");
    const { user } = renderCode(xmas.id);
    await screen.findByRole("heading", { level: 1, name: /XMAS20/ });
    expect(
      screen.queryByRole("button", { name: "Switch off" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Delete the code" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "DELETE",
      path: `/v1/admin/discounts/${xmas.id}`,
      body: undefined,
    });
    expect(stored(xmas.id)).toBeUndefined();
    expect(
      (await screen.findAllByText("XMAS20 deleted")).length,
    ).toBeGreaterThan(0);
    await waitFor(() =>
      expect(testNavigation.location).toBe("/catalogue/discounts"),
    );
  });

  it("switches a used code off instead of deleting it, and says that it stays for the order history", async () => {
    const diwali = code("DIWALI10");
    const { user } = renderCode(diwali.id);
    await screen.findByRole("heading", { level: 1, name: /DIWALI10/ });
    expect(
      screen.queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Switch off" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/stays for the order history/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/discounts/${diwali.id}`,
      body: { isActive: false },
    });
    expect(stored(diwali.id)?.isActive).toBe(false);
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1 }).parentElement,
      ).toHaveTextContent("Inactive"),
    );
  });

  it("shows everything to a reader and lets them change nothing", async () => {
    const diwali = code("DIWALI10");
    renderCode(diwali.id, READ_ONLY);
    await screen.findByRole("heading", { level: 1, name: /DIWALI10/ });
    expect(field("note")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Switch off" })).toBeDisabled();
    await screen.findByRole("table", { name: "Uses of DIWALI10" });
    expect(writes()).toHaveLength(0);
  });
});

describe("a new discount code", () => {
  it("creates a code with the typed text, upper-cased, and opens its page", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    await user.type(field("code"), "summer-5");
    await user.type(field("note"), "Summer flyer");
    await user.selectOptions(field("type"), "fixed");
    await user.type(field("value"), "5");
    await user.type(field("minOrderValue"), "25");
    await user.type(field("maxUses"), "50");
    await user.click(
      screen.getByRole("switch", { name: "Any number of times per customer" }),
    );
    await user.click(screen.getByRole("button", { name: "Create the code" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/v1/admin/discounts",
      body: {
        code: "SUMMER-5",
        note: "Summer flyer",
        type: "fixed",
        value: 500,
        appliesToSaleItems: true,
        customerEligibility: "all",
        minOrderValue: 2500,
        maxUses: 50,
        oncePerCustomer: true,
        isActive: true,
      },
    });
    const created = api.mock
      .db()
      .discountCodes.find((entry) => entry.code === "SUMMER-5");
    expect(created).toBeDefined();
    await waitFor(() =>
      expect(testNavigation.location).toBe(
        `/catalogue/discounts/${created?.id}`,
      ),
    );
  });

  it("lets the API generate the code when asked", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    await user.click(screen.getByRole("button", { name: "Generate" }));
    expect(field("code")).toBeDisabled();
    expect(
      screen.getByText(/The API makes a code of 8 characters/),
    ).toBeInTheDocument();
    await user.type(field("value"), "10");
    await user.click(screen.getByRole("button", { name: "Create the code" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      type: "percent",
      value: 10,
      appliesToSaleItems: true,
      customerEligibility: "all",
      oncePerCustomer: false,
      isActive: true,
    });
    const created = api.mock
      .db()
      .discountCodes.find(
        (entry) => !codes.some((known) => known.id === entry.id),
      );
    expect(created?.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });

  it("keeps the page from an admin without discounts.manage", async () => {
    renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
      permissions: READ_ONLY,
    });
    expect(
      await screen.findByText("Your role does not open this page"),
    ).toBeInTheDocument();
  });
});

describe("a free-delivery code", () => {
  it("is created without a value, and the form hides what means nothing for it", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    await user.type(field("code"), "freeship");
    expect(
      screen.getByRole("switch", { name: "Applies to products on sale" }),
    ).toBeInTheDocument();

    await user.selectOptions(field("type"), "free_delivery");
    // No value to type, and no word about products on sale.
    expect(document.querySelector('[name="value"]')).toBeNull();
    expect(
      screen.queryByRole("switch", { name: "Applies to products on sale" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Nothing comes off the goods: the delivery of the order is free.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/makes every box of the order free/),
    ).toBeInTheDocument();

    await user.type(field("minOrderValue"), "25");
    await user.type(field("maxUses"), "500");
    await user.click(screen.getByRole("button", { name: "Create the code" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/v1/admin/discounts",
      body: {
        code: "FREESHIP",
        type: "free_delivery",
        value: 0,
        customerEligibility: "all",
        minOrderValue: 2500,
        maxUses: 500,
        oncePerCustomer: false,
        isActive: true,
      },
    });
    const created = api.mock
      .db()
      .discountCodes.find((entry) => entry.code === "FREESHIP");
    expect(created).toMatchObject({ type: "free_delivery", value: 0 });
  });

  it("is named in the list and on its page, and its uses show no amount", async () => {
    const created = await api.request<{ discount: DiscountCode }>(
      "POST",
      "/v1/admin/discounts",
      { code: "FREESHIP", type: "free_delivery", value: 0 },
    );
    api.calls.length = 0;
    const list = renderPanel(<DiscountsView />, {
      path: "/catalogue/discounts",
    });
    const row = await rowOf("FREESHIP");
    expect(row.getByText("Free delivery")).toBeInTheDocument();
    expect(row.getByText("Nothing off the goods")).toBeInTheDocument();
    list.unmount();

    renderCode(created.discount.id);
    expect(
      await screen.findByText(/^Free delivery · 0 · unlimited/),
    ).toBeInTheDocument();
    await waitFor(() => expect(field("type")).toHaveValue("free_delivery"));
    expect(document.querySelector('[name="value"]')).toBeNull();
    const uses = screen.getByRole("region", { name: "Uses" });
    expect(uses).toHaveTextContent(
      "What the free delivery saved the customer is on each order.",
    );
  });

  it("becomes a percentage again only with a value, sent in the same request", async () => {
    const created = await api.request<{ discount: DiscountCode }>(
      "POST",
      "/v1/admin/discounts",
      { code: "FREESHIP", type: "free_delivery", value: 0 },
    );
    api.calls.length = 0;
    const { user } = renderCode(created.discount.id);
    await waitFor(() => expect(field("type")).toHaveValue("free_delivery"));

    await user.selectOptions(field("type"), "percent");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Enter the percentage."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.type(field("value"), "15");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ type: "percent", value: 15 });
    expect(stored(created.discount.id)).toMatchObject({
      type: "percent",
      value: 15,
    });
  });

  it("says what the API says when it refuses a value", async () => {
    // The mock answers as the API does: a percentage or an amount is at least 1.
    await expect(
      api.request("POST", "/v1/admin/discounts", {
        code: "ZERO",
        type: "percent",
        value: 0,
      }),
    ).rejects.toThrow(/DISCOUNT_VALUE_INVALID.*at least 1/);
    await expect(
      api.request("POST", "/v1/admin/discounts", {
        code: "MUCH",
        type: "percent",
        value: 101,
      }),
    ).rejects.toThrow(/DISCOUNT_VALUE_INVALID.*at most 100/);
  });
});

describe("a code for some categories and brands", () => {
  it("names its scope in the list and on its page, and fills the form from it", async () => {
    const xmas = code("XMAS20");
    expect(xmas.scope.kind).toBe("categories_and_brands");
    const list = renderPanel(<DiscountsView />, {
      path: "/catalogue/discounts",
    });
    expect(
      (await rowOf("XMAS20")).getByText("Sweets · Haldiram's"),
    ).toBeInTheDocument();
    expect(
      (await rowOf("DIWALI10")).getByText("All products"),
    ).toBeInTheDocument();
    list.unmount();

    renderCode(xmas.id);
    await screen.findByRole("heading", { level: 1, name: /XMAS20/ });
    expect(
      screen.getByRole("radio", { name: "Selected categories and brands" }),
    ).toBeChecked();
    expect(
      await screen.findByRole("button", { name: "Remove the category Sweets" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove the brand Haldiram's" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Sub-categories are included."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "A product must be in one of the categories and of one of the brands.",
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Sweets · Haldiram's").length).toBeGreaterThan(
      0,
    );
  });

  it("is created for a category and a brand, chosen from the catalogue", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    await user.type(field("code"), "tea10");
    await user.type(field("value"), "10");
    // All products is the default, and nothing about a scope is asked.
    expect(screen.getByRole("radio", { name: "All products" })).toBeChecked();
    expect(screen.queryByRole("button", { name: "Brands" })).toBeNull();

    await user.click(
      screen.getByRole("radio", { name: "Selected categories and brands" }),
    );
    // Selected, but nothing chosen: the form says so and sends nothing.
    await user.click(screen.getByRole("button", { name: "Create the code" }));
    expect(
      await screen.findByText(
        "Choose at least one category or brand, or let the code apply to all products.",
      ),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Categories" }));
    await user.click(
      await screen.findByRole("option", { name: /Tea & Beverages/ }),
    );
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Brands" }));
    await user.click(
      await screen.findByRole("option", { name: /^Wagh Bakri/ }),
    );
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Create the code" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const tea = api.mock
      .db()
      .categories.find((entry) => entry.name.en === "Tea & Beverages");
    expect(writes()[0]?.body).toMatchObject({
      code: "TEA10",
      type: "percent",
      value: 10,
      categoryIds: [tea?.id],
      brands: ["Wagh Bakri"],
    });
    const created = api.mock
      .db()
      .discountCodes.find((entry) => entry.code === "TEA10");
    expect(created).toMatchObject({
      categoryIds: [tea?.id],
      brands: ["Wagh Bakri"],
    });
  });

  it("sends a changed list whole, says when a category is gone, and goes back to all products with two empty lists", async () => {
    const xmas = code("XMAS20");
    const sweets = xmas.scope.categories[0];
    const namkeen = api.mock
      .db()
      .categories.find((entry) => entry.name.en === "Namkeen");
    const { user } = renderCode(xmas.id);
    await screen.findByRole("heading", { level: 1, name: /XMAS20/ });

    // A second category: the list of categories goes whole, and nothing else.
    await user.click(await screen.findByRole("button", { name: "Categories" }));
    await user.click(await screen.findByRole("option", { name: /Namkeen/ }));
    await user.keyboard("{Escape}");
    // The first one was deleted meanwhile: the API names it.
    api.mock.db().categories = api.mock
      .db()
      .categories.filter((entry) => entry.id !== sweets?.id);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/discounts/${xmas.id}`,
      body: { categoryIds: [sweets?.id, namkeen?.id] },
    });
    expect(
      await screen.findByText("A selected category no longer exists."),
    ).toBeInTheDocument();
    expect(stored(xmas.id)?.categoryIds).toEqual([sweets?.id]);

    // All products: both lists are sent empty.
    await user.click(screen.getByRole("radio", { name: "All products" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.body).toEqual({ categoryIds: [], brands: [] });
    await waitFor(() =>
      expect(stored(xmas.id)).toMatchObject({ categoryIds: [], brands: [] }),
    );
  });

  it("has no scope when it gives free delivery", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    expect(
      screen.getByRole("radio", { name: "All products" }),
    ).toBeInTheDocument();
    await user.selectOptions(field("type"), "free_delivery");
    expect(screen.queryByRole("radio", { name: "All products" })).toBeNull();
    expect(
      screen.queryByRole("radio", { name: "Selected categories and brands" }),
    ).toBeNull();
  });
});

describe("who a code is for", () => {
  it("says it in the list and on the page, and a code made before is for all customers", async () => {
    renderPanel(<DiscountsView />, { path: "/catalogue/discounts" });
    // Made before 2026-12-24: the record has no word about it, the API answers `all`.
    const diwali = code("DIWALI10");
    expect(stored(diwali.id)).not.toHaveProperty("customerEligibility");
    expect(diwali).toMatchObject({
      customerEligibility: "all",
      eligibleEmails: [],
    });
    expect(
      (await rowOf("DIWALI10")).getByText("All customers"),
    ).toBeInTheDocument();
    expect(
      (await rowOf("WELCOME5")).getByText("Registered customers"),
    ).toBeInTheDocument();
    expect(
      (await rowOf("STAFF50")).getByText("3 email addresses"),
    ).toBeInTheDocument();
  });

  it("shows an old code as All customers on its page, and a code for addresses with each of them", async () => {
    const diwali = code("DIWALI10");
    const first = renderCode(diwali.id);
    await screen.findByRole("heading", { level: 1, name: /DIWALI10/ });
    expect(screen.getByRole("radio", { name: "All customers" })).toBeChecked();
    expect(
      screen.getByText("Signed-in customers and guests."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: /^Email addresses/ }),
    ).toBeNull();
    expect(
      within(screen.getByRole("region", { name: "Facts" })).getByText(
        "Customers",
      ).nextElementSibling,
    ).toHaveTextContent("All customers");
    expect(
      screen.queryByRole("list", { name: /^Email addresses of/ }),
    ).toBeNull();
    first.unmount();

    const staff = code("STAFF50");
    renderCode(staff.id);
    await screen.findByRole("heading", { level: 1, name: /STAFF50/ });
    expect(
      screen.getByRole("radio", { name: "Specific email addresses" }),
    ).toBeChecked();
    STAFF_EMAILS.forEach((email, index) =>
      expect(addressRow(index + 1)).toHaveValue(email),
    );
    const facts = within(screen.getByRole("region", { name: "Facts" }));
    expect(facts.getByText("Customers").nextElementSibling).toHaveTextContent(
      "3 email addresses",
    );
    const listed = within(
      facts.getByRole("list", { name: "Email addresses of STAFF50" }),
    );
    expect(
      listed.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(STAFF_EMAILS);
  });

  it("creates a code for registered customers without a word about addresses", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    await user.type(field("code"), "members10");
    await user.type(field("value"), "10");
    // All customers is the choice of a new code.
    expect(screen.getByRole("radio", { name: "All customers" })).toBeChecked();
    await user.click(
      screen.getByRole("radio", { name: "Registered customers only" }),
    );
    expect(
      screen.getByText("Only customers who have an account and are signed in."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create the code" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      code: "MEMBERS10",
      type: "percent",
      value: 10,
      appliesToSaleItems: true,
      customerEligibility: "registered",
      oncePerCustomer: false,
      isActive: true,
    });
    expect(
      api.mock.db().discountCodes.find((entry) => entry.code === "MEMBERS10"),
    ).toMatchObject({ customerEligibility: "registered", eligibleEmails: [] });
  });

  it("creates a code for email addresses: needs one, takes one typed and several pasted", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    await user.type(field("code"), "vip15");
    await user.type(field("value"), "15");
    await user.click(
      screen.getByRole("radio", { name: "Specific email addresses" }),
    );
    expect(
      screen.getByText(/guests confirm the address with a code sent to it/),
    ).toBeInTheDocument();
    const entry = entryField();
    expect(screen.getByText("0 of 500")).toBeInTheDocument();

    // No address: the form says so at the list and sends nothing.
    await user.click(screen.getByRole("button", { name: "Create the code" }));
    expect(
      await screen.findByText("Add at least one email address."),
    ).toBeInTheDocument();
    await waitFor(() => expect(entry).toHaveFocus());
    expect(writes()).toHaveLength(0);

    // One typed, in any capitals.
    await user.type(entry, "Anna@Example.com");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(addressRow(1)).toHaveValue("anna@example.com");
    expect(entry).toHaveValue("");
    expect(
      screen.queryByText("Add at least one email address."),
    ).not.toBeInTheDocument();

    // Several pasted: commas, spaces and line breaks separate. What is on
    // the list already is left out, what is no address stays to be corrected.
    await user.click(entry);
    await user.paste(
      "gita@example.com, ANNA@example.com\njonas@example.com not-an-address",
    );
    expect(addressRow(2)).toHaveValue("gita@example.com");
    expect(addressRow(3)).toHaveValue("jonas@example.com");
    expect(
      screen.queryByRole("textbox", { name: "Email address 4" }),
    ).toBeNull();
    expect(screen.getByText("3 of 500")).toBeInTheDocument();
    expect(entry).toHaveValue("not-an-address");
    expect(
      screen.getByText(
        "1 address was on the list already. 1 entry is not an email address and is left here to correct.",
      ),
    ).toBeInTheDocument();
    expect(entry).toHaveAttribute("aria-invalid", "true");

    await user.clear(entry);
    await user.click(screen.getByRole("button", { name: "Create the code" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/v1/admin/discounts",
      body: {
        code: "VIP15",
        type: "percent",
        value: 15,
        appliesToSaleItems: true,
        customerEligibility: "emails",
        eligibleEmails: [
          "anna@example.com",
          "gita@example.com",
          "jonas@example.com",
        ],
        oncePerCustomer: false,
        isActive: true,
      },
    });
    expect(
      api.mock.db().discountCodes.find((entry) => entry.code === "VIP15"),
    ).toMatchObject({
      customerEligibility: "emails",
      eligibleEmails: [
        "anna@example.com",
        "gita@example.com",
        "jonas@example.com",
      ],
    });
  });

  it("adds, changes and removes an address, and sends the whole new list and nothing else", async () => {
    const staff = code("STAFF50");
    const { user } = renderCode(staff.id);
    await screen.findByRole("heading", { level: 1, name: /STAFF50/ });
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    // Add one: Enter puts it on the list and does not save the code.
    await user.type(entryField(), "Mira.Shah@Example.com{Enter}");
    expect(addressRow(4)).toHaveValue("mira.shah@example.com");
    expect(entryField()).toHaveValue("");
    expect(writes()).toHaveLength(0);

    // Change one: it is trimmed and put in lower case when the field is left.
    await user.clear(addressRow(1));
    await user.type(addressRow(1), " Anna.S@Example.org");
    await user.tab();
    expect(addressRow(1)).toHaveValue("anna.s@example.org");

    // Remove one.
    await user.click(
      screen.getByRole("button", { name: "Remove gita.rao@example.com" }),
    );
    expect(addressRow(2)).toHaveValue("jonas.weber@example.com");
    expect(
      screen.queryByRole("textbox", { name: "Email address 4" }),
    ).toBeNull();

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const emails = [
      "anna.s@example.org",
      "jonas.weber@example.com",
      "mira.shah@example.com",
    ];
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/discounts/${staff.id}`,
      body: { eligibleEmails: emails },
    });
    expect(stored(staff.id)).toMatchObject({
      customerEligibility: "emails",
      eligibleEmails: emails,
    });
    const listed = within(
      await screen.findByRole("list", { name: "Email addresses of STAFF50" }),
    );
    await waitFor(() =>
      expect(
        listed.getAllByRole("listitem").map((item) => item.textContent),
      ).toEqual(emails),
    );
  });

  it("refuses the same address twice and what is no address at the field, before anything is sent", async () => {
    const staff = code("STAFF50");
    const { user } = renderCode(staff.id);
    await screen.findByRole("heading", { level: 1, name: /STAFF50/ });
    const entry = entryField();
    const save = screen.getByRole("button", { name: "Save changes" });

    // On the list already, in other capitals: not added, and the field says so.
    await user.type(entry, "Gita.Rao@Example.com");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(
      screen.getByText("This address is on the list already."),
    ).toBeInTheDocument();
    expect(entry).toHaveValue("gita.rao@example.com");
    expect(entry).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.queryByRole("textbox", { name: "Email address 4" }),
    ).toBeNull();

    // No address.
    await user.clear(entry);
    await user.type(entry, "mira.shah{Enter}");
    expect(
      screen.getByText("This is not an email address."),
    ).toBeInTheDocument();
    expect(entry).toHaveValue("mira.shah");

    // Typed but not added: the save does not drop it without a word.
    await user.type(entry, "@example.com");
    await user.click(save);
    expect(
      await screen.findByText(
        "Choose Add to put this on the list, or clear the field.",
      ),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(addressRow(4)).toHaveValue("mira.shah@example.com");

    // An address changed into one of the list, then into no address.
    await user.clear(addressRow(4));
    await user.type(addressRow(4), "ANNA.SCHMIDT@example.com");
    await user.click(save);
    expect(
      await screen.findByText("This address is on the list already."),
    ).toBeInTheDocument();
    expect(addressRow(4)).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(addressRow(4)).toHaveFocus());
    await user.clear(addressRow(4));
    await user.type(addressRow(4), "anna.schmidt");
    expect(
      await screen.findByText("This is not an email address."),
    ).toBeInTheDocument();
    await user.click(save);
    expect(writes()).toHaveLength(0);
    expect(stored(staff.id)?.eligibleEmails).toEqual(STAFF_EMAILS);
  });

  it("asks before a save takes the addresses off a code, and sends the choice alone", async () => {
    const staff = code("STAFF50");
    const { user } = renderCode(staff.id);
    await screen.findByRole("heading", { level: 1, name: /STAFF50/ });
    await user.click(screen.getByRole("radio", { name: "All customers" }));
    expect(
      screen.getByText(/Saving removes the 3 email addresses of this code/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: /^Email addresses/ }),
    ).toBeNull();

    // The save asks first; "Not now" sends nothing and keeps the choice.
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    let dialog = within(await screen.findByRole("alertdialog"));
    expect(
      dialog.getByText("Remove the 3 email addresses of STAFF50?"),
    ).toBeInTheDocument();
    expect(dialog.getByText(/removed with this save/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Not now" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toHaveLength(0);
    expect(stored(staff.id)?.eligibleEmails).toEqual(STAFF_EMAILS);
    expect(screen.getByRole("radio", { name: "All customers" })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    dialog = within(await screen.findByRole("alertdialog"));
    await user.click(
      dialog.getByRole("button", { name: "Save and remove the addresses" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/discounts/${staff.id}`,
      body: { customerEligibility: "all" },
    });
    expect(stored(staff.id)).toMatchObject({
      customerEligibility: "all",
      eligibleEmails: [],
    });
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    const facts = within(screen.getByRole("region", { name: "Facts" }));
    await waitFor(() =>
      expect(facts.getByText("Customers").nextElementSibling).toHaveTextContent(
        "All customers",
      ),
    );
    expect(facts.queryByRole("list")).toBeNull();
    expect(screen.queryByText(/Saving removes the/)).not.toBeInTheDocument();
  });

  it("does not ask when a code without addresses changes its customers", async () => {
    const welcome = code("WELCOME5");
    const { user } = renderCode(welcome.id);
    await screen.findByRole("heading", { level: 1, name: /WELCOME5/ });
    expect(
      screen.getByRole("radio", { name: "Registered customers only" }),
    ).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "All customers" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ customerEligibility: "all" });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    // To email addresses: the choice and the list go together.
    await user.click(
      screen.getByRole("radio", { name: "Specific email addresses" }),
    );
    await user.type(entryField(), "anna@example.com{Enter}");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.body).toEqual({
      customerEligibility: "emails",
      eligibleEmails: ["anna@example.com"],
    });
  });

  it("puts what the API refuses at the list of addresses", async () => {
    const staff = code("STAFF50");
    const { user } = renderCode(staff.id);
    await screen.findByRole("heading", { level: 1, name: /STAFF50/ });
    await user.type(entryField(), "mira.shah@example.com{Enter}");

    refuseOnce(`/v1/admin/discounts/${staff.id}`, {
      code: "DISCOUNT_ELIGIBILITY_INVALID",
      message:
        "A code for specific email addresses needs at least one address.",
    });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Add at least one email address."),
    ).toBeInTheDocument();
    expect(entryField()).toHaveAttribute("aria-invalid", "true");

    // A field message of the API is shown as it was sent.
    refuseOnce(`/v1/admin/discounts/${staff.id}`, {
      code: "VALIDATION_FAILED",
      message: "The request contains invalid data.",
      details: [
        {
          field: "eligibleEmails",
          problems: ["each value in eligibleEmails must be an email"],
        },
      ],
    });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Each value in eligibleEmails must be an email"),
    ).toBeInTheDocument();
    expect(stored(staff.id)?.eligibleEmails).toEqual(STAFF_EMAILS);
  });

  it("keeps both when the switch of the list sends isActive alone", async () => {
    const staff = code("STAFF50");
    const { user } = renderPanel(<DiscountsView />, {
      path: "/catalogue/discounts",
    });
    const row = await rowOf("STAFF50");
    await user.click(
      row.getByRole("switch", { name: "STAFF50 is switched on" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ isActive: true });
    expect(stored(staff.id)).toMatchObject({
      isActive: true,
      customerEligibility: "emails",
      eligibleEmails: STAFF_EMAILS,
    });
    expect(
      (await rowOf("STAFF50")).getByText("3 email addresses"),
    ).toBeInTheDocument();
  });

  it("shows the addresses to a reader and lets them change nothing", async () => {
    const staff = code("STAFF50");
    renderCode(staff.id, READ_ONLY);
    await screen.findByRole("heading", { level: 1, name: /STAFF50/ });
    expect(
      screen.getByRole("radio", { name: "Specific email addresses" }),
    ).toBeDisabled();
    expect(addressRow(1)).toBeDisabled();
    expect(entryField()).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Remove gita.rao@example.com" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("list", { name: "Email addresses of STAFF50" }),
    ).toBeInTheDocument();
  });

  it("is answered by the mock as by the API", async () => {
    const diwali = code("DIWALI10");
    const path = `/v1/admin/discounts/${diwali.id}`;
    // Addresses are kept for `emails` only.
    await api.request("PATCH", path, {
      customerEligibility: "registered",
      eligibleEmails: ["anna@example.com"],
    });
    expect(stored(diwali.id)).toMatchObject({
      customerEligibility: "registered",
      eligibleEmails: [],
    });
    // `emails` on a code that has no address.
    await expect(
      api.request("PATCH", path, { customerEligibility: "emails" }),
    ).rejects.toThrow(/DISCOUNT_ELIGIBILITY_INVALID/);
    await expect(
      api.request("POST", "/v1/admin/discounts", {
        type: "percent",
        value: 10,
        customerEligibility: "emails",
        eligibleEmails: [],
      }),
    ).rejects.toThrow(/DISCOUNT_ELIGIBILITY_INVALID/);
    // The same address twice in any capitals, and what is no address.
    await expect(
      api.request("PATCH", path, {
        customerEligibility: "emails",
        eligibleEmails: ["anna@example.com", "Anna@Example.com"],
      }),
    ).rejects.toThrow(
      /VALIDATION_FAILED.*must not name the same address twice/,
    );
    await expect(
      api.request("PATCH", path, {
        customerEligibility: "emails",
        eligibleEmails: ["anna"],
      }),
    ).rejects.toThrow(/VALIDATION_FAILED.*must be an email/);
    // Stored trimmed and in lower case; the list of a request replaces the one before.
    await api.request("PATCH", path, {
      customerEligibility: "emails",
      eligibleEmails: [" Anna@Example.com ", "gita@example.com"],
    });
    await api.request("PATCH", path, { eligibleEmails: ["gita@example.com"] });
    expect(stored(diwali.id)).toMatchObject({
      customerEligibility: "emails",
      eligibleEmails: ["gita@example.com"],
    });
    // The list emptied: refused, and the code keeps what it had.
    await expect(
      api.request("PATCH", path, { eligibleEmails: [] }),
    ).rejects.toThrow(/DISCOUNT_ELIGIBILITY_INVALID/);
    expect(stored(diwali.id)?.eligibleEmails).toEqual(["gita@example.com"]);
  });
});

describe("the code at Stripe", () => {
  const HELP =
    "On Stripe's payment page a code field appears only when the cart has no code and no coins. A code typed there does not change the delivery fee.";
  const CART_ONLY_HINT =
    "With these rules the code works in the cart only. Customers cannot type it on Stripe's payment page.";
  const BOTH_HINT =
    "Customers can also type this code on Stripe's payment page.";

  /** The box "Stripe checkout" on the page of a code. */
  const box = async () =>
    within(await screen.findByRole("region", { name: "Stripe checkout" }));

  it("says in the list where each code can be entered, with the four labels", async () => {
    renderPanel(<DiscountsView />, { path: "/catalogue/discounts" });
    // Stripe has the code as it stands.
    const thanks = await rowOf("THANKS5");
    expect(thanks.getByText("Active")).toBeInTheDocument();
    expect(thanks.getByText("Cart and Stripe page")).toBeInTheDocument();
    // Stripe could take it, but it is over or used up.
    expect(
      (await rowOf("SPRING15")).getByText(
        "Cart and Stripe page (not active now)",
      ),
    ).toBeInTheDocument();
    expect(
      (await rowOf("EARLYBIRD")).getByText(
        "Cart and Stripe page (not active now)",
      ),
    ).toBeInTheDocument();
    // A rule Stripe cannot check.
    for (const text of ["WELCOME5", "DIWALI10", "STAFF50", "XMAS20"]) {
      expect((await rowOf(text)).getByText("Cart only")).toBeInTheDocument();
    }
    // Stripe refused: the error comes before everything else.
    const newYear = await rowOf("NEWYEAR10");
    expect(newYear.getByText("Active")).toBeInTheDocument();
    expect(newYear.getByText("Stripe: not synced")).toBeInTheDocument();
    expect(newYear.queryByText(/Cart and Stripe page/)).not.toBeInTheDocument();
  });

  it("explains a code that Stripe has, with the help text and the time", async () => {
    const thanks = code("THANKS5");
    expect(thanks.stripe).toEqual({
      eligible: true,
      blockers: [],
      active: true,
      syncedAt: expect.any(String),
      error: null,
    });
    renderCode(thanks.id);
    const stripe = await box();
    expect(
      stripe.getByRole("heading", { name: "Stripe checkout" }),
    ).toBeVisible();
    expect(stripe.getByText(HELP)).toBeInTheDocument();
    expect(stripe.getByText("Cart and Stripe page")).toBeInTheDocument();
    expect(
      stripe.getByText(
        "Customers can enter this code in the cart or on Stripe's payment page.",
      ),
    ).toBeInTheDocument();
    expect(stripe.getByText(/^Last updated at Stripe:/)).toBeInTheDocument();
    expect(stripe.queryByRole("list")).not.toBeInTheDocument();
    // Nothing to press: the API tells Stripe by itself.
    expect(stripe.queryByRole("button")).not.toBeInTheDocument();
    expect(stripe.queryByRole("link")).not.toBeInTheDocument();
  });

  it("explains a code that waits: over, used up, switched off or not begun", async () => {
    const spring = code("SPRING15");
    expect(spring.stripe).toMatchObject({
      eligible: true,
      blockers: [],
      active: false,
      error: null,
    });
    renderCode(spring.id);
    const stripe = await box();
    expect(
      stripe.getByText("Cart and Stripe page (not active now)"),
    ).toBeInTheDocument();
    expect(
      stripe.getByText(
        "Customers can enter this code on Stripe's payment page once it is active, has begun and has uses left.",
      ),
    ).toBeInTheDocument();
  });

  it("names every rule that keeps a code to the cart", async () => {
    const welcome = code("WELCOME5");
    expect(welcome.stripe).toEqual({
      eligible: false,
      blockers: ["customers", "once_per_customer"],
      active: false,
      syncedAt: null,
      error: null,
    });
    const first = renderCode(welcome.id);
    let stripe = await box();
    expect(stripe.getByText("Cart only")).toBeInTheDocument();
    expect(
      stripe.getByText(
        "Customers enter this code in the cart. It cannot be typed on Stripe's payment page because:",
      ),
    ).toBeInTheDocument();
    const lines = () =>
      within(stripe.getByRole("list"))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    expect(
      stripe.getByRole("list", { name: "Why WELCOME5 works in the cart only" }),
    ).toBeInTheDocument();
    expect(lines()).toEqual([
      "It is limited to registered customers or to email addresses.",
      "It can be used once per customer.",
    ]);
    // Never told to Stripe: no time to show.
    expect(
      stripe.queryByText(/Last updated at Stripe/),
    ).not.toBeInTheDocument();
    first.unmount();

    // The other three rules, and one the panel does not know by its plain name.
    const staff = stored(code("STAFF50").id);
    if (!staff) throw new Error("No STAFF50 in the demo data");
    staff.categoryIds = [api.mock.db().categories[0]?.id ?? ""];
    const second = renderCode(staff.id);
    stripe = await box();
    expect(lines()).toEqual([
      "It is limited to categories or brands.",
      "It does not apply to products on sale.",
      "It is limited to registered customers or to email addresses.",
    ]);
    second.unmount();

    const free = await api.request<{ discount: DiscountCode }>(
      "POST",
      "/v1/admin/discounts",
      { code: "FREESHIP", type: "free_delivery", value: 0 },
    );
    expect(free.discount.stripe?.blockers).toEqual(["free_delivery"]);
    renderCode(free.discount.id);
    stripe = await box();
    expect(lines()).toEqual(["It makes the delivery free."]);
  });

  it("shows a rule it does not know as the API names it", async () => {
    const welcome = code("WELCOME5");
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await real(input, init);
        const url = input instanceof Request ? input.url : String(input);
        if (!url.endsWith(`/discounts/${welcome.id}`)) return response;
        const body = (await response.json()) as { discount: DiscountCode };
        body.discount.stripe?.blockers.push("first_order" as never);
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    renderCode(welcome.id);
    const stripe = await box();
    expect(
      within(stripe.getByRole("list"))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "It is limited to registered customers or to email addresses.",
      "It can be used once per customer.",
      "first_order",
    ]);
    vi.stubGlobal("fetch", real);
  });

  it("says why Stripe could not be told, and shows what the API answers after a save", async () => {
    const newYear = code("NEWYEAR10");
    expect(newYear.stripe).toMatchObject({
      eligible: true,
      active: false,
      error:
        "The provided key does not have the required permissions for this endpoint.",
    });
    const { user } = renderCode(newYear.id);
    let stripe = await box();
    expect(stripe.getByText("Stripe: not synced")).toBeInTheDocument();
    expect(
      stripe.getByText(
        "Stripe could not be updated: The provided key does not have the required permissions for this endpoint. The shop tries again automatically; the code works in the cart meanwhile.",
      ),
    ).toBeInTheDocument();
    expect(stripe.getByText(/^Last updated at Stripe:/)).toBeInTheDocument();

    // Saving tries Stripe again; the box shows what the API answers then.
    await user.type(field("note"), " 2027");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    // Nothing of Stripe is sent.
    expect(writes()[0]?.body).toEqual({ note: "New Year newsletter 2027" });
    stripe = await box();
    expect(await stripe.findByText("Cart and Stripe page")).toBeInTheDocument();
    expect(stripe.queryByText(/could not be updated/)).not.toBeInTheDocument();
  });

  it("keeps the save when Stripe refuses, and says so on the page", async () => {
    const thanks = code("THANKS5");
    api.mock.db().stripeCodesRefused = "Stripe is not reachable";
    const { user } = renderCode(thanks.id);
    await box();
    await user.clear(field("value"));
    await user.type(field("value"), "6");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(stored(thanks.id)?.value).toBe(6));
    const stripe = await box();
    expect(await stripe.findByText("Stripe: not synced")).toBeInTheDocument();
    expect(
      stripe.getByText(
        "Stripe could not be updated: Stripe is not reachable. The shop tries again automatically; the code works in the cart meanwhile.",
      ),
    ).toBeInTheDocument();
  });

  it("says nothing about Stripe when the API answers no stripe object", async () => {
    const thanks = code("THANKS5");
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await real(input, init);
        const url = input instanceof Request ? input.url : String(input);
        if (!url.endsWith(`/discounts/${thanks.id}`)) return response;
        const body = (await response.json()) as { discount: DiscountCode };
        delete body.discount.stripe;
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    renderCode(thanks.id);
    expect(
      await screen.findByRole("region", { name: "Uses" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Stripe checkout" }),
    ).not.toBeInTheDocument();
    vi.stubGlobal("fetch", real);
  });

  it("gives the form a hint that switches as each of the five rules is chosen, and saves every combination", async () => {
    const { user } = renderPanel(<DiscountNewView />, {
      path: "/catalogue/discounts/new",
    });
    const cartOnly = () => screen.queryByText(CART_ONLY_HINT) !== null;
    const both = () => screen.queryByText(BOTH_HINT) !== null;
    await user.type(field("code"), "hint10");
    await user.type(field("value"), "10");
    // A new code has none of the five rules.
    expect(both()).toBe(true);
    expect(cartOnly()).toBe(false);
    // What Stripe can check changes nothing: a minimum, a limit, an end.
    await user.type(field("minOrderValue"), "25");
    await user.type(field("maxUses"), "50");
    expect(both()).toBe(true);

    // 1. Once per customer.
    await user.click(
      screen.getByRole("switch", { name: "Any number of times per customer" }),
    );
    expect(cartOnly()).toBe(true);
    expect(both()).toBe(false);
    await user.click(screen.getByRole("switch", { name: "Once per customer" }));
    expect(both()).toBe(true);

    // 2. Products on sale left out.
    await user.click(
      screen.getByRole("switch", { name: "Applies to products on sale" }),
    );
    expect(cartOnly()).toBe(true);
    await user.click(
      screen.getByRole("switch", { name: "Products on sale are left out" }),
    );
    expect(both()).toBe(true);

    // 3. Other than all customers.
    await user.click(
      screen.getByRole("radio", { name: "Registered customers only" }),
    );
    expect(cartOnly()).toBe(true);
    await user.click(screen.getByRole("radio", { name: "All customers" }));
    expect(both()).toBe(true);

    // 4. A category or a brand: "Selected" alone, with nothing chosen, is no rule yet.
    await user.click(
      screen.getByRole("radio", { name: "Selected categories and brands" }),
    );
    expect(both()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Brands" }));
    await user.click(
      await screen.findByRole("option", { name: /^Wagh Bakri/ }),
    );
    await user.keyboard("{Escape}");
    expect(cartOnly()).toBe(true);
    await user.click(screen.getByRole("radio", { name: "All products" }));
    expect(both()).toBe(true);

    // 5. Free delivery.
    await user.selectOptions(field("type"), "free_delivery");
    expect(cartOnly()).toBe(true);

    // A hint, not a check: the code is created as before.
    await user.click(screen.getByRole("button", { name: "Create the code" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toMatchObject({
      code: "HINT10",
      type: "free_delivery",
    });
    expect(writes()[0]?.body).not.toHaveProperty("stripe");
  });

  it("shows the hint on the form of a saved code from its values", async () => {
    renderCode(code("WELCOME5").id);
    await box();
    expect(screen.getByText(CART_ONLY_HINT)).toBeInTheDocument();
  });

  it("is answered by the mock as by the API", async () => {
    // A code Stripe can take is told when it is created.
    const made = await api.request<{ discount: DiscountCode }>(
      "POST",
      "/v1/admin/discounts",
      { code: "PLAIN7", type: "percent", value: 7 },
    );
    expect(made.discount.stripe).toMatchObject({
      eligible: true,
      blockers: [],
      active: true,
      error: null,
    });
    expect(made.discount.stripe?.syncedAt).not.toBeNull();
    const path = `/v1/admin/discounts/${made.discount.id}`;
    const patch = async (body: object) =>
      (await api.request<{ discount: DiscountCode }>("PATCH", path, body))
        .discount.stripe;
    // Switched off: eligible, and off at Stripe.
    expect(await patch({ isActive: false })).toMatchObject({
      eligible: true,
      active: false,
    });
    expect(await patch({ isActive: true })).toMatchObject({ active: true });
    // A rule Stripe cannot check keeps it to the cart, in the API's order.
    expect(
      await patch({ oncePerCustomer: true, appliesToSaleItems: false }),
    ).toMatchObject({
      eligible: false,
      blockers: ["sale_items", "once_per_customer"],
      active: false,
    });
    // Stripe not answering never fails a save; the reason is kept.
    api.mock.db().stripeCodesRefused = "Stripe is not reachable";
    expect(
      await patch({ oncePerCustomer: false, appliesToSaleItems: true }),
    ).toMatchObject({
      eligible: true,
      active: false,
      error: "Stripe is not reachable",
    });
    // A read leaves a refused code alone; the next save tries again.
    api.mock.db().stripeCodesRefused = null;
    const read = await api.request<{ discount: DiscountCode }>("GET", path);
    expect(read.discount.stripe?.error).toBe("Stripe is not reachable");
    expect(await patch({ note: "again" })).toMatchObject({
      active: true,
      error: null,
    });
    // A code that is not begun, over or used up is not active at Stripe.
    expect(code("XMAS20").stripe).toMatchObject({
      eligible: false,
      blockers: ["scope"],
    });
    expect(code("EARLYBIRD").stripe).toMatchObject({
      eligible: true,
      active: false,
    });
  });
});
