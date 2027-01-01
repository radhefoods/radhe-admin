// @vitest-environment jsdom
import {
  render,
  screen,
  waitFor,
  within,
  configure,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LegalRecord } from "../../../mocks/db.ts";
import { OrderView } from "@/features/orders/order-view";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type {
  LegalComparison,
  LegalDiffLine,
  LegalDocument,
  LegalDocumentList,
  LegalPageList,
} from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";
import { API_URL, installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import {
  EMPTY_PAGE,
  LEGAL_TYPE,
  LEGAL_TYPES,
  downloadName,
  foldUnchanged,
  inOrder,
  languagesText,
  pageSchema,
  validityText,
} from "./legal";
import { LegalDocumentView } from "./legal-document-view";
import { LegalView } from "./legal-view";
import { MarkdownText } from "./markdown";

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

let api: TestApi;

const record = (type: LegalDocument["type"], version: number): LegalRecord => {
  const found = api.mock
    .db()
    .legal.find((entry) => entry.type === type && entry.version === version);
  if (!found) throw new Error(`No ${type} version ${version} in the demo data`);
  return found;
};
/**
 * A page with a first draft and nothing published: the statutory liability
 * for defects, written in English only so far. The demo data has no such
 * page, so a test that needs one adds it.
 */
const firstDraft = (): LegalRecord => {
  const at = new Date().toISOString();
  const draft: LegalRecord = {
    id: "bbbbbbbbbbbbbbbbbbbbbbbb",
    type: "guarantee",
    version: 1,
    status: "draft",
    title: {
      en: "Statutory Liability for Defects",
      de: "Gesetzliche Gewährleistung",
    },
    content: {
      en: "# Statutory Liability for Defects\n\nThe statutory rights apply.\n",
    },
    note: "First draft",
    publishedAt: null,
    publishedByAdmin: null,
    createdByAdmin: null,
    createdAt: at,
    updatedAt: at,
  };
  api.mock.db().legal.push(draft);
  return draft;
};
// The language tag of a bilingual field, with its spoken name.
const EN = "EN English";
const DE = "DE German";
const writes = () => api.calls.filter((call) => call.method !== "GET");
const openDocument = (
  document: Pick<LegalDocument, "id">,
  permissions?: string[],
) =>
  renderPanel(<LegalDocumentView />, {
    path: `/settings/legal/${document.id}`,
    params: { id: document.id },
    permissions,
  });

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  // jsdom has no object URLs: a download is saved from one.
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
});

describe("the list of legal texts", () => {
  it("groups the versions by type and marks what customers accept now", async () => {
    renderPanel(<LegalView />);
    const terms = await screen.findByRole("region", {
      name: "Terms and conditions",
    });
    const rows = within(terms).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Version 3");
    expect(rows[0]).toHaveTextContent("Draft");
    expect(rows[1]).toHaveTextContent("Version 2");
    // The version that applies now is the active one.
    expect(rows[1]).toHaveTextContent("Active");
    expect(rows[1]).toHaveTextContent("Still in force");
    expect(rows[1]).toHaveTextContent("Checkout and payment wording");
    expect(rows[2]).toHaveTextContent("Archived");
    expect(rows[2]).not.toHaveTextContent("Still in force");
    expect(
      within(terms).getByText(/Customers accept version 2\./),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Privacy policy" }),
    ).toBeInTheDocument();
    // Terms and privacy are published: nothing blocks the checkout.
    expect(screen.queryByText(/Checkout is refused/)).not.toBeInTheDocument();
  });

  it("warns while a required text has no published version", async () => {
    const privacy = record("privacy", 1);
    privacy.status = "draft";
    privacy.publishedAt = null;
    renderPanel(<LegalView />);
    expect(
      await screen.findByText(
        "Checkout is refused: the privacy policy is not published",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /The shop accepts no order until the terms and the privacy policy have a published version\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "Open the draft of the privacy policy",
      }),
    ).toHaveAttribute("href", `/settings/legal/${privacy.id}`);
  });

  it("starts the next version as a draft from the text of the latest one", async () => {
    const source = record("privacy", 1);
    const { user } = renderPanel(<LegalView />);
    const privacy = await screen.findByRole("region", {
      name: "Privacy policy",
    });
    await user.click(
      within(privacy).getByRole("button", { name: "New version" }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Version 2, as a draft"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/^Version 1 \(published/),
    ).toBeInTheDocument();
    await user.type(
      within(dialog).getByRole("textbox", {
        name: /^Summary of changes/,
      }),
      "Cookie section",
    );
    await user.click(
      within(dialog).getByRole("button", {
        name: "Create the draft of version 2",
      }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/v1/admin/legal-documents",
      body: {
        type: "privacy",
        title: source.title,
        content: source.content,
        note: "Cookie section",
      },
    });
    const created = record("privacy", 2);
    expect(created.status).toBe("draft");
    await waitFor(() =>
      expect(testNavigation.history).toContain(`/settings/legal/${created.id}`),
    );
  });

  it("points to a draft that is still open before starting another", async () => {
    const draft = record("terms", 3);
    const { user } = renderPanel(<LegalView />);
    const terms = await screen.findByRole("region", {
      name: "Terms and conditions",
    });
    await user.click(
      within(terms).getByRole("button", { name: "New version" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Version 3 is still a draft"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "continue with version 3" }),
    ).toHaveAttribute("href", `/settings/legal/${draft.id}`);
  });

  it("keeps New version visible but disabled without legal.manage", async () => {
    renderPanel(<LegalView />, { permissions: ["legal.read"] });
    const terms = await screen.findByRole("region", {
      name: "Terms and conditions",
    });
    expect(
      within(terms).getByRole("button", { name: "New version" }),
    ).toBeDisabled();
    expect(
      within(terms).getByRole("button", { name: "Page settings" }),
    ).toBeDisabled();
    // Two writes per page, seven pages.
    expect(
      screen.getAllByLabelText(
        'Your role does not include "Legal texts: manage".',
      ),
    ).toHaveLength(14);
  });
});

describe("the seven legal pages", () => {
  const LABELS = [
    "Imprint",
    "Terms and conditions",
    "Privacy policy",
    "Right of withdrawal",
    "Statutory liability for defects",
    "Accessibility statement",
    "Cookie policy",
  ];
  const region = (name: string) => screen.findByRole("region", { name });

  it("lists them in the order of the API, each with what is published, drafted and its links", async () => {
    const draft = firstDraft();
    renderPanel(<LegalView />);
    const imprint = await region("Imprint");
    expect(
      screen
        .getAllByRole("region")
        .map((entry) => entry.getAttribute("aria-label"))
        .filter((label) => label !== null && LABELS.includes(label)),
    ).toEqual(LABELS);

    // Published, by whom, and where the shop shows it.
    expect(
      within(imprint).getByText(/^Version 1, .+, by Vrushabh Vasoya$/),
    ).toBeInTheDocument();
    expect(within(imprint).getByText("No draft")).toBeInTheDocument();
    expect(
      within(imprint).getByRole("link", { name: /\/en\/legal\/imprint/ }),
    ).toHaveAttribute("href", "http://localhost:3001/en/legal/imprint");
    expect(
      within(imprint).getByRole("link", {
        name: /\/de\/rechtliches\/impressum/,
      }),
    ).toHaveAttribute("href", "http://localhost:3001/de/rechtliches/impressum");
    // The history names who published and who created a version.
    const row = within(imprint).getAllByRole("row")[1]!;
    expect(row).toHaveTextContent("by Vrushabh Vasoya");

    // A draft only: the address is shown, but there is nothing to open yet.
    const drafted = await region("Statutory liability for defects");
    // Said on the page and in the row of its only version.
    expect(within(drafted).getAllByText("Not published")).toHaveLength(2);
    expect(
      within(drafted).getByText("Not shown in the shop yet"),
    ).toBeInTheDocument();
    expect(
      within(drafted).getByRole("link", { name: "Version 1 is a draft" }),
    ).toHaveAttribute("href", `/settings/legal/${draft.id}`);
    expect(
      within(drafted).getByText("http://localhost:3001/en/legal/guarantee"),
    ).toBeInTheDocument();
    expect(
      within(drafted).queryByRole("link", { name: /localhost:3001/ }),
    ).not.toBeInTheDocument();

    // Nobody has written it yet: the page is there all the same.
    const withdrawal = await region("Right of withdrawal");
    expect(
      within(withdrawal).getByText("No right of withdrawal yet"),
    ).toBeInTheDocument();
    expect(
      within(withdrawal).getByText(
        "http://localhost:3001/de/rechtliches/widerruf",
      ),
    ).toBeInTheDocument();
  });

  it("marks the terms and the privacy policy as accepted at checkout, and nothing else", async () => {
    renderPanel(<LegalView />);
    const terms = await region("Terms and conditions");
    const privacy = await region("Privacy policy");
    expect(within(terms).getByText("Accepted at checkout")).toBeInTheDocument();
    expect(
      within(privacy).getByText("Accepted at checkout"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Accepted at checkout")).toHaveLength(2);
    expect(
      within(await region("Imprint")).getByText(/The shop shows version 1\./),
    ).toBeInTheDocument();
  });

  it("warns about the checkout for the terms and the privacy policy only", async () => {
    // None of the five pages that inform is published.
    const db = api.mock.db();
    db.legal = db.legal.filter(
      (entry) => entry.type === "terms" || entry.type === "privacy",
    );
    const { unmount } = renderPanel(<LegalView />);
    await region("Right of withdrawal");
    expect(screen.getAllByText("Not shown in the shop yet")).toHaveLength(5);
    expect(screen.queryByText(/Checkout is refused/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    unmount();

    // Without the terms, the warning names the terms and only them.
    db.legal = db.legal.filter((entry) => entry.type !== "terms");
    renderPanel(<LegalView />);
    expect(
      await screen.findByText(
        "Checkout is refused: the terms is not published",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start the terms" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /Start the (imprint|right|statutory|accessibility|cookie)/,
      }),
    ).not.toBeInTheDocument();
  });

  it("starts the first version of a page nobody has written yet", async () => {
    const { user } = renderPanel(<LegalView />);
    const withdrawal = await region("Right of withdrawal");
    await user.click(
      within(withdrawal).getByRole("button", { name: "New version" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "New version of the right of withdrawal",
      }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "The published version stays what the shop shows",
    );
    expect(
      within(dialog).getByText("Nothing: the first version"),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", {
        name: "Create the draft of version 1",
      }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/v1/admin/legal-documents",
      body: {
        type: "withdrawal",
        title: { en: "Right of Withdrawal" },
        content: {},
      },
    });
    const created = record("withdrawal", 1);
    expect(created.status).toBe("draft");
    expect(created.createdByAdmin?.name).toBe("Vrushabh Vasoya");
    await waitFor(() =>
      expect(testNavigation.history).toContain(`/settings/legal/${created.id}`),
    );
  });

  it("takes a new page from its first draft to published, with its text in one language", async () => {
    const draft: LegalRecord = {
      id: "aaaaaaaaaaaaaaaaaaaaaaaa",
      type: "withdrawal",
      version: 1,
      status: "draft",
      title: { en: "Right of Withdrawal", de: "Widerrufsbelehrung" },
      content: {},
      note: null,
      publishedAt: null,
      publishedByAdmin: null,
      createdByAdmin: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    api.mock.db().legal.push(draft);
    const { user } = openDocument(draft);

    // Without any text there is nothing to publish.
    expect(
      await screen.findByRole("button", { name: "Publish" }),
    ).toBeDisabled();
    expect(
      screen.getByLabelText(
        "The text is needed, in English or German, to publish.",
      ),
    ).toBeInTheDocument();

    // German only: that is enough, and the panel says who will read it.
    const german = (await screen.findAllByRole("textbox", { name: DE }))[1]!;
    await user.type(german, "# Widerrufsbelehrung");
    expect(
      await screen.findByText(
        /Only the German text is written\. Readers of the other language will see this text\./,
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save the draft" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      content: { de: "# Widerrufsbelehrung" },
    });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled(),
    );
    await user.click(screen.getByRole("button", { name: "Publish" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Publish version 1 of the right of withdrawal?",
      }),
    ).toBeInTheDocument();
    // Nobody accepts this page at checkout.
    expect(dialog).toHaveTextContent("The shop shows this version from now on");
    expect(dialog).not.toHaveTextContent("Customers accept");
    expect(within(dialog).getByText("Replaces").nextSibling).toHaveTextContent(
      "Nothing: the first published version",
    );
    expect(dialog).not.toHaveTextContent("will be archived");
    expect(within(dialog).getByText("Languages").nextSibling).toHaveTextContent(
      "German only: readers of the other language will see this text",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Publish version 1" }),
    );

    await waitFor(() =>
      expect(record("withdrawal", 1).status).toBe("published"),
    );
    expect(writes()[1]).toEqual({
      method: "POST",
      path: `/v1/admin/legal-documents/${draft.id}/publish`,
      body: undefined,
    });
    // The published page: who published it, and what readers of English see.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Save the draft" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      await screen.findByText(/^The active version: the shop shows it\./),
    ).toBeInTheDocument();
    expect(screen.getByText("Published by").nextSibling).toHaveTextContent(
      "Vrushabh Vasoya",
    );
    const english = screen.getByRole("region", { name: "English text" });
    expect(
      within(english).getByText(
        "There is no English text. Readers of English will see the German text.",
      ),
    ).toBeInTheDocument();
  });
});

describe("the guarantee and the accessibility statement", () => {
  const region = (name: string) => screen.findByRole("region", { name });
  const PAGES = "/v1/admin/legal-documents/pages";
  // The key `guarantee` is the API's; the panel names the page by what it is.
  const GUARANTEE = "Statutory liability for defects";

  it("are two more pages that inform and never hold an order up", async () => {
    // What the API answers: seven pages in its order, the newer ones last.
    const pages = await api.request<LegalPageList>("GET", PAGES);
    expect(pages.items.map((page) => page.type)).toEqual([
      "imprint",
      "terms",
      "privacy",
      "withdrawal",
      "guarantee",
      "accessibility",
      "cookies",
    ]);
    expect(pages.requiredTypes).toEqual(["terms", "privacy"]);
    // Nobody has written the guarantee or the cookie policy yet.
    for (const page of [pages.items.at(-3)!, pages.items.at(-1)!]) {
      expect(page).toMatchObject({
        requiresConsent: false,
        current: null,
        draft: null,
        versions: 0,
      });
    }
    // The accessibility statement is published.
    expect(pages.items.at(-2)).toMatchObject({
      requiresConsent: false,
      current: { version: 1, state: "active" },
      draft: null,
      versions: 1,
    });
    expect(pages.items.at(-3)!.defaultSlug).toEqual({
      en: "guarantee",
      de: "garantie",
    });
    expect(pages.items.at(-2)!.defaultSlug).toEqual({
      en: "accessibility",
      de: "barrierefreiheit",
    });
    const list = await api.request<LegalDocumentList>(
      "GET",
      "/v1/admin/legal-documents",
    );
    expect(list.types).toEqual(pages.items.map((page) => page.type));
    expect(list.types.slice(-3)).toEqual([
      "guarantee",
      "accessibility",
      "cookies",
    ]);
    expect(list.requiredTypes).toEqual(["terms", "privacy"]);

    // What the panel shows of them: a card each, with the default address.
    renderPanel(<LegalView />);
    const guarantee = await region(GUARANTEE);
    expect(
      within(guarantee).getByText("No statutory liability for defects yet"),
    ).toBeInTheDocument();
    expect(
      within(guarantee).getByText("http://localhost:3001/en/legal/guarantee"),
    ).toBeInTheDocument();
    expect(
      within(guarantee).getByText(
        "http://localhost:3001/de/rechtliches/garantie",
      ),
    ).toBeInTheDocument();
    expect(
      within(guarantee).queryByText("Accepted at checkout"),
    ).not.toBeInTheDocument();
    const accessibility = await region("Accessibility statement");
    expect(
      within(accessibility).getByText(/The shop shows version 1\./),
    ).toBeInTheDocument();
    expect(
      within(accessibility).getByText(
        "http://localhost:3001/de/rechtliches/barrierefreiheit",
      ),
    ).toBeInTheDocument();
    expect(
      within(accessibility).queryByText("Accepted at checkout"),
    ).not.toBeInTheDocument();
    // Neither stands between a customer and an order.
    expect(screen.queryByText(/Checkout is refused/)).not.toBeInTheDocument();
  });

  it("takes the guarantee from its first draft to published, and changes its address", async () => {
    // The first draft, from the card of the page.
    const list = renderPanel(<LegalView />);
    await list.user.click(
      within(await region(GUARANTEE)).getByRole("button", {
        name: "New version",
      }),
    );
    const start = await screen.findByRole("dialog");
    expect(
      within(start).getByRole("heading", {
        name: "New version of the statutory liability for defects",
      }),
    ).toBeInTheDocument();
    await list.user.click(
      within(start).getByRole("button", {
        name: "Create the draft of version 1",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/v1/admin/legal-documents",
      // The first version starts with the title of what the page is, in
      // both languages.
      body: {
        type: "guarantee",
        title: {
          en: "Statutory liability for defects (legal guarantee)",
          de: "Gesetzliche Gewährleistung (Mängelhaftung)",
        },
        content: {},
      },
    });
    const draft = record("guarantee", 1);
    expect(draft.status).toBe("draft");
    list.unmount();

    // Its text, and the publication.
    api.calls.length = 0;
    const page = openDocument(draft);
    const english = (await screen.findAllByRole("textbox", { name: EN }))[1]!;
    await page.user.type(english, "# Guarantee");
    await page.user.click(
      screen.getByRole("button", { name: "Save the draft" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/legal-documents/${draft.id}`,
      body: { content: { en: "# Guarantee" } },
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled(),
    );
    await page.user.click(screen.getByRole("button", { name: "Publish" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(
      within(confirm).getByRole("heading", {
        name: "Publish version 1 of the statutory liability for defects?",
      }),
    ).toBeInTheDocument();
    // Nobody accepts this page at checkout.
    expect(confirm).not.toHaveTextContent("Customers accept");
    await page.user.click(
      within(confirm).getByRole("button", { name: "Publish version 1" }),
    );
    await waitFor(() =>
      expect(record("guarantee", 1).status).toBe("published"),
    );
    expect(writes()[1]).toEqual({
      method: "POST",
      path: `/v1/admin/legal-documents/${draft.id}/publish`,
      body: undefined,
    });
    page.unmount();

    // Its address, which is no version of the text.
    api.calls.length = 0;
    const versions = api.mock.db().legal.length;
    const settings = renderPanel(<LegalView />);
    const card = await region(GUARANTEE);
    expect(
      within(card).getByRole("link", { name: /\/en\/legal\/guarantee/ }),
    ).toHaveAttribute("href", "http://localhost:3001/en/legal/guarantee");
    await settings.user.click(
      within(card).getByRole("button", { name: "Page settings" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Page settings: Statutory liability for defects",
      }),
    ).toBeInTheDocument();
    const [addressEn] = within(dialog).getAllByRole("textbox", { name: EN });
    const [addressDe] = within(dialog).getAllByRole("textbox", { name: DE });
    expect(addressEn).toHaveAttribute("placeholder", "guarantee");
    expect(addressDe).toHaveAttribute("placeholder", "garantie");
    await settings.user.type(addressEn!, "our-guarantee");
    await settings.user.click(
      within(dialog).getByRole("button", { name: "Save the page" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: `${PAGES}/guarantee`,
      body: { slug: { en: "our-guarantee" } },
    });
    expect(
      await within(await region(GUARANTEE)).findByRole("link", {
        name: /\/en\/legal\/our-guarantee/,
      }),
    ).toHaveAttribute("href", "http://localhost:3001/en/legal/our-guarantee");
    expect(api.mock.db().legal).toHaveLength(versions);
  });
});

describe("the two pages that were removed on 2027-01-01", () => {
  // The shipping information and the refund policy: the API has seven
  // pages, and so has the panel.
  const ROUTE = "/v1/admin/legal-documents";
  const REMOVED = ["shipping", "refund"];
  const refused = async (method: string, path: string, body?: unknown) => {
    try {
      await api.request(method, path, body);
    } catch (error) {
      return String(error);
    }
    throw new Error("The call was not refused");
  };

  it("names the seven types of the API, in its order, and no other", async () => {
    const list = await api.request<LegalDocumentList>("GET", ROUTE);
    expect(list.types).toEqual([
      "imprint",
      "terms",
      "privacy",
      "withdrawal",
      "guarantee",
      "accessibility",
      "cookies",
    ]);
    expect(LEGAL_TYPES).toEqual(list.types);
    expect(Object.keys(LEGAL_TYPE)).toEqual(list.types);
    // Nothing the panel says of a page names one of the two.
    expect(JSON.stringify(LEGAL_TYPE)).not.toMatch(/shipping|refund/i);
  });

  it("shows seven cards, and offers a new version and the page settings for these only", async () => {
    renderPanel(<LegalView />);
    await screen.findByRole("region", { name: "Cookie policy" });
    for (const name of ["Shipping information", "Refund policy"]) {
      expect(screen.queryByRole("region", { name })).not.toBeInTheDocument();
      expect(screen.queryByText(name)).not.toBeInTheDocument();
    }
    const offered = (button: string) =>
      screen
        .getAllByRole("button", { name: button })
        .map((entry) => entry.closest("section")?.getAttribute("aria-label"));
    const cards = [
      "Imprint",
      "Terms and conditions",
      "Privacy policy",
      "Right of withdrawal",
      "Statutory liability for defects",
      "Accessibility statement",
      "Cookie policy",
    ];
    expect(offered("New version")).toEqual(cards);
    expect(offered("Page settings")).toEqual(cards);
  });

  it("is refused by the API for the two names, as for any name that is no page", async () => {
    for (const type of REMOVED) {
      expect(
        await refused("POST", ROUTE, {
          type,
          title: { en: "Title" },
          content: {},
        }),
      ).toMatch(/answered 400/);
      expect(await refused("GET", `${ROUTE}?type=${type}`)).toMatch(
        /answered 400/,
      );
      expect(
        await refused("PUT", `${ROUTE}/pages/${type}`, {
          slug: { en: "delivery" },
        }),
      ).toMatch(/answered 400/);
    }
    // Their addresses are free: another page may take one.
    await api.request("PUT", `${ROUTE}/pages/cookies`, {
      slug: { en: "refund-policy", de: "versand" },
    });
    expect(
      api.mock.db().legal.some((entry) => REMOVED.includes(entry.type)),
    ).toBe(false);
  });

  it("uses an address of a page that exists as the example under the address field", () => {
    const result = pageSchema.safeParse({
      ...EMPTY_PAGE,
      slug: { en: "Not An Address", de: "" },
    });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain(
      "Lower-case letters, digits and single hyphens only: cookie-policy",
    );
  });
});

describe("the cookie policy and the name of the guarantee page", () => {
  const region = (name: string) => screen.findByRole("region", { name });

  it("has the cookie policy as the last page, informing and with one address for both languages", async () => {
    const pages = await api.request<LegalPageList>(
      "GET",
      "/v1/admin/legal-documents/pages",
    );
    expect(pages.items).toHaveLength(7);
    expect(pages.items.at(-1)).toMatchObject({
      type: "cookies",
      requiresConsent: false,
      defaultSlug: { en: "cookies", de: "cookies" },
      current: null,
      draft: null,
      versions: 0,
    });

    renderPanel(<LegalView />);
    const cookies = await region("Cookie policy");
    expect(
      within(cookies).getByText(
        /What the shop stores in the browser, and why \(Cookie-Richtlinie\)\./,
      ),
    ).toBeInTheDocument();
    expect(
      within(cookies).getByText("No cookie policy yet"),
    ).toBeInTheDocument();
    expect(
      within(cookies).getByText("http://localhost:3001/en/legal/cookies"),
    ).toBeInTheDocument();
    expect(
      within(cookies).getByText("http://localhost:3001/de/rechtliches/cookies"),
    ).toBeInTheDocument();
    expect(
      within(cookies).queryByText("Accepted at checkout"),
    ).not.toBeInTheDocument();
    // It never stands between a customer and an order.
    expect(screen.queryByText(/Checkout is refused/)).not.toBeInTheDocument();
  });

  it("starts the first version of the cookie policy with its title in both languages", async () => {
    const { user } = renderPanel(<LegalView />);
    await user.click(
      within(await region("Cookie policy")).getByRole("button", {
        name: "New version",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "New version of the cookie policy",
      }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "The published version stays what the shop shows",
    );
    await user.click(
      within(dialog).getByRole("button", {
        name: "Create the draft of version 1",
      }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/v1/admin/legal-documents",
      body: {
        type: "cookies",
        title: { en: "Cookie policy", de: "Cookie-Richtlinie" },
        content: {},
      },
    });
    const created = record("cookies", 1);
    expect(created.status).toBe("draft");
    await waitFor(() =>
      expect(testNavigation.history).toContain(`/settings/legal/${created.id}`),
    );
  });

  it("names the page of the key guarantee by what it is: the statutory liability for defects", async () => {
    renderPanel(<LegalView />);
    const page = await region("Statutory liability for defects");
    expect(
      within(page).getByText(
        /The customer's legal rights when goods are defective \(Gesetzliche Gewährleistung\)\. Not a guarantee of the shop\./,
      ),
    ).toBeInTheDocument();
    // The key and the address stay the API's.
    expect(
      within(page).getByText("http://localhost:3001/en/legal/guarantee"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Guarantee" }),
    ).not.toBeInTheDocument();
  });
});

describe("the page settings", () => {
  const openSettings = async (name: string, permissions?: string[]) => {
    const view = renderPanel(<LegalView />, { permissions });
    const section = await screen.findByRole("region", { name });
    await view.user.click(
      within(section).getByRole("button", { name: "Page settings" }),
    );
    const dialog = await screen.findByRole("dialog");
    return { ...view, section, dialog };
  };
  const fields = (dialog: HTMLElement) => {
    const [addressEn, titleEn, descriptionEn] = within(dialog).getAllByRole(
      "textbox",
      { name: EN },
    );
    const [addressDe, titleDe, descriptionDe] = within(dialog).getAllByRole(
      "textbox",
      { name: DE },
    );
    return {
      addressEn: addressEn!,
      addressDe: addressDe!,
      titleEn: titleEn!,
      titleDe: titleDe!,
      descriptionEn: descriptionEn!,
      descriptionDe: descriptionDe!,
    };
  };

  it("saves the address and the search-engine texts as the whole page, without a new version", async () => {
    // A page with a first draft: its titles are what search engines read.
    firstDraft();
    const versions = api.mock.db().legal.length;
    const { user, dialog } = await openSettings(
      "Statutory liability for defects",
    );
    expect(
      within(dialog).getByRole("heading", {
        name: "Page settings: Statutory liability for defects",
      }),
    ).toBeInTheDocument();
    const field = fields(dialog);
    // An empty field means the default, which is what it shows.
    expect(field.addressEn).toHaveValue("");
    expect(field.addressEn).toHaveAttribute("placeholder", "guarantee");
    expect(field.addressDe).toHaveAttribute("placeholder", "garantie");
    expect(field.titleEn).toHaveAttribute(
      "placeholder",
      "Statutory Liability for Defects",
    );
    expect(field.titleDe).toHaveAttribute(
      "placeholder",
      "Gesetzliche Gewährleistung",
    );
    expect(dialog).toHaveTextContent(
      "Changing the address changes the link of the page at once. Links to the old address stop working.",
    );

    await user.type(field.addressDe, "gewaehrleistung");
    expect(
      within(dialog).getByText(
        "http://localhost:3001/de/rechtliches/gewaehrleistung",
      ),
    ).toBeInTheDocument();
    await user.type(field.titleEn, "Defects | Radhe Foods");
    await user.type(field.descriptionDe, "Ihre Rechte bei Mängeln.");
    await user.click(
      within(dialog).getByRole("button", { name: "Save the page" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/legal-documents/pages/guarantee",
      body: {
        slug: { de: "gewaehrleistung" },
        seo: {
          title: { en: "Defects | Radhe Foods" },
          description: { de: "Ihre Rechte bei Mängeln." },
        },
      },
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    const section = screen.getByRole("region", {
      name: "Statutory liability for defects",
    });
    expect(
      await within(section).findByText(
        "http://localhost:3001/de/rechtliches/gewaehrleistung",
      ),
    ).toBeInTheDocument();
    expect(
      within(section).getByText("Own title or description"),
    ).toBeInTheDocument();
    // The page is no version of the text.
    expect(api.mock.db().legal).toHaveLength(versions);
  });

  it("goes back to the defaults", async () => {
    api.mock.db().legalPages.imprint = {
      slug: { en: "about-us" },
      seo: { title: { en: "About us | Radhe Foods" } },
      updatedAt: new Date().toISOString(),
    };
    const { user, dialog, section } = await openSettings("Imprint");
    // The page behind the dialog shows the address that applies now.
    expect(
      within(section).getByText("http://localhost:3001/en/legal/about-us"),
    ).toBeInTheDocument();
    const field = fields(dialog);
    expect(field.addressEn).toHaveValue("about-us");
    expect(field.titleEn).toHaveValue("About us | Radhe Foods");

    await user.click(
      within(dialog).getByRole("button", { name: "Back to the defaults" }),
    );
    expect(field.addressEn).toHaveValue("");
    expect(field.titleEn).toHaveValue("");
    expect(
      within(dialog).getByText("http://localhost:3001/en/legal/imprint"),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Save the page" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/legal-documents/pages/imprint",
      body: {},
    });
    expect(api.mock.db().legalPages.imprint?.slug).toBeUndefined();
    expect(api.mock.db().legalPages.imprint?.seo).toBeUndefined();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      await within(section).findByRole("link", {
        name: /\/en\/legal\/imprint/,
      }),
    ).toBeInTheDocument();
  });

  it("shows an address that belongs to another page at its field", async () => {
    const { user, dialog, unhandled } = await openSettings("Imprint");
    const field = fields(dialog);
    await user.type(field.addressDe, "agb");
    await user.click(
      within(dialog).getByRole("button", { name: "Save the page" }),
    );

    expect(
      await within(dialog).findByText(
        "This address belongs to the page Terms and conditions.",
      ),
    ).toBeInTheDocument();
    expect(field.addressDe).toHaveAttribute("aria-invalid", "true");
    expect(field.addressEn).not.toHaveAttribute("aria-invalid");
    // The dialog stays open, and the page keeps its address.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(api.mock.db().legalPages.imprint).toBeUndefined();
    expect(unhandled).toHaveLength(0);
  });

  it("checks the address before anything is sent", async () => {
    const { user, dialog } = await openSettings("Accessibility statement");
    const field = fields(dialog);
    await user.type(field.addressEn, "Accessibility Statement");
    await user.click(
      within(dialog).getByRole("button", { name: "Save the page" }),
    );
    expect(
      await within(dialog).findByText(
        /Lower-case letters, digits and single hyphens only/,
      ),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("sends nothing when nothing changed", async () => {
    const { user, dialog } = await openSettings("Privacy policy");
    await user.click(
      within(dialog).getByRole("button", { name: "Save the page" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toHaveLength(0);
  });
});

describe("a draft", () => {
  it("saves only what changed", async () => {
    const draft = record("terms", 3);
    const { user } = openDocument(draft);
    const [title] = await screen.findAllByRole("textbox", { name: EN });
    expect(
      screen.getByRole("button", { name: "Save the draft" }),
    ).toBeDisabled();
    await user.type(title!, " of Sale");
    await user.click(screen.getByRole("button", { name: "Save the draft" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/legal-documents/${draft.id}`,
      body: {
        title: {
          en: "Terms and Conditions of Sale",
          de: "Allgemeine Geschäftsbedingungen",
        },
      },
    });
    expect(record("terms", 3).status).toBe("draft");
  });

  it("clears a language by leaving it out", async () => {
    const draft = record("terms", 3);
    const english = draft.content.en;
    const { user } = openDocument(draft);
    const german = (await screen.findAllByRole("textbox", { name: DE }))[1]!;
    await user.clear(german);
    // The missing language is marked at once.
    expect(screen.getByText("German is missing")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save the draft" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ content: { en: english } });
    expect(record("terms", 3).content.de).toBeUndefined();
  });

  it("publishes after a confirmation that says what it means", async () => {
    const draft = record("terms", 3);
    const { user } = openDocument(draft);
    await user.click(await screen.findByRole("button", { name: "Publish" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Publish version 3 of the terms?",
      }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "Customers accept this version from now on",
    );
    expect(dialog).toHaveTextContent("A published version can never change");
    // What happens to the version that applies now.
    expect(dialog).toHaveTextContent(
      "The current version 2 will be archived and stays unchanged.",
    );
    expect(within(dialog).getByText("Replaces").nextSibling).toHaveTextContent(
      /^Version 2, valid since/,
    );
    expect(within(dialog).getByText("Languages").nextSibling).toHaveTextContent(
      "English and German",
    );
    // The summary of changes is asked for, with what the draft has.
    expect(
      within(dialog).getByRole("textbox", { name: /^Summary of changes/ }),
    ).toHaveValue("Return window wording");
    expect(writes()).toHaveLength(0);

    await user.click(
      within(dialog).getByRole("button", { name: "Publish version 3" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toEqual([
      {
        method: "POST",
        path: `/v1/admin/legal-documents/${draft.id}/publish`,
        body: undefined,
      },
    ]);
    expect(record("terms", 3).status).toBe("published");
    // The page now shows the published version: nothing left to edit.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Save the draft" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("textbox", { name: EN })).not.toBeInTheDocument();
    expect(await screen.findByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Still in force")).toBeInTheDocument();
    // The version before ended at that moment, and nothing else of it changed.
    expect(record("terms", 2).endedAt).toBe(record("terms", 3).publishedAt);
  });

  it("does not publish over changes that are not saved", async () => {
    const draft = record("terms", 3);
    const { user } = openDocument(draft);
    const [title] = await screen.findAllByRole("textbox", { name: EN });
    await user.type(title!, "!");
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(
      screen.getByLabelText("Save your changes first."),
    ).toBeInTheDocument();
  });

  it("offers to publish a draft that has its text in one language", async () => {
    const draft = record("terms", 3);
    draft.content = { de: draft.content.de };
    const { user } = openDocument(draft);
    const publish = await screen.findByRole("button", { name: "Publish" });
    expect(publish).toBeEnabled();
    expect(
      screen.getByText(
        /Only the German text is written\. Readers of the other language will see this text\./,
      ),
    ).toBeInTheDocument();
    await user.click(publish);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Languages").nextSibling).toHaveTextContent(
      "German only: readers of the other language will see this text",
    );
  });

  it("does not offer to publish a draft without any text", async () => {
    const draft = record("terms", 3);
    draft.content = {};
    openDocument(draft);
    expect(
      await screen.findByRole("button", { name: "Publish" }),
    ).toBeDisabled();
    expect(
      screen.getByLabelText(
        "The text is needed, in English or German, to publish.",
      ),
    ).toBeInTheDocument();
  });

  it("explains the API's refusal when the text is missing after all", async () => {
    const draft = record("terms", 3);
    const { user, unhandled } = openDocument(draft);
    await user.click(await screen.findByRole("button", { name: "Publish" }));
    const dialog = await screen.findByRole("alertdialog");
    // Another admin emptied the text in the meantime.
    draft.content = {};
    await user.click(
      within(dialog).getByRole("button", { name: "Publish version 3" }),
    );

    expect(
      await screen.findByText("This version cannot be published yet"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /A legal text needs its text, in English or German, before it is published/,
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(record("terms", 3).status).toBe("draft");
    expect(unhandled).toHaveLength(0);
  });

  it("deletes the draft after a confirmation and goes back to the list", async () => {
    const draft = record("terms", 3);
    const { user } = openDocument(draft);
    await user.click(
      await screen.findByRole("button", { name: "Delete the draft" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Delete the draft of version 3?",
      }),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Delete the draft" }),
    );

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "DELETE",
          path: `/v1/admin/legal-documents/${draft.id}`,
          body: undefined,
        },
      ]),
    );
    expect(api.mock.db().legal.some((entry) => entry.id === draft.id)).toBe(
      false,
    );
    await waitFor(() =>
      expect(testNavigation.history).toContain("/settings/legal"),
    );
  });

  it("says so when the version was published by someone else meanwhile", async () => {
    const draft = record("terms", 3);
    const { user, unhandled } = openDocument(draft);
    const [title] = await screen.findAllByRole("textbox", { name: EN });
    await user.type(title!, " (new)");
    // Another admin publishes the version while this one is typing.
    draft.status = "published";
    draft.publishedAt = new Date().toISOString();
    await user.click(screen.getByRole("button", { name: "Save the draft" }));

    expect(
      await screen.findByText(
        "A published version can never change. Create a new version instead.",
      ),
    ).toBeInTheDocument();
    // What was typed is still there to be copied.
    expect(title).toHaveValue("Terms and Conditions (new)");
    expect(unhandled).toHaveLength(0);
  });

  it("previews the text as customers read it", async () => {
    const draft = record("terms", 3);
    const { user } = openDocument(draft);
    await user.click(await screen.findByRole("tab", { name: "Preview" }));
    const english = await screen.findByRole("region", { name: "English text" });
    expect(
      within(english).getByRole("heading", {
        level: 1,
        name: "Terms and Conditions",
      }),
    ).toBeInTheDocument();
    expect(
      within(english).getByText(
        "The order is confirmed once your payment is captured.",
      ).tagName,
    ).toBe("STRONG");
  });

  it("is read-only for an admin who may not manage legal texts", async () => {
    const draft = record("terms", 3);
    openDocument(draft, ["legal.read"]);
    expect(
      await screen.findByRole("heading", {
        name: "Terms and conditions, version 3",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Save the draft" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Publish" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New version" })).toBeDisabled();
  });
});

describe("a published version", () => {
  it("is shown as text, with nothing to edit", async () => {
    const published = record("terms", 2);
    openDocument(published);
    expect(
      await screen.findByRole("heading", {
        name: "Terms and conditions, version 2",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(
      screen.getByText(/A published version can never change/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Publish|Delete|Save/ }),
    ).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("compares with the version before, line by line and per language, as the API answers it", async () => {
    const published = record("terms", 2);
    const before = record("terms", 1);
    const { user } = openDocument(published);
    await user.click(
      await screen.findByRole("tab", { name: "Changes since version 1" }),
    );

    // The API compares: the earlier version is `from`.
    const table = await screen.findByRole("table", {
      name: "English text of version 1 and version 2, line by line",
    });
    expect(api.calls.map((call) => decodeURIComponent(call.path))).toContain(
      `/v1/admin/legal-documents/compare?from=${before.id}&to=${published.id}`,
    );
    // Version 2 counts as "2" and added the clause about the PDF: two
    // lines went and two came.
    expect(screen.getByText("+ 2 lines added")).toBeInTheDocument();
    expect(screen.getByText("− 2 lines removed")).toBeInTheDocument();
    expect(screen.getByText("18 lines unchanged")).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Change", "Line in v1", "Line in v2", "Text"]);
    const lines = within(table).getAllByRole("row").slice(1);
    const removed = lines.filter((row) => row.querySelector("del"));
    const added = lines.filter((row) => row.querySelector("ins"));
    expect(removed).toHaveLength(2);
    expect(added).toHaveLength(2);
    // A sign and a word, not the colour alone; and the number of the line
    // in the version that has it.
    expect(within(removed[0]!).getAllByRole("cell")[0]).toHaveTextContent(
      "−Removed",
    );
    expect(within(removed[0]!).getAllByRole("cell")[1]).toHaveTextContent("3");
    expect(within(removed[0]!).getAllByRole("cell")[2]).toBeEmptyDOMElement();
    expect(within(added[0]!).getAllByRole("cell")[0]).toHaveTextContent(
      "+Added",
    );
    expect(added[1]).toHaveTextContent("sent with the confirmation, as a PDF.");
    expect(removed[1]).not.toHaveTextContent("as a PDF");
    // Long unchanged passages are folded away until asked for.
    const more = within(table).getAllByRole("button", {
      name: /^Show \d+ unchanged lines$/,
    });
    const shown = lines.length;
    await user.click(more[0]!);
    expect(within(table).getAllByRole("row").length).toBeGreaterThan(shown);

    // The two versions, each with its place in the history.
    expect(
      screen.getByText("Earlier version").nextElementSibling,
    ).toHaveTextContent(/^Version 1Archived/);
    expect(
      screen.getByText("Later version").nextElementSibling,
    ).toHaveTextContent(/^Version 2Active.*still in force$/);
    expect(
      screen.getByRole("combobox", { name: "Compare with" }),
    ).toHaveDisplayValue(/^Version 1 · Archived/);
    // The title did not change.
    expect(screen.getByText("English title:").parentElement).toHaveTextContent(
      "Terms and Conditions (unchanged)",
    );

    await user.click(screen.getByRole("button", { name: "German (changed)" }));
    const german = await screen.findByRole("table", {
      name: "German text of version 1 and version 2, line by line",
    });
    expect(
      [...german.querySelectorAll("ins")]
        .map((node) => node.textContent)
        .join(""),
    ).toContain(", als PDF");
    expect(writes()).toHaveLength(0);
  });

  it("marks a language that is missing in the comparison", async () => {
    const published = record("terms", 2);
    published.content = { en: published.content.en };
    const { user } = openDocument(published);
    // In the text itself …
    const german = await screen.findByRole("region", { name: "German text" });
    expect(within(german).getByText("Missing")).toBeInTheDocument();
    // … and in the comparison.
    await user.click(
      screen.getByRole("tab", { name: "Changes since version 1" }),
    );
    await user.click(await screen.findByRole("button", { name: /German/ }));
    expect(
      await screen.findByText("German is missing in version 2"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Version 1 had a German text: every line of it shows as removed.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("+ 0 lines added")).toBeInTheDocument();
  });

  it("says that the first version has nothing to compare with", async () => {
    const first = record("privacy", 1);
    const { user } = openDocument(first);
    await user.click(await screen.findByRole("tab", { name: "Changes" }));
    expect(
      await screen.findByText("Nothing to compare with yet"),
    ).toBeInTheDocument();
  });

  it("explains a version that does not exist", async () => {
    renderPanel(<LegalDocumentView />, {
      params: { id: "0123456789abcdef01234567" },
    });
    expect(
      await screen.findByText("This legal text does not exist"),
    ).toBeInTheDocument();
  });
});

describe("the Markdown preview", () => {
  it("renders Markdown and drops raw HTML, so that nothing pasted can run", () => {
    const { container } = render(
      <MarkdownText>
        {[
          "# Privacy",
          "",
          "<script>window.hacked = true</script>",
          "",
          '<img src="x" onerror="window.hacked = true">',
          "",
          '<a href="https://example.com" onclick="window.hacked = true">raw link</a>',
          "",
          "A **bold** word and a [link](https://www.radhefoods.de).",
          "",
          "[bad link](javascript:alert(1))",
          "",
          "| A | B |",
          "| - | - |",
          "| 1 | 2 |",
        ].join("\n")}
      </MarkdownText>,
    );
    expect(container.querySelector("h1")).toHaveTextContent("Privacy");
    expect(container.querySelector("strong")).toHaveTextContent("bold");
    expect(container.querySelector("table")).not.toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[onclick]")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    const links = [...container.querySelectorAll("a")];
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "https://www.radhefoods.de",
      "",
    ]);
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  });
});

// --- The version history (since 2026-12-26) ----------------------------------

const LEGAL = "/v1/admin/legal-documents";
const paths = () => api.calls.map((call) => decodeURIComponent(call.path));
const fact = (label: string) =>
  screen.getByText(label).nextElementSibling as HTMLElement;
const termsRows = async () => {
  const terms = await screen.findByRole("region", {
    name: "Terms and conditions",
  });
  return { terms, rows: within(terms).getAllByRole("row").slice(1) };
};
/** Version 4 of the terms, published by a colleague a moment ago. */
const publishVersionFour = () => {
  const at = new Date().toISOString();
  const active = record("terms", 2);
  const published: LegalRecord = {
    ...active,
    id: "bbbbbbbbbbbbbbbbbbbbbbbb",
    version: 4,
    note: "Published by a colleague",
    publishedAt: at,
    createdAt: at,
    updatedAt: at,
  };
  active.endedAt = at;
  api.mock.db().legal.push(published);
  return published;
};

describe("the version history", () => {
  it("shows every version with its state, its dates and who changed it", async () => {
    renderPanel(<LegalView />);
    const { terms, rows } = await termsRows();
    const [draft, active, archived] = rows;
    expect(
      within(terms)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Version",
      "State",
      "Created",
      "Valid from",
      "Valid until",
      "Modified by",
      "Summary of changes",
      "Compare and download",
    ]);

    const first = record("terms", 1);
    const second = record("terms", 2);
    // An archived version: from when it applied until the next was published.
    expect(archived).toHaveTextContent("Archived");
    expect(archived).toHaveTextContent(formatDateTime(first.publishedAt));
    expect(archived).toHaveTextContent(formatDateTime(second.publishedAt));
    expect(archived).toHaveTextContent("replaced by version 2");
    expect(archived).toHaveTextContent("published by Vrushabh Vasoya");
    expect(archived).toHaveTextContent("First version");
    // The active one has no end.
    expect(active).toHaveTextContent("Active");
    expect(active).toHaveTextContent(formatDateTime(second.publishedAt));
    expect(active).toHaveTextContent("Still in force");
    expect(active).not.toHaveTextContent("replaced by");
    // A draft has neither date.
    expect(draft).toHaveTextContent("Draft");
    expect(draft).toHaveTextContent("Not published");
    expect(draft).toHaveTextContent("Return window wording");
    expect(within(draft!).getAllByRole("cell")[5]).toHaveTextContent(
      "Vrushabh Vasoya",
    );

    // The page says how many versions it has, and how many are archived.
    expect(within(terms).getByText("Versions").nextSibling).toHaveTextContent(
      "3 versions, 1 archived",
    );
    const imprint = screen.getByRole("region", { name: "Imprint" });
    expect(within(imprint).getByText("Versions").nextSibling).toHaveTextContent(
      "1 version, 0 archived",
    );
    const guarantee = screen.getByRole("region", {
      name: "Statutory liability for defects",
    });
    expect(
      within(guarantee).getByText("Versions").nextSibling,
    ).toHaveTextContent("None yet");
    expect(writes()).toHaveLength(0);
  });

  it("filters the history by state, as the API does", async () => {
    const { user } = renderPanel(<LegalView />);
    const { terms } = await termsRows();
    await user.click(screen.getByRole("button", { name: /^State/ }));
    expect(
      (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
    ).toEqual(expect.arrayContaining(["Draft", "Active", "Archived"]));
    await user.click(screen.getByRole("menuitem", { name: "Archived" }));

    await waitFor(() => expect(paths()).toContain(`${LEGAL}?state=archived`));
    await waitFor(() =>
      expect(within(terms).getAllByRole("row")).toHaveLength(2),
    );
    expect(within(terms).getAllByRole("row")[1]).toHaveTextContent("Version 1");
    // A page without such a version says so, and that it has others.
    const imprint = screen.getByRole("region", { name: "Imprint" });
    expect(
      within(imprint).getByText("No archived version of the imprint"),
    ).toBeInTheDocument();
    expect(imprint).toHaveTextContent("Its 1 version is in another state");
    // What the page says about itself does not follow the filter.
    expect(within(terms).getByText("Versions").nextSibling).toHaveTextContent(
      "3 versions, 1 archived",
    );
    // A new version still starts from the latest one, not from what is shown.
    await user.click(
      within(terms).getByRole("button", { name: "New version" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Version 4, as a draft"),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(
      screen.getByRole("button", { name: "Show every version" }),
    );
    await waitFor(() =>
      expect(within(terms).getAllByRole("row")).toHaveLength(4),
    );
  });

  it("compares a version with the one before from its row, in a dialog that gives the focus back", async () => {
    const { user } = renderPanel(<LegalView />);
    const { rows } = await termsRows();
    // The first version has nothing before it.
    expect(rows[2]).toHaveTextContent("First version: nothing to compare with");
    expect(
      within(rows[0]!).getByRole("button", {
        name: "Compare version 3 with the previous version, version 2",
      }),
    ).toBeInTheDocument();
    const button = within(rows[1]!).getByRole("button", {
      name: "Compare version 2 with the previous version, version 1",
    });
    expect(button).toHaveTextContent("Compare with version 1");
    await user.click(button);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Terms and conditions: changes from version 1 to version 2",
      }),
    ).toBeInTheDocument();
    expect(
      await within(dialog).findByRole("table", {
        name: "English text of version 1 and version 2, line by line",
      }),
    ).toBeInTheDocument();
    expect(paths()).toContain(
      `${LEGAL}/compare?from=${record("terms", 1).id}&to=${record("terms", 2).id}`,
    );
    expect(within(dialog).getByText("+ 2 lines added")).toBeInTheDocument();
    expect(within(dialog).getByText("− 2 lines removed")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(button).toHaveFocus());
    // The button did its own work: the row did not open the version.
    expect(testNavigation.history).not.toContain(
      `/settings/legal/${record("terms", 2).id}`,
    );
    expect(writes()).toHaveLength(0);
  });

  it("says so when the two versions are the same", async () => {
    const first = record("terms", 1);
    const second = record("terms", 2);
    second.title = { ...first.title };
    second.content = { ...first.content };
    const { user } = renderPanel(<LegalView />);
    const { rows } = await termsRows();
    await user.click(
      within(rows[1]!).getByRole("button", {
        name: "Compare version 2 with the previous version, version 1",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText("Nothing changed"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "English (no change)" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(dialog).toHaveTextContent(
      "The English text is the same: 20 lines unchanged",
    );
    expect(dialog.querySelector("ins, del")).toBeNull();
  });

  it("downloads a version as a file, per language", async () => {
    const { user } = renderPanel(<LegalView />);
    const { rows } = await termsRows();
    await user.click(
      within(rows[1]!).getByRole("button", {
        name: "Download version 2 in German",
      }),
    );
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    expect(paths()).toContain(
      `${LEGAL}/${record("terms", 2).id}/download?locale=de`,
    );

    // The accessibility statement is written in German only: the list does
    // not say so, the API does when the English file is asked for.
    const german = screen.getByRole("region", {
      name: "Accessibility statement",
    });
    await user.click(
      within(german).getByRole("button", {
        name: "Download version 1 in English",
      }),
    );
    expect(
      await screen.findByText(
        "Accessibility statement, version 1 has no English text",
      ),
    ).toBeInTheDocument();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(writes()).toHaveLength(0);
  });

  it("shows an archived version read-only, with its dates, what replaced it and its files", async () => {
    const archived = record("terms", 1);
    const next = record("terms", 2);
    const { user } = openDocument(archived);
    expect(
      await screen.findByRole("heading", {
        name: "Terms and conditions, version 1",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.getByText(/^An archived version:/)).toHaveTextContent(
      "It can be read, compared and downloaded, and never changes.",
    );
    expect(fact("Valid from")).toHaveTextContent(
      formatDateTime(archived.publishedAt),
    );
    expect(fact("Valid until")).toHaveTextContent(
      `${formatDateTime(next.publishedAt)}, replaced by version 2`,
    );
    expect(screen.getByRole("link", { name: "version 2" })).toHaveAttribute(
      "href",
      `/settings/legal/${next.id}`,
    );
    expect(fact("Created by")).toHaveTextContent("Vrushabh Vasoya");
    expect(fact("Modified by")).toHaveTextContent("Vrushabh Vasoya");
    expect(fact("Published by")).toHaveTextContent("Vrushabh Vasoya");
    expect(fact("Languages")).toHaveTextContent("English and German");
    expect(fact("Summary of changes")).toHaveTextContent("First version");
    // Nothing of it can be changed or deleted.
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Publish|Delete|Save/ }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Download version 1 in English" }),
    );
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    expect(paths()).toContain(`${LEGAL}/${archived.id}/download?locale=en`);
    expect(writes()).toHaveLength(0);
  });

  it("offers the file only in the languages a version is written in", async () => {
    openDocument(record("accessibility", 1));
    await screen.findByRole("heading", {
      name: "Accessibility statement, version 1",
    });
    expect(fact("Languages")).toHaveTextContent("German only");
    expect(fact("Valid until")).toHaveTextContent("Still in force");
    expect(
      screen.getByRole("button", { name: "Download version 1 in German" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Download version 1 in English" }),
    ).not.toBeInTheDocument();
  });

  it("saves the summary of changes written at the confirmation, then publishes", async () => {
    const draft = record("terms", 3);
    const { user } = openDocument(draft);
    await user.click(await screen.findByRole("button", { name: "Publish" }));
    const dialog = await screen.findByRole("alertdialog");
    const summary = within(dialog).getByRole("textbox", {
      name: /^Summary of changes/,
    });
    expect(summary).toHaveAccessibleDescription(
      /^What changed against version 2\./,
    );
    await user.clear(summary);
    await user.type(summary, "Returns within 30 days");
    await user.click(
      within(dialog).getByRole("button", { name: "Publish version 3" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${LEGAL}/${draft.id}`,
          body: { note: "Returns within 30 days" },
        },
        {
          method: "POST",
          path: `${LEGAL}/${draft.id}/publish`,
          body: undefined,
        },
      ]),
    );
    expect(record("terms", 3)).toMatchObject({
      status: "published",
      note: "Returns within 30 days",
    });
    expect(
      await screen.findByText("Version 3 of the terms is published"),
    ).toBeInTheDocument();
  });

  it("offers a new draft from this text when a newer version is already published", async () => {
    const draft = record("terms", 3);
    publishVersionFour();
    const { user } = openDocument(draft);
    const notice = (
      await screen.findByText("A newer version is already published")
    ).closest("[role=status]") as HTMLElement;
    expect(notice).toHaveTextContent(
      "Version 4 of the terms is published, so version 3 cannot be published any more",
    );
    // Publishing is not offered: the API would refuse it.
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    await user.click(
      within(notice).getByRole("button", {
        name: "Create a new draft from this text",
      }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: LEGAL,
          body: {
            type: "terms",
            title: draft.title,
            content: draft.content,
            note: "Return window wording",
          },
        },
      ]),
    );
    const created = api.mock
      .db()
      .legal.find((entry) => entry.type === "terms" && entry.version === 5)!;
    expect(created.status).toBe("draft");
    await waitFor(() =>
      expect(testNavigation.history).toContain(`/settings/legal/${created.id}`),
    );
    // The overtaken draft stays as it is.
    expect(record("terms", 3).status).toBe("draft");
  });

  it("says so when a newer version is published while the confirmation is open", async () => {
    const draft = record("terms", 3);
    const { user } = openDocument(draft);
    await user.click(await screen.findByRole("button", { name: "Publish" }));
    const dialog = await screen.findByRole("alertdialog");
    publishVersionFour();
    await user.click(
      within(dialog).getByRole("button", { name: "Publish version 3" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(
      await screen.findByText("A newer version is already published"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create a new draft from this text" }),
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(record("terms", 3).status).toBe("draft");
  });

  it("has a sentence for the errors of the history", () => {
    const text = (status: number, code: string) =>
      errorMessage(new ApiError({ status, code, message: "" }));
    expect(text(409, "LEGAL_VERSION_SUPERSEDED")).toBe(
      "A newer version is already published. Create a new draft from this text.",
    );
    expect(text(400, "LEGAL_COMPARE_MISMATCH")).toBe(
      "Only two versions of the same legal text can be compared.",
    );
  });
});

describe("the legal texts of an order", () => {
  const openOrder = async (id: string, permissions?: string[]) => {
    renderPanel(<OrderView />, { params: { id }, permissions });
    await screen.findByText("Legal texts of this order");
  };

  it("lists what the customer accepted and what else was in force, each leading to its version", async () => {
    const order = api.mock
      .db()
      .orders.find((entry) => (entry.consent.applicable?.length ?? 0) > 0);
    if (!order) throw new Error("The demo data has no recent order");
    await openOrder(order.id);

    const accepted = fact("Accepted at checkout");
    expect(
      within(accepted)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual(
      order.consent.documents.map((entry) => [
        `${entry.type === "terms" ? "Terms and conditions" : "Privacy policy"}, version ${entry.version}`,
        `/settings/legal/${entry.documentId}`,
      ]),
    );
    expect(accepted).toHaveTextContent(
      formatDateTime(order.consent.acceptedAt),
    );

    // The other pages: published before the order, not accepted by anyone.
    const inForce = fact("In force at that moment");
    expect(
      within(inForce)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["Imprint, version 1", `/settings/legal/${record("imprint", 1).id}`],
      [
        "Accessibility statement, version 1",
        `/settings/legal/${record("accessibility", 1).id}`,
      ],
    ]);
  });

  it("says that an older order has no record of the other pages", async () => {
    const order = api.mock
      .db()
      .orders.find((entry) => entry.consent.applicable?.length === 0);
    if (!order) throw new Error("The demo data has no older order");
    await openOrder(order.id);
    expect(fact("In force at that moment")).toHaveTextContent(
      "None recorded. An order placed before 26 Dec 2026 has no record",
    );
    expect(
      within(fact("In force at that moment")).queryByRole("link"),
    ).not.toBeInTheDocument();
    expect(
      within(fact("Accepted at checkout")).getAllByRole("link"),
    ).toHaveLength(2);
  });

  it("names the versions without a link for a role that cannot read legal texts", async () => {
    const order = api.mock
      .db()
      .orders.find((entry) => (entry.consent.applicable?.length ?? 0) > 0);
    if (!order) throw new Error("The demo data has no recent order");
    await openOrder(order.id, ["orders.read"]);
    const inForce = fact("In force at that moment");
    expect(inForce).toHaveTextContent("Imprint, version 1");
    expect(within(inForce).queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("the rules of the history", () => {
  const line = (
    op: LegalDiffLine["op"],
    number: number,
    text = `line ${number}`,
  ): LegalDiffLine => ({
    op,
    text,
    fromLine: op === "added" ? null : number,
    toLine: op === "removed" ? null : number,
  });

  it("folds long unchanged passages and keeps the lines next to a change", () => {
    const lines = [
      ...Array.from({ length: 10 }, (_, index) => line("equal", index + 1)),
      line("removed", 11),
      line("added", 11),
      ...Array.from({ length: 12 }, (_, index) => line("equal", index + 12)),
      line("added", 24),
      line("equal", 25),
    ];
    const folded = foldUnchanged(lines);
    expect(
      folded.map((stretch) => [stretch.kind, stretch.lines.length]),
    ).toEqual([
      // The start: no change before it, three lines kept towards the change.
      ["folded", 7],
      // Three lines, the change, three lines.
      ["lines", 8],
      ["folded", 6],
      // Three lines, the added line and the single line after it.
      ["lines", 5],
    ]);
    // Every line is still there, in its order.
    expect(folded.flatMap((stretch) => stretch.lines)).toEqual(lines);
    // An opened passage is shown whole.
    const [first] = folded;
    const opened = foldUnchanged(
      lines,
      new Set([first!.kind === "folded" ? first!.key : -1]),
    );
    expect(opened[0]).toMatchObject({ kind: "lines" });
    // The ten lines of the start, the change and the three lines after it.
    expect(opened[0]!.lines).toHaveLength(15);
    // A short passage is not worth a button.
    expect(
      foldUnchanged([
        line("added", 1),
        ...Array.from({ length: 9 }, (_, index) => line("equal", index + 2)),
        line("added", 11),
      ]),
    ).toHaveLength(1);
    expect(foldUnchanged([])).toEqual([]);
  });

  it("says the languages, the dates and the name of a file in words", () => {
    expect(languagesText(["en", "de"])).toBe("English and German");
    expect(languagesText(["de"])).toBe("German only");
    expect(languagesText(["en"])).toBe("English only");
    expect(languagesText([])).toBe("No text yet");
    expect(
      validityText({ state: "draft", validFrom: null, validUntil: null }),
    ).toBe("Not published");
    expect(
      validityText({
        state: "active",
        validFrom: "2026-11-16T09:00:00.000Z",
        validUntil: null,
      }),
    ).toBe("Valid from 16 Nov 2026, still in force");
    expect(
      validityText({
        state: "archived",
        validFrom: "2026-08-01T09:00:00.000Z",
        validUntil: "2026-11-16T09:00:00.000Z",
      }),
    ).toBe("Valid from 1 Aug 2026 until 16 Nov 2026");
    expect(downloadName({ type: "terms", version: 2 }, "de")).toBe(
      "terms-v2-de.md",
    );
    // The earlier version is always the one before, whichever was opened.
    const two = { id: "b", version: 2 };
    const five = { id: "e", version: 5 };
    expect(inOrder(five, two)).toEqual([two, five]);
    expect(inOrder(two, five)).toEqual([two, five]);
  });
});

describe("the mock of the legal history", () => {
  const refusal = async (method: string, path: string, body?: unknown) => {
    try {
      await api.request(method, path, body);
    } catch (error) {
      return String(error);
    }
    throw new Error("The call was not refused");
  };
  const history = (query = "") =>
    api.request<LegalDocumentList>("GET", `${LEGAL}${query}`);

  it("answers the state of every version, its dates and what replaced it", async () => {
    const { items } = await history("?type=terms");
    expect(
      items.map((item) => [item.version, item.state, item.isCurrent]),
    ).toEqual([
      [3, "draft", false],
      [2, "active", true],
      [1, "archived", false],
    ]);
    const [draft, active, archived] = items;
    expect(archived).toMatchObject({
      status: "published",
      validFrom: archived!.publishedAt,
      validUntil: active!.publishedAt,
      supersededBy: { id: active!.id, version: 2 },
      modifiedByAdmin: { name: "Vrushabh Vasoya" },
    });
    expect(active).toMatchObject({
      validFrom: active!.publishedAt,
      validUntil: null,
      supersededBy: null,
    });
    expect(draft).toMatchObject({
      validFrom: null,
      validUntil: null,
      supersededBy: null,
    });
    // The lists never carry the text, nor the languages it is written in.
    expect("content" in archived!).toBe(false);
    expect("languages" in archived!).toBe(false);

    expect(
      (await history("?state=archived")).items.map((item) => item.id),
    ).toEqual([archived!.id]);
    expect(
      (await history("?state=draft")).items.map((item) => item.type),
    ).toEqual(["terms"]);
    expect(await refusal("GET", `${LEGAL}?state=old`)).toMatch(
      /answered 400.*VALIDATION_FAILED/,
    );

    const { items: pages } = await api.request<LegalPageList>(
      "GET",
      `${LEGAL}/pages`,
    );
    const page = (type: string) => pages.find((entry) => entry.type === type)!;
    expect(page("terms")).toMatchObject({ versions: 3, archivedVersions: 1 });
    expect(page("terms").current).toMatchObject({ state: "active" });
    expect(page("imprint")).toMatchObject({ versions: 1, archivedVersions: 0 });

    const one = await api.request<{ document: LegalDocument }>(
      "GET",
      `${LEGAL}/${record("accessibility", 1).id}`,
    );
    expect(one.document.languages).toEqual(["de"]);
    expect(one.document.state).toBe("active");
  });

  it("compares two versions of one text, line by line and per language", async () => {
    const first = record("terms", 1);
    const second = record("terms", 2);
    const compared = await api.request<LegalComparison>(
      "GET",
      `${LEGAL}/compare?from=${first.id}&to=${second.id}`,
    );
    expect(compared).toMatchObject({
      type: "terms",
      changed: true,
      from: {
        id: first.id,
        version: 1,
        state: "archived",
        languages: ["en", "de"],
      },
      to: { id: second.id, version: 2, state: "active" },
      title: {
        en: {
          from: "Terms and Conditions",
          to: "Terms and Conditions",
          changed: false,
        },
      },
    });
    expect("content" in compared.from).toBe(false);
    const { en } = compared.content;
    expect([en.changed, en.added, en.removed, en.unchanged]).toEqual([
      true,
      2,
      2,
      18,
    ]);
    expect(en.lines.slice(2, 4)).toEqual([
      {
        op: "removed",
        text: "Version 1. These terms apply to every order placed at Radhe Foods.",
        fromLine: 3,
        toLine: null,
      },
      {
        op: "added",
        text: "Version 2. These terms apply to every order placed at Radhe Foods.",
        fromLine: null,
        toLine: 3,
      },
    ]);
    // Line endings and spaces at the end of a line are no change.
    second.content = {
      en: first.content.en!.replace(/\n/g, "  \r\n"),
      de: first.content.de,
    };
    const same = await api.request<LegalComparison>(
      "GET",
      `${LEGAL}/compare?from=${first.id}&to=${second.id}`,
    );
    expect(same.changed).toBe(false);
    expect(same.content.en).toMatchObject({ changed: false, added: 0 });

    expect(
      await refusal(
        "GET",
        `${LEGAL}/compare?from=${first.id}&to=${record("privacy", 1).id}`,
      ),
    ).toMatch(/answered 400.*LEGAL_COMPARE_MISMATCH/);
    expect(
      await refusal(
        "GET",
        `${LEGAL}/compare?from=${first.id}&to=${"f".repeat(24)}`,
      ),
    ).toMatch(/answered 404.*LEGAL_DOCUMENT_NOT_FOUND/);
    expect(await refusal("GET", `${LEGAL}/compare?from=${first.id}`)).toMatch(
      /answered 400.*VALIDATION_FAILED/,
    );
  });

  it("archives the version before on publishing, and refuses a draft that was overtaken", async () => {
    const draft = record("terms", 3);
    const { document: fourth } = await api.request<{ document: LegalDocument }>(
      "POST",
      LEGAL,
      { type: "terms", title: { en: "Terms" }, content: { en: "New terms." } },
    );
    expect(fourth).toMatchObject({
      version: 4,
      state: "draft",
      languages: ["en"],
      modifiedByAdmin: { name: "Vrushabh Vasoya" },
    });
    const { document: published } = await api.request<{
      document: LegalDocument;
    }>("POST", `${LEGAL}/${fourth.id}/publish`);
    expect(published).toMatchObject({
      state: "active",
      validFrom: published.publishedAt,
      validUntil: null,
    });
    // What applied before ended at that moment; its text is untouched.
    const { document: second } = await api.request<{ document: LegalDocument }>(
      "GET",
      `${LEGAL}/${record("terms", 2).id}`,
    );
    expect(second).toMatchObject({
      state: "archived",
      validUntil: published.publishedAt,
      supersededBy: { id: fourth.id, version: 4 },
      note: "Checkout and payment wording",
    });
    // Version 3 must not become active after version 4 was.
    expect(await refusal("POST", `${LEGAL}/${draft.id}/publish`)).toMatch(
      /answered 409.*LEGAL_VERSION_SUPERSEDED.*"current":4.*"version":3/,
    );
    // An archived version is never changed and never deleted.
    expect(
      await refusal("PATCH", `${LEGAL}/${second.id}`, { note: "Other" }),
    ).toMatch(/answered 409.*LEGAL_DOCUMENT_PUBLISHED/);
    expect(await refusal("DELETE", `${LEGAL}/${second.id}`)).toMatch(
      /answered 409.*LEGAL_DOCUMENT_PUBLISHED/,
    );
  });

  it("answers a version as a file with its record at the top", async () => {
    const archived = record("terms", 1);
    const response = await fetch(
      `${API_URL}${LEGAL}/${archived.id}/download?locale=de`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toContain(
      'attachment; filename="terms-v1-de.md"',
    );
    const text = await response.text();
    const header = text.slice(0, text.indexOf("-->")).split("\n");
    expect(header.slice(0, 5)).toEqual([
      "<!--",
      "Document: Allgemeine Geschäftsbedingungen (terms)",
      "Version: 1",
      "Status: Archived",
      "Language: Deutsch",
    ]);
    expect(header).toContain("Replaced by: version 2");
    expect(header).toContain("Published by: Vrushabh Vasoya");
    expect(header).toContain("Summary of changes: First version");
    expect(header).toContain(`Record: ${archived.id}`);
    // Below it, the text exactly as it was stored.
    expect(text.endsWith(`-->\n\n${archived.content.de}\n`)).toBe(true);

    // Without a language: every language the version has.
    const both = await fetch(`${API_URL}${LEGAL}/${archived.id}/download`);
    expect(both.headers.get("content-disposition")).toContain(
      "terms-v1-en-de.md",
    );
    expect(await both.text()).toContain(
      "===== Deutsch: Allgemeine Geschäftsbedingungen =====",
    );
    expect(
      await refusal(
        "GET",
        `${LEGAL}/${record("accessibility", 1).id}/download?locale=en`,
      ),
    ).toMatch(/answered 404.*LEGAL_DOCUMENT_NOT_FOUND/);
  });
});
