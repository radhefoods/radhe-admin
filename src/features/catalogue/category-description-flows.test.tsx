// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, CategoryDetail, ListResult } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { CategoriesView } from "./categories-view";
import { CategoryDescriptionView } from "./category-description-view";

let api: TestApi;
let categories: Category[];
/** A main category with a description in both languages. */
let rice: Category;
/** A sub-category with a short description in both languages. */
let basmati: Category;
/** A main category with an English description only. */
let pulses: Category;
/** A main category without a description. */
let flour: Category;

const READ_ONLY = ["catalog.read"];

/** The requests that change something. */
const writes = () => api.calls.filter((call) => call.method !== "GET");

function category(name: string): Category {
  const found = categories.find((entry) => entry.name.en === name);
  if (!found) throw new Error(`No category "${name}" in the demo data`);
  return found;
}

/** The description as the mock API has stored it. */
const storedOf = (id: string) =>
  api.mock.db().categories.find((entry) => entry.id === id)?.richDescription;

const detail = async (id: string) =>
  (
    await api.request<{ category: CategoryDetail }>(
      "GET",
      `/v1/admin/categories/${id}`,
    )
  ).category;

function renderDescription(id: string, permissions?: string[]) {
  return renderPanel(<CategoryDescriptionView />, {
    path: `/catalogue/categories/${id}/description`,
    params: { id },
    permissions,
  });
}

/** The editor of a language, once it holds its text. */
async function box(language: "English" | "German"): Promise<HTMLElement> {
  return screen.findByRole("textbox", { name: language });
}

const editorOf = (element: HTMLElement): Editor =>
  (element as HTMLElement & { editor: Editor }).editor;

/** Types at the end of the text of an editor. */
function write(element: HTMLElement, html: string): void {
  act(() => {
    editorOf(element).chain().focus("end").insertContent(html).run();
  });
}

/** Removes everything from an editor, as select all and delete do. */
function empty(element: HTMLElement): void {
  act(() => {
    editorOf(element).chain().selectAll().deleteSelection().run();
  });
}

/** The buttons that remove a stored text (the toolbar has "Remove the link"). */
const REMOVE = /^Remove (description|the (English|German) text)$/;

const saveButton = () =>
  screen.getByRole("button", { name: "Save description" });

/** The section of a language: its heading, its editor and its lines. */
const section = (language: "English" | "German") =>
  screen.getByRole("region", { name: new RegExp(`^${language}`) });

/** The next `PATCH` of `path` is answered by `answer`, which sees the real one. */
function answerOnce(
  path: string,
  answer: (real: Response) => Promise<Response> | Response,
) {
  const real = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method !== "PATCH" || !url.endsWith(path)) {
        return real(input, init);
      }
      vi.stubGlobal("fetch", real);
      return answer(await real(input, init));
    }),
  );
}

/** The next `PATCH` of `path` is refused with this, in the API's error format. */
function refuseOnce(path: string, error: object) {
  const real = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method !== "PATCH" || !url.endsWith(path)) {
        return real(input, init);
      }
      vi.stubGlobal("fetch", real);
      return new Response(JSON.stringify({ error, requestId: "test" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  categories = (
    await api.request<ListResult<Category>>("GET", "/v1/admin/categories")
  ).items;
  rice = category("Rice & Grains");
  basmati = category("Basmati Rice");
  pulses = category("Pulses");
  flour = category("Flour");
  api.calls.length = 0;
});

describe("the description in the list of categories", () => {
  it("marks the languages a category has a text in, and links to it", async () => {
    renderPanel(<CategoriesView />);
    const both = await screen.findByRole("link", {
      name: "Description of Rice & Grains in English and German: open it",
    });
    expect(both).toHaveAttribute(
      "href",
      `/catalogue/categories/${rice.id}/description`,
    );
    expect(both).toHaveTextContent("ENDE");
    // A sub-category has its own.
    expect(
      screen.getByRole("link", {
        name: "Description of Basmati Rice in English and German: open it",
      }),
    ).toHaveAttribute(
      "href",
      `/catalogue/categories/${basmati.id}/description`,
    );
    const english = screen.getByRole("link", {
      name: "Description of Pulses in English: open it",
    });
    expect(english).toHaveTextContent("EN");
    expect(english).not.toHaveTextContent("DE");
    expect(
      screen.queryByRole("link", { name: /^Description of Flour/ }),
    ).toBeNull();
    // The list has the marks only: no text is asked for.
    expect(api.calls.map((call) => call.path)).not.toContain(
      `/v1/admin/categories/${rice.id}`,
    );
  });

  it("shows the marks to an admin who may only read: they are the way to the text", async () => {
    renderPanel(<CategoriesView />, { permissions: READ_ONLY });
    expect(
      await screen.findByRole("link", {
        name: "Description of Pulses in English: open it",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Actions for Pulses" }),
    ).toBeNull();
  });

  it.each(["Flour", "Basmati Rice"])(
    "opens the description from the actions of %s",
    async (name) => {
      const { user } = renderPanel(<CategoriesView />);
      await user.click(
        await screen.findByRole("button", { name: `Actions for ${name}` }),
      );
      const items = (await screen.findAllByRole("menuitem")).map(
        (item) => item.textContent,
      );
      // Next to Edit, the picture and the product order.
      expect(items.slice(0, 4)).toEqual([
        "Edit",
        expect.stringMatching(/picture$/i),
        "Product order",
        "Description",
      ]);
      await user.click(screen.getByRole("menuitem", { name: "Description" }));
      expect(testNavigation.history).toEqual([
        `/catalogue/categories/${category(name).id}/description`,
      ]);
    },
  );
});

describe("the description of a category", () => {
  it("fills two editors from the category, English above German", async () => {
    renderDescription(rice.id);
    expect(
      await screen.findByRole("heading", {
        name: "Description: Rice & Grains",
      }),
    ).toBeInTheDocument();
    const english = await box("English");
    const german = await box("German");
    expect(
      english.compareDocumentPosition(german) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(english).toHaveAttribute("lang", "en");
    expect(german).toHaveAttribute("lang", "de");
    expect(
      within(english).getByRole("heading", {
        level: 2,
        name: "Rice and grains for every day",
      }),
    ).toBeInTheDocument();
    expect(within(english).getByRole("table")).toBeInTheDocument();
    expect(
      within(english).getByRole("link", { name: "Write to us" }),
    ).toHaveAttribute("href", "/en/contact");
    expect(
      within(german).getByRole("heading", {
        level: 2,
        name: "Reis und Getreide für jeden Tag",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("toolbar", { name: "Formatting of the English text" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("toolbar", { name: "Formatting of the German text" }),
    ).toBeInTheDocument();

    // The text comes from the one category; nothing is unsaved.
    expect(api.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      `GET /v1/admin/categories/${rice.id}`,
    ]);
    await waitFor(() => expect(saveButton()).toBeDisabled());
    expect(screen.queryByText("Not saved yet")).toBeNull();
    expect(
      screen.queryByText(
        "The German shop shows no description for this category.",
      ),
    ).toBeNull();
    expect(screen.getByRole("link", { name: "Categories" })).toHaveAttribute(
      "href",
      "/catalogue/categories",
    );
  });

  it("works for a sub-category as for a main category", async () => {
    renderDescription(basmati.id);
    expect(
      await screen.findByRole("heading", { name: "Description: Basmati Rice" }),
    ).toBeInTheDocument();
    expect(await box("English")).toHaveTextContent(
      "Basmati riceLong grain, aged for two years.",
    );
    expect(await box("German")).toHaveTextContent(
      "Basmati ReisLangkorn, zwei Jahre gereift.",
    );
  });

  it("says that the German shop shows nothing while only English has a text", async () => {
    const { user } = renderDescription(pulses.id);
    const german = await box("German");
    const hint = await screen.findByText(
      "The German shop shows no description for this category.",
    );
    expect(section("German")).toContainElement(hint);
    expect(german).toHaveAttribute("aria-describedby", hint.id);
    // Only a stored text can be removed.
    expect(
      screen.getByRole("button", { name: "Remove the English text" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove the German text" }),
    ).toBeNull();

    write(german, "<p>Dal, Bohnen und Linsen.</p>");
    await waitFor(() => expect(hint).not.toBeInTheDocument());
    expect(within(section("German")).getByText("Not saved yet")).toBeVisible();
    expect(within(section("English")).queryByText("Not saved yet")).toBeNull();

    // A category without any text has no hint: nothing is shown anywhere.
    await user.click(saveButton());
    await waitFor(() => expect(storedOf(pulses.id)?.de).toBeDefined());
  });

  it("has no hint and nothing to remove for a category without a description", async () => {
    renderDescription(flour.id);
    expect(await box("English")).toHaveTextContent("");
    expect(await box("German")).toHaveTextContent("");
    await waitFor(() => expect(saveButton()).toBeDisabled());
    expect(
      screen.queryByText(
        "The German shop shows no description for this category.",
      ),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: REMOVE })).toBeNull();
  });

  it("saves the language that changed, and no other", async () => {
    const { user } = renderDescription(pulses.id);
    const german = await box("German");
    await waitFor(() => expect(saveButton()).toBeDisabled());
    const english = storedOf(pulses.id)?.en;

    write(german, "<h2>Hülsenfrüchte</h2><p>Dal, Bohnen und Linsen.</p>");
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `/v1/admin/categories/${pulses.id}`,
      body: {
        richDescription: {
          de: "<h2>Hülsenfrüchte</h2><p>Dal, Bohnen und Linsen.</p>",
        },
      },
    });
    expect(await screen.findAllByText("Description saved")).not.toHaveLength(0);
    expect(storedOf(pulses.id)).toEqual({
      en: english,
      de: "<h2>Hülsenfrüchte</h2><p>Dal, Bohnen und Linsen.</p>",
    });
    // Nothing is unsaved any more, and the German text can be removed now.
    await waitFor(() => expect(saveButton()).toBeDisabled());
    expect(screen.queryByText("Not saved yet")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Remove the German text" }),
    ).toBeInTheDocument();
    // No dialog was needed: nothing was removed.
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("saves both languages in one request when both changed", async () => {
    const { user } = renderDescription(flour.id);
    write(await box("English"), "<p>Wheat flour</p>");
    write(await box("German"), "<p>Weizenmehl</p>");
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      richDescription: { en: "<p>Wheat flour</p>", de: "<p>Weizenmehl</p>" },
    });
    await waitFor(() => expect(saveButton()).toBeDisabled());
    expect(
      screen.getByRole("button", { name: "Remove description" }),
    ).toBeInTheDocument();
    expect((await detail(flour.id)).hasRichDescription).toEqual({
      en: true,
      de: true,
    });
  });

  it("puts the text of the answer back into the editor: it is what was stored", async () => {
    const { user } = renderDescription(flour.id);
    const english = await box("English");
    write(english, "<p>Typed text</p>");
    await waitFor(() => expect(saveButton()).toBeEnabled());

    answerOnce(`/v1/admin/categories/${flour.id}`, async (real) => {
      const body = (await real.json()) as { category: CategoryDetail };
      body.category.richDescription = {
        en: "<h2>Stored text</h2><p>As the API kept it.</p>",
        de: null,
      };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    await user.click(saveButton());
    await waitFor(() =>
      expect(english).toHaveTextContent("Stored textAs the API kept it."),
    );
    expect(english).not.toHaveTextContent("Typed text");
    // What the API stored is not a change of the admin.
    await waitFor(() => expect(saveButton()).toBeDisabled());
    expect(screen.queryByText("Not saved yet")).toBeNull();
  });

  it("removes the text of one language after a confirmation", async () => {
    const { user } = renderDescription(rice.id);
    const german = await box("German");
    await user.click(
      await screen.findByRole("button", { name: "Remove the German text" }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Remove the German text of Rice & Grains?",
    });
    expect(dialog).toHaveTextContent("The English text stays.");
    expect(writes()).toHaveLength(0);

    // "Not now" changes nothing.
    await user.click(within(dialog).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(writes()).toHaveLength(0);
    expect(storedOf(rice.id)?.de).toBeDefined();

    await user.click(
      screen.getByRole("button", { name: "Remove the German text" }),
    );
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Remove the German text",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ richDescription: { de: null } });
    expect(await screen.findByText("German text removed")).toBeInTheDocument();
    await waitFor(() => expect(german).toHaveTextContent(""));
    expect(storedOf(rice.id)?.de).toBeUndefined();
    expect(storedOf(rice.id)?.en).toBeDefined();
    expect(await box("English")).toHaveTextContent(
      "Rice and grains for every day",
    );
    expect(
      await screen.findByText(
        "The German shop shows no description for this category.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove the German text" }),
    ).toBeNull();
    expect(saveButton()).toBeDisabled();
  });

  it("removes the description of both languages after a confirmation", async () => {
    const { user } = renderDescription(rice.id);
    const english = await box("English");
    const german = await box("German");
    await user.click(
      await screen.findByRole("button", { name: "Remove description" }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Remove the description of Rice & Grains?",
    });
    expect(dialog).toHaveTextContent("in English and in German");
    expect(writes()).toHaveLength(0);
    await user.click(
      within(dialog).getByRole("button", { name: "Remove the description" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ richDescription: null });
    expect(
      await screen.findByText("Description of Rice & Grains removed"),
    ).toBeInTheDocument();
    await waitFor(() => expect(english).toHaveTextContent(""));
    expect(german).toHaveTextContent("");
    expect(storedOf(rice.id)).toBeUndefined();
    expect((await detail(rice.id)).richDescription).toBeNull();
    expect(screen.queryByRole("button", { name: REMOVE })).toBeNull();
    expect(saveButton()).toBeDisabled();
  });

  it("counts an emptied editor as removed, and asks before it saves that", async () => {
    const { user } = renderDescription(basmati.id);
    const german = await box("German");
    await waitFor(() => expect(saveButton()).toBeDisabled());
    empty(german);
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(
      await screen.findByText(
        "The German shop shows no description for this category.",
      ),
    ).toBeInTheDocument();

    await user.click(saveButton());
    const dialog = await screen.findByRole("alertdialog", {
      name: "Save and remove the German text of Basmati Rice?",
    });
    expect(writes()).toHaveLength(0);
    await user.click(
      within(dialog).getByRole("button", { name: "Save and remove" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    // `null` for the language, and the other language is not named.
    expect(writes()[0]?.body).toEqual({ richDescription: { de: null } });
    await waitFor(() => expect(storedOf(basmati.id)?.de).toBeUndefined());
    expect(storedOf(basmati.id)?.en).toBeDefined();
    await waitFor(() => expect(saveButton()).toBeDisabled());
  });

  it("does not store a text without a visible character, and says so", async () => {
    const { user } = renderDescription(flour.id);
    const english = await box("English");
    await waitFor(() => expect(saveButton()).toBeDisabled());
    act(() => {
      editorOf(english).chain().focus("end").setHorizontalRule().run();
    });
    expect(
      await screen.findByText(
        "A text without a visible character is not stored.",
      ),
    ).toBeInTheDocument();
    // Nothing was stored and nothing would be: there is nothing to save.
    expect(saveButton()).toBeDisabled();
    await user.click(saveButton());
    expect(writes()).toHaveLength(0);
  });

  it("shows the count near the limit and refuses to save beyond it", async () => {
    const { user } = renderDescription(flour.id);
    const english = await box("English");
    await waitFor(() => expect(saveButton()).toBeDisabled());
    expect(screen.queryByText(/characters of HTML/)).toBeNull();

    // "<p>" and "</p>" count: it is the HTML that is limited.
    write(english, `<p>${"a".repeat(44_000)}</p>`);
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(screen.queryByText(/characters of HTML/)).toBeNull();
    write(english, "b".repeat(5_993));
    expect(
      await screen.findByText("50,000 of 50,000 characters of HTML"),
    ).toBeInTheDocument();
    expect(english).not.toHaveAttribute("aria-invalid", "true");

    write(english, "c");
    const problem = await screen.findByText(
      "This text is 50,001 characters of HTML long. At most 50,000 fit: shorten it.",
    );
    expect(english).toHaveAttribute("aria-invalid", "true");
    expect(english).toHaveAttribute("aria-describedby", problem.id);
    await user.click(saveButton());
    expect(writes()).toHaveLength(0);
    expect(storedOf(flour.id)).toBeUndefined();

    // One character less fits, and is saved.
    act(() => {
      editorOf(english)
        .chain()
        .focus("end")
        .deleteRange({
          from: editorOf(english).state.doc.content.size - 2,
          to: editorOf(english).state.doc.content.size - 1,
        })
        .run();
    });
    await waitFor(() => expect(problem).not.toBeInTheDocument());
    await user.click(saveButton());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(storedOf(flour.id)?.en).toHaveLength(50_000);
  });

  it("shows the message of the API at the editor it speaks of", async () => {
    const { user } = renderDescription(flour.id);
    const english = await box("English");
    const german = await box("German");
    write(english, "<p>Wheat flour</p>");
    write(german, "<p>Weizenmehl</p>");
    await waitFor(() => expect(saveButton()).toBeEnabled());

    refuseOnce(`/v1/admin/categories/${flour.id}`, {
      code: "VALIDATION_FAILED",
      message: "The request contains invalid data.",
      details: [
        {
          field: "richDescription.de",
          problems: ["de must be shorter than or equal to 50000 characters"],
        },
      ],
    });
    await user.click(saveButton());
    const problem = await screen.findByText(
      "De must be shorter than or equal to 50000 characters",
    );
    expect(section("German")).toContainElement(problem);
    expect(german).toHaveAttribute("aria-invalid", "true");
    expect(german).toHaveAttribute("aria-describedby", problem.id);
    expect(english).not.toHaveAttribute("aria-invalid", "true");
    // Nothing was stored, and what was typed is still there to save.
    expect(storedOf(flour.id)).toBeUndefined();
    expect(english).toHaveTextContent("Wheat flour");
    expect(saveButton()).toBeEnabled();

    // The message goes when the text changes.
    write(german, " Typ 405");
    await waitFor(() => expect(problem).not.toBeInTheDocument());
    await user.click(saveButton());
    await waitFor(() =>
      expect(storedOf(flour.id)).toEqual({
        en: "<p>Wheat flour</p>",
        de: "<p>Weizenmehl Typ 405</p>",
      }),
    );
  });

  it("asks before the page is left with unsaved changes", async () => {
    const { user } = renderDescription(flour.id);
    const english = await box("English");
    await waitFor(() => expect(saveButton()).toBeDisabled());

    write(english, "<p>Wheat flour</p>");
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(screen.getByRole("link", { name: "Categories" }));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Leave without saving?",
    });
    expect(testNavigation.history).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Stay" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(english).toHaveTextContent("Wheat flour");

    await user.click(screen.getByRole("link", { name: "Categories" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Leave the page",
      }),
    );
    expect(testNavigation.history).toEqual(["/catalogue/categories"]);
    expect(writes()).toHaveLength(0);
  });

  it("shows the text read-only to an admin without the catalogue permission to change", async () => {
    renderDescription(pulses.id, READ_ONLY);
    expect(
      await screen.findByRole("heading", { name: "Description: Pulses" }),
    ).toBeInTheDocument();
    const english = await box("English");
    expect(english).toHaveAttribute("aria-readonly", "true");
    expect(english).toHaveAttribute("contenteditable", "false");
    expect(english).toHaveTextContent("Dal, beans and lentils");
    // A language without a text has no editor to look into.
    expect(screen.getByText("No German text.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "German" })).toBeNull();
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Save description" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: REMOVE })).toBeNull();
    expect(
      screen.getByText(
        "The text is changed by an admin with the catalogue permission.",
      ),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("says so when the category does not exist", async () => {
    renderDescription("0".repeat(24));
    expect(
      await screen.findByText("This category does not exist"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to the categories" }),
    ).toHaveAttribute("href", "/catalogue/categories");
  });
});

describe("the long description in the mock API", () => {
  const patch = (id: string, richDescription: unknown) =>
    api.request<{ category: CategoryDetail }>(
      "PATCH",
      `/v1/admin/categories/${id}`,
      { richDescription },
    );

  it("has the marks in every answer and the text only in the one category", async () => {
    for (const entry of categories) {
      expect(entry).not.toHaveProperty("richDescription");
      expect(Object.keys(entry.hasRichDescription).sort()).toEqual([
        "de",
        "en",
      ]);
    }
    expect(rice.hasRichDescription).toEqual({ en: true, de: true });
    expect(pulses.hasRichDescription).toEqual({ en: true, de: false });
    expect(flour.hasRichDescription).toEqual({ en: false, de: false });

    expect((await detail(flour.id)).richDescription).toBeNull();
    const one = await detail(pulses.id);
    expect(one.richDescription?.de).toBeNull();
    // Stored as the API cleans it: `rel` is written for a new tab.
    expect(one.richDescription?.en).toContain(
      '<a href="https://example.com/dal" target="_blank" rel="noopener noreferrer">',
    );
  });

  it("changes language by language: one that is left out stays", async () => {
    const before = (await detail(rice.id)).richDescription;
    const answer = await patch(rice.id, { de: "<p>Neu</p>" });
    expect(answer.category.richDescription).toEqual({
      en: before?.en,
      de: "<p>Neu</p>",
    });
    // A change of another field leaves the description alone.
    await api.request("PATCH", `/v1/admin/categories/${rice.id}`, {
      tagline: { en: "Rice" },
    });
    expect((await detail(rice.id)).richDescription).toEqual({
      en: before?.en,
      de: "<p>Neu</p>",
    });
  });

  it("removes with null or a text without a visible character", async () => {
    expect(
      (await patch(rice.id, { de: null })).category.richDescription,
    ).toEqual({ en: expect.any(String), de: null });
    expect(
      (await patch(rice.id, { en: "<p> &nbsp;</p>" })).category,
    ).toMatchObject({
      richDescription: null,
      hasRichDescription: { en: false, de: false },
    });
    expect((await patch(basmati.id, null)).category.richDescription).toBeNull();
    expect(storedOf(basmati.id)).toBeUndefined();
  });

  it("stores the cleaned text, and answers it", async () => {
    const answer = await patch(flour.id, {
      en: '<h1 style="color:red">Flour</h1><script>alert(1)</script><p onclick="x()">Fine <b>wheat</b> <a href="javascript:alert(1)">flour</a></p>',
    });
    expect(answer.category.richDescription?.en).toBe(
      "<h2>Flour</h2><p>Fine <strong>wheat</strong> flour</p>",
    );
  });

  it("takes a description when a category is made", async () => {
    const made = await api.request<{ category: CategoryDetail }>(
      "POST",
      "/v1/admin/categories",
      { name: { en: "Oils" }, richDescription: { en: "<p>Oils and ghee</p>" } },
    );
    expect(made.category.richDescription).toEqual({
      en: "<p>Oils and ghee</p>",
      de: null,
    });
    expect(made.category.hasRichDescription).toEqual({ en: true, de: false });
  });

  it("refuses more than 50,000 characters per language, and anything that is no text", async () => {
    await expect(
      patch(flour.id, { en: `<p>${"a".repeat(49_994)}</p>` }),
    ).rejects.toThrow(/answered 400.*VALIDATION_FAILED.*richDescription\.en/);
    await expect(patch(flour.id, { de: 5 })).rejects.toThrow(
      /answered 400.*richDescription\.de/,
    );
    await expect(patch(flour.id, "text")).rejects.toThrow(/answered 400/);
    await expect(patch(flour.id, { fr: "<p>x</p>" })).rejects.toThrow(
      /answered 400/,
    );
    expect(storedOf(flour.id)).toBeUndefined();
    // Exactly 50,000 fit.
    await patch(flour.id, { en: `<p>${"a".repeat(49_993)}</p>` });
    expect(storedOf(flour.id)?.en).toHaveLength(50_000);
  });
});
