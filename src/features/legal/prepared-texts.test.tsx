// @vitest-environment jsdom
import { configure, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type {
  LegalType,
  PreparedLegalText,
  PreparedLegalTexts,
  PublishedLegalTexts,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { preparedStatusText } from "./legal";
import { LegalView } from "./legal-view";

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

// The legal texts written for the shop are files of the API. The block
// "Prepared legal texts" says what publishing them would do, opens each to
// read and publishes them all after a confirmation (brief
// `admin-panel-publish-prepared-legal-texts-2026-12-31.md` of `radhe-api`).

let api: TestApi;

const LEGAL = "/v1/admin/legal-documents";
const PREPARED = `${LEGAL}/prepared`;
const BLOCK = "Prepared legal texts";
const NOT_READY = "The prepared texts cannot be published yet:";
const PROBLEMS = [
  "privacy.de.md: the file is missing",
  "terms.en.md: contains TODO",
];

const db = () => api.mock.db();
const paths = () => api.calls.map((call) => decodeURIComponent(call.path));
const writes = () => api.calls.filter((call) => call.method !== "GET");
const block = () => screen.findByRole("region", { name: BLOCK });
const noBlock = () =>
  expect(screen.queryByRole("region", { name: BLOCK })).not.toBeInTheDocument();
/** The table of the block. On a phone the same rows are cards, in a list beside it. */
const tableOf = (region: HTMLElement) => within(region).getByRole("table");
const version = (type: LegalType, number: number) => {
  const found = db().legal.find(
    (entry) => entry.type === type && entry.version === number,
  );
  if (!found) throw new Error(`No ${type} version ${number}`);
  return found;
};
const refusal = async (method: string, path: string) => {
  try {
    await api.request(method, path);
  } catch (error) {
    return String(error);
  }
  throw new Error("The call was not refused");
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the block of the prepared legal texts", () => {
  it("lists the seven pages with the panel's name, the German title and what publishing would do", async () => {
    renderPanel(<LegalView />);
    const region = await block();
    expect(
      within(region).getByRole("heading", { name: BLOCK }),
    ).toBeInTheDocument();
    expect(
      within(region).getByText(
        "The legal texts written for the shop are ready on the server. Publishing creates a new version of each page below; the versions that are live now are archived and stay in the history.",
      ),
    ).toBeInTheDocument();

    const rows = within(region).getAllByRole("row").slice(1);
    // The order they are published in, as the API answers them.
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole("cell")
          .slice(0, 2)
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ["ImprintImpressum", "New version (replaces version 1)"],
      ["Right of withdrawalWiderrufsbelehrung", "New: first version"],
      [
        "Statutory liability for defectsGesetzliche Gewährleistung (Mängelhaftung)",
        "New: first version",
      ],
      [
        "Privacy policyDatenschutzerklärung",
        "New version (replaces version 1)",
      ],
      [
        "Terms and conditionsAllgemeine Geschäftsbedingungen (AGB)",
        "New version (replaces version 2)",
      ],
      [
        "Accessibility statementErklärung zur Barrierefreiheit",
        "New version (replaces version 1)",
      ],
      ["Cookie policyCookie-Richtlinie", "New: first version"],
    ]);
    // The German title is marked as German.
    expect(within(rows[0]!).getByText("Impressum")).toHaveAttribute(
      "lang",
      "de",
    );
    expect(
      within(tableOf(region)).getAllByRole("button", {
        name: /^Read the prepared/,
      }),
    ).toHaveLength(7);
    expect(
      within(region).getByRole("button", { name: "Publish all (7)" }),
    ).toBeInTheDocument();

    // It stands above the cards of the pages, and nothing was written.
    const regions = screen.getAllByRole("region");
    expect(regions.indexOf(region)).toBeLessThan(
      regions.indexOf(screen.getByRole("region", { name: "Imprint" })),
    );
    expect(paths()).toContain(PREPARED);
    expect(writes()).toHaveLength(0);
  });

  it("shows a page whose live version has the text already in the muted style, and counts only the others", async () => {
    // Everything but the cookie policy is live.
    await api.request("POST", `${PREPARED}/publish`);
    db().legal = db().legal.filter((entry) => entry.type !== "cookies");
    api.calls.length = 0;

    renderPanel(<LegalView />);
    const region = await block();
    const rows = within(region).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(7);
    const live = within(rows[4]!).getByText("Live already (version 4)");
    expect(live).toHaveClass("text-ink-muted");
    const fresh = within(rows[6]!).getByText("New: first version");
    expect(fresh).not.toHaveClass("text-ink-muted");
    expect(
      within(region).getByRole("button", { name: "Publish all (1)" }),
    ).toBeInTheDocument();
  });

  it("shows the same pages as cards on a phone, each with its name, German title, status and Read", async () => {
    const { user } = renderPanel(<LegalView />);
    const cards = within(
      within(await block()).getByRole("list", {
        name: "The prepared legal texts, in the order they are published",
      }),
    ).getAllByRole("listitem");
    expect(cards).toHaveLength(7);
    const terms = cards[4]!;
    expect(terms).toHaveTextContent("Terms and conditions");
    expect(
      within(terms).getByText("Allgemeine Geschäftsbedingungen (AGB)"),
    ).toHaveAttribute("lang", "de");
    expect(terms).toHaveTextContent("New version (replaces version 2)");
    await user.click(
      within(terms).getByRole("button", {
        name: "Read the prepared text: Terms and conditions",
      }),
    );
    expect(
      within(await screen.findByRole("dialog")).getByRole("heading", {
        name: "Terms and conditions: the prepared text",
      }),
    ).toBeInTheDocument();
  });

  it("shows the list and Read, but no button to publish, with legal.read only", async () => {
    renderPanel(<LegalView />, { permissions: ["legal.read"] });
    const region = await block();
    expect(within(region).getAllByRole("row")).toHaveLength(8);
    expect(
      within(tableOf(region)).getAllByRole("button", {
        name: /^Read the prepared/,
      }),
    ).toHaveLength(7);
    expect(
      within(region).queryByRole("button", { name: /Publish all/ }),
    ).not.toBeInTheDocument();
  });

  it("is not shown at all when every prepared text is live", async () => {
    await api.request("POST", `${PREPARED}/publish`);
    api.calls.length = 0;

    renderPanel(<LegalView />);
    await screen.findByRole("region", { name: "Imprint" });
    await waitFor(() => expect(paths()).toContain(PREPARED));
    // The answer has arrived: it says that nothing is left to publish.
    await new Promise((resolve) => setTimeout(resolve, 100));
    noBlock();
    expect(screen.queryByText(BLOCK)).not.toBeInTheDocument();
  });

  it("says what is wrong, and offers no publishing, while the texts are not ready", async () => {
    db().legalPreparedProblems = PROBLEMS;
    renderPanel(<LegalView />);
    const region = await block();
    const warning = within(region).getByRole("status");
    expect(within(warning).getByText(NOT_READY)).toBeInTheDocument();
    expect(
      within(warning)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(PROBLEMS);
    expect(
      within(region).queryByRole("button", { name: /Publish all/ }),
    ).not.toBeInTheDocument();
    // "Ready on the server" would not be true.
    expect(region).not.toHaveTextContent("are ready on the server");
    // The pages can still be read.
    expect(
      within(tableOf(region)).getAllByRole("button", {
        name: /^Read the prepared/,
      }),
    ).toHaveLength(7);
  });

  it("says so when the prepared texts cannot be loaded, and leaves the pages as they are", async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((input, init) =>
      String(input instanceof Request ? input.url : input).endsWith(PREPARED)
        ? Promise.reject(new TypeError("Failed to fetch"))
        : answer(input, init),
    );
    renderPanel(<LegalView />);
    expect(
      await screen.findByText(
        "The prepared legal texts could not be loaded",
        {},
        { timeout: 15_000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Terms and conditions" }),
    ).toBeInTheDocument();
    noBlock();
  });
});

describe("reading a prepared text", () => {
  it("opens the text as the API answers it: titles, summary of changes, German first, English on the switch", async () => {
    const { user } = renderPanel(<LegalView />);
    await user.click(
      within(tableOf(await block())).getByRole("button", {
        name: "Read the prepared text: Terms and conditions",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Terms and conditions: the prepared text",
      }),
    ).toBeInTheDocument();
    expect(
      (await within(dialog).findByText("Title, German")).nextSibling,
    ).toHaveTextContent("Allgemeine Geschäftsbedingungen (AGB)");
    expect(
      within(dialog).getByText("Title, English").nextSibling,
    ).toHaveTextContent("Terms and Conditions");
    expect(
      within(dialog).getByText("Summary of changes").nextSibling,
    ).toHaveTextContent(/^Replaces the template: order, prices, payment/);

    // Rendered as Markdown, with the renderer of a version.
    const german = within(dialog).getByRole("region", { name: "German text" });
    expect(
      within(german).getByRole("heading", {
        level: 1,
        name: "Allgemeine Geschäftsbedingungen (AGB)",
      }),
    ).toBeInTheDocument();
    expect(german).toHaveTextContent("Was für jede Bestellung im Shop gilt.");
    expect(german.querySelector("[lang='de']")).not.toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "German" }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(within(dialog).getByRole("button", { name: "English" }));
    const english = within(dialog).getByRole("region", {
      name: "English text",
    });
    expect(
      within(english).getByRole("heading", {
        level: 1,
        name: "Terms and Conditions",
      }),
    ).toBeInTheDocument();
    expect(english).toHaveTextContent(
      "What applies to every order placed in the shop.",
    );

    // Read only: nothing to type into, and nothing was sent but the reading.
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    expect(paths()).toContain(`${PREPARED}/terms`);
    expect(writes()).toHaveLength(0);
  });

  it("reads the text from the API again each time it is opened", async () => {
    const { user } = renderPanel(<LegalView />);
    const read = within(tableOf(await block())).getByRole("button", {
      name: "Read the prepared text: Imprint",
    });
    const reads = () =>
      paths().filter((path) => path === `${PREPARED}/imprint`).length;

    await user.click(read);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("region", { name: "German text" });
    expect(reads()).toBe(1);
    await user.click(
      within(dialog).getAllByRole("button", { name: "Close" })[0]!,
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    await user.click(read);
    await within(await screen.findByRole("dialog")).findByRole("region", {
      name: "German text",
    });
    expect(reads()).toBe(2);
  });
});

describe("publishing the prepared texts", () => {
  const openConfirmation = async (
    user: ReturnType<typeof renderPanel>["user"],
  ) => {
    await user.click(
      within(await block()).getByRole("button", { name: "Publish all (7)" }),
    );
    return screen.findByRole("alertdialog");
  };

  it("asks first, and sends nothing on Cancel", async () => {
    const { user } = renderPanel(<LegalView />);
    const dialog = await openConfirmation(user);
    expect(
      within(dialog).getByRole("heading", { name: "Publish 7 legal texts?" }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "Each page gets a new version that customers see at once. For the terms and the privacy policy, customers accept the new version at checkout from now on. A published version cannot be changed or deleted; a correction is another version. The versions that are live now are archived and stay in the history.",
    );
    expect(writes()).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toHaveLength(0);
    expect(
      within(await block()).getByRole("button", { name: "Publish all (7)" }),
    ).toBeInTheDocument();
  });

  it("publishes them all with one call, shows the new versions as active and the earlier ones as archived, and goes away", async () => {
    const before = db().legal.length;
    const { user, unmount } = renderPanel(<LegalView />);
    const dialog = await openConfirmation(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Publish now" }),
    );

    expect(
      await screen.findByText("7 legal texts published."),
    ).toBeInTheDocument();
    // One call, without a body.
    expect(writes()).toEqual([
      { method: "POST", path: `${PREPARED}/publish`, body: undefined },
    ]);
    expect(db().legal).toHaveLength(before + 7);
    await waitFor(noBlock);

    // The cards and the history follow.
    const terms = screen.getByRole("region", { name: "Terms and conditions" });
    expect(
      await within(terms).findByText(/Customers accept version 4\./),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(within(terms).getAllByRole("row").slice(1)).toHaveLength(4),
    );
    const [fourth, third, second] = within(terms).getAllByRole("row").slice(1);
    expect(fourth).toHaveTextContent("Version 4");
    expect(fourth).toHaveTextContent("Active");
    expect(fourth).toHaveTextContent("Still in force");
    expect(third).toHaveTextContent("Draft");
    // The version that was live is archived, not changed and not deleted.
    expect(second).toHaveTextContent("Version 2");
    expect(second).toHaveTextContent("Archived");
    expect(second).toHaveTextContent("replaced by version 4");
    expect(version("terms", 2).content.en).toContain("Version 2.");
    const cookies = screen.getByRole("region", { name: "Cookie policy" });
    expect(
      await within(cookies).findByText(/The shop shows version 1\./),
    ).toBeInTheDocument();
    unmount();

    // Opened again, the block stays gone.
    api.calls.length = 0;
    renderPanel(<LegalView />);
    await screen.findByRole("region", { name: "Imprint" });
    await waitFor(() => expect(paths()).toContain(PREPARED));
    await new Promise((resolve) => setTimeout(resolve, 100));
    noBlock();
    expect(writes()).toHaveLength(0);
  });

  it("closes the confirmation and names the problems when the API refuses because a text is not ready", async () => {
    const before = db().legal.length;
    const { user } = renderPanel(<LegalView />);
    const dialog = await openConfirmation(user);
    // A file turned out unfinished since the block was loaded.
    db().legalPreparedProblems = PROBLEMS;
    await user.click(
      within(dialog).getByRole("button", { name: "Publish now" }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    const region = await block();
    const warning = await within(region).findByRole("status");
    expect(within(warning).getByText(NOT_READY)).toBeInTheDocument();
    expect(
      within(warning)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(PROBLEMS);
    expect(
      within(region).queryByRole("button", { name: /Publish all/ }),
    ).not.toBeInTheDocument();
    // Nothing was published.
    expect(db().legal).toHaveLength(before);
    expect(writes()).toEqual([
      { method: "POST", path: `${PREPARED}/publish`, body: undefined },
    ]);
  });

  it("keeps the confirmation open with the usual error message when the call fails otherwise", async () => {
    const before = db().legal.length;
    const { user } = renderPanel(<LegalView />);
    const dialog = await openConfirmation(user);
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await user.click(
      within(dialog).getByRole("button", { name: "Publish now" }),
    );

    expect(
      await within(dialog).findByText(
        "The API could not be reached. Check the connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(db().legal).toHaveLength(before);
    expect(screen.queryByText(NOT_READY)).not.toBeInTheDocument();
  });
});

describe("the rules of the prepared texts", () => {
  it("says in words what publishing would do to a page", () => {
    expect(
      preparedStatusText({ outcome: "would_publish", currentVersion: null }),
    ).toBe("New: first version");
    expect(
      preparedStatusText({ outcome: "would_publish", currentVersion: 1 }),
    ).toBe("New version (replaces version 1)");
    expect(
      preparedStatusText({ outcome: "unchanged", currentVersion: 2 }),
    ).toBe("Live already (version 2)");
  });

  it("has a sentence for the refusal of the API", () => {
    expect(
      errorMessage(
        new ApiError({
          status: 409,
          code: "LEGAL_TEXTS_NOT_READY",
          message: "",
          details: { problems: PROBLEMS },
        }),
      ),
    ).toBe(
      "The prepared legal texts cannot be published yet: a text is missing or unfinished on the server. Nothing was published.",
    );
  });
});

describe("the mock of the prepared texts", () => {
  it("answers what publishing would do, without writing anything", async () => {
    const before = db().legal.length;
    const prepared = await api.request<PreparedLegalTexts>("GET", PREPARED);
    expect(prepared).toMatchObject({ ready: true, problems: [], toPublish: 7 });
    expect(
      prepared.pages.map((page) => [
        page.type,
        page.outcome,
        page.currentVersion,
      ]),
    ).toEqual([
      ["imprint", "would_publish", 1],
      ["withdrawal", "would_publish", null],
      ["guarantee", "would_publish", null],
      ["privacy", "would_publish", 1],
      // Version 3 of the terms is a draft: version 2 is the live one.
      ["terms", "would_publish", 2],
      ["accessibility", "would_publish", 1],
      ["cookies", "would_publish", null],
    ]);
    expect(db().legal).toHaveLength(before);

    const { page } = await api.request<{ page: PreparedLegalText }>(
      "GET",
      `${PREPARED}/terms`,
    );
    expect(page).toMatchObject({
      type: "terms",
      title: {
        de: "Allgemeine Geschäftsbedingungen (AGB)",
        en: "Terms and Conditions",
      },
      outcome: "would_publish",
      currentVersion: 2,
    });
    expect(page.characters).toEqual({
      de: page.content.de.length,
      en: page.content.en.length,
    });
    expect(prepared.pages[4]!.characters).toEqual(page.characters);

    // Every page the shop has is among the seven. The two pages that were
    // removed on 2027-01-01 are no types any more, as any other name.
    for (const type of ["shipping", "refund", "nothing"]) {
      expect(await refusal("GET", `${PREPARED}/${type}`)).toMatch(
        /answered 400/,
      );
    }
  });

  it("publishes every page as a new version, archives what was live, and does nothing the second time", async () => {
    const first = await api.request<PublishedLegalTexts>(
      "POST",
      `${PREPARED}/publish`,
    );
    expect(first).toEqual({
      published: 7,
      pages: [
        { type: "imprint", outcome: "published", version: 2, replaced: 1 },
        { type: "withdrawal", outcome: "published", version: 1 },
        { type: "guarantee", outcome: "published", version: 1 },
        { type: "privacy", outcome: "published", version: 2, replaced: 1 },
        // The draft was version 3, so the new version is the fourth.
        { type: "terms", outcome: "published", version: 4, replaced: 2 },
        {
          type: "accessibility",
          outcome: "published",
          version: 2,
          replaced: 1,
        },
        { type: "cookies", outcome: "published", version: 1 },
      ],
    });
    // What was live ended; nothing else of it was touched.
    expect(version("terms", 2).endedAt).toBeDefined();
    expect(version("terms", 2).status).toBe("published");
    expect(version("terms", 3).status).toBe("draft");
    expect(version("terms", 4)).toMatchObject({
      status: "published",
      title: {
        de: "Allgemeine Geschäftsbedingungen (AGB)",
        en: "Terms and Conditions",
      },
      publishedByAdmin: { name: "Vrushabh Vasoya" },
    });

    const again = await api.request<PublishedLegalTexts>(
      "POST",
      `${PREPARED}/publish`,
    );
    expect(again.published).toBe(0);
    expect(again.pages.map((page) => page.outcome)).toEqual(
      new Array(7).fill("unchanged"),
    );
    expect(again.pages[4]).toEqual({
      type: "terms",
      outcome: "unchanged",
      version: 4,
    });
    const prepared = await api.request<PreparedLegalTexts>("GET", PREPARED);
    expect(prepared).toMatchObject({ ready: true, toPublish: 0 });
    expect(prepared.pages.every((page) => page.outcome === "unchanged")).toBe(
      true,
    );
  });

  it("publishes nothing while a text is missing or unfinished", async () => {
    db().legalPreparedProblems = PROBLEMS;
    const before = db().legal.length;
    const prepared = await api.request<PreparedLegalTexts>("GET", PREPARED);
    expect(prepared).toMatchObject({ ready: false, problems: PROBLEMS });
    expect(prepared.pages).toHaveLength(7);

    const refused = await refusal("POST", `${PREPARED}/publish`);
    expect(refused).toMatch(/answered 409.*LEGAL_TEXTS_NOT_READY/);
    expect(refused).toContain("privacy.de.md: the file is missing");
    expect(db().legal).toHaveLength(before);
  });
});
