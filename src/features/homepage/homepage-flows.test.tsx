// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  HomepageOverview,
  HomepagePreview,
  HomepageSection,
  HomepageSectionDetail,
  ProductEntry,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { HomepageView } from "./homepage-view";
import { SWITCH_TEXT } from "./rules";

let api: TestApi;
let sections: HomepageSection[];

const READ_ONLY = ["catalog.read"];
const BASE = "/v1/admin/homepage";
const PREVIEW = "/catalogue/homepage?tab=preview";
const TAG_SWITCH = "Show the Bestseller tag on these products";

/** The requests that change something. */
const writes = () => api.calls.filter((call) => call.method !== "GET");
/** The addresses the preview was read at. */
const previews = () =>
  api.calls
    .filter((call) => call.path.startsWith(`${BASE}/preview`))
    .map((call) => call.path);

/** A section of the demo data by its English heading. */
function section(title: string): HomepageSection {
  const found = sections.find((entry) => entry.title.en === title);
  if (!found) throw new Error(`No section "${title}" in the demo data`);
  return found;
}

const stored = (id: string) =>
  api.mock.db().homepageSections.find((entry) => entry.id === id);

async function detail(title: string): Promise<HomepageSectionDetail> {
  const answer = await api.request<{ section: HomepageSectionDetail }>(
    "GET",
    `${BASE}/sections/${section(title).id}`,
  );
  return answer.section;
}

function field<T extends HTMLElement = HTMLInputElement>(name: string): T {
  const found = document.querySelector<T>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

const optionsOf = (name: string) =>
  [...field<HTMLSelectElement>(name).options].map((option) => option.text);

const rows = async () =>
  within(
    await screen.findByRole("list", { name: "Sections in display order" }),
  ).getAllByRole("listitem");

type User = ReturnType<typeof renderPanel>["user"];

async function actionsFor(user: User, name: string, action: string) {
  await user.click(
    await screen.findByRole("button", { name: `Actions for ${name}` }),
  );
  await user.click(await screen.findByRole("menuitem", { name: action }));
}

/** Opens the entry board of a manual section and answers its rows. */
async function board(user: User, title: string) {
  await actionsFor(user, title, "Entries");
  const dialog = await screen.findByRole("dialog");
  const list = await within(dialog).findByRole("list", {
    name: `Entries of ${title} in display order`,
  });
  return {
    dialog,
    entries: () => within(list).getAllByRole("listitem"),
  };
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  sections = (await api.request<HomepageOverview>("GET", BASE)).sections;
  api.calls.length = 0;
});

describe("the sections of the homepage", () => {
  it("shows the notice while the page is off, and every section in order with its content, status and switch", async () => {
    renderPanel(<HomepageView />);
    const items = await rows();
    expect(items.map((item) => item.textContent)).toEqual(
      sections.map((entry) => expect.stringContaining(entry.title.en)),
    );
    expect(
      screen.getByText("The homepage is switched off"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Show these sections in the shop" }),
    ).not.toBeChecked();
    expect(screen.getAllByText(SWITCH_TEXT)[0]).toBeInTheDocument();

    // Categories picked by hand: how many, and how many of them are shown.
    const top = items[0]!;
    expect(top).toHaveTextContent("Top-Kategorien");
    expect(top).toHaveTextContent("Categories · Picked by hand");
    expect(top).toHaveTextContent("5 entries picked, up to 6 shown");
    expect(within(top).getAllByText("Live")[0]).toBeInTheDocument();
    expect(
      within(top).getByRole("switch", {
        name: "Top Categories is switched on",
      }),
    ).toBeChecked();

    // The layout stands beside type and source.
    expect(top).toHaveTextContent("Categories · Picked by hand · Full Grid");
    expect(items[1]).toHaveTextContent(
      "Products · Bestsellers · Horizontal Scroll",
    );

    // A section that follows the catalogue has no number of entries.
    const deals = items[2]!;
    expect(deals).toHaveTextContent("Products · Deals");
    expect(deals).toHaveTextContent("Follows the catalogue, up to 8 shown");
    expect(deals).not.toHaveTextContent("picked");

    const brands = items[4]!;
    expect(brands).toHaveTextContent("Brands · Picked by hand");
    expect(within(brands).getAllByText("Inactive")[0]).toBeInTheDocument();
    expect(
      within(brands).getByRole("switch", {
        name: "Featured Brands is switched on",
      }),
    ).not.toBeChecked();

    // The category a section follows is named.
    const winter = items[5]!;
    expect(winter).toHaveTextContent("Products · Spices");
    expect(within(winter).getAllByText("Scheduled")[0]).toBeInTheDocument();
    expect(winter).toHaveTextContent(/^.*From .* until .*$/);

    expect(within(items[6]!).getAllByText("Expired")[0]).toBeInTheDocument();
    expect(screen.getByText(/7 sections of 100, 4 live\./)).toBeInTheDocument();
  });

  it("asks before switching the homepage on, and switches it off at once", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const toggle = screen.getByRole("switch", {
      name: "Show these sections in the shop",
    });
    await user.click(toggle);
    const confirm = await screen.findByRole("alertdialog");
    expect(
      within(confirm).getByRole("heading", { name: "Switch the homepage on?" }),
    ).toBeInTheDocument();
    expect(confirm).toHaveTextContent(SWITCH_TEXT);
    expect(confirm).toHaveTextContent("4 of 7");
    expect(writes()).toEqual([]);

    await user.click(
      within(confirm).getByRole("button", { name: "Switch the homepage on" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        { method: "PUT", path: `${BASE}/status`, body: { enabled: true } },
      ]),
    );
    expect(
      await screen.findByText("The homepage is switched on"),
    ).toBeInTheDocument();
    await waitFor(() => expect(toggle).toBeChecked());
    expect(
      screen.queryByText("The homepage is switched off"),
    ).not.toBeInTheDocument();
    expect(api.mock.db().homepageSettings.enabled).toBe(true);

    // Off needs no question: the built-in homepage is back.
    api.calls.length = 0;
    await user.click(toggle);
    await waitFor(() =>
      expect(writes()).toEqual([
        { method: "PUT", path: `${BASE}/status`, body: { enabled: false } },
      ]),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(api.mock.db().homepageSettings.enabled).toBe(false);
  });

  it("keeps the homepage off when the admin decides against it", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(
      screen.getByRole("switch", { name: "Show these sections in the shop" }),
    );
    const confirm = await screen.findByRole("alertdialog");
    await user.click(
      within(confirm).getByRole("button", { name: "Keep it off" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toEqual([]);
    expect(api.mock.db().homepageSettings.enabled).toBe(false);
  });

  it("switches a section on and off and says what the shop does", async () => {
    const { user } = renderPanel(<HomepageView />);
    await user.click(
      await screen.findByRole("switch", {
        name: "Featured Brands is switched on",
      }),
    );
    const brands = section("Featured Brands");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${brands.id}`,
          body: { isActive: true },
        },
      ]),
    );
    expect(
      await screen.findByText("Featured Brands is switched on"),
    ).toBeInTheDocument();
    // The page itself is off: a live section waits for it.
    expect(
      screen.getByText(
        "It is live: the shop shows it once the homepage is switched on.",
      ),
    ).toBeInTheDocument();
    expect(stored(brands.id)?.isActive).toBe(true);
    await waitFor(() =>
      expect(screen.getByText(/7 sections of 100, 5 live\./)).toBeVisible(),
    );
  });

  it("moves a section with the menu and sends every section in the new order", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const ids = sections.map((entry) => entry.id);
    await actionsFor(user, "Top Categories", "Move down");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/sections/order`,
          body: { orderedIds: [ids[1], ids[0], ...ids.slice(2)] },
        },
      ]),
    );
    // The list follows at once, and the API agrees.
    const items = await rows();
    expect(items[0]).toHaveTextContent("Bestsellers");
    expect(items[1]).toHaveTextContent("Top Categories");
    expect(stored(ids[0]!)?.sortOrder).toBe(1);
    expect(stored(ids[1]!)?.sortOrder).toBe(0);
  });

  it("tells the admin when the sections changed in the meantime and loads them again", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    // Another admin added a section: the order the panel knows is incomplete.
    const copy = stored(section("Diwali picks").id)!;
    api.mock.db().homepageSections.push({
      ...copy,
      id: "66f3aaaaaaaaaaaaaaaaaaaa",
      title: { en: "Added elsewhere" },
      sortOrder: 7,
    });
    await actionsFor(user, "Top Categories", "Move down");
    expect(
      await screen.findByText(
        "The sections changed in the meantime. The list was loaded again.",
      ),
    ).toBeInTheDocument();
    await waitFor(async () => expect(await rows()).toHaveLength(8));
    const items = await rows();
    expect(items[0]).toHaveTextContent("Top Categories");
    expect(items[7]).toHaveTextContent("Added elsewhere");
  });

  it("deletes a section only after a confirmation", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Diwali picks", "Delete");
    const confirm = await screen.findByRole("alertdialog");
    expect(
      within(confirm).getByRole("heading", { name: "Delete Diwali picks?" }),
    ).toBeInTheDocument();
    expect(confirm).toHaveTextContent("Expired");
    expect(confirm).toHaveTextContent("3 entries");
    expect(writes()).toEqual([]);
    await user.click(
      within(confirm).getByRole("button", { name: "Delete the section" }),
    );
    const diwali = section("Diwali picks");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "DELETE",
          path: `${BASE}/sections/${diwali.id}`,
          body: undefined,
        },
      ]),
    );
    expect(stored(diwali.id)).toBeUndefined();
    await waitFor(async () => expect(await rows()).toHaveLength(6));
    expect(await screen.findByText("Section deleted")).toBeInTheDocument();
  });

  it("blocks a new section when the homepage holds 100 already", async () => {
    const db = api.mock.db();
    const copy = stored(section("Diwali picks").id)!;
    for (let index = db.homepageSections.length; index < 100; index += 1) {
      db.homepageSections.push({
        ...copy,
        id: `66f3${String(index).padStart(20, "0")}`,
        title: { en: `Section ${index + 1}` },
        sortOrder: index,
      });
    }
    renderPanel(<HomepageView />);
    expect(await rows()).toHaveLength(100);
    expect(screen.getByRole("button", { name: "New section" })).toBeDisabled();
    expect(
      screen.getByLabelText(
        "The homepage holds 100 sections at most. Delete one first.",
      ),
    ).toBeInTheDocument();
  }, 90_000);

  it("offers the first section while there is none", async () => {
    api.mock.db().homepageSections.length = 0;
    const { user } = renderPanel(<HomepageView />);
    expect(await screen.findByText("No section yet")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Create the first section" }),
    );
    expect(
      await within(await screen.findByRole("dialog")).findByText("New section"),
    ).toBeInTheDocument();
  });

  it("keeps every change away from an admin without catalog.manage", async () => {
    const { user } = renderPanel(<HomepageView />, { permissions: READ_ONLY });
    const items = await rows();
    expect(items).toHaveLength(7);
    expect(
      screen.getByRole("switch", { name: "Show these sections in the shop" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Top Categories is switched on" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /^Actions for/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New section" })).toBeDisabled();
    // Nothing to drag: the handles are not offered.
    expect(
      screen.queryByRole("button", { name: /^Move .*, place/ }),
    ).not.toBeInTheDocument();

    // The entries can be looked at: nothing to add, move or remove.
    await user.click(
      screen.getAllByRole("button", { name: /^Entries of Trending now/ })[0]!,
    );
    const dialog = await screen.findByRole("dialog");
    const list = await within(dialog).findByRole("list", {
      name: "Entries of Trending now in display order",
    });
    expect(within(list).getAllByRole("listitem")).toHaveLength(9);
    expect(
      within(dialog).queryByRole("button", { name: /^Add a/ }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /^Remove / }),
    ).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    // The form shows the section; it cannot be saved.
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Bestsellers" }));
    const form = await screen.findByRole("dialog");
    expect(field("title.en")).toBeDisabled();
    // The layout can be read, not chosen.
    expect(
      within(form).getByRole("radio", { name: "Horizontal Scroll" }),
    ).toBeChecked();
    expect(
      within(form).getByRole("radio", { name: "Full Grid" }),
    ).toBeDisabled();
    expect(
      within(form).getByRole("button", { name: "Save changes" }),
    ).toBeDisabled();
    expect(writes()).toEqual([]);
  });
});

describe("the form of a section", () => {
  it("offers the sources of the type, and the fields of the source", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(screen.getByRole("button", { name: "New section" }));
    const dialog = await screen.findByRole("dialog");

    // Products picked by hand, as a start.
    expect(optionsOf("type")).toEqual(["Products", "Categories", "Brands"]);
    expect(optionsOf("source")).toEqual([
      "Picked by hand",
      "Bestsellers",
      "Deals",
      "New arrivals",
      "Featured products",
      "One category",
    ]);
    expect(document.querySelector('[name="salesPeriodDays"]')).toBeNull();
    expect(document.querySelector('[name="categoryId"]')).toBeNull();
    expect(
      within(dialog).getByRole("switch", {
        name: "Leave out what cannot be ordered",
      }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      "The products and pack sizes you pick, in your order.",
    );

    // Bestsellers count the sales of a number of days.
    await user.selectOptions(field("source"), "bestsellers");
    expect(field("salesPeriodDays")).toHaveValue("30");
    expect(dialog).toHaveTextContent(
      "Follows the catalogue: the products that sold most in the last 30 days, most units first.",
    );
    expect(dialog).toHaveTextContent("It has no entry list");

    await user.selectOptions(field("source"), "deals");
    expect(document.querySelector('[name="salesPeriodDays"]')).toBeNull();
    expect(dialog).toHaveTextContent(
      "Follows the catalogue: the products reduced now, the largest reduction first.",
    );

    // One category needs its category.
    await user.selectOptions(field("source"), "category");
    expect(optionsOf("categoryId")).toEqual(
      expect.arrayContaining(["Choose a category", "Spices"]),
    );

    // Categories: other sources, and nothing about what cannot be ordered.
    await user.selectOptions(field("type"), "categories");
    await waitFor(() => expect(field("source")).toHaveValue("manual"));
    expect(optionsOf("source")).toEqual([
      "Picked by hand",
      "Main categories",
      "All categories",
    ]);
    expect(document.querySelector('[name="categoryId"]')).toBeNull();
    expect(
      within(dialog).queryByRole("switch", {
        name: "Leave out what cannot be ordered",
      }),
    ).not.toBeInTheDocument();

    // Brands are picked by hand only.
    await user.selectOptions(field("type"), "brands");
    expect(optionsOf("source")).toEqual(["Picked by hand"]);

    // "See all" has an address only when it is offered.
    expect(document.querySelector('[name="seeAllUrl"]')).toBeNull();
    await user.click(
      within(dialog).getByRole("switch", { name: "Offer “See all”" }),
    );
    expect(field("seeAllUrl")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("creates a section that follows a category with the fields of its source", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(screen.getByRole("button", { name: "New section" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(field("title.en"), "From the spice shelf");
    await user.type(field("title.de"), "Aus dem Gewürzregal");
    await user.selectOptions(field("source"), "category");
    const spices = api.mock
      .db()
      .categories.find((entry) => entry.name.en === "Spices")!;
    await user.selectOptions(field("categoryId"), spices.id);
    await user.clear(field("maxItems"));
    await user.type(field("maxItems"), "12");
    await user.click(
      within(dialog).getByRole("switch", { name: "Offer “See all”" }),
    );
    fireEvent.change(field("startsAt"), {
      target: { value: "2027-01-10T08:00" },
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Create the section" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/sections`,
          body: {
            title: { en: "From the spice shelf", de: "Aus dem Gewürzregal" },
            type: "products",
            source: "category",
            categoryId: spices.id,
            maxItems: 12,
            displayLayout: "horizontal_scroll",
            bestsellerTag: false,
            hideSoldOut: false,
            showSeeAll: true,
            isActive: false,
            startsAt: "2027-01-10T08:00:00+01:00",
          },
        },
      ]),
    );
    expect(
      await screen.findByText("From the spice shelf created"),
    ).toBeInTheDocument();
    // It follows the catalogue: no entry board opens, the list has it last.
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    const items = await rows();
    expect(items).toHaveLength(8);
    expect(items[7]).toHaveTextContent("From the spice shelf");
    expect(items[7]).toHaveTextContent("Products · Spices");
  });

  it("preselects Horizontal Scroll, offers both layouts to every type, and creates with the chosen one", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(screen.getByRole("button", { name: "New section" }));
    const dialog = await screen.findByRole("dialog");
    const layouts = within(dialog).getByRole("radiogroup", {
      name: "Display layout",
    });
    const row = within(layouts).getByRole("radio", {
      name: "Horizontal Scroll",
    });
    const grid = within(layouts).getByRole("radio", { name: "Full Grid" });
    expect(within(layouts).getAllByRole("radio")).toHaveLength(2);
    expect(row).toBeChecked();
    expect(row).toHaveAccessibleDescription(
      "One row with arrows; moves one card per click.",
    );
    expect(grid).toHaveAccessibleDescription(
      "All items at once in several rows, without arrows.",
    );

    // Every type and source offers both; a chosen layout stays through a change of type.
    await user.click(grid);
    for (const type of ["categories", "brands", "products"]) {
      await user.selectOptions(field("type"), type);
      expect(within(layouts).getAllByRole("radio")).toHaveLength(2);
      expect(grid).toBeChecked();
    }
    await user.selectOptions(field("source"), "deals");
    expect(grid).toBeChecked();

    await user.type(field("title.en"), "This week's offers");
    await user.click(
      within(dialog).getByRole("button", { name: "Create the section" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/sections`,
          body: {
            title: { en: "This week's offers" },
            type: "products",
            source: "deals",
            maxItems: 8,
            displayLayout: "full_grid",
            bestsellerTag: false,
            hideSoldOut: false,
            showSeeAll: false,
            isActive: false,
          },
        },
      ]),
    );
    const items = await rows();
    await waitFor(() =>
      expect(items[7]).toHaveTextContent("Products · Deals · Full Grid"),
    );
  });

  it("shows the stored layout of a section and saves a change of it alone", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Top Categories", "Edit");
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("radio", { name: "Full Grid" }),
    ).toBeChecked();
    await user.click(
      within(dialog).getByRole("radio", { name: "Horizontal Scroll" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    const top = section("Top Categories");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${top.id}`,
          body: { displayLayout: "horizontal_scroll" },
        },
      ]),
    );
    // Nothing else of the section changed.
    expect(stored(top.id)).toMatchObject({
      displayLayout: "horizontal_scroll",
      maxItems: top.maxItems,
      items: top.items,
      isActive: top.isActive,
      showSeeAll: top.showSeeAll,
      sortOrder: top.sortOrder,
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect((await rows())[0]).toHaveTextContent(
      "Categories · Picked by hand · Horizontal Scroll",
    );
  });

  it("offers the Bestseller tag to a products section only, and creates with it", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(screen.getByRole("button", { name: "New section" }));
    const dialog = await screen.findByRole("dialog");
    const tag = () =>
      within(dialog).queryByRole("switch", { name: TAG_SWITCH });
    expect(tag()).not.toBeChecked();
    expect(tag()).toBeEnabled();
    for (const type of ["categories", "brands"]) {
      await user.selectOptions(field("type"), type);
      expect(tag()).not.toBeInTheDocument();
    }
    await user.selectOptions(field("type"), "products");
    await user.click(tag()!);
    expect(tag()).toBeChecked();

    // The hint under "See all" says what the shop does by itself.
    expect(
      within(dialog).getByRole("switch", { name: "Offer “See all”" }),
    ).toHaveAccessibleDescription(
      "The shop shows “View all” on every Horizontal Scroll section by itself and never on a Full Grid. Switch this on only to give “View all” an address of your own.",
    );

    await user.type(field("title.en"), "Loved by our customers");
    await user.click(
      within(dialog).getByRole("button", { name: "Create the section" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/sections`,
          body: {
            title: { en: "Loved by our customers" },
            type: "products",
            source: "manual",
            maxItems: 8,
            displayLayout: "horizontal_scroll",
            bestsellerTag: true,
            hideSoldOut: false,
            showSeeAll: false,
            isActive: false,
          },
        },
      ]),
    );
    await waitFor(() =>
      expect(
        api.mock
          .db()
          .homepageSections.find(
            (entry) => entry.title.en === "Loved by our customers",
          ),
      ).toMatchObject({ bestsellerTag: true }),
    );
  });

  it("shows the stored Bestseller tag of a section and saves a change of it alone", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Deals & Offers", "Edit");
    const dialog = await screen.findByRole("dialog");
    const tag = within(dialog).getByRole("switch", { name: TAG_SWITCH });
    expect(tag).not.toBeChecked();
    await user.click(tag);
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    const deals = section("Deals & Offers");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${deals.id}`,
          body: { bestsellerTag: true },
        },
      ]),
    );
    expect(stored(deals.id)).toMatchObject({
      bestsellerTag: true,
      hideSoldOut: deals.hideSoldOut,
      showSeeAll: deals.showSeeAll,
      maxItems: deals.maxItems,
    });

    // A categories section has no such switch.
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await actionsFor(user, "Top Categories", "Edit");
    const other = await screen.findByRole("dialog");
    expect(
      within(other).queryByRole("switch", { name: TAG_SWITCH }),
    ).not.toBeInTheDocument();
  });

  it("goes on to the entries after creating a section picked by hand", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(screen.getByRole("button", { name: "New section" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(field("title.en"), "Our brands");
    await user.selectOptions(field("type"), "brands");
    await user.click(
      within(dialog).getByRole("button", { name: "Create the section" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/sections`,
          body: {
            title: { en: "Our brands" },
            type: "brands",
            source: "manual",
            maxItems: 8,
            displayLayout: "horizontal_scroll",
            showSeeAll: false,
            isActive: false,
          },
        },
      ]),
    );
    const next = await screen.findByRole("dialog", {
      name: "Entries of Our brands",
    });
    expect(next).toHaveTextContent("No brand is picked yet.");
    expect(
      within(next).getByRole("button", { name: "Add a brand" }),
    ).toBeEnabled();
  });

  it("keeps the type fixed and saves only what changed", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Bestsellers", "Edit");
    const dialog = await screen.findByRole("dialog");
    expect(document.querySelector('[name="type"]')).toBeNull();
    expect(dialog).toHaveTextContent("Fixed since the section was created.");
    expect(field("title.de")).toHaveValue("Bestseller");
    expect(field("salesPeriodDays")).toHaveValue("30");

    await user.clear(field("salesPeriodDays"));
    await user.type(field("salesPeriodDays"), "14");
    await user.click(
      within(dialog).getByRole("switch", {
        name: "Leave out what cannot be ordered",
      }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    const bestsellers = section("Bestsellers");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${bestsellers.id}`,
          body: { salesPeriodDays: 14, hideSoldOut: true },
        },
      ]),
    );
    expect(await screen.findByText("Bestsellers saved")).toBeInTheDocument();
    expect(stored(bestsellers.id)).toMatchObject({
      salesPeriodDays: 14,
      hideSoldOut: true,
      type: "products",
    });
  });

  it("shows the Bestseller tag on and locked for the source Bestsellers, and keeps the stored switch", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Bestsellers", "Edit");
    const dialog = await screen.findByRole("dialog");
    const tag = () => within(dialog).getByRole("switch", { name: TAG_SWITCH });
    expect(tag()).toBeChecked();
    expect(tag()).toBeDisabled();
    expect(tag()).toHaveAccessibleDescription(
      "Always on for the source “Bestsellers”.",
    );
    // Another source: the switch is the admin's again, as it was stored.
    await user.selectOptions(field("source"), "deals");
    expect(tag()).toBeEnabled();
    expect(tag()).not.toBeChecked();
    await user.selectOptions(field("source"), "bestsellers");
    expect(tag()).toBeChecked();
    expect(tag()).toBeDisabled();

    // Saving something else of the section does not send the switch.
    await user.clear(field("maxItems"));
    await user.type(field("maxItems"), "6");
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    const bestsellers = section("Bestsellers");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${bestsellers.id}`,
          body: { maxItems: 6 },
        },
      ]),
    );
    expect(stored(bestsellers.id)).toMatchObject({ bestsellerTag: false });
  });

  it("sends an emptied address and date as null", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Winter spices", "Edit");
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(field("endsAt"), { target: { value: "" } });
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    const winter = section("Winter spices");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${winter.id}`,
          body: { endsAt: null },
        },
      ]),
    );
    await waitFor(() => expect(stored(winter.id)?.endsAt).toBeNull());

    // The address of "See all", emptied.
    api.calls.length = 0;
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await actionsFor(user, "Trending now", "Edit");
    const next = await screen.findByRole("dialog");
    expect(field("seeAllUrl")).toHaveValue("/products");
    await user.clear(field("seeAllUrl"));
    await user.click(
      within(next).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${section("Trending now").id}`,
          body: { seeAllUrl: null },
        },
      ]),
    );
  });

  it("puts the API's refusal of the period at the end field", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Bestsellers", "Edit");
    const dialog = await screen.findByRole("dialog");
    // Another admin gave the section a start after this end, meanwhile.
    const bestsellers = stored(section("Bestsellers").id)!;
    bestsellers.startsAt = "2027-06-01T00:00:00.000Z";
    fireEvent.change(field("endsAt"), {
      target: { value: "2027-01-15T18:00" },
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${bestsellers.id}`,
          body: { endsAt: "2027-01-15T18:00:00+01:00" },
        },
      ]),
    );
    expect(
      await within(dialog).findByText("The end must come after the start."),
    ).toBeInTheDocument();
    expect(field("endsAt")).toHaveAccessibleDescription(
      /The end must come after the start\./,
    );
  });

  it("puts the API's refusal of a category that is gone at the category field", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await actionsFor(user, "Deals & Offers", "Edit");
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(field("source"), "category");
    const db = api.mock.db();
    const tea = db.categories.find(
      (entry) => entry.name.en === "Tea & Beverages",
    )!;
    await user.selectOptions(field("categoryId"), tea.id);
    // Deleted by another admin before the save.
    db.categories.splice(db.categories.indexOf(tea), 1);
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: `${BASE}/sections/${section("Deals & Offers").id}`,
          body: { source: "category", categoryId: tea.id },
        },
      ]),
    );
    expect(
      await within(dialog).findByText(
        "The category of the section is not in the catalogue (any more). Choose another one.",
      ),
    ).toBeInTheDocument();
    expect(field("categoryId")).toBeInvalid();
  });

  it("refuses a missing heading or category, a wrong address, a limit out of range and an end before the start, before sending", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(screen.getByRole("button", { name: "New section" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(field("source"), "category");
    await user.clear(field("maxItems"));
    await user.type(field("maxItems"), "101");
    await user.click(
      within(dialog).getByRole("switch", { name: "Offer “See all”" }),
    );
    await user.type(field("seeAllUrl"), "//other.example/page");
    fireEvent.change(field("startsAt"), {
      target: { value: "2027-02-01T10:00" },
    });
    fireEvent.change(field("endsAt"), {
      target: { value: "2027-01-01T10:00" },
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Create the section" }),
    );
    // What is wrong with a field by itself comes first.
    expect(
      await within(dialog).findByText("The English heading is required."),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/A path of the shop starting with one slash/),
    ).toBeInTheDocument();
    expect(field("maxItems")).toBeInvalid();
    expect(writes()).toEqual([]);

    // Then what does not fit together.
    await user.type(field("title.en"), "Spice shelf");
    await user.clear(field("maxItems"));
    await user.type(field("maxItems"), "100");
    await user.clear(field("seeAllUrl"));
    await user.type(field("seeAllUrl"), "/categories/spices");
    await user.click(
      within(dialog).getByRole("button", { name: "Create the section" }),
    );
    expect(
      await within(dialog).findByText(
        "Choose the category the section follows.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("The end must come after the start."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("says what an automatic section shows, and offers no entry list for it", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    await user.click(
      screen.getByRole("button", { name: "Actions for Deals & Offers" }),
    );
    expect(
      await screen.findByRole("menuitem", { name: "Edit" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Entries" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(
      "Follows the catalogue: the products reduced now, the largest reduction first. It has no entry list: the preview shows what it holds now.",
    );
  });
});

describe("the entries of a manual section", () => {
  it("lists what was picked with the note of the API, and marks what the shop leaves out", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const { dialog, entries } = await board(user, "Trending now");
    const list = entries();
    expect(list).toHaveLength(9);

    // The product itself, and one of its pack sizes, are two entries.
    expect(list[0]).toHaveTextContent("Basmati Rice");
    expect(list[0]).toHaveTextContent(
      "The product: the pack size that stands for it",
    );
    expect(list[0]).not.toHaveTextContent("Not shown");

    // Sold out, but shown: the section does not leave it out.
    expect(list[2]).toHaveTextContent("5 kg");
    expect(list[2]).toHaveTextContent("Sold out");
    expect(list[2]).not.toHaveTextContent("Not shown");

    expect(list[3]).toHaveTextContent("Paneer");
    expect(list[3]).toHaveTextContent("Not active");
    expect(list[3]).toHaveTextContent("Not shown");
    expect(list[3]!.querySelector(".opacity-55")).not.toBeNull();
    expect(list[0]!.querySelector(".opacity-55")).toBeNull();

    expect(list[4]).toHaveTextContent("Not available");
    expect(list[5]).toHaveTextContent("Pack size switched off");
    expect(list[5]).toHaveTextContent("Not shown");
    expect(list[7]).toHaveTextContent("Beyond the limit");
    expect(list[8]).toHaveTextContent("Beyond the limit");

    expect(dialog).toHaveTextContent(
      "5 of 9 entries would be shown in the shop now.",
    );
    expect(dialog).toHaveTextContent(
      "The shop shows the first 5 that can be shown, in this order.",
    );
    expect(writes()).toEqual([]);
  });

  it("names a hidden category and a brand the shop does not offer", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const categories = await board(user, "Top Categories");
    const frozen = categories.entries()[4]!;
    expect(frozen).toHaveTextContent("Frozen");
    expect(frozen).toHaveTextContent("Category hidden");
    expect(frozen).toHaveTextContent("Not shown");
    await user.click(
      within(categories.dialog).getByRole("button", { name: "Done" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    const brands = await board(user, "Featured Brands");
    const last = brands.entries()[5]!;
    expect(last).toHaveTextContent("24 Mantra");
    expect(last).toHaveTextContent("No products in the shop");
    expect(last).toHaveTextContent("Not shown");
  });

  it("removes an entry and sends the whole list that is left", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const before = (await detail("Diwali picks")).entries as ProductEntry[];
    api.calls.length = 0;
    const { dialog, entries } = await board(user, "Diwali picks");
    await user.click(
      within(dialog).getByRole("button", { name: "Remove Toor Dal" }),
    );
    const diwali = section("Diwali picks");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/sections/${diwali.id}/items`,
          body: {
            items: [
              { productId: before[0]!.productId, variantId: null },
              { productId: before[2]!.productId, variantId: null },
            ],
          },
        },
      ]),
    );
    expect(await screen.findByText("Toor Dal removed")).toBeInTheDocument();
    await waitFor(() => expect(entries()).toHaveLength(2));
    expect(stored(diwali.id)?.items).toHaveLength(2);
    // The list behind the dialog counts again.
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(async () =>
      expect((await rows())[6]).toHaveTextContent("2 entries picked"),
    );
  });

  it("moves an entry and sends the whole list in the new order", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const before = (await detail("Diwali picks")).entries as ProductEntry[];
    api.calls.length = 0;
    const { dialog, entries } = await board(user, "Diwali picks");
    await user.click(
      within(dialog).getByRole("button", {
        name: "Move Rice Flour by one place",
      }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Move down" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/sections/${section("Diwali picks").id}/items`,
          body: {
            items: [before[1], before[0], before[2]].map((entry) => ({
              productId: entry!.productId,
              variantId: null,
            })),
          },
        },
      ]),
    );
    await waitFor(() => expect(entries()[0]).toHaveTextContent("Toor Dal"));
    expect(entries()[1]).toHaveTextContent("Rice Flour");
  });

  it("adds a product as itself or as one of its pack sizes, found by search", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const before = (await detail("Diwali picks")).entries as ProductEntry[];
    const toor = before[1]!.product!;
    const size = toor.variants[0]!;
    api.calls.length = 0;
    const { dialog, entries } = await board(user, "Diwali picks");
    await user.click(
      within(dialog).getByRole("button", { name: "Add a product" }),
    );
    await user.type(
      await screen.findByPlaceholderText("Name or article number"),
      "Toor",
    );
    // The product is in the section already; its pack sizes are not.
    const whole = await screen.findByRole(
      "option",
      { name: "Toor Dal: The product" },
      { timeout: 5000 },
    );
    expect(whole).toHaveAttribute("aria-disabled", "true");
    const pack = screen.getByRole("option", {
      name: `Toor Dal: ${size.packSize.label}`,
    });
    expect(pack).not.toHaveAttribute("aria-disabled", "true");
    expect(
      api.calls.some(
        (call) =>
          call.path.startsWith("/v1/admin/products?") &&
          call.path.includes("q=Toor"),
      ),
    ).toBe(true);

    await user.click(pack);
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/sections/${section("Diwali picks").id}/items`,
          body: {
            items: [
              ...before.map((entry) => ({
                productId: entry.productId,
                variantId: null,
              })),
              { productId: toor.id, variantId: size.id },
            ],
          },
        },
      ]),
    );
    await waitFor(() => expect(entries()).toHaveLength(4));
    expect(entries()[3]).toHaveTextContent("Toor Dal");
    expect(entries()[3]).toHaveTextContent(size.sku);
  });

  it("adds a category from the categories of the catalogue", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const before = (await detail("Top Categories")).entries;
    api.calls.length = 0;
    const { dialog, entries } = await board(user, "Top Categories");
    await user.click(
      within(dialog).getByRole("button", { name: "Add a category" }),
    );
    // What is in the section is ticked and cannot be picked twice.
    const flour = await screen.findByRole("option", { name: /^Flour/ });
    expect(flour).toHaveAttribute("aria-disabled", "true");
    const pantry = api.mock
      .db()
      .categories.find((entry) => entry.name.en === "Pantry")!;
    await user.click(screen.getByRole("option", { name: /^Pantry/ }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/sections/${section("Top Categories").id}/items`,
          body: {
            items: [
              ...before.map((entry) => ({
                categoryId: "categoryId" in entry ? entry.categoryId : "",
              })),
              { categoryId: pantry.id },
            ],
          },
        },
      ]),
    );
    await waitFor(() => expect(entries()).toHaveLength(6));
    // Frozen is hidden and takes no place: the sixth entry is shown.
    expect(entries()[5]).toHaveTextContent("Pantry");
    expect(entries()[5]).not.toHaveTextContent("Not shown");
  });

  it("adds a brand from the brands the products name", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const { dialog, entries } = await board(user, "Featured Brands");
    api.calls.length = 0;
    await user.click(
      within(dialog).getByRole("button", { name: "Add a brand" }),
    );
    await user.click(await screen.findByRole("option", { name: /^TRS/ }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const sent = writes()[0]!.body as { items: { brand: string }[] };
    expect(sent.items.map((item) => item.brand)).toEqual([
      "A-1",
      "Aashirvaad",
      "Amul",
      "Daawat",
      "Everest",
      "24 Mantra",
      "TRS",
    ]);
    expect(
      api.calls.some(
        (call) => call.method === "GET" && call.path === `${BASE}/brands`,
      ),
    ).toBe(false);
    await waitFor(() => expect(entries()).toHaveLength(7));
    expect(entries()[6]).toHaveTextContent("TRS");
  });

  it("asks to remove what the catalogue no longer has before anything else", async () => {
    const db = api.mock.db();
    const before = (await detail("Diwali picks")).entries as ProductEntry[];
    // The second product of the section was deleted in the catalogue.
    const gone = db.products.findIndex(
      (entry) => entry.id === before[1]!.productId,
    );
    db.products.splice(gone, 1);
    api.calls.length = 0;

    const { user } = renderPanel(<HomepageView />);
    await rows();
    const { dialog, entries } = await board(user, "Diwali picks");
    expect(entries()[1]).toHaveTextContent("Deleted product");
    expect(entries()[1]).toHaveTextContent("Deleted");
    expect(
      within(dialog).getByText(
        "An entry names something the catalogue no longer has",
      ),
    ).toBeInTheDocument();
    // The API takes no list that names it: the other actions wait.
    expect(
      within(dialog).getByRole("button", { name: "Add a product" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "Remove Rice Flour" }),
    ).toBeDisabled();

    await user.click(within(dialog).getByRole("button", { name: "Remove it" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: `${BASE}/sections/${section("Diwali picks").id}/items`,
          body: {
            items: [before[0], before[2]].map((entry) => ({
              productId: entry!.productId,
              variantId: null,
            })),
          },
        },
      ]),
    );
    await waitFor(() => expect(entries()).toHaveLength(2));
    expect(
      within(dialog).getByRole("button", { name: "Add a product" }),
    ).toBeEnabled();
  });

  it("shows the API's refusal when a product was deleted while the board was open", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    const before = (await detail("Diwali picks")).entries as ProductEntry[];
    const { dialog, entries } = await board(user, "Diwali picks");
    const db = api.mock.db();
    db.products.splice(
      db.products.findIndex((entry) => entry.id === before[2]!.productId),
      1,
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Remove Rice Flour" }),
    );
    expect(
      await screen.findByText(
        "An entry is not in the catalogue (any more): deleted in the meantime. The entries were loaded again.",
      ),
    ).toBeInTheDocument();
    // Nothing was removed; the entry that is gone is named.
    await waitFor(() =>
      expect(entries()[2]).toHaveTextContent("Deleted product"),
    );
    expect(entries()).toHaveLength(3);
    expect(
      within(dialog).getByRole("button", { name: "Remove it" }),
    ).toBeInTheDocument();
    expect(stored(section("Diwali picks").id)?.items).toHaveLength(3);
  });
});

describe("the preview", () => {
  it("opens from its tab and reads the homepage as the shop would show it", async () => {
    const { user } = renderPanel(<HomepageView />);
    await rows();
    expect(previews()).toEqual([]);
    await user.click(screen.getByRole("tab", { name: "Preview" }));
    const page = await screen.findByRole("region", {
      name: "The homepage in English",
    });
    expect(previews()).toEqual([`${BASE}/preview?locale=en&scope=all`]);
    const titles = within(page)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(titles).toEqual(sections.map((entry) => entry.title.en));
    expect(
      screen.getByText("Customers do not see this yet"),
    ).toBeInTheDocument();
  });

  it("shows the cards of each section, where See all leads, and the status of what is not live", async () => {
    renderPanel(<HomepageView />, { path: PREVIEW });
    const page = await screen.findByRole("region", {
      name: "The homepage in English",
    });

    // Categories: the hidden one is left out.
    const categories = within(page).getByRole("list", {
      name: "Top Categories: what it shows",
    });
    expect(
      within(categories)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining("Rice & Grains"),
      expect.stringContaining("Flour"),
      expect.stringContaining("Pulses"),
      expect.stringContaining("Spices"),
    ]);
    expect(categories).not.toHaveTextContent("Frozen");

    // Products: price, reduction, and what cannot be ordered.
    const trending = within(page).getByRole("list", {
      name: "Trending now: what it shows",
    });
    const cards = within(trending).getAllByRole("listitem");
    expect(cards).toHaveLength(5);
    expect(cards[0]).toHaveTextContent("Basmati Rice");
    expect(cards[0]).toHaveTextContent("1 kg");
    expect(cards[0]).toHaveTextContent("€4.99");
    expect(cards[2]).toHaveTextContent("5 kg");
    expect(cards[2]).toHaveTextContent("€19.99");
    expect(cards[2]).toHaveTextContent("−20 %");
    expect(cards[2]).toHaveTextContent("Sold out");
    expect(cards[3]).toHaveTextContent("Not available");
    expect(trending).not.toHaveTextContent("Paneer");

    // Brands with the number of products the shop offers.
    const brands = within(page).getByRole("list", {
      name: "Featured Brands: what it shows",
    });
    expect(within(brands).getAllByRole("listitem")).toHaveLength(5);
    expect(brands).not.toHaveTextContent("24 Mantra");

    // A live section carries no badge; the others carry their status.
    const cardOf = (title: string) =>
      within(page).getByRole("heading", { level: 3, name: title })
        .parentElement!.parentElement!;
    expect(cardOf("Trending now")).not.toHaveTextContent("Live");
    expect(cardOf("Trending now")).toHaveTextContent("/products");
    expect(cardOf("Deals & Offers")).toHaveTextContent(
      "See all leads to the reduced products",
    );
    expect(cardOf("Featured Brands")).toHaveTextContent("Inactive");
    expect(cardOf("Featured Brands")).not.toHaveTextContent("See all");
    expect(cardOf("Winter spices")).toHaveTextContent("Scheduled");
    expect(cardOf("Winter spices")).toHaveTextContent("Products · Spices");
    expect(cardOf("Diwali picks")).toHaveTextContent("Expired");
  });

  it("lays each section out by its layout: one row with arrows, or every item at once", async () => {
    renderPanel(<HomepageView />, { path: PREVIEW });
    const page = await screen.findByRole("region", {
      name: "The homepage in English",
    });
    const cardOf = (title: string) =>
      within(page).getByRole("heading", { level: 3, name: title })
        .parentElement!.parentElement!.parentElement!;
    const itemsOf = (title: string) =>
      within(page).getByRole("list", { name: `${title}: what it shows` });

    // Full Grid: all items at once, no arrows.
    const grid = cardOf("Top Categories");
    expect(grid).toHaveTextContent("Categories · Picked by hand · Full Grid");
    expect(itemsOf("Top Categories")).toHaveAttribute(
      "data-layout",
      "full_grid",
    );
    expect(within(grid).queryByRole("button")).not.toBeInTheDocument();

    // Horizontal Scroll: one row, an arrow at each end, reachable by keyboard.
    const row = cardOf("Trending now");
    expect(row).toHaveTextContent(
      "Products · Picked by hand · Horizontal Scroll",
    );
    expect(itemsOf("Trending now")).toHaveAttribute(
      "data-layout",
      "horizontal_scroll",
    );
    expect(itemsOf("Trending now")).toHaveAttribute("tabindex", "0");
    expect(
      within(row).getByRole("button", { name: "Trending now: one card back" }),
    ).toBeInTheDocument();
    expect(
      within(row).getByRole("button", { name: "Trending now: one card on" }),
    ).toBeInTheDocument();

    // The same items in either layout: the limit and the order are the API's.
    expect(
      within(itemsOf("Trending now")).getAllByRole("listitem"),
    ).toHaveLength(5);
    expect(
      within(itemsOf("Top Categories")).getAllByRole("listitem"),
    ).toHaveLength(4);
  });

  it("reads the preview again in German, and only what is live", async () => {
    const { user } = renderPanel(<HomepageView />, { path: PREVIEW });
    await screen.findByRole("region", { name: "The homepage in English" });
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "German" }));
    const german = await screen.findByRole("region", {
      name: "The homepage in German",
    });
    await within(german).findByRole("heading", { name: "Top-Kategorien" });
    expect(previews()).toContain(`${BASE}/preview?locale=de&scope=all`);
    expect(german).toHaveTextContent("Basmati Reis");
    // No German heading: the shop shows the English one.
    expect(
      within(german).getByRole("heading", { name: "Diwali picks" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Only what is live" }));
    await waitFor(() =>
      expect(within(german).getAllByRole("heading", { level: 3 })).toHaveLength(
        4,
      ),
    );
    expect(previews()).toContain(`${BASE}/preview?locale=de&scope=live`);
    expect(german).not.toHaveTextContent("Unsere Marken");
    expect(german).not.toHaveTextContent("Wintergewürze");
  });

  it("says that a section has nothing to show, and that none is live", async () => {
    const db = api.mock.db();
    // The only entry left names a hidden category.
    const top = stored(section("Top Categories").id)!;
    const frozen = db.categories.find((entry) => entry.name.en === "Frozen")!;
    top.items = [{ categoryId: frozen.id }];
    const { user } = renderPanel(<HomepageView />, { path: PREVIEW });
    const page = await screen.findByRole("region", {
      name: "The homepage in English",
    });
    const card = within(page).getByRole("heading", { name: "Top Categories" })
      .parentElement!.parentElement!.parentElement!;
    expect(card).toHaveTextContent("Nothing to show");

    for (const entry of db.homepageSections) entry.isActive = false;
    await user.click(screen.getByRole("switch", { name: "Only what is live" }));
    expect(await screen.findByText("No section is live")).toBeInTheDocument();
  });

  it("shows the preview to an admin who may only read", async () => {
    renderPanel(<HomepageView />, { path: PREVIEW, permissions: READ_ONLY });
    const page = await screen.findByRole("region", {
      name: "The homepage in English",
    });
    expect(within(page).getAllByRole("heading", { level: 3 })).toHaveLength(7);
    expect(writes()).toEqual([]);
  });
});

describe("the mock of the homepage calls", () => {
  const refusal = async (run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      return String(error);
    }
    throw new Error("The call was not refused");
  };

  it("answers a section with its entries, and the list without them", async () => {
    const overview = await api.request<HomepageOverview>("GET", BASE);
    expect(overview.enabled).toBe(false);
    expect(overview.sections[0]).not.toHaveProperty("entries");
    expect(overview.sections.map((entry) => entry.sortOrder)).toEqual([
      0, 1, 2, 3, 4, 5, 6,
    ]);
    const trending = await detail("Trending now");
    expect(trending.itemCount).toBe(9);
    expect(trending.entries.map((entry) => entry.issue)).toEqual([
      null,
      null,
      "sold_out",
      "inactive",
      "product_unavailable",
      "pack_size_disabled",
      null,
      "over_limit",
      "over_limit",
    ]);
  });

  it("answers the layout of every section, one row unless told otherwise, and refuses another value", async () => {
    const overview = await api.request<HomepageOverview>("GET", BASE);
    expect(overview.sections.map((entry) => entry.displayLayout)).toEqual([
      "full_grid",
      "horizontal_scroll",
      "full_grid",
      "horizontal_scroll",
      "horizontal_scroll",
      "horizontal_scroll",
      "horizontal_scroll",
    ]);
    const created = await api.request<{ section: HomepageSectionDetail }>(
      "POST",
      `${BASE}/sections`,
      { title: { en: "No layout named" }, type: "brands" },
    );
    expect(created.section.displayLayout).toBe("horizontal_scroll");
    const changed = await api.request<{ section: HomepageSectionDetail }>(
      "PATCH",
      `${BASE}/sections/${created.section.id}`,
      { displayLayout: "full_grid" },
    );
    expect(changed.section.displayLayout).toBe("full_grid");
    expect(changed.section.maxItems).toBe(created.section.maxItems);

    // The preview carries it, as the shop is answered.
    const preview = await api.request<HomepagePreview>(
      "GET",
      `${BASE}/preview`,
    );
    expect(preview.sections[0]?.displayLayout).toBe("full_grid");
    expect(preview.sections[1]?.displayLayout).toBe("horizontal_scroll");

    expect(
      await refusal(() =>
        api.request("PATCH", `${BASE}/sections/${created.section.id}`, {
          displayLayout: "carousel",
        }),
      ),
    ).toContain("VALIDATION_FAILED");
  });

  it("stores the Bestseller tag of a products section, off unless told otherwise, and refuses it on another type", async () => {
    const overview = await api.request<HomepageOverview>("GET", BASE);
    expect(
      overview.sections.every((entry) => entry.bestsellerTag === false),
    ).toBe(true);
    const created = await api.request<{ section: HomepageSectionDetail }>(
      "POST",
      `${BASE}/sections`,
      { title: { en: "Tagged" }, type: "products", bestsellerTag: true },
    );
    expect(created.section.bestsellerTag).toBe(true);
    const changed = await api.request<{ section: HomepageSectionDetail }>(
      "PATCH",
      `${BASE}/sections/${created.section.id}`,
      { bestsellerTag: false },
    );
    expect(changed.section.bestsellerTag).toBe(false);
    expect(changed.section.maxItems).toBe(created.section.maxItems);

    // Only a section of products can switch it on; `false` is accepted.
    expect(
      await refusal(() =>
        api.request("POST", `${BASE}/sections`, {
          title: { en: "Tagged brands" },
          type: "brands",
          bestsellerTag: true,
        }),
      ),
    ).toContain("HOMEPAGE_SECTION_INVALID");
    const brands = await api.request<{ section: HomepageSectionDetail }>(
      "POST",
      `${BASE}/sections`,
      { title: { en: "Plain brands" }, type: "brands", bestsellerTag: false },
    );
    expect(brands.section.bestsellerTag).toBe(false);
    expect(
      await refusal(() =>
        api.request("PATCH", `${BASE}/sections/${brands.section.id}`, {
          bestsellerTag: true,
        }),
      ),
    ).toContain("HOMEPAGE_SECTION_INVALID");
    expect(
      await refusal(() =>
        api.request("PATCH", `${BASE}/sections/${created.section.id}`, {
          bestsellerTag: "yes",
        }),
      ),
    ).toContain("VALIDATION_FAILED");
  });

  it("refuses a source that does not fit the type, and a type in a change", async () => {
    expect(
      await refusal(() =>
        api.request("POST", `${BASE}/sections`, {
          title: { en: "Wrong" },
          type: "brands",
          source: "deals",
        }),
      ),
    ).toContain("HOMEPAGE_SECTION_INVALID");
    expect(
      await refusal(() =>
        api.request("POST", `${BASE}/sections`, {
          title: { en: "No category" },
          type: "products",
          source: "category",
        }),
      ),
    ).toContain("HOMEPAGE_SECTION_INVALID");
    expect(
      await refusal(() =>
        api.request("PATCH", `${BASE}/sections/${section("Bestsellers").id}`, {
          type: "brands",
        }),
      ),
    ).toContain("VALIDATION_FAILED");
  });

  it("refuses entries of the wrong kind, named twice, or not in the catalogue", async () => {
    const diwali = await detail("Diwali picks");
    const first = diwali.entries[0] as ProductEntry;
    const items = `${BASE}/sections/${diwali.id}/items`;
    expect(
      await refusal(() =>
        api.request("PUT", items, { items: [{ brand: "TRS" }] }),
      ),
    ).toContain("wrong_kind");
    expect(
      await refusal(() =>
        api.request("PUT", items, {
          items: [
            { productId: first.productId, variantId: null },
            { productId: first.productId, variantId: null },
          ],
        }),
      ),
    ).toContain("duplicate");
    expect(
      await refusal(() =>
        api.request("PUT", items, {
          items: [{ productId: "66f3ffffffffffffffffffff", variantId: null }],
        }),
      ),
    ).toContain("unknown");
    // The product and one of its pack sizes are two entries.
    const size = first.product!.variants[0]!;
    const answer = await api.request<{ section: HomepageSectionDetail }>(
      "PUT",
      items,
      {
        items: [
          { productId: first.productId, variantId: null },
          { productId: first.productId, variantId: size.id },
        ],
      },
    );
    expect(answer.section.itemCount).toBe(2);
    // The same pack size twice on the page: the second gives way.
    expect(answer.section.entries.map((entry) => entry.issue)).toEqual([
      null,
      "duplicate",
    ]);
  });

  it("refuses an order that leaves a section out, a period that ends before it starts, and a section that is gone", async () => {
    const ids = sections.map((entry) => entry.id);
    expect(
      await refusal(() =>
        api.request("PUT", `${BASE}/sections/order`, {
          orderedIds: ids.slice(1),
        }),
      ),
    ).toContain("HOMEPAGE_ORDER_INVALID");
    expect(
      await refusal(() =>
        api.request("PATCH", `${BASE}/sections/${ids[0]}`, {
          startsAt: "2027-02-01T00:00:00.000Z",
          endsAt: "2027-01-01T00:00:00.000Z",
        }),
      ),
    ).toContain("HOMEPAGE_SCHEDULE_INVALID");
    expect(
      await refusal(() =>
        api.request("GET", `${BASE}/sections/66f3ffffffffffffffffffff`),
      ),
    ).toContain("HOMEPAGE_SECTION_NOT_FOUND");
  });
});
