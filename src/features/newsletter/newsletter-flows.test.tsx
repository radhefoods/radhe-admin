// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { NotificationView } from "@/features/notifications/notification-view";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type {
  NewsletterConsent,
  NewsletterStatus,
  NewsletterSubscriber,
  NewsletterSummary,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { CustomerConsentRecords } from "./consent-records";
import { NewsletterView } from "./newsletter-view";

// Communication → Newsletter (41), against the mock API: the summary, the
// switch of the sign-up, the list with its filters and its count, the
// subscription source, the customers in the list, the details of an entry,
// "Unsubscribe" and "Delete" with their questions, the addresses that wait
// for their confirmation, the tab "Consent records", and the page of an
// admin who may only read.

const PAGE = "/communication/newsletter";
const BASE = "/v1/admin/newsletter";
const LIST = "Newsletter subscribers, newest first";

let api: TestApi;
const db = () => api.mock.db();
const subscribers = () => db().newsletterSubscribers;
const consents = () => db().newsletterConsents;
const withStatus = (status: NewsletterStatus) =>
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

/** The customers of the list: an active account whose news are on, or were. */
const listedCustomers = () =>
  db().customers.filter(
    (customer) =>
      customer.status === "active" &&
      customer.kind !== "guest" &&
      (customer.communication.marketingOptIn ||
        customer.communication.marketingOptOutAt !== null),
  );

/** Everybody the list holds: the addresses without an account and the customers. */
function listed(
  filter: { status?: NewsletterStatus; locale?: "en" | "de" } = {},
) {
  return [
    ...subscribers().map((record) => ({
      email: record.email,
      status: record.status,
      locale: record.locale,
    })),
    ...listedCustomers().map((customer) => ({
      email: customer.email,
      status: customer.communication.marketingOptIn
        ? ("subscribed" as const)
        : ("unsubscribed" as const),
      locale: customer.locale,
    })),
  ].filter(
    (entry) =>
      (!filter.status || entry.status === filter.status) &&
      (!filter.locale || entry.locale === filter.locale),
  );
}

/** How many rows the first page of a list of this size shows, with the header. */
const rowsOf = (entries: number) => Math.min(entries, 25) + 1;

/** Leaves only the addresses without an account in the list. */
function withoutCustomers() {
  for (const customer of db().customers) {
    customer.communication.marketingOptIn = false;
    customer.communication.marketingOptOutAt = null;
  }
}

/**
 * What the API answers for the list, asked past the panel: the calls are
 * forgotten again, so that a test sees only what the page sent.
 */
async function answered(query = ""): Promise<NewsletterSubscriber[]> {
  const { items } = await api.request<{ items: NewsletterSubscriber[] }>(
    "GET",
    `${BASE}/subscribers?limit=100${query ? `&${query}` : ""}`,
  );
  api.calls.length = 0;
  return items;
}

/** An entry that is a customer account, by what the API says of it. */
async function customerEntry(
  matches: (entry: NewsletterSubscriber) => boolean = () => true,
): Promise<NewsletterSubscriber> {
  const found = (await answered()).find(
    (entry) => entry.customer !== null && matches(entry),
  );
  if (!found) throw new Error("No such customer in the demo data");
  return found;
}

function one(status: NewsletterStatus, by?: "link" | "admin") {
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
      `${withStatus("unsubscribed").length} addresses without an account unsubscribed.`,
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

  it("says how the recipients said yes, and leaves `unknown` out while it is 0", async () => {
    const { sources } = await api.request<NewsletterSummary>(
      "GET",
      `${BASE}/summary`,
    );
    expect(sources.signed_in).toBeGreaterThan(1);
    expect(sources.guest).toBeGreaterThan(1);
    expect(sources.unknown).toBe(1);
    const view = renderPanel(<NewsletterView />, { path: PAGE });
    const summary = await screen.findByRole("region", {
      name: "Who gets your announcements",
    });
    expect(summary).toHaveTextContent(
      `${sources.signed_in} signed in, ${sources.guest} guests, 1 unknown.`,
    );
    view.unmount();

    // Nobody is left whose source cannot be told: the word goes.
    db().newsletterCustomerNews.clear();
    db().newsletterSubscribers = [one("subscribed")];
    for (const customer of db().customers) {
      customer.communication.marketingOptIn = false;
    }
    renderPanel(<NewsletterView />, { path: PAGE });
    const alone = await screen.findByRole("region", {
      name: "Who gets your announcements",
    });
    expect(alone).toHaveTextContent(
      "0 signed in, 1 guest. 0 addresses without an account unsubscribed.",
    );
    expect(alone).not.toHaveTextContent("unknown");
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
      rowsOf(listed().length),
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
  it("shows every entry with its language, status, date, source and subscription source, and the count", async () => {
    renderPanel(<NewsletterView />, { path: PAGE });
    const list = await table();
    const target = one("subscribed");
    await within(list).findByRole("button", {
      name: `Open the details of ${target.email}`,
    });
    expect(paths()).toContain(`${BASE}/subscribers?limit=25`);
    expect(paths()).toContain(`${BASE}/subscribers/count`);
    // The addresses without an account and the customers, in one list.
    expect(listedCustomers().length).toBeGreaterThan(25);
    expect(within(list).getAllByRole("row")).toHaveLength(26);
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
      "Subscription source",
      "Actions",
    ]);
    const row = rowOf(target.email);
    expect(row).toHaveTextContent(
      target.locale === "de" ? "German" : "English",
    );
    expect(row).toHaveTextContent("Subscribed");
    expect(row).toHaveTextContent("Footer");
    // An address without an account cannot have been signed in to one.
    expect(within(row).getByText("Guest")).toBeInTheDocument();
    expect(row.querySelector("time")).toHaveAttribute(
      "datetime",
      target.subscribedAt,
    );
    expect(rowOf(one("unsubscribed").email)).toHaveTextContent("Unsubscribed");
    expect(
      await screen.findByText(`Showing 25 of ${listed().length} subscribers`),
    ).toBeInTheDocument();
    // What the list holds, under its title.
    expect(
      screen.getByText(
        "Everybody who said yes to the newsletter, each once: addresses without an account, and customers.",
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
    const matching = listed({ status: "unsubscribed", locale: "de" });
    expect(matching.length).toBeGreaterThan(0);
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(
        rowsOf(matching.length),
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
    const matching = listed({ status: "subscribed", locale: "en" });
    await waitFor(async () =>
      expect(within(await table()).getAllByRole("row")).toHaveLength(
        rowsOf(matching.length),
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
    const matching = listed().filter((entry) => entry.email.startsWith(prefix));
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(
        rowsOf(matching.length),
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
    const sorted = listed()
      .map((entry) => entry.email)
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
      "Status, waiting first",
      "Status, unsubscribed first",
    ]);
    await user.click(
      screen.getByRole("menuitem", { name: "Status, unsubscribed first" }),
    );
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers?sort=status:desc&limit=25`,
      ),
    );
    const byStatus = await screen.findByRole("table", {
      name: "Newsletter subscribers, status, unsubscribed first",
    });
    await waitFor(() =>
      expect(within(byStatus).getAllByRole("row")[1]).toHaveTextContent(
        "Unsubscribed",
      ),
    );
  });

  it("loads more by the cursor of the page before", async () => {
    withoutCustomers();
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
    withoutCustomers();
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
        rowsOf(listed().length),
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
    // Only the addresses: both rows are on the first page.
    withoutCustomers();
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
    withoutCustomers();
    const target = one("unsubscribed");
    const total = subscribers().length;
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Delete ${target.email}`));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("This cannot be undone.");
    // The proof of the yes is not deleted with the address.
    expect(dialog).toHaveTextContent(
      "Its consent record is marked as withdrawn and kept for three years",
    );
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

describe("the subscription source", () => {
  it.each([
    [
      "signed_in",
      "Signed in",
      "Subscribed while signed in to the account of this address",
    ],
    ["guest", "Guest", "Subscribed without signing in"],
    ["unknown", "Unknown", "Subscribed before the source was recorded"],
  ] as const)(
    "shows %s as the tag “%s” in the list and in the details, with its hint",
    async (source, label, hint) => {
      const [target] = await answered(`subscriptionSource=${source}`);
      if (!target) throw new Error(`No ${source} entry in the demo data`);
      const { user } = renderPanel(<NewsletterView />, {
        path: `${PAGE}?q=${target.email}`,
      });
      const open = await rowButton(`Open the details of ${target.email}`);
      expect(within(rowOf(target.email)).getByText(label)).toHaveAttribute(
        "title",
        hint,
      );
      await user.click(open);
      const dialog = await screen.findByRole("dialog");
      const fact = within(dialog).getByText("Subscription source")
        .nextElementSibling as HTMLElement;
      expect(within(fact).getByText(label)).toBeInTheDocument();
      expect(fact).toHaveTextContent(`${hint}.`);
    },
  );

  it("is a filter on the page: sent to the list and to the count, and kept in the address", async () => {
    const guests = await answered("subscriptionSource=guest");
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await table();
    await user.click(
      screen.getByRole("button", { name: "Subscription source" }),
    );
    expect(
      (await screen.findAllByRole("menuitem")).map(
        (option) => option.textContent,
      ),
    ).toEqual([
      "All subscribers",
      "Signed-in subscribers",
      "Guest subscribers",
    ]);
    await user.click(
      screen.getByRole("menuitem", { name: "Guest subscribers" }),
    );
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers?subscriptionSource=guest&limit=25`,
      ),
    );
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers/count?subscriptionSource=guest`,
      ),
    );
    expect(testNavigation.location).toBe(`${PAGE}?subscriptionSource=guest`);
    await waitFor(async () =>
      expect(within(await table()).getAllByRole("row")).toHaveLength(
        rowsOf(guests.length),
      ),
    );
    const list = await table();
    expect(within(list).getAllByText("Guest")).toHaveLength(guests.length);
    expect(within(list).queryByText("Signed in")).not.toBeInTheDocument();

    // "All subscribers" takes the parameter away again.
    api.calls.length = 0;
    await user.click(
      screen.getByRole("button", { name: /^Subscription source/ }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "All subscribers" }),
    );
    await waitFor(() => expect(testNavigation.location).toBe(PAGE));
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/subscribers?limit=25`),
    );
    expect(paths().some((path) => path.includes("subscriptionSource"))).toBe(
      false,
    );
  });

  it("is taken from the address with the other filters, and cleared with them", async () => {
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?status=subscribed&subscriptionSource=signed_in&locale=de`,
    });
    const list = await table();
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers?status=subscribed&subscriptionSource=signed_in&locale=de&limit=25`,
      ),
    );
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/subscribers/count?status=subscribed&subscriptionSource=signed_in&locale=de`,
      ),
    );
    const tags = await within(list).findAllByText("Signed in");
    expect(tags).toHaveLength(within(list).getAllByRole("row").length - 1);
    // The filter shows what is chosen.
    expect(
      screen.getByRole("button", {
        name: /^Subscription source\s*Signed-in subscribers$/,
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getAllByRole("button", { name: "Clear the filters" })[0]!,
    );
    await waitFor(() => expect(testNavigation.location).toBe(PAGE));
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/subscribers?limit=25`),
    );
    expect(paths()).toContain(`${BASE}/subscribers/count`);
  });
});

describe("a customer in the list", () => {
  const owner = () =>
    db().admins.find((entry) => entry.email === "owner@radhefoods.de");

  it("shows the name under the address and “Profile”, with “Unsubscribe” and no “Delete”", async () => {
    const target = await customerEntry(
      (entry) => entry.status === "subscribed" && entry.source === "profile",
    );
    expect(target.customer?.name).toBeTruthy();
    renderPanel(<NewsletterView />, { path: `${PAGE}?q=${target.email}` });
    await rowButton(`Open the details of ${target.email}`);
    const row = rowOf(target.email);
    expect(row).toHaveTextContent(target.customer!.name!);
    expect(row).toHaveTextContent("Profile");
    expect(within(row).getByText("Signed in")).toBeInTheDocument();
    expect(
      within(row).getByRole("button", { name: `Unsubscribe ${target.email}` }),
    ).toBeEnabled();
    // Neither in the row nor on the card for phones.
    expect(
      screen.queryByRole("button", { name: `Delete ${target.email}` }),
    ).not.toBeInTheDocument();
  });

  it("links to the customer in the details, where nothing can be deleted", async () => {
    const target = await customerEntry(
      (entry) =>
        entry.status === "subscribed" &&
        entry.source === "profile" &&
        entry.consent.ip !== null,
    );
    renderPanel(<NewsletterView />, {
      path: `${PAGE}?subscriber=${target.id}`,
    });
    const dialog = await screen.findByRole("dialog");
    const link = await within(dialog).findByRole("link", {
      name: target.customer!.name!,
    });
    expect(link).toHaveAttribute("href", `/customers/${target.id}`);
    expect(dialog).toHaveTextContent(
      "A customer account with the news switched on.",
    );
    const fact = (label: string) =>
      within(dialog).getByText(label).nextElementSibling as HTMLElement;
    expect(fact("Where")).toHaveTextContent("Profile");
    expect(fact("IP address")).toHaveTextContent(target.consent.ip!);
    // For a customer the first date is the account.
    expect(fact("Account created").querySelector("time")).toHaveAttribute(
      "datetime",
      target.createdAt,
    );
    expect(within(dialog).queryByText("First signed up")).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "Unsubscribe" }),
    ).toBeEnabled();
    expect(
      within(dialog).queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
  });

  it("is unsubscribed after a question: the news of the account are switched off", async () => {
    const target = await customerEntry(
      (entry) => entry.status === "subscribed",
    );
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?q=${target.email}`,
    });
    await user.click(await rowButton(`Unsubscribe ${target.email}`));
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("Unsubscribe this customer?");
    expect(question).toHaveTextContent(
      "The news of this customer account are switched off",
    );
    expect(question).toHaveTextContent(target.email);
    expect(question).toHaveTextContent(target.customer!.name!);
    expect(writes()).toHaveLength(0);
    await user.click(
      within(question).getByRole("button", { name: "Unsubscribe" }),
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
      await screen.findByText("The customer is unsubscribed"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(rowOf(target.email)).toHaveTextContent("Unsubscribed"),
    );
    // The entry stays, and its row has nothing left to do.
    expect(
      within(rowOf(target.email)).queryByRole("button", {
        name: /^(Unsubscribe|Delete) /,
      }),
    ).not.toBeInTheDocument();
    const customer = db().customers.find((entry) => entry.id === target.id);
    expect(customer?.status).toBe("active");
    expect(customer?.communication.marketingOptIn).toBe(false);
    expect(customer?.communication.marketingOptOutAt).not.toBeNull();

    await user.click(await rowButton(`Open the details of ${target.email}`));
    const ended = await screen.findByRole("region", { name: "Unsubscribed" });
    expect(owner()?.name).toBeTruthy();
    expect(ended).toHaveTextContent(`By ${owner()!.name}`);
  });

  it("says “In the profile” for a customer who switched the news off there, and the date alone where the way was not kept", async () => {
    const inProfile = await customerEntry(
      (entry) => entry.unsubscribedBy === "profile",
    );
    const notKept = await customerEntry(
      (entry) =>
        entry.status === "unsubscribed" && entry.unsubscribedBy === null,
    );
    const view = renderPanel(<NewsletterView />, {
      path: `${PAGE}?subscriber=${inProfile.id}`,
    });
    let ended = await screen.findByRole("region", { name: "Unsubscribed" });
    expect(ended).toHaveTextContent("In the profile");
    expect(ended.querySelector("time")).toHaveAttribute(
      "datetime",
      inProfile.unsubscribedAt!,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "The news of this customer account are switched off",
    );
    // An unsubscribed customer has no action at all.
    expect(
      within(dialog).queryByRole("button", { name: /^(Unsubscribe|Delete)$/ }),
    ).not.toBeInTheDocument();
    view.unmount();

    renderPanel(<NewsletterView />, {
      path: `${PAGE}?subscriber=${notKept.id}`,
    });
    ended = await screen.findByRole("region", { name: "Unsubscribed" });
    expect(ended.querySelector("time")).toHaveAttribute(
      "datetime",
      notKept.unsubscribedAt!,
    );
    expect(within(ended).queryByText("How")).not.toBeInTheDocument();
  });

  it("without a name shows the address alone, and still links to the customer", async () => {
    const target = await customerEntry(
      (entry) => entry.status === "subscribed",
    );
    const customer = db().customers.find((entry) => entry.id === target.id)!;
    customer.firstName = null;
    customer.lastName = null;
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?q=${target.email}`,
    });
    const open = await rowButton(`Open the details of ${target.email}`);
    expect(rowOf(target.email)).not.toHaveTextContent(target.customer!.name!);
    await user.click(open);
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByRole("link", { name: "Open the customer" }),
    ).toHaveAttribute("href", `/customers/${target.id}`);
  });

  it("is named without a link for an admin who may not read customers", async () => {
    const target = await customerEntry(
      (entry) => entry.status === "subscribed",
    );
    renderPanel(<NewsletterView />, {
      path: `${PAGE}?subscriber=${target.id}`,
      permissions: ["notifications.read"],
    });
    const dialog = await screen.findByRole("dialog");
    const fact = (await within(dialog).findByText("Customer"))
      .nextElementSibling as HTMLElement;
    expect(fact).toHaveTextContent(target.customer!.name!);
    expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Unsubscribe" }),
    ).toBeDisabled();
    expect(
      within(dialog).queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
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

  it("lists the customers with the addresses, each once, the latest yes first", async () => {
    const items = await answered();
    expect(items).toHaveLength(listed().length);
    expect(new Set(items.map((entry) => entry.email)).size).toBe(items.length);
    const dates = items.map((entry) => entry.subscribedAt);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const source of ["signed_in", "guest", "unknown"]) {
      expect(items.some((entry) => entry.subscriptionSource === source)).toBe(
        true,
      );
    }
    expect(items.some((entry) => entry.source === "profile")).toBe(true);
    for (const entry of items) {
      // A customer carries its own id; an address cannot have been signed in.
      if (entry.customer) expect(entry.customer.id).toBe(entry.id);
      else expect(entry.subscriptionSource).toBe("guest");
    }
    // A customer who never said yes, a blocked one and a guest are no entries.
    const ids = new Set(items.map((entry) => entry.id));
    for (const customer of db().customers) {
      if (ids.has(customer.id)) {
        expect(customer.status).toBe("active");
        expect(customer.kind).not.toBe("guest");
      }
    }
  });

  it("filters by subscription source on the list and on the count, and refuses an unknown one", async () => {
    for (const source of ["signed_in", "guest", "unknown"] as const) {
      const items = await answered(`subscriptionSource=${source}`);
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((entry) => entry.subscriptionSource === source)).toBe(
        true,
      );
      const { total } = await api.request<{ total: number }>(
        "GET",
        `${BASE}/subscribers/count?subscriptionSource=${source}`,
      );
      expect(total).toBe(items.length);
    }
    await expect(
      api.request("GET", `${BASE}/subscribers?subscriptionSource=visitor`),
    ).rejects.toThrow(/answered 400.*VALIDATION_FAILED/);
  });

  it("counts the recipients by subscription source in the summary", async () => {
    const summary = await api.request<NewsletterSummary>(
      "GET",
      `${BASE}/summary`,
    );
    const subscribed = await answered("status=subscribed");
    for (const source of ["signed_in", "guest", "unknown"] as const) {
      expect(summary.sources[source]).toBe(
        subscribed.filter((entry) => entry.subscriptionSource === source)
          .length,
      );
    }
  });

  it("refuses to delete a customer, and unsubscribes one by switching the news of the account off", async () => {
    const target = await customerEntry(
      (entry) => entry.status === "subscribed",
    );
    await expect(
      api.request("DELETE", `${BASE}/subscribers/${target.id}`),
    ).rejects.toThrow(/answered 409.*NEWSLETTER_SUBSCRIBER_IS_CUSTOMER/);
    expect(
      errorMessage(
        new ApiError({
          status: 409,
          code: "NEWSLETTER_SUBSCRIBER_IS_CUSTOMER",
          message: "",
        }),
      ),
    ).toBe("This subscriber is a customer account. Unsubscribe it instead.");

    const answer = await api.request<{ subscriber: NewsletterSubscriber }>(
      "POST",
      `${BASE}/subscribers/${target.id}/unsubscribe`,
    );
    expect(answer.subscriber).toMatchObject({
      id: target.id,
      status: "unsubscribed",
      unsubscribedBy: "admin",
      customer: target.customer,
      subscriptionSource: target.subscriptionSource,
    });
    expect(answer.subscriber.unsubscribedByAdmin).not.toBeNull();
    expect(
      db().customers.find((customer) => customer.id === target.id)
        ?.communication.marketingOptIn,
    ).toBe(false);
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

describe("an address that waits for its confirmation", () => {
  it("is counted apart in the summary and listed as “Waiting for confirmation”, with where the box was ticked", async () => {
    const waiting = withStatus("pending");
    expect(waiting).toHaveLength(2);
    renderPanel(<NewsletterView />, { path: `${PAGE}?status=pending` });
    const summary = await screen.findByRole("region", {
      name: "Who gets your announcements",
    });
    expect(summary).toHaveTextContent(
      "2 addresses wait for their confirmation and get nothing yet.",
    );
    // They are not among the people an announcement reaches.
    expect(summary).toHaveTextContent(
      `${withStatus("subscribed").length} newsletter subscribers`,
    );
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/subscribers?status=pending&limit=25`),
    );
    // A customer is never pending: the two addresses alone.
    const list = await table();
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(3),
    );
    const checkout = waiting.find(
      (record) => record.consent.source === "checkout",
    )!;
    const row = rowOf(checkout.email);
    expect(row).toHaveTextContent("Waiting for confirmation");
    expect(row).toHaveTextContent("Checkout");
    expect(
      within(row).getByRole("button", {
        name: `Unsubscribe ${checkout.email}`,
      }),
    ).toBeEnabled();
    expect(
      within(row).getByRole("button", { name: `Delete ${checkout.email}` }),
    ).toBeEnabled();
  });

  it("says nothing about waiting while nobody waits", async () => {
    db().newsletterSubscribers = withStatus("subscribed");
    renderPanel(<NewsletterView />, { path: PAGE });
    const summary = await screen.findByRole("region", {
      name: "Who gets your announcements",
    });
    expect(summary).toHaveTextContent("unsubscribed.");
    expect(summary).not.toHaveTextContent("confirmation");
  });

  it("is a choice of the status filter", async () => {
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await table();
    await user.click(screen.getByRole("button", { name: "Status" }));
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Waiting for confirmation",
      }),
    );
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/subscribers/count?status=pending`),
    );
  });

  it("says in the details that the link was not used yet", async () => {
    const target = one("pending");
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Open the details of ${target.email}`));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Waiting for confirmation");
    expect(dialog).toHaveTextContent(
      "has not used the link of the confirmation email yet",
    );
    expect(
      within(dialog).getByText("Confirmed on").nextElementSibling,
    ).toHaveTextContent("Not yet: the link was not used");
    expect(
      within(dialog).getByRole("button", { name: "Unsubscribe" }),
    ).toBeEnabled();
  });

  it("is removed by “Unsubscribe” after a question: the row leaves the list", async () => {
    const target = one("pending");
    const records = consents().length;
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Unsubscribe ${target.email}`));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Remove this request?");
    expect(dialog).toHaveTextContent("nothing is subscribed");
    expect(writes()).toHaveLength(0);
    await user.click(
      within(dialog).getByRole("button", { name: "Remove the request" }),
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
      await screen.findByText("The request is removed"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: `Open the details of ${target.email}`,
        }),
      ).not.toBeInTheDocument(),
    );
    expect(subscribers().some((record) => record.id === target.id)).toBe(false);
    // Nothing was subscribed: there is no proof to write or to end.
    expect(consents()).toHaveLength(records);
    expect(consents().some((record) => record.email === target.email)).toBe(
      false,
    );
  });
});

describe("the confirmation of a yes", () => {
  it("is dated in the details where the link was used", async () => {
    withoutCustomers();
    const target = subscribers().find(
      (record) => record.status === "subscribed" && record.consent.confirmedAt,
    )!;
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Open the details of ${target.email}`));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog)
        .getByText("Confirmed on")
        .nextElementSibling?.querySelector("time"),
    ).toHaveAttribute("datetime", target.consent.confirmedAt);
  });

  it("is said to be missing on a guest entry of before", async () => {
    withoutCustomers();
    const target = subscribers().find(
      (record) => record.status === "subscribed" && !record.consent.confirmedAt,
    )!;
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(await rowButton(`Open the details of ${target.email}`));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Confirmed on").nextElementSibling,
    ).toHaveTextContent("Not confirmed by email");
  });

  it("is not asked of a customer who said yes signed in", async () => {
    const target = await customerEntry(
      (entry) =>
        entry.status === "subscribed" &&
        entry.subscriptionSource === "signed_in",
    );
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?q=${target.email.slice(0, 6)}`,
    });
    await user.click(await rowButton(`Open the details of ${target.email}`));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Confirmed on").nextElementSibling,
    ).toHaveTextContent("Not needed: given while signed in to the account");
  });
});

describe("the consent records", () => {
  const RECORDS = "Consent records of the newsletter, newest first";
  const records = () => screen.findByRole("table", { name: RECORDS });
  const recordRow = (list: HTMLElement, email: string) =>
    within(list)
      .getByRole("button", { name: `Open the consent record of ${email}` })
      .closest("tr")!;

  it("are a second tab: one row per yes, newest first, in pages", async () => {
    const { user } = renderPanel(<NewsletterView />, { path: PAGE });
    await user.click(
      await screen.findByRole("tab", { name: "Consent records" }),
    );
    const list = await records();
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/consents?page=1&limit=25`),
    );
    expect(
      within(list)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Email address",
      "Status",
      "Where",
      "Proof",
      "Given on",
      "Withdrawn on and how",
      "Deleted after",
    ]);
    const newest = [...consents()].sort((a, b) =>
      a.createdAt < b.createdAt ? 1 : -1,
    );
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(
        rowsOf(newest.length),
      ),
    );
    expect(within(list).getAllByRole("row")[1]).toHaveTextContent(
      newest[0]!.email,
    );
    // Nothing on the tab writes.
    expect(
      screen.queryByRole("button", { name: /^(Unsubscribe|Delete|Edit)/ }),
    ).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("show the status, where, the proof, and when and how a yes ended", async () => {
    renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents&consentStatus=withdrawn`,
    });
    const list = await records();
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/consents?status=withdrawn&page=1&limit=25`,
      ),
    );
    const withdrawn = consents().filter(
      (record) => record.status === "withdrawn",
    );
    expect(withdrawn.length).toBeGreaterThan(3);
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(
        withdrawn.length + 1,
      ),
    );
    const owner = db().admins.find(
      (entry) => entry.email === "owner@radhefoods.de",
    )!;
    const byAdmin = withdrawn.find(
      (record) => record.withdrawnBy === "admin" && !record.customerId,
    )!;
    const row = recordRow(list, byAdmin.email);
    expect(row).toHaveTextContent("Withdrawn");
    expect(row).toHaveTextContent("Footer");
    expect(row).toHaveTextContent("Recorded before 26 Dec 2026");
    expect(row).toHaveTextContent(`By ${owner.name}`);
    expect(row.querySelectorAll("time")[1]).toHaveAttribute(
      "datetime",
      byAdmin.withdrawnAt,
    );
    // Three years after the end of the year of the withdrawal.
    expect(row).toHaveTextContent(
      `1 Jan ${new Date(byAdmin.withdrawnAt!).getUTCFullYear() + 4}`,
    );
    const byLink = withdrawn.find((record) => record.withdrawnBy === "link")!;
    expect(recordRow(list, byLink.email)).toHaveTextContent(
      "By the link in an email",
    );
  });

  it("show a yes in force as such, with its proof", async () => {
    renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents&consentStatus=active&consentQ=gita`,
    });
    const list = await records();
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/consents?status=active&q=gita&page=1&limit=25`,
      ),
    );
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(2),
    );
    const row = recordRow(list, "gita.sharma@example.com");
    expect(row).toHaveTextContent("In force");
    expect(row).toHaveTextContent("Confirmed by email link");
    expect(row).toHaveTextContent("Not withdrawn");
    expect(row).toHaveTextContent("Kept while in force");
  });

  it("filter by status and search by the beginning of the address", async () => {
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents`,
    });
    await records();
    await user.click(screen.getByRole("button", { name: "Status" }));
    await user.click(await screen.findByRole("menuitem", { name: "In force" }));
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/consents?status=active&page=1&limit=25`,
      ),
    );
    await user.type(
      screen.getByRole("searchbox", { name: "Search the consent records" }),
      "oliver",
    );
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/consents?status=active&q=oliver&page=1&limit=25`,
      ),
    );
    const list = await records();
    await waitFor(() =>
      expect(within(list).getAllByRole("row")).toHaveLength(2),
    );
    expect(recordRow(list, "oliver.klein@example.org")).toHaveTextContent(
      "Checkout",
    );
  });

  it("open the whole record with the words of the box, and offer nothing but “Close”", async () => {
    const target = consents().find(
      (record) => record.email === "gita.sharma@example.com",
    )!;
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents&consentQ=gita`,
    });
    const list = await records();
    await user.click(
      await within(list).findByRole("button", {
        name: `Open the consent record of ${target.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/consents/${target.id}`),
    );
    const fact = (label: string, within_: HTMLElement = dialog) =>
      within(within_).getByText(label).nextElementSibling as HTMLElement;
    expect(dialog).toHaveTextContent("In force");
    expect(fact("Email address")).toHaveTextContent(target.email);
    expect(fact("Customer account")).toHaveTextContent("No account");
    expect(fact("Where")).toHaveTextContent("Footer");
    expect(fact("Proof")).toHaveTextContent("Confirmed by email link");
    expect(fact("Given on").querySelector("time")).toHaveAttribute(
      "datetime",
      target.givenAt,
    );
    const words = within(dialog).getByRole("region", {
      name: "The words beside the box",
    });
    expect(words).toHaveTextContent(target.wording!.text);
    expect(words).toHaveTextContent("Version 1");
    const confirmed = within(dialog).getByRole("region", {
      name: "Confirmed by email link",
    });
    expect(
      fact("Confirmed on", confirmed).querySelector("time"),
    ).toHaveAttribute("datetime", target.confirmedAt);
    expect(fact("IP address", confirmed)).toHaveTextContent(
      target.confirmedIp!,
    );
    // A yes in force has no end.
    expect(
      within(dialog).queryByRole("region", { name: "Withdrawn" }),
    ).not.toBeInTheDocument();
    // Read only: every button of the dialog closes it.
    for (const button of within(dialog).getAllByRole("button")) {
      expect(button).toHaveAccessibleName(/close/i);
    }
    expect(writes()).toHaveLength(0);
  });

  it("show what a renewed yes said before, and nothing about cart reminders", async () => {
    // A customer who agreed again to newer words, in the account.
    const renewed = consents().find((record) => record.earlier.length > 0)!;
    const before = renewed.earlier[0]!;
    const { consent } = await api.request<{ consent: NewsletterConsent }>(
      "GET",
      `${BASE}/consents/${renewed.id}`,
    );
    expect(consent.wording!.version).toBe(2);
    expect(consent.earlier).toEqual([before]);
    // Since 2026-12-28 every record in force allows a reminder of a cart,
    // whichever words it was given to: the API still says so, the panel
    // shows nothing of it.
    for (const status of ["active", "withdrawn"] as const) {
      const { items } = await api.request<{ items: NewsletterConsent[] }>(
        "GET",
        `${BASE}/consents?status=${status}`,
      );
      expect(items.length).toBeGreaterThan(0);
      for (const entry of items) {
        expect(entry.coversCartReminders).toBe(status === "active");
      }
    }

    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents&consentQ=${renewed.email.split("@")[0]}`,
    });
    const list = await records();
    await within(list).findByRole("button", {
      name: `Open the consent record of ${renewed.email}`,
    });
    expect(list).not.toHaveTextContent("Cart reminders");
    await user.click(
      within(list).getByRole("button", {
        name: `Open the consent record of ${renewed.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).not.toHaveTextContent(/cart reminder/i);
    expect(
      within(dialog).getByRole("region", { name: "The words beside the box" }),
    ).toHaveTextContent("Version 2");
    const earlier = within(dialog).getByRole("region", {
      name: "Earlier words",
    });
    expect(within(earlier).getAllByRole("listitem")).toHaveLength(1);
    expect(earlier).toHaveTextContent(
      before.wording
        ? before.wording.text
        : "Not recorded: a yes of before 26 Dec 2026 kept no words.",
    );
    expect(earlier.querySelector("time")).toHaveAttribute(
      "datetime",
      before.givenAt,
    );
    expect(writes()).toHaveLength(0);
  });

  it("name a yes without a confirmation link, with the heading above its words", async () => {
    const target = consents().find(
      (record) => record.proof === "single_opt_in",
    )!;
    expect(target.wording).toEqual({
      version: 3,
      label: "Marketing emails",
      text: "I agree to receive exclusive deals and special promotions. I can unsubscribe at any time.",
    });
    expect(target.confirmedAt).toBeNull();
    // Older words have no heading.
    const older = consents().find(
      (record) => record.email === "gita.sharma@example.com",
    )!;
    expect(older.wording!.label).toBeNull();

    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents&consentQ=${target.email.split("@")[0]}`,
    });
    const list = await records();
    await within(list).findByRole("button", {
      name: `Open the consent record of ${target.email}`,
    });
    expect(recordRow(list, target.email)).toHaveTextContent(
      "Subscribed without a confirmation link",
    );
    await user.click(
      within(list).getByRole("button", {
        name: `Open the consent record of ${target.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    const proof = within(dialog).getByText("Proof")
      .nextElementSibling as HTMLElement;
    expect(proof).toHaveTextContent("Subscribed without a confirmation link");
    expect(proof).toHaveTextContent("no confirmation link was sent");
    const words = within(dialog).getByRole("region", {
      name: "The words beside the box",
    });
    // The heading stands above the words.
    expect(words).toHaveTextContent(
      `Marketing emails${target.wording!.text}Version 3`,
    );
    expect(
      within(dialog).queryByRole("region", { name: "Confirmed by email link" }),
    ).not.toBeInTheDocument();

    expect(writes()).toHaveLength(0);
  });

  it("say that a yes of before kept no words, and when a withdrawn record deletes itself", async () => {
    const target = consents().find(
      (record) => record.email === "sophie.lang@example.org",
    )!;
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents&consentQ=sophie`,
    });
    const list = await records();
    await user.click(
      await within(list).findByRole("button", {
        name: `Open the consent record of ${target.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(
      "Not recorded: a yes of before 26 Dec 2026 kept no words.",
    );
    const end = within(dialog).getByRole("region", { name: "Withdrawn" });
    expect(end).toHaveTextContent("By the link in an email");
    expect(end).toHaveTextContent(
      `1 Jan ${new Date(target.withdrawnAt!).getUTCFullYear() + 4}`,
    );
    expect(
      within(dialog).queryByRole("region", { name: "Confirmed by email link" }),
    ).not.toBeInTheDocument();
  });

  it("say that no record matches, with a way back", async () => {
    const { user } = renderPanel(<NewsletterView />, {
      path: `${PAGE}?tab=consents&consentQ=nobody-here`,
    });
    expect(await screen.findByText("No record matches")).toBeInTheDocument();
    // In the bar of the filters and in the empty list: the same way back.
    await user.click(
      screen.getAllByRole("button", { name: "Clear the filters" })[0]!,
    );
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/consents?page=1&limit=25`),
    );
  });

  it("get the end of a yes when its address is unsubscribed or deleted", async () => {
    const [kept, gone] = withStatus("subscribed");
    const owner = db().admins.find(
      (entry) => entry.email === "owner@radhefoods.de",
    )!;
    const proofOf = (email: string) =>
      consents().filter((record) => record.email === email);
    expect(proofOf(kept!.email).map((record) => record.status)).toEqual([
      "active",
    ]);
    await api.request("POST", `${BASE}/subscribers/${kept!.id}/unsubscribe`);
    await api.request("DELETE", `${BASE}/subscribers/${gone!.id}`);
    for (const email of [kept!.email, gone!.email]) {
      expect(proofOf(email)).toHaveLength(1);
      expect(proofOf(email)[0]).toMatchObject({
        status: "withdrawn",
        withdrawnBy: "admin",
        withdrawnByAdmin: owner.id,
      });
      expect(proofOf(email)[0]!.deleteAfter).toMatch(/^\d{4}-01-01T/);
    }
    // The summary counts the records by status.
    const summary = await api.request<NewsletterSummary>(
      "GET",
      `${BASE}/summary`,
    );
    expect(summary.consents).toEqual({
      active: consents().filter((record) => record.status === "active").length,
      withdrawn: consents().filter((record) => record.status === "withdrawn")
        .length,
    });
    expect(summary.subscribers.pending).toBe(2);
  });

  it("answer 404 for a record that does not exist, and refuse an unknown status", async () => {
    await expect(
      api.request("GET", `${BASE}/consents/000000000000000000000000`),
    ).rejects.toThrow(/answered 404.*NEWSLETTER_SUBSCRIBER_NOT_FOUND/);
    await expect(
      api.request("GET", `${BASE}/consents?status=pending`),
    ).rejects.toThrow(/answered 400.*VALIDATION_FAILED/);
  });
});

describe("the consent records of a customer", () => {
  it("are listed on the page of the customer by `customerId`, and open the same record", async () => {
    const target = consents().find(
      (record) => record.customerId !== null && record.proof === "account",
    )!;
    const { user } = renderPanel(
      <CustomerConsentRecords customerId={target.customerId!} />,
      { path: `/customers/${target.customerId}` },
    );
    expect(
      await screen.findByText("Newsletter consent records"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(paths()).toContain(
        `${BASE}/consents?customerId=${target.customerId}&page=1&limit=25`,
      ),
    );
    const own = consents().filter(
      (record) => record.customerId === target.customerId,
    );
    // Within the card: a notice of an earlier test may still be on the screen.
    const card = screen
      .getByText("Newsletter consent records")
      .closest("section")!;
    const items = await within(card).findAllByRole("listitem");
    expect(items).toHaveLength(own.length);
    expect(items[0]).toHaveTextContent("In force");
    expect(items[0]).toHaveTextContent("Signed in");
    await user.click(
      within(items[0]!).getByRole("button", {
        name: `Open the consent record of ${target.email}`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(paths()).toContain(`${BASE}/consents/${target.id}`),
    );
    expect(dialog).toHaveTextContent(target.wording!.text);
    expect(
      within(dialog).getByRole("link", { name: "Open the customer" }),
    ).toHaveAttribute("href", `/customers/${target.customerId}`);
    expect(writes()).toHaveLength(0);
  });

  it("say that nothing is recorded for a customer who never said yes", async () => {
    const quiet = db().customers.find(
      (customer) =>
        !consents().some((record) => record.customerId === customer.id),
    )!;
    renderPanel(<CustomerConsentRecords customerId={quiet.id} />, {
      path: `/customers/${quiet.id}`,
    });
    expect(
      await screen.findByText("No consent is recorded for this customer."),
    ).toBeInTheDocument();
  });

  it("are not shown, and not asked for, without `notifications.read`", async () => {
    const [customer] = db().customers;
    renderPanel(
      <>
        <CustomerConsentRecords customerId={customer!.id} />
        <p>The rest of the page</p>
      </>,
      { path: `/customers/${customer!.id}`, permissions: ["customers.read"] },
    );
    expect(await screen.findByText("The rest of the page")).toBeInTheDocument();
    expect(
      screen.queryByText("Newsletter consent records"),
    ).not.toBeInTheDocument();
    expect(paths().some((path) => path.includes("/consents"))).toBe(false);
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
