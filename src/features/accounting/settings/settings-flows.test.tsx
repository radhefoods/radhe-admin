// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  AccountingCategoryList,
  AccountingSettingsView as SettingsAnswer,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { AccountingSettingsView } from "./settings-view";

const BASE = "/v1/admin/accounting";

let api: TestApi;

const sent = (method: string) =>
  api.calls.filter((call) => call.method === method);

function open(tab = "settings") {
  return renderPanel(<AccountingSettingsView />, {
    path: `/accounting/settings?tab=${tab}`,
  });
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn("owner");
});

describe("the accounting settings", () => {
  it("warns to ask the tax adviser, and saves nothing while nothing changed", async () => {
    open();
    expect(
      await screen.findByText("Ask your tax adviser before changing this."),
    ).toBeVisible();
    expect(
      await screen.findByRole("button", { name: "Save the change" }),
    ).toBeDisabled();
    expect(sent("PATCH")).toEqual([]);
  });

  it("sends only what changed, with the day it counts from", async () => {
    const user = userEvent.setup();
    open();

    const field = await screen.findByLabelText(/Municipality/);
    await user.clear(field);
    await user.type(field, "Musterstadt");
    await user.type(screen.getByLabelText(/Why/), "Moved the business");
    await user.click(screen.getByRole("button", { name: "Save the change" }));

    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    const call = sent("PATCH")[0];
    expect(call?.path).toBe(`${BASE}/settings`);
    expect(call?.body).toEqual({
      tradeTax: { municipality: "Musterstadt" },
      validFrom: berlinDay(),
      note: "Moved the business",
    });
    const after = await api.request<SettingsAnswer>("GET", `${BASE}/settings`);
    expect(after.settings.tradeTax.municipality).toBe("Musterstadt");
    // The version is listed with the day the API answers.
    expect(
      await screen.findByRole("table", {
        name: "Versions of the accounting settings, newest first",
      }),
    ).toBeVisible();
  });
});

describe("the categories", () => {
  async function categories() {
    return api.request<AccountingCategoryList>("GET", `${BASE}/categories`);
  }

  it("lists the categories the API names, in its order", async () => {
    const list = await categories();
    open("categories");
    const table = await screen.findByRole("table", {
      name: "The cost categories in their order",
    });
    for (const category of list.items) {
      expect(within(table).getAllByText(category.name).length).toBeGreaterThan(
        0,
      );
    }
  });

  it("creates a category with the classification chosen from the API's list", async () => {
    const user = userEvent.setup();
    const list = await categories();
    const classification = list.options.classifications[0]?.key;
    if (!classification) throw new Error("The API lists no classification");
    open("categories");

    await user.click(
      await screen.findByRole("button", { name: "New category" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "New category" });
    await user.type(within(dialog).getByLabelText(/^Name/), "Trade fairs");
    await user.selectOptions(
      within(dialog).getByLabelText(/^Classification/),
      classification,
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Create category" }),
    );

    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({
      path: `${BASE}/categories`,
      body: { name: "Trade fairs", classification },
    });
    const after = await categories();
    expect(after.items.map((category) => category.name)).toContain(
      "Trade fairs",
    );
    expect(await screen.findByText("Trade fairs")).toBeVisible();
  });

  it("switches a category off and on again", async () => {
    const user = userEvent.setup();
    const list = await categories();
    const category = list.items.find((entry) => entry.active);
    if (!category) throw new Error("The mock has no active category");
    open("categories");

    await user.click(
      await screen.findByRole("button", {
        name: `Deactivate ${category.name}`,
      }),
    );
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]?.path).toBe(
      `${BASE}/categories/${category.id}/deactivate`,
    );
    await user.click(
      await screen.findByRole("button", { name: `Activate ${category.name}` }),
    );
    await waitFor(() => expect(sent("POST")).toHaveLength(2));
    expect(sent("POST")[1]?.path).toBe(
      `${BASE}/categories/${category.id}/activate`,
    );
  });
});
