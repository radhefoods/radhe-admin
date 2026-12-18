// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { NotificationView } from "@/features/notifications/notification-view";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { NewsletterView } from "./newsletter-view";

// Communication → Newsletter (41), against the mock API: the summary, the
// switch of the sign-up, the list with its filters and its count, the
// details of an address, "Unsubscribe" and "Delete" with their questions,
// and the page of an admin who may only read.

const PAGE = "/communication/newsletter";
const BASE = "/v1/admin/newsletter";
const LIST = "Newsletter subscribers, newest first";

let api: TestApi;
const db = () => api.mock.db();
const subscribers = () => db().newsletterSubscribers;
const withStatus = (status: "subscribed" | "unsubscribed") =>
  subscribers().filter((record) => record.status === status);
const writes = () => api.calls.filter((call) => call.method !== "GET");
const paths = () => api.calls.map((call) => decodeURIComponent(call.path));
const reads = (path: string) =>
  api.calls.filter((call) => call.method === "GET" && call.path === path);

/** The customers with the news switched on in their account. */
const customers = () =>
  db().customers.filter(
    (customer) =>
      customer.status === "active" && customer.communication.marketingOptIn,
  );

function one(status: "subscribed" | "unsubscribed", by?: "link" | "admin") {
  const record = subscribers().find(
    (entry) => entry.status === status && (!by || entry.unsubscribedBy === by),
  );
  if (!record) throw new Error(`No ${status} address in the demo data`);
  return record;
}

/** More addresses than one page holds. */
function addAddresses(count: number) {
  const [first] = subscribers();
  for (let index = 0; index < count; index += 1) {
    const at = new Date(Date.UTC(2026, 0, 1 + index)).toISOString();
    subscribers().push({
      ...first!,
      id: (0x5000 + index).toString(16).padStart(24, "0"),
      email: `visitor${String(index).padStart(2, "0")}@example.com`,
      status: "subscribed",
      subscribedAt: at,
      consent: { ...first!.consent, at },
      unsubscribedAt: null,
      unsubscribedBy: null,
      unsubscribedByAdmin: null,
      createdAt: at,
      updatedAt: at,
    });
  }
}

const table = () => screen.findByRole("table", { name: LIST });
/** A button of a row, in the table: the cards for phones repeat them. */
const rowButton = async (name: string) =>
  within(await table()).findByRole("button", { name });
const rowOf = (email: string) =>
  within(screen.getByRole("table", { name: LIST }))
    .getByRole("button", { name: `Open the details of ${email}` })
    .closest("tr")!;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the summary", () => {
  it("says how many get the announcements, and how many unsubscribed", async () => {
    renderPanel(<NewsletterView />, { path: PAGE });
    const subscribed = withStatus("subscribed").length;
    const summary = await screen.findByRole("region", {
      name: "Who gets your announcements",
    });
    expect(subscribed).toBeGreaterThan(1);
    expect(summary).toHaveTextContent(
      `${subscribed + customers().length} people get your announcements: ${subscribed} newsletter subscribers and ${customers().length} customers.`,
    );
    expect(summary).toHaveTextContent(
      `${withStatus("unsubscribed").length} unsubscribed`,
    );
    expect(paths()).toContain(`${BASE}/summary`);
    expect(
      screen.queryByText("The sign-up is switched off."),
    ).not.toBeInTheDocument();
  });

  it("prints the numbers of the API, also one person", async () => {
    db().newsletterSubscribers = [one("subscribed")];
    for (const customer of db().customers) {
      customer.communication.marketingOptIn = false;
    }
    renderPanel(<NewsletterView />, { path: PAGE });
    expect(
      await screen.findByRole("region", {
        name: "Who gets your announcements",
      }),
    ).toHaveTextContent(
      "1 person gets your announcements: 1 newsletter subscriber and 0 customers.",
    );
  });
});

describe("the switch", () => {
  it("switches the sign-up of the shop off and on, and says so on the page", async () => {
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    const toggle = await screen.findByRole("switch", {
      name: "Newsletter sign-up in the shop",
    });
    expect(toggle).toBeChecked();
    expect(
      screen.getByText(
        "Off: the field disappears from the shop. Subscribers stay subscribed and keep getting announcements.",
      ),
    ).toBeInTheDocument();

    await user.click(toggle);
    await waitFor(() =>
      expect(writes()).toEqual([
        { method: "PUT", path: `${BASE}/settings`, body: { enabled: false } },
      ]),
    );
    expect(
      await screen.findByText("The sign-up is switched off."),
    ).toBeInTheDocument();
    expect(db().newsletterSettings).toEqual({ enabled: false });
    // Subscribers stay subscribed: the list is as it was.
    expect(within(await table()).getAllByRole("row")).toHaveLength(
      subscribers().length + 1,
    );

    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await waitFor(() =>
      expect(db().newsletterSettings).toEqual({ enabled: true }),
    );
    await waitFor(() =>
      expect(
        screen.queryByText("The sign-up is switched off."),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows the notice from the start while the sign-up is off", async () => {
    db().newsletterSettings = { enabled: false };
    renderPanel(<NewsletterView />, { path: PAGE });
    expect(
      await screen.findByText("The sign-up is switched off."),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("switch", {
        name: "Newsletter sign-up in the shop",
      }),
    ).not.toBeChecked();
    expect(paths()).toContain(`${BASE}/settings`);
  });
});

describe("the list", () => {
  it("shows every address with its language, status, date and source, and the count", async () => {
    renderPanel(<NewsletterView />, { path: PAGE });
    const list = await table();
    const target = one("subscribed");
    await within(list).findByRole("button", {
      name: `Open the details of ${target.email}`,
    });
    expect(paths()).toContain(`${BASE}/subscribers?limit=25`);
    expect(paths()).toContain(`${BASE}/subscribers/count`);
    expect(within(list).getAllByRole("row")).toHaveLength(
      subscribers().length + 1,
    );
    expect(
      within(list)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Email address",
      "Language",
      "Status",
      "Date",
      "Source",
      "Actions",
    ]);
    const row = rowOf(target.email);
    expect(row).toHaveTextContent(
      target.locale === "de" ? "German" : "English",
    );
    expect(row).toHaveTextContent("Subscribed");
    expect(row).toHaveTextContent("Footer");
    expect(row.querySelector("time")).toHaveAttribute(
      "datetime",
      target.subscribedAt,
    );
    expect(rowOf(one("unsubscribed").email)).toHaveTextContent("Unsubscribed");
    expect(
      await screen.findByText(
        `${subscribers().length} subscribers, that is all`,
      ),
    ).toBeInTheDocument();
    // What the list is not, under its title.
    expect(
      screen.getByText(
        "Addresses that signed up in the shop without an account. Customers who get the news are counted above.",
      ),
    ).toBeInTheDocument();
    // Only the person can give the yes.
    expect(
      screen.queryByRole("button", { name: /add|import|new/i }),
    ).not.toBeInTheDocument();
  });

  it("filters by status and language from the address, with the same filters for the count", async () => {
    renderPanel(<NewsletterView />, {
      path: `${PAGE}?status=unsubscribed&locale=de`,
    });
    const list = await table();
    const matching = withStatus("unsubscribed").filter(
      (record) => record.locale === "de",
    );
    expect(matching.length).toBeGreaterThan(0);
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(
        matching.length + 1,
      ),
    );
    expect(paths()).toContain(
      `${BASE}/subscribers?status=unsubscribed&locale=de&limit=25`,
    );
    expect(paths()).toContain(
      `${BASE}/subscribers/count?status=unsubscribed&locale=de`,
    );
  });

  it("chooses the status and the language on the page", async () => {
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await table();
    await user.click(screen.getByRole("button", { name: "Status" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Subscribed" }),
    );
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers?status=subscribed&limit=25`,
      ),
    );
    await user.click(screen.getByRole("button", { name: "Language" }));
    await user.click(await screen.findByRole("menuitem", { name: "English" }));
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers/count?status=subscribed&locale=en`,
      ),
    );
    const matching = withStatus("subscribed").filter(
      (record) => record.locale === "en",
    );
    await waitFor(async () =>
      expect(within(await table()).getAllByRole("row")).toHaveLength(
        matching.length + 1,
      ),
    );
  });

  it("searches by the beginning of the address, from two characters on", async () => {
    const target = one("subscribed");
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    const list = await table();
    const field = screen.getByRole("searchbox", {
      name: "Search the subscribers",
    });
    await user.type(field, target.email.slice(0, 1));
    expect(
      await screen.findByText(
        "At least two characters: the beginning of the email address.",
      ),
    ).toBeInTheDocument();
    await user.type(field, target.email.slice(1, 4));
    const prefix = target.email.slice(0, 4);
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/subscribers?q=${prefix}&limit=25`),
    );
    expect(paths()).toContain(`${BASE}/subscribers/count?q=${prefix}`);
    // One character was never sent.
    expect(paths().some((path) => /[?&]q=.(&|$)/.test(path))).toBe(false);
    const matching = subscribers().filter((record) =>
      record.email.startsWith(prefix),
    );
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(
        matching.length + 1,
      ),
    );
  });

  it("sorts by address, date and status", async () => {
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?sort=email:asc`,
    });
    const list = await screen.findByRole("table", {
      name: "Newsletter subscribers, address, a to z",
    });
    const sorted = subscribers()
      .map((record) => record.email)
      .sort();
    await waitFor(() =>
      expect(within(list).getAllByRole("row")[1]).toHaveTextContent(sorted[0]!),
    );
    expect(paths()).toContain(`${BASE}/subscribers?sort=email:asc&limit=25`);
    // The count has no order.
    expect(paths()).toContain(`${BASE}/subscribers/count`);

    await user.click(screen.getByRole("button", { name: /^Sort/ }));
    const options = (await screen.findAllByRole("menuitem")).map(
      (option) => option.textContent,
    );
    expect(options).toEqual([
      "Date, newest first",
      "Date, oldest first",
      "Address, A to Z",
      "Address, Z to A",
      "Subscribed first",
      "Unsubscribed first",
    ]);
    await user.click(
      screen.getByRole("menuitem", { name: "Unsubscribed first" }),
    );
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers?sort=status:desc&limit=25`,
      ),
    );
    const byStatus = await screen.findByRole("table", {
      name: "Newsletter subscribers, unsubscribed first",
    });
    await waitFor(() =>
      expect(within(byStatus).getAllByRole("row")[1]).toHaveTextContent(
        "Unsubscribed",
      ),
    );
  });

  it("loads more by the cursor of the page before", async () => {
    addAddresses(30);
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    const more = await screen.findByRole("button", { name: "Load more" });
    expect(
      await screen.findByText(
        `Showing 25 of ${subscribers().length} subscribers`,
      ),
    ).toBeInTheDocument();
    await user.click(more);
    expect(
      await screen.findByText(
        `${subscribers().length} subscribers, that is all`,
      ),
    ).toBeInTheDocument();
    expect(
      api.calls.some((call) =>
        // The cursor is an opaque string (0.8).
        /\/newsletter\/subscribers\?limit=25&cursor=[A-Za-z0-9_-]+$/.test(
          call.path,
        ),
      ),
    ).toBe(true);
  });

  it("says that nobody has signed up yet", async () => {
    db().newsletterSubscribers = [];
    renderPanel(<NewsletterView />, { path: PAGE });
    expect(
      await screen.findByText("Nobody has signed up yet."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear the filters" }),
    ).not.toBeInTheDocument();
  });

  it("says that no address matches the filters, with a way back", async () => {
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?q=nobody-with-this-address`,
    });
    expect(
      await screen.findByText("No subscriber matches"),
    ).toBeInTheDocument();
    const empty = screen
      .getByText("No subscriber matches")
      .closest("div")!.parentElement!;
    await user.click(
      within(empty).getByRole("button", { name: "Clear the filters" }),
    );
    await waitFor(async () =>
      expect(within(await table()).getAllByRole("row")).toHaveLength(
        subscribers().length + 1,
      ),
    );
  });
});

describe("the details", () => {
  it("show the consent and the first sign-up of a subscribed address", async () => {
    const target = subscribers().find(
      (record) =>
        record.status === "subscribed" &&
        record.createdAt !== record.subscribedAt,
    );
    if (!target) throw new Error("No address that signed up again");
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Open the details of ${target.email}`));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/subscribers/${target.id}`),
    );
    const fact = (label: string) =>
      within(dialog).getByText(label).nextElementSibling as HTMLElement;
    expect(fact("Email address")).toHaveTextContent(target.email);
    expect(fact("Where")).toHaveTextContent("Footer");
    expect(fact("IP address")).toHaveTextContent(target.consent.ip!);
    expect(fact("Browser")).toHaveTextContent(target.consent.userAgent!);
    expect(
      fact("Agreed to the newsletter").querySelector("time"),
    ).toHaveAttribute("datetime", target.consent.at);
    expect(fact("Signed up").querySelector("time")).toHaveAttribute(
      "datetime",
      target.subscribedAt,
    );
    expect(fact("First signed up").querySelector("time")).toHaveAttribute(
      "datetime",
      target.createdAt,
    );
    // Nothing about unsubscribing on an address that is subscribed.
    expect(
      within(dialog).queryByRole("region", { name: "Unsubscribed" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Unsubscribe" }),
    ).toBeEnabled();
    expect(
      within(dialog).getByRole("button", { name: "Delete" }),
    ).toBeEnabled();
  });

  it("say when and how an address unsubscribed: by the link, or by an admin", async () => {
    const byLink = one("unsubscribed", "link");
    const byAdmin = one("unsubscribed", "admin");
    const admin = db().admins.find(
      (entry) => entry.id === byAdmin.unsubscribedByAdmin,
    );
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Open the details of ${byLink.email}`));
    let ended = await screen.findByRole("region", { name: "Unsubscribed" });
    expect(ended).toHaveTextContent("By the link in an email");
    expect(ended.querySelector("time")).toHaveAttribute(
      "datetime",
      byLink.unsubscribedAt!,
    );
    // An address that is unsubscribed already offers only "Delete".
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).queryByRole("button", { name: "Unsubscribe" }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    await user.click(await rowButton(`Open the details of ${byAdmin.email}`));
    ended = await screen.findByRole("region", { name: "Unsubscribed" });
    expect(admin?.name).toBeTruthy();
    expect(ended).toHaveTextContent(`By ${admin!.name}`);
  });

  it("say what was not recorded with the sign-up", async () => {
    const target = subscribers().find(
      (record) => record.consent.ip === null && !record.consent.userAgent,
    );
    if (!target) throw new Error("No address without an IP address");
    renderPanel(<NewsletterView />, {
      path: `${PAGE}?subscriber=${target.id}`,
    });
    const dialog = await screen.findByRole("dialog");
    const consent = await within(dialog).findByRole("region", {
      name: "Consent",
    });
    expect(within(consent).getAllByText("Not recorded")).toHaveLength(2);
  });

  it("say that the record is gone, and read the list again", async () => {
    const gone = "0000000000000000000000aa";
    renderPanel(<NewsletterView />, { path: `${PAGE}?subscriber=${gone}` });
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText(
        "This address is no longer in the list. The list was loaded again.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(reads(`${BASE}/subscribers?limit=25`).length).toBeGreaterThan(1),
    );
  });
});

describe("unsubscribe", () => {
  it("asks first, then unsubscribes and updates the row from the answer", async () => {
    const target = one("subscribed");
    const before = withStatus("subscribed").length;
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Unsubscribe ${target.email}`));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "This address will get no more announcements.",
    );
    expect(dialog).toHaveTextContent(target.email);
    // Nothing is sent before the answer.
    expect(writes()).toHaveLength(0);
    await user.click(
      within(dialog).getByRole("button", { name: "Unsubscribe" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/subscribers/${target.id}/unsubscribe`,
          body: undefined,
        },
      ]),
    );
    expect(
      await screen.findByText("The address is unsubscribed"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(rowOf(target.email)).toHaveTextContent("Unsubscribed"),
    );
    // The row of an unsubscribed address offers only "Delete".
    expect(
      screen.queryByRole("button", { name: `Unsubscribe ${target.email}` }),
    ).not.toBeInTheDocument();
    expect(await rowButton(`Delete ${target.email}`)).toBeInTheDocument();
    const owner = db().admins.find(
      (entry) => entry.email === "owner@radhefoods.de",
    );
    expect(
      subscribers().find((record) => record.id === target.id),
    ).toMatchObject({
      status: "unsubscribed",
      unsubscribedBy: "admin",
      unsubscribedByAdmin: owner?.id,
    });
    // One fewer gets the announcements.
    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "Who gets your announcements" }),
      ).toHaveTextContent(`${before - 1} newsletter subscribers`),
    );
  });

  it("can be left: the address stays subscribed", async () => {
    const target = one("subscribed");
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Unsubscribe ${target.email}`));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Keep it subscribed" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toHaveLength(0);
    expect(one("subscribed").id).toBe(target.id);
  });

  it("is offered in the details too, one dialog at a time", async () => {
    const target = one("subscribed");
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?subscriber=${target.id}`,
    });
    const details = await screen.findByRole("dialog");
    await user.click(
      await within(details).findByRole("button", { name: "Unsubscribe" }),
    );
    const question = await screen.findByRole("alertdialog");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(
      within(question).getByRole("button", { name: "Unsubscribe" }),
    );
    await waitFor(() =>
      expect(
        subscribers().find((record) => record.id === target.id)?.status,
      ).toBe("unsubscribed"),
    );
  });
});

describe("delete", () => {
  it("asks first, says that it cannot be undone, then removes the row and reads the summary again", async () => {
    const target = one("unsubscribed");
    const total = subscribers().length;
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Delete ${target.email}`));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("This cannot be undone.");
    expect(dialog).toHaveTextContent("the record of its consent");
    expect(dialog).toHaveTextContent(target.email);
    expect(writes()).toHaveLength(0);
    const summaryReads = reads(`${BASE}/summary`).length;
    await user.click(
      within(dialog).getByRole("button", { name: "Delete the address" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "DELETE",
          path: `${BASE}/subscribers/${target.id}`,
          body: undefined,
        },
      ]),
    );
    expect(
      await screen.findByText("The address is deleted"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: `Open the details of ${target.email}`,
        }),
      ).not.toBeInTheDocument(),
    );
    expect(subscribers().some((record) => record.id === target.id)).toBe(false);
    await waitFor(() =>
      expect(reads(`${BASE}/summary`).length).toBeGreaterThan(summaryReads),
    );
    expect(
      await screen.findByText(`${total - 1} subscribers, that is all`),
    ).toBeInTheDocument();
  });

  it("is offered on a subscribed address too", async () => {
    const target = one("subscribed");
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Delete ${target.email}`));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Status").nextSibling).toHaveTextContent(
      "Subscribed",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Delete the address" }),
    );
    await waitFor(() =>
      expect(subscribers().some((record) => record.id === target.id)).toBe(
        false,
      ),
    );
  });

  it("shows the API's answer when the record is gone, and reads the list again", async () => {
    const target = one("subscribed");
    const { user, unhandled } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Delete ${target.email}`));
    const dialog = await screen.findByRole("alertdialog");
    // Meanwhile the address got an account: its record is gone.
    db().newsletterSubscribers = subscribers().filter(
      (record) => record.id !== target.id,
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Delete the address" }),
    );
    expect(
      await within(dialog).findByText(
        "This address is no longer in the list. The list was loaded again.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: `Open the details of ${target.email}`,
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    expect(unhandled).toHaveLength(0);
  });
});

describe("an admin who may only read", () => {
  it("sees the page without any action", async () => {
    const target = one("subscribed");
    const { user } = renderPanel(<NewsletterView />, {
      path: PAGE,
      permissions: ["notifications.read"],
    });
    const list = await table();
    await within(list).findByRole("button", {
      name: `Open the details of ${target.email}`,
    });
    expect(
      within(list).queryByRole("button", { name: /^(Unsubscribe|Delete) / }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("switch", {
        name: "Newsletter sign-up in the shop",
      }),
    ).toBeDisabled();
    // The details open; their actions are locked.
    await user.click(
      within(list).getByRole("button", {
        name: `Open the details of ${target.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByRole("button", { name: "Unsubscribe" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "Delete" }),
    ).toBeDisabled();
    expect(writes()).toHaveLength(0);
  });

  it("is told why without `notifications.read`", async () => {
    renderPanel(<NewsletterView />, {
      path: PAGE,
      permissions: ["orders.read"],
    });
    expect(
      await screen.findByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("the API mock", () => {
  it("refuses a search of one character and an unknown status, as the API does", async () => {
    await expect(api.request("GET", `${BASE}/subscribers?q=g`)).rejects.toThrow(
      /answered 400.*VALIDATION_FAILED/,
    );
    await expect(
      api.request("GET", `${BASE}/subscribers/count?status=waiting`),
    ).rejects.toThrow(/answered 400.*VALIDATION_FAILED/);
  });

  it("leaves an address that is unsubscribed already as it is", async () => {
    const target = one("unsubscribed", "link");
    const answer = await api.request<{
      subscriber: { status: string; unsubscribedBy: string };
    }>("POST", `${BASE}/subscribers/${target.id}/unsubscribe`);
    expect(answer.subscriber).toMatchObject({
      status: "unsubscribed",
      unsubscribedBy: "link",
      unsubscribedByAdmin: null,
      unsubscribedAt: target.unsubscribedAt,
    });
  });

  it("answers 404 NEWSLETTER_SUBSCRIBER_NOT_FOUND for an address that is gone", async () => {
    const id = "0000000000000000000000aa";
    for (const [method, path] of [
      ["GET", `${BASE}/subscribers/${id}`],
      ["POST", `${BASE}/subscribers/${id}/unsubscribe`],
      ["DELETE", `${BASE}/subscribers/${id}`],
    ] as const) {
      await expect(api.request(method, path)).rejects.toThrow(
        /answered 404.*NEWSLETTER_SUBSCRIBER_NOT_FOUND/,
      );
    }
  });
});

describe("announcements", () => {
  it("reach the subscribed addresses by email, each with the address and no customer", async () => {
    const input = {
      subject: { en: "Fresh mangoes are in" },
      message: { en: "The first Alphonso mangoes arrive this week." },
      channels: ["email"],
    };
    const subscribed = withStatus("subscribed");
    const preview = await api.request<{ recipients: { email: number } }>(
      "POST",
      "/v1/admin/announcements/preview",
      input,
    );
    expect(preview.recipients.email).toBe(
      customers().length + subscribed.length,
    );
    const sent = await api.request<{ announcement: { id: string } }>(
      "POST",
      "/v1/admin/announcements",
      input,
    );
    const emails = db().notifications.filter(
      (entry) =>
        entry.announcementId === sent.announcement.id &&
        entry.customerId === null,
    );
    expect(emails.map((entry) => entry.to).sort()).toEqual(
      subscribed.map((record) => record.email).sort(),
    );
    expect(
      db().announcements.find((entry) => entry.id === sent.announcement.id)
        ?.recipients,
    ).toBe(customers().length + subscribed.length);

    // The log of messages shows such an email without a customer link.
    const [email] = emails;
    renderPanel(<NotificationView />, {
      path: `/communication/notifications/${email!.id}`,
      params: { id: email!.id },
    });
    expect((await screen.findAllByText(email!.to)).length).toBeGreaterThan(0);
    expect(
      await screen.findByRole("link", { name: "Fresh mangoes are in" }),
    ).toBeInTheDocument();
    expect(
      screen
        .queryAllByRole("link")
        .some((link) => link.getAttribute("href")?.startsWith("/customers")),
    ).toBe(false);
    expect(screen.queryByText("Customer")).not.toBeInTheDocument();
  });
});
