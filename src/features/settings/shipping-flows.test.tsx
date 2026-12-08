// @vitest-environment jsdom
import { configure, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { DeliveryFeeSection } from "./delivery-fee-section";
import { OrderCostsSection } from "./order-costs-section";
import { SettingsFrame } from "./settings-frame";
import { ShippingSection } from "./shipping-section";

// Settings → Shipping rules (34), against the mock API: the form sends the
// whole document in whole cents and grams, the calculator of the API works
// out every fee, and the switch asks before it changes what carts pay.
// Since 2026-12-08 one pack weighs what its pack size says: the form has no
// weight of an empty box and no packaging allowance, sends neither, and the
// page asks nothing about the weights of the catalogue.

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 40_000 });

let api: TestApi;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

const PREVIEW = "/v1/admin/shipping/preview";
const puts = () => api.calls.filter((call) => call.method === "PUT");
const previews = () => api.calls.filter((call) => call.path === PREVIEW);

/**
 * The rules of a shop that never saved them (the owner's first values,
 * off), as the form sends them: without the two fields out of use.
 */
const DEFAULTS = {
  enabled: false,
  freeThresholdPerBox: 3900,
  maxBoxWeight: 25000,
  feeTiers: [
    { upTo: 2000, fee: 699 },
    { upTo: null, fee: 499 },
  ],
  countries: ["DE"],
  estimate: { defaultWeight: 500 },
  overweight: "own_parcel",
};

const fieldOrNull = (name: string) =>
  document.querySelector<HTMLInputElement>(`[name="${name}"]`);

const field = (name: string) => {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
};

const render = (permissions?: string[]) =>
  renderPanel(
    <SettingsFrame>
      <ShippingSection />
    </SettingsFrame>,
    { path: "/settings/shipping", permissions },
  );

const saveButton = () =>
  screen.findByRole("button", { name: "Save the shipping rules" });

/** The next save is answered by the API with a refusal, whatever is sent. */
function refuseTheSaveWith(details: unknown) {
  const real = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (
        init?.method === "PUT" &&
        String(input).endsWith("/v1/admin/settings/shipping")
      ) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: "VALIDATION_FAILED",
                message: "The request contains invalid data.",
                details,
              },
              requestId: "req_test",
            }),
            { status: 400, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return real(input, init);
    }),
  );
}

describe("the shipping rules", () => {
  it("shows what the API has, switched off, in euros and kilograms", async () => {
    render();
    const save = await saveButton();
    expect(
      screen.getByRole("switch", { name: "Box-based shipping" }),
    ).not.toBeChecked();
    expect(field("freeThreshold")).toHaveValue("39.00");
    expect(field("maxBoxWeight")).toHaveValue("25");
    expect(field("tiers.0.upTo")).toHaveValue("20.00");
    expect(field("tiers.0.fee")).toHaveValue("6.99");
    expect(field("aboveFee")).toHaveValue("4.99");
    expect(field("defaultWeight")).toHaveValue("0.5");
    expect(
      screen.getByRole("radio", { name: "Send it as a parcel of its own" }),
    ).toBeChecked();
    expect(screen.getByText("Germany")).toBeInTheDocument();
    expect(save).toBeDisabled();
    // In words, as it stands.
    expect(
      screen.getByText("Goods up to €20.00: €6.99 per paid box."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Goods above €20.00: €4.99 per paid box."),
    ).toBeInTheDocument();
    expect(puts()).toEqual([]);
  });

  it("has no weight of an empty box and no packaging allowance", async () => {
    render();
    await saveButton();
    expect(fieldOrNull("boxTareWeight")).toBeNull();
    expect(fieldOrNull("packagingPercent")).toBeNull();
    expect(
      screen.queryByText("Weight of the empty box"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Packaging allowance")).not.toBeInTheDocument();
    expect(screen.queryByText(/A box holds/)).not.toBeInTheDocument();
    // What a box may weigh is counted from the pack sizes.
    expect(field("maxBoxWeight")).toHaveAccessibleDescription(
      "Counted from the pack sizes of the products: 500 g counts as 500 g. Packaging is not added.",
    );
    expect(
      screen.getByRole("textbox", {
        name: /Weight of a pack sold by the piece/,
      }),
    ).toBe(field("defaultWeight"));
    expect(
      screen.getByText(
        "A pack size in pieces states no weight; every such pack counts with this weight.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "One pack weighs what its pack size says: 500 g counts as 500 g, 5 kg as 5 kg. Packaging is not added.",
      ),
    ).toBeInTheDocument();
  });

  it("asks nothing about the weights of the catalogue", async () => {
    // The super admin may read the catalogue: the page still has no notice
    // and no link, and no request goes to the list that is gone.
    const { user } = render();
    const save = await saveButton();
    const trial = screen.getByRole("region", { name: "Try the rules" });
    await within(trial).findByText("2 boxes · 40 kg · 1 free, 1 paid at €4.99");
    await user.clear(field("aboveFee"));
    await user.type(field("aboveFee"), "5.49");
    await user.click(save);
    await waitFor(() => expect(puts()).toHaveLength(1));
    await screen.findByText("Shipping rules saved");

    expect(
      api.calls.filter((call) => call.path.includes("/shipping/weights")),
    ).toEqual([]);
    expect(
      screen.queryByText("Shipping weights of the catalogue"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/shipping weight/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Shipping weights/i }),
    ).not.toBeInTheDocument();
  });

  it("neither shows nor sends what an answer from before still carries", async () => {
    // The API answers both fields as 0 today; a value above 0 is shown and
    // sent just as little.
    api.mock.db().settings.shipping = {
      ...api.mock.db().settings.shipping,
      boxTareWeight: 450,
      estimate: { packagingPercent: 5, defaultWeight: 500 },
    };
    const { user } = render();
    const save = await saveButton();
    expect(fieldOrNull("boxTareWeight")).toBeNull();
    expect(fieldOrNull("packagingPercent")).toBeNull();
    await user.clear(field("maxBoxWeight"));
    await user.type(field("maxBoxWeight"), "30");
    await user.click(save);
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]?.body).toEqual({ ...DEFAULTS, maxBoxWeight: 30000 });
    expect(JSON.stringify(puts()[0]?.body)).not.toMatch(
      /boxTareWeight|packagingPercent/,
    );
  });

  it("sends the whole document as whole cents and whole grams", async () => {
    const { user } = render();
    const save = await saveButton();

    await user.clear(field("freeThreshold"));
    await user.type(field("freeThreshold"), "49,50");
    await user.clear(field("maxBoxWeight"));
    await user.type(field("maxBoxWeight"), "31,5");

    await user.click(screen.getByRole("button", { name: "Add a tier" }));
    await user.type(
      screen.getByRole("textbox", { name: "Tier 2: goods up to" }),
      "50",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Tier 2: fee per paid box" }),
      "5.49",
    );
    const above = screen.getByRole("textbox", {
      name: "Goods above: fee per paid box",
    });
    await user.clear(above);
    await user.type(above, "3,99");
    // The last row follows the highest tier, and the sentences what is typed.
    expect(screen.getByText("Goods above €50.00")).toBeInTheDocument();
    expect(
      screen.getByText("Goods above €20.00 up to €50.00: €5.49 per paid box."),
    ).toBeInTheDocument();

    await user.click(save);
    await waitFor(() => expect(puts()).toHaveLength(1));
    // The switch did not change: nothing is asked first.
    expect(puts()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/settings/shipping",
      body: {
        ...DEFAULTS,
        freeThresholdPerBox: 4950,
        maxBoxWeight: 31500,
        feeTiers: [
          { upTo: 2000, fee: 699 },
          { upTo: 5000, fee: 549 },
          { upTo: null, fee: 399 },
        ],
      },
    });
    expect(api.mock.db().settings.shipping.maxBoxWeight).toBe(31500);
    expect(await screen.findByText("Shipping rules saved")).toBeInTheDocument();
    // The form stands on what was saved.
    await waitFor(() => expect(save).toBeDisabled());
    expect(field("freeThreshold")).toHaveValue("49.50");
  });

  it("sends no threshold when no box is free by the value of the goods", async () => {
    const { user } = render();
    const save = await saveButton();
    await user.click(
      screen.getByRole("switch", { name: "No free delivery by order value" }),
    );
    expect(field("freeThreshold")).toBeDisabled();
    expect(
      screen.getByText(
        "No box is free by the value of the goods: every box costs the fee of its tier.",
      ),
    ).toBeInTheDocument();
    await user.click(save);
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]?.body).toEqual({ ...DEFAULTS, freeThresholdPerBox: null });
  });

  it("asks before the switch goes on, with what a box is free for and may weigh", async () => {
    const { user } = render();
    const save = await saveButton();

    await user.click(
      screen.getByRole("switch", { name: "Box-based shipping" }),
    );
    await user.click(save);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Switch box-based shipping on?");
    expect(dialog).toHaveTextContent("One box free per€39.00");
    expect(dialog).toHaveTextContent("A box may weigh25 kg");
    // There is nothing to prepare in the catalogue: no counts of weights.
    expect(dialog).not.toHaveTextContent(/shipping weight|heavier than a box/);
    // Nothing is sent before the answer.
    expect(puts()).toEqual([]);

    await user.click(
      within(dialog).getByRole("button", { name: "Save and switch on" }),
    );
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]?.body).toEqual({ ...DEFAULTS, enabled: true });
    expect(api.mock.db().settings.shipping.enabled).toBe(true);
    expect(
      await screen.findByText(
        "Carts and new orders are priced by the box from now on.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
  });

  it("leaves everything as it is when the question is answered with no", async () => {
    const { user } = render();
    const save = await saveButton();
    await user.click(
      screen.getByRole("switch", { name: "Box-based shipping" }),
    );
    await user.click(save);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Not now" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(puts()).toEqual([]);
    expect(api.mock.db().settings.shipping.enabled).toBe(false);
    // The change is still in the form, to be saved or taken back.
    expect(save).toBeEnabled();
  });

  it("does not send rules the API would refuse", async () => {
    const { user } = render();
    const save = await saveButton();
    await user.clear(field("maxBoxWeight"));
    await user.type(field("maxBoxWeight"), "0.05");
    await user.click(screen.getByRole("button", { name: "Add a tier" }));
    await user.type(
      screen.getByRole("textbox", { name: "Tier 2: goods up to" }),
      "20",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Tier 2: fee per paid box" }),
      "5",
    );
    await user.click(save);

    expect(await screen.findByText("At least 0.1 kg.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Tier 1 already ends at €20.00. No two tiers end at the same value.",
      ),
    ).toBeInTheDocument();
    expect(puts()).toEqual([]);
  });

  it("shows a refusal of the API at its field, also when it comes as a text", async () => {
    const { user } = render();
    const save = await saveButton();
    await user.clear(field("aboveFee"));
    await user.type(field("aboveFee"), "5.49");

    // The checks of the rules as a whole name their field in a text.
    refuseTheSaveWith([
      "maxBoxWeight: A box may not weigh that much.",
      "feeTiers: No two tiers may end at the same value.",
    ]);
    await user.click(save);
    expect(
      await screen.findByText("A box may not weigh that much."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No two tiers may end at the same value."),
    ).toBeInTheDocument();
    expect(field("maxBoxWeight")).toHaveAttribute("aria-invalid", "true");

    // Every other refusal names its fields as objects: the tier after the
    // rows is the fee "above".
    refuseTheSaveWith([
      {
        field: "feeTiers.1.fee",
        problems: ["fee must not be greater than 10000000"],
      },
      {
        field: "estimate.defaultWeight",
        problems: ["defaultWeight must not be less than 1"],
      },
    ]);
    await user.click(save);
    expect(
      await screen.findByText("Fee: Fee must not be greater than 10000000"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("DefaultWeight must not be less than 1"),
    ).toBeInTheDocument();
    // Nothing was saved, and the form still holds what was typed.
    expect(api.mock.db().settings.shipping.feeTiers).toEqual(DEFAULTS.feeTiers);
    expect(field("aboveFee")).toHaveValue("5.49");
  });
});

describe("the calculator", () => {
  it("lets the API work out an order with the rules of the form", async () => {
    const { user } = render();
    await saveButton();
    const trial = screen.getByRole("region", { name: "Try the rules" });
    // 59 euros of goods in 40 packs of a kilogram, under the first rules.
    expect(
      await within(trial).findByText(
        "2 boxes · 40 kg · 1 free, 1 paid at €4.99",
      ),
    ).toBeInTheDocument();
    expect(
      within(trial).getByText("€19.00 more of goods make one more box free."),
    ).toBeInTheDocument();
    const first = previews().find(
      (call) =>
        (call.body as { orderValue: number; packs: { quantity: number }[] })
          .orderValue === 5900 &&
        (call.body as { packs: { quantity: number }[] }).packs[0]?.quantity ===
          40,
    );
    // The rules go along whole; whether they are switched on does not count.
    expect(first?.body).toEqual({
      orderValue: 5900,
      packs: [{ weight: 1000, quantity: 40 }],
      rules: { ...DEFAULTS, enabled: true },
    });

    const value = within(trial).getByRole("textbox", {
      name: "Value of the goods",
    });
    await user.clear(value);
    await user.type(value, "78");
    expect(
      await within(trial).findByText("2 boxes · 40 kg · 2 free"),
    ).toBeInTheDocument();
    expect(trial).toHaveTextContent("Delivery Free");

    // A rule that is typed, not saved, counts at once: a box of 20 kg.
    await user.clear(field("maxBoxWeight"));
    await user.type(field("maxBoxWeight"), "20");
    expect(
      await within(trial).findByText("2 boxes · 40 kg · 2 free"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        previews().some(
          (call) =>
            (call.body as { rules: { maxBoxWeight: number } }).rules
              .maxBoxWeight === 20000,
        ),
      ).toBe(true),
    );
    expect(puts()).toEqual([]);
  });

  it("works out the owner's examples under the rules of the form", async () => {
    render();
    await saveButton();
    const table = await screen.findByRole("table", {
      name: "Example orders under the rules in the form",
    });
    await waitFor(() =>
      expect(within(table).queryAllByText("…")).toHaveLength(0),
    );
    const rows = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) =>
        [
          ...within(row).getAllByRole("rowheader"),
          ...within(row).getAllByRole("cell"),
        ].map((cell) => cell.textContent),
      );
    expect(rows).toEqual([
      ["€20.00", "10 kg", "1", "0", "1", "€6.99"],
      ["€30.00", "20 kg", "1", "0", "1", "€4.99"],
      ["€39.00", "20 kg", "1", "1", "0", "Free"],
      ["€39.00", "30 kg", "2", "1", "1", "€4.99"],
      ["€58.00", "30 kg", "2", "1", "1", "€4.99"],
      ["€59.00", "40 kg", "2", "1", "1", "€4.99"],
      ["€62.00", "45 kg", "2", "1", "1", "€4.99"],
      ["€78.00", "45 kg", "2", "2", "0", "Free"],
      ["€100.00", "60 kg", "3", "2", "1", "€4.99"],
      ["€117.00", "60 kg", "3", "3", "0", "Free"],
      // 4 × 500 g, 3 × 5 kg and 3 × 1 kg: 20 kg in one box of 25 kg.
      ["€45.00", "20 kg", "1", "1", "0", "Free"],
    ]);
    // The last one goes to the calculator with its pack sizes as they are.
    expect(
      previews().some(
        (call) =>
          JSON.stringify((call.body as { packs: unknown }).packs) ===
          JSON.stringify([
            { weight: 500, quantity: 4 },
            { weight: 5000, quantity: 3 },
            { weight: 1000, quantity: 3 },
          ]),
      ),
    ).toBe(true);
    // No rules that go to the calculator carry a field out of use.
    for (const call of previews()) {
      expect(JSON.stringify(call.body)).not.toMatch(
        /boxTareWeight|packagingPercent/,
      );
    }
  });

  it("waits while the rules are not complete", async () => {
    const { user } = render();
    await saveButton();
    const trial = screen.getByRole("region", { name: "Try the rules" });
    await within(trial).findByText("2 boxes · 40 kg · 1 free, 1 paid at €4.99");
    await user.clear(field("maxBoxWeight"));
    expect(
      await within(trial).findByText(
        "The result follows once the rules in the form are complete.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The examples follow once the rules in the form are complete.",
      ),
    ).toBeInTheDocument();
  });
});

describe("permissions and neighbours", () => {
  it("is read-only without the right to change the settings; the calculator still works", async () => {
    await api.signIn("viewer");
    render(["settings.read"]);
    const save = await saveButton();
    expect(save).toBeDisabled();
    expect(field("freeThreshold")).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Box-based shipping" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Add a tier" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Your role can read the settings, not change them."),
    ).toBeInTheDocument();
    const trial = screen.getByRole("region", { name: "Try the rules" });
    expect(
      await within(trial).findByText(
        "2 boxes · 40 kg · 1 free, 1 paid at €4.99",
      ),
    ).toBeInTheDocument();
    expect(
      api.calls.some((call) => call.path.includes("/shipping/weights")),
    ).toBe(false);
  });

  it("says on the page of the flat fee when it is not charged", async () => {
    const page = (
      <SettingsFrame>
        <DeliveryFeeSection />
      </SettingsFrame>
    );
    const first = renderPanel(page, { path: "/settings/delivery-fee" });
    await screen.findByRole("button", { name: "Save the delivery fee" });
    expect(
      screen.queryByText("Not charged while box-based shipping is on."),
    ).not.toBeInTheDocument();
    first.unmount();

    api.mock.db().settings.shipping.enabled = true;
    renderPanel(page, { path: "/settings/delivery-fee" });
    expect(
      await screen.findByText("Not charged while box-based shipping is on."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "shipping rules" }),
    ).toHaveAttribute("href", "/settings/shipping");
    // The tiers stay as they are saved, and can still be changed.
    expect(
      screen.getByRole("textbox", { name: "Tier 1: delivery fee" }),
    ).toBeEnabled();
  });

  it("says on the order costs that delivery and packaging count per box", async () => {
    renderPanel(
      <SettingsFrame>
        <OrderCostsSection />
      </SettingsFrame>,
      { path: "/settings/order-costs" },
    );
    await screen.findByRole("button", { name: "Save the order costs" });
    const hint = "Per order, or per box while box-based shipping is on.";
    expect(field("deliveryCost")).toHaveAccessibleDescription(hint);
    expect(field("packagingCost")).toHaveAccessibleDescription(hint);
    expect(field("otherCost")).not.toHaveAccessibleDescription(hint);
    expect(
      screen.getByRole("textbox", { name: /Other costs per order/ }),
    ).toBeInTheDocument();
  });
});
