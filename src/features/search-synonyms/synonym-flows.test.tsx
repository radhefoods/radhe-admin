// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { SearchSynonym, SearchSynonymList } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { NAMES_RULE } from "./synonym-schema";
import { SynonymsView } from "./synonyms-view";

const BASE = "/v1/admin/search/synonyms";
const PATH = "/catalogue/search-synonyms";

let api: TestApi;
let list: SearchSynonymList;

const writes = () => api.calls.filter((call) => call.method !== "GET");
const load = () => api.request<SearchSynonymList>("GET", BASE);

/** The group of the demo data that carries this name. */
const withName = (name: string): SearchSynonym => {
  const found = list.items.find((entry) => entry.terms.includes(name));
  if (!found) throw new Error(`No group with "${name}" in the demo data`);
  return found;
};

/** The rows of "Your groups" once they are loaded, without the header. */
const rows = async () => {
  const table = await waitFor(() => {
    const found = screen.getByRole("table", { name: "Your groups" });
    expect(found).toHaveAttribute("aria-busy", "false");
    return found;
  });
  return within(table).getAllByRole("row").slice(1);
};

const openForm = async (
  user: ReturnType<typeof renderPanel>["user"],
): Promise<HTMLElement> => {
  await rows();
  await user.click(screen.getByRole("button", { name: "Add group" }));
  return screen.findByRole("dialog");
};

const namesField = (dialog: HTMLElement) =>
  within(dialog).getByLabelText("Names");

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  list = await load();
  api.calls.length = 0;
});

describe("the mock API keeps the rules of the API (38)", () => {
  it("answers the groups of the admin, the newest first, and the built-in ones without an id", () => {
    expect(list.items.length).toBeGreaterThanOrEqual(2);
    const created = list.items.map((entry) => entry.createdAt);
    expect(created).toEqual([...created].sort().reverse());
    expect(list.builtIn.length).toBeGreaterThan(0);
    for (const group of list.builtIn) {
      expect(Object.keys(group)).toEqual(["terms"]);
    }
  });

  it("keeps the names trimmed, in lower case, with single spaces and each once", async () => {
    const { synonym } = await api.request<{ synonym: SearchSynonym }>(
      "POST",
      BASE,
      { terms: ["Poha", "poha ", "Thin   Poha", "CHIVDA"] },
    );
    expect(synonym.terms).toEqual(["poha", "thin poha", "chivda"]);
    expect(synonym.note).toBeNull();
    expect(synonym.isActive).toBe(true);
    expect((await load()).items[0]?.id).toBe(synonym.id);
  });

  it("refuses one name, 21 names and a name of one character as a validation problem", async () => {
    const many = Array.from({ length: 21 }, (_, index) => `name ${index}`);
    for (const terms of [["poha"], many, ["poha", "a"]]) {
      await expect(api.request("POST", BASE, { terms })).rejects.toThrow(
        /answered 400: .*VALIDATION_FAILED/,
      );
    }
  });

  it("names the name without a letter or digit, and refuses a group left with one name", async () => {
    await expect(
      api.request("POST", BASE, { terms: ["poha", "!!"] }),
    ).rejects.toThrow(/SEARCH_SYNONYM_INVALID.*"term":"!!"/);
    await expect(
      api.request("POST", BASE, { terms: ["poha", "poha!"] }),
    ).rejects.toThrow(/SEARCH_SYNONYM_INVALID/);
  });

  it("removes the note with an empty text, and answers 404 for a group that is gone", async () => {
    const group = withName("sabudana");
    expect(group.note).not.toBeNull();
    const { synonym } = await api.request<{ synonym: SearchSynonym }>(
      "PATCH",
      `${BASE}/${group.id}`,
      { note: "" },
    );
    expect(synonym.note).toBeNull();
    expect(synonym.terms).toEqual(group.terms);
    await api.request("DELETE", `${BASE}/${group.id}`);
    await expect(
      api.request("PATCH", `${BASE}/${group.id}`, { isActive: false }),
    ).rejects.toThrow(/answered 404: .*SEARCH_SYNONYM_NOT_FOUND/);
  });

  it("lets an admin without catalog.manage read and change nothing", async () => {
    await api.signIn("viewer");
    expect((await load()).items).toHaveLength(list.items.length);
    await expect(
      api.request("POST", BASE, { terms: ["poha", "chivda"] }),
    ).rejects.toThrow(/answered 403/);
  });
});

describe("the page Search synonyms", () => {
  it("lists the groups of the admin as the API answers them, and keeps the built-in groups closed with their number", async () => {
    renderPanel(<SynonymsView />, { path: PATH });
    const shown = await rows();
    expect(shown).toHaveLength(list.items.length);
    list.items.forEach((group, index) => {
      for (const term of group.terms) {
        expect(shown[index]).toHaveTextContent(term);
      }
      expect(within(shown[index]!).getByRole("switch")).toHaveAttribute(
        "aria-checked",
        String(group.isActive),
      );
    });
    expect(shown[1]).toHaveTextContent(withName("sabudana").note!);
    expect(shown[0]).toHaveTextContent("No note");
    // The introduction and the hint of the brief.
    expect(
      screen.getByText(/also finds products that carry another name of it/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/use its field 'Search keywords' instead/),
    ).toBeInTheDocument();
    // Closed by default; the number is the API's.
    expect(
      screen.queryByRole("list", { name: "Built-in groups" }),
    ).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", {
      name: `Show ${list.builtIn.length} built-in groups`,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the built-in groups to read: chips only, nothing to change", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    await rows();
    await user.click(
      screen.getByRole("button", {
        name: `Show ${list.builtIn.length} built-in groups`,
      }),
    );
    const builtIn = screen.getByRole("list", { name: "Built-in groups" });
    const groups = within(builtIn).getAllByRole("list");
    expect(groups).toHaveLength(list.builtIn.length);
    expect(groups[0]).toHaveTextContent(list.builtIn[0]!.terms[0]!);
    expect(within(builtIn).queryByRole("button")).not.toBeInTheDocument();
    expect(within(builtIn).queryByRole("switch")).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Hide the built-in groups" }),
    );
    expect(
      screen.queryByRole("list", { name: "Built-in groups" }),
    ).not.toBeInTheDocument();
  });

  it("narrows both lists by a typed name, in the browser", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    await rows();
    await user.type(
      screen.getByRole("searchbox", { name: "Filter both lists by a name" }),
      "ro",
    );
    // Only "crispy roti" of the admin's groups, only "rote linsen" of the built-in ones.
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect((await rows())[0]).toHaveTextContent("crispy roti");
    const builtIn = screen.getByRole("list", { name: "Built-in groups" });
    const groups = within(builtIn).getAllByRole("list");
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveTextContent("rote linsen");
    expect(
      screen.getByText(`1 of ${list.builtIn.length} with this name`),
    ).toBeInTheDocument();
    // Nothing was asked of the API for it.
    expect(api.calls.filter((call) => call.path !== BASE)).toEqual([]);
  });

  it("adds a group: Enter and a comma add names, and the list shows what the API answers", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    const dialog = await openForm(user);
    const names = namesField(dialog);
    expect(within(dialog).getByText("0 of 20")).toBeInTheDocument();
    await user.type(names, "Poha Flakes{Enter}");
    await user.type(names, "Chivda,");
    // The same name in other capitals is not taken twice.
    await user.type(names, "CHIVDA{Enter}");
    expect(within(dialog).getByText("2 of 20")).toBeInTheDocument();
    await user.type(
      within(dialog).getByLabelText(/^Note/),
      "Asked for by both names",
    );
    expect(
      within(dialog).getByRole("switch", { name: "Active" }),
    ).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Add group" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: BASE,
          body: {
            terms: ["Poha Flakes", "Chivda"],
            note: "Asked for by both names",
            isActive: true,
          },
        },
      ]),
    );
    expect(await screen.findByText("Group added")).toBeInTheDocument();
    expect(
      screen.getByText("The shop finds by it within about ten seconds."),
    ).toBeInTheDocument();
    // The newest first, in the spelling of the API.
    await waitFor(async () =>
      expect((await rows())[0]).toHaveTextContent("poha flakes"),
    );
    const first = (await rows())[0]!;
    expect(first).toHaveTextContent("chivda");
    expect(first).not.toHaveTextContent("Poha Flakes");
    expect(first).toHaveTextContent("Asked for by both names");
  });

  it("refuses one name and a name of one character in the form, without asking the API", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    const dialog = await openForm(user);
    const names = namesField(dialog);
    await user.type(names, "poha{Enter}");
    await user.click(within(dialog).getByRole("button", { name: "Add group" }));
    expect(await within(dialog).findByText(NAMES_RULE)).toBeInTheDocument();
    expect(NAMES_RULE).toBe(
      "A group needs 2 to 20 names of 2 to 60 characters.",
    );
    await user.type(names, "a{Enter}");
    expect(within(dialog).getByText("2 of 20")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add group" }));
    expect(await within(dialog).findByText(NAMES_RULE)).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("shows the count and refuses the 21st name", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    const dialog = await openForm(user);
    const names = namesField(dialog);
    const typed = Array.from({ length: 21 }, (_, index) => `name ${index + 1}`);
    fireEvent.paste(names, {
      clipboardData: { getData: () => typed.join(", ") },
    });
    expect(await within(dialog).findByText("20 of 20")).toBeInTheDocument();
    expect(within(dialog).getByText("name 20")).toBeInTheDocument();
    expect(within(dialog).queryByText("name 21")).not.toBeInTheDocument();
    expect(names).toBeDisabled();
    expect(names).toHaveAttribute(
      "placeholder",
      "20 of 20: remove one to add another",
    );
  });

  it("shows the reason of the API at the names: a name without a letter or digit, and fewer than two different names", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    const dialog = await openForm(user);
    const names = namesField(dialog);
    await user.type(names, "poha{Enter}!!{Enter}");
    await user.click(within(dialog).getByRole("button", { name: "Add group" }));
    expect(
      await within(dialog).findByText("'!!' has no letter or digit."),
    ).toBeInTheDocument();
    expect(names).toHaveAttribute("aria-invalid", "true");
    // Two spellings the search reads as one name.
    await user.click(
      within(dialog).getByRole("button", { name: "Remove the name !!" }),
    );
    await user.type(names, "poha!{Enter}");
    await user.click(within(dialog).getByRole("button", { name: "Add group" }));
    expect(
      await within(dialog).findByText(
        "A group needs at least two different names.",
      ),
    ).toBeInTheDocument();
    // Nothing was saved, the dialog is still open.
    expect((await load()).items).toHaveLength(list.items.length);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("hints at a name that already stands in a built-in group, and still saves", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    const dialog = await openForm(user);
    const names = namesField(dialog);
    const chana = list.builtIn.find((group) => group.terms.includes("chana"))!;
    await user.type(names, "Chana{Enter}");
    expect(within(dialog).getByRole("status")).toHaveTextContent(
      `'Chana' is already in a built-in group with: ${chana.terms
        .filter((term) => term !== "chana")
        .join(", ")}.`,
    );
    await user.type(names, "safed chana{Enter}");
    await user.click(within(dialog).getByRole("button", { name: "Add group" }));
    // A hint, not an error: the API saved it.
    await waitFor(async () =>
      expect((await load()).items[0]?.terms).toEqual(["chana", "safed chana"]),
    );
  });

  it("edits a group with the same form: only what changed is sent, and an empty note removes it", async () => {
    const group = withName("sabudana");
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    await rows();
    await user.click(
      screen.getByRole("button", { name: "Edit the group sabudana, sago" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("4 of 20")).toBeInTheDocument();
    const note = within(dialog).getByLabelText(/^Note/);
    expect(note).toHaveValue(group.note);
    await user.clear(note);
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        { method: "PATCH", path: `${BASE}/${group.id}`, body: { note: "" } },
      ]),
    );
    expect(await screen.findByText("Group saved")).toBeInTheDocument();
    await waitFor(async () =>
      expect((await rows())[1]).toHaveTextContent("No note"),
    );
  });

  it("says that nothing changed, without a request", async () => {
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    await rows();
    await user.click(
      screen.getByRole("button", { name: "Edit the group sabudana, sago" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    expect(await screen.findByText("Nothing changed")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("switches a group on and off from the list", async () => {
    const group = withName("khakhra");
    expect(group.isActive).toBe(false);
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    await rows();
    const name = "The group khakhra, khakra is active";
    await user.click(screen.getByRole("switch", { name }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/${group.id}`,
          body: { isActive: true },
        },
      ]),
    );
    expect(await screen.findByText("Group switched on")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("switch", { name })).toBeChecked(),
    );
    await user.click(screen.getByRole("switch", { name }));
    expect(await screen.findByText("Group switched off")).toBeInTheDocument();
    expect(
      screen.getByText(
        "The shop stops finding by it within about ten seconds.",
      ),
    ).toBeInTheDocument();
  });

  it("deletes a group after a confirmation", async () => {
    const group = withName("khakhra");
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    await rows();
    await user.click(
      screen.getByRole("button", { name: "Delete the group khakhra, khakra" }),
    );
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(group.terms.join(", "));
    expect(writes()).toEqual([]);
    await user.click(
      within(confirm).getByRole("button", { name: "Delete the group" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        { method: "DELETE", path: `${BASE}/${group.id}`, body: undefined },
      ]),
    );
    expect(await screen.findByText("Group deleted")).toBeInTheDocument();
    await waitFor(async () =>
      expect(await rows()).toHaveLength(list.items.length - 1),
    );
  });

  it("says that a group no longer exists and loads the list again", async () => {
    const group = withName("khakhra");
    const { user } = renderPanel(<SynonymsView />, { path: PATH });
    await rows();
    // Another admin deletes it meanwhile.
    await api.request("DELETE", `${BASE}/${group.id}`);
    await user.click(
      screen.getByRole("switch", {
        name: "The group khakhra, khakra is active",
      }),
    );
    expect(
      await screen.findByText("This group no longer exists."),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await rows()).toHaveLength(list.items.length - 1),
    );
  });

  it("shows the empty list with the sentence of the brief", async () => {
    for (const group of list.items) {
      await api.request("DELETE", `${BASE}/${group.id}`);
    }
    renderPanel(<SynonymsView />, { path: PATH });
    expect(await screen.findByText("No groups yet")).toBeInTheDocument();
    expect(
      screen.getByText("The built-in groups below are always active."),
    ).toBeInTheDocument();
  });

  it("lets an admin with catalog.read only see both lists and change nothing", async () => {
    const { user } = renderPanel(<SynonymsView />, {
      path: PATH,
      permissions: ["catalog.read"],
    });
    expect(await rows()).toHaveLength(list.items.length);
    for (const toggle of screen.getAllByRole("switch")) {
      expect(toggle).toBeDisabled();
    }
    expect(
      screen.queryByRole("button", { name: /^Edit the group/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Delete the group/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add group" })).toBeDisabled();
    await user.click(
      screen.getByRole("button", {
        name: `Show ${list.builtIn.length} built-in groups`,
      }),
    );
    expect(
      within(
        screen.getByRole("list", { name: "Built-in groups" }),
      ).getAllByRole("list"),
    ).toHaveLength(list.builtIn.length);
    expect(writes()).toEqual([]);
  });

  it("asks nothing and shows the permission notice without catalog.read", async () => {
    renderPanel(<SynonymsView />, { path: PATH, permissions: ["orders.read"] });
    expect(
      await screen.findByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(api.calls).toEqual([]);
  });
});
