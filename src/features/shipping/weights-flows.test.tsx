// @vitest-environment jsdom
import { configure, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShippingWeightList } from "@/lib/api/types";
import { gramsToInput } from "@/lib/format/weight";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { rowLabel } from "./weights";
import { ShippingWeightsView } from "./weights-view";

// Catalogue → Shipping weights (34), against the mock API: the list with
// its counts, weights typed in the rows, and one save for the changed rows.

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 40_000 });

let api: TestApi;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

const WEIGHTS = "/v1/admin/shipping/weights";
const puts = () => api.calls.filter((call) => call.method === "PUT");
const reads = () =>
  api.calls.filter(
    (call) => call.method === "GET" && call.path.startsWith(WEIGHTS),
  );

/** The list as the page asks for it first: by name, 50 rows. */
async function firstPage(): Promise<ShippingWeightList> {
  const list = await api.request<ShippingWeightList>(
    "GET",
    `${WEIGHTS}?page=1&limit=50`,
  );
  api.calls.length = 0;
  return list;
}

/** The pack sizes of the page that nobody weighed yet and that travel with other goods. */
const unweighed = (list: ShippingWeightList) =>
  list.items.filter(
    (row) => row.source === "estimated" && !row.shipsSeparately,
  );

const render = (path = "/catalogue/shipping-weights", permissions?: string[]) =>
  renderPanel(<ShippingWeightsView />, { path, permissions });

/**
 * The table of the page. On a phone a card stands for each row, and both
 * are in the document of a test: the rows are looked up in the table.
 */
const table = async () =>
  within(
    await screen.findByRole("table", {
      name: "Shipping weights of the pack sizes",
    }),
  );

const weightField = async (label: string) =>
  (await table()).findByRole("textbox", {
    name: `Shipping weight of ${label} in kilograms`,
  });

const variantOf = (variantId: string) => {
  for (const product of api.mock.db().products) {
    const variant = product.variants.find((entry) => entry.id === variantId);
    if (variant) return variant;
  }
  throw new Error(`No pack size ${variantId} in the demo`);
};

describe("the list of shipping weights", () => {
  it("shows every pack size with its estimate, and counts them by state", async () => {
    const list = await firstPage();
    const [first] = unweighed(list);
    render();
    const field = await weightField(rowLabel(first!));
    // Nothing is weighed yet: the field is empty and shows the estimate.
    expect(field).toHaveValue("");
    expect(field).toHaveAttribute(
      "placeholder",
      gramsToInput(first!.estimatedWeight),
    );
    const row = field.closest("tr")!;
    expect(within(row).getByText("estimated")).toBeInTheDocument();
    expect(within(row).getByText(first!.sku)).toBeInTheDocument();
    expect(
      within(row).getByRole("checkbox", {
        name: `${rowLabel(first!)} ships as a parcel of its own`,
      }),
    ).not.toBeChecked();

    const states = screen.getByRole("group", {
      name: "Pack sizes by shipping weight",
    });
    const total = list.summary.total;
    expect(
      within(states)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([
      `All ${total}`,
      `Without weight ${list.summary.estimated}`,
      `With weight ${list.summary.recorded}`,
      `Heavier than a box ${list.summary.overweight}`,
      `Own parcel ${list.summary.separate}`,
    ]);
    expect(
      within(states).getByRole("button", { name: /^All/ }),
    ).toHaveAttribute("aria-pressed", "true");
    // The rules the figures were worked out with.
    expect(
      screen.getByText(/^A box may weigh 25 kg\. A pack size without a weight/),
    ).toBeInTheDocument();
    expect(reads()[0]?.path).toBe(`${WEIGHTS}?page=1&limit=50`);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("No unsaved changes.")).toBeInTheDocument();
  });

  it("saves the changed rows in one request, in whole grams", async () => {
    const list = await firstPage();
    const [first, second] = unweighed(list);
    const { user } = render();

    await user.type(await weightField(rowLabel(first!)), "1,06");
    await user.click(
      (await table()).getByRole("checkbox", {
        name: `${rowLabel(second!)} ships as a parcel of its own`,
      }),
    );
    await user.type(await weightField(rowLabel(second!)), "20.4");
    // The rows that changed are marked, and nothing is sent yet.
    expect((await table()).getAllByText("Changed")).toHaveLength(2);
    expect(
      screen.getByText("2 changed pack sizes not saved yet."),
    ).toBeInTheDocument();
    expect(puts()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Save 2 changes" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toEqual({
      method: "PUT",
      path: WEIGHTS,
      body: {
        items: [
          { variantId: first!.variantId, shippingWeight: 1060 },
          {
            variantId: second!.variantId,
            shippingWeight: 20400,
            shipsSeparately: true,
          },
        ],
      },
    });
    expect(variantOf(first!.variantId).shippingWeight).toBe(1060);
    expect(variantOf(second!.variantId).shipsSeparately).toBe(true);
    expect(
      await screen.findByText("Shipping weights saved"),
    ).toBeInTheDocument();

    // The list is read again: two pack sizes have a weight now.
    const states = screen.getByRole("group", {
      name: "Pack sizes by shipping weight",
    });
    await waitFor(() =>
      expect(
        within(states).getByRole("button", { name: /^With weight/ }),
      ).toHaveTextContent(`With weight ${list.summary.recorded + 2}`),
    );
    expect(
      within(states).getByRole("button", { name: /^Own parcel/ }),
    ).toHaveTextContent(`Own parcel ${list.summary.separate + 1}`);
    expect(await weightField(rowLabel(first!))).toHaveValue("1.06");
    expect(screen.queryByText("Changed")).not.toBeInTheDocument();
    expect(screen.getByText("No unsaved changes.")).toBeInTheDocument();
  });

  it("removes a weight when its field is emptied", async () => {
    const list = await firstPage();
    const [first] = unweighed(list);
    variantOf(first!.variantId).shippingWeight = 5100;
    const { user } = render();
    const field = await weightField(rowLabel(first!));
    expect(field).toHaveValue("5.1");
    expect(
      within(field.closest("tr")!).queryByText("estimated"),
    ).not.toBeInTheDocument();

    await user.clear(field);
    // Without a weight the delivery counts with the estimate again.
    expect(
      within(field.closest("tr")!).getByText("estimated"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save 1 change" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]?.body).toEqual({
      items: [{ variantId: first!.variantId, shippingWeight: null }],
    });
    expect(variantOf(first!.variantId).shippingWeight).toBeNull();
  });

  it("does not send a weight that cannot be one", async () => {
    const list = await firstPage();
    const [first] = unweighed(list);
    const { user } = render();
    const field = await weightField(rowLabel(first!));
    await user.type(field, "0");
    expect(
      (await table()).getByText(
        "At least 0.001 kg. Leave the field empty for no weight.",
      ),
    ).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText("1 weight cannot be saved as typed."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(field).toHaveValue("");
    expect(screen.getByText("No unsaved changes.")).toBeInTheDocument();
    expect(puts()).toEqual([]);
  });

  it("asks the API for a state, a status, a search and an order, and keeps them in the address", async () => {
    await firstPage();
    const { user } = render();
    const states = await screen.findByRole("group", {
      name: "Pack sizes by shipping weight",
    });
    await screen.findAllByRole("row");

    await user.click(
      within(states).getByRole("button", { name: /^Without weight/ }),
    );
    await waitFor(() =>
      expect(testNavigation.location).toBe(
        "/catalogue/shipping-weights?state=missing",
      ),
    );
    await waitFor(() =>
      expect(
        reads().some(
          (call) => call.path === `${WEIGHTS}?state=missing&page=1&limit=50`,
        ),
      ).toBe(true),
    );

    await user.type(
      screen.getByRole("searchbox", { name: "Search pack sizes" }),
      "rice",
    );
    await waitFor(() =>
      expect(
        reads().some(
          (call) =>
            call.path === `${WEIGHTS}?state=missing&q=rice&page=1&limit=50`,
        ),
      ).toBe(true),
    );
    expect(testNavigation.location).toBe(
      "/catalogue/shipping-weights?state=missing&q=rice",
    );
  });

  it("opens on what the address says", async () => {
    await firstPage();
    render(
      "/catalogue/shipping-weights?state=overweight&status=active&sort=weight_desc",
    );
    // No pack size of the demo is heavier than a box: the list says so.
    expect(await screen.findByText("No pack size matches")).toBeInTheDocument();
    expect(reads()[0]?.path).toBe(
      `${WEIGHTS}?state=overweight&status=active&sort=weight_desc&page=1&limit=50`,
    );
  });

  it("says when pack sizes are gone, saves nothing, and keeps the other changes", async () => {
    const list = await firstPage();
    const [first, second] = unweighed(list);
    const { user } = render();
    await user.type(await weightField(rowLabel(first!)), "1.06");
    await user.type(await weightField(rowLabel(second!)), "2.5");

    // Meanwhile another admin removed the first pack size.
    const owner = api.mock
      .db()
      .products.find((product) => product.id === first!.productId)!;
    const removed = owner.variants.find(
      (variant) => variant.id === first!.variantId,
    )!;
    owner.variants = owner.variants.filter((variant) => variant !== removed);
    if (owner.variants.length === 0) {
      // A product keeps a pack size: put another one in its place.
      owner.variants.push({ ...removed, id: "66f2000000000000000000aa" });
    }

    await user.click(screen.getByRole("button", { name: "Save 2 changes" }));
    expect(
      await screen.findByText(
        "Some pack sizes no longer exist. Nothing was saved.",
      ),
    ).toBeInTheDocument();
    expect(variantOf(second!.variantId).shippingWeight ?? null).toBeNull();
    // The change for the pack size that still exists is kept, to save again.
    expect(await weightField(rowLabel(second!))).toHaveValue("2.5");
    await user.click(
      await screen.findByRole("button", { name: "Save 1 change" }),
    );
    await waitFor(() =>
      expect(variantOf(second!.variantId).shippingWeight).toBe(2500),
    );
    expect(puts()).toHaveLength(2);
    expect(puts()[1]?.body).toEqual({
      items: [{ variantId: second!.variantId, shippingWeight: 2500 }],
    });
  });
});

describe("permissions", () => {
  it("shows the weights to a reader, with nothing to change", async () => {
    const list = await firstPage();
    const [first] = unweighed(list);
    variantOf(first!.variantId).shippingWeight = 5100;
    await api.signIn("viewer");
    render("/catalogue/shipping-weights", ["catalog.read"]);
    const link = await (
      await table()
    ).findAllByRole("link", {
      name: first!.name.en,
    });
    const row = link[0]!.closest("tr")!;
    expect(within(row).getByText("5.1 kg")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Shipping weight of/ })).toBe(
      null,
    );
    expect(
      within(row).getByRole("checkbox", {
        name: `${rowLabel(first!)} ships as a parcel of its own`,
      }),
    ).toBeDisabled();
    expect(
      screen.getByText("Your role can read the weights, not change them."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    // The shipping rules are another permission: no link without it.
    expect(
      screen.queryByRole("link", { name: "Shipping rules" }),
    ).not.toBeInTheDocument();
  });

  it("does not ask the API without the right to read the catalogue", () => {
    render("/catalogue/shipping-weights", ["orders.read"]);
    expect(
      screen.getByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});

describe("on a phone", () => {
  it("has a card for every pack size, with the same weight field in it", async () => {
    const list = await firstPage();
    const [first] = unweighed(list);
    const { user } = render();
    await weightField(rowLabel(first!));
    const cards = within(
      screen.getByRole("list", { name: "Shipping weights of the pack sizes" }),
    );
    const field = cards.getByRole("textbox", {
      name: `Shipping weight of ${rowLabel(first!)} in kilograms`,
    });
    // What is typed in a card is the same change as in the row of the table.
    await user.type(field, "1.06");
    expect(await weightField(rowLabel(first!))).toHaveValue("1.06");
    expect(
      screen.getByText("1 changed pack size not saved yet."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save 1 change" }));
    await waitFor(() =>
      expect(variantOf(first!.variantId).shippingWeight).toBe(1060),
    );
  });
});
