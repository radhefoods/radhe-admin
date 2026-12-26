// @vitest-environment jsdom
import { screen, waitFor, within, configure } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { CompanySection } from "./company-section";
import { DeliveryFeeSection } from "./delivery-fee-section";
import { OrderCostsSection } from "./order-costs-section";
import { OrdersSection } from "./orders-section";
import { PaymentsSection } from "./payments-section";
import { SettingsFrame } from "./settings-frame";

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

let api: TestApi;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

const writes = () => api.calls.filter((call) => call.method !== "GET");

function renderSection(
  section: ReactElement,
  path: string,
  permissions?: string[],
) {
  return renderPanel(<SettingsFrame>{section}</SettingsFrame>, {
    path,
    permissions,
  });
}

describe("the company details", () => {
  it("replaces the group with exactly the documented body", async () => {
    const { user } = renderSection(<CompanySection />, "/settings/company");
    const name = await screen.findByRole("textbox", { name: /Company name/ });
    const save = screen.getByRole("button", {
      name: "Save the company details",
    });
    expect(save).toBeDisabled();

    await user.clear(name);
    await user.type(name, "Radhe Foods GmbH");
    await user.type(
      screen.getByRole("textbox", { name: /Tax number/ }),
      "045 123 45678",
    );
    await user.click(save);

    await waitFor(() => expect(writes()).toHaveLength(1));
    // Optional keys that are not set are absent: no registration, no logo.
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/settings/company",
      body: {
        name: "Radhe Foods GmbH",
        addressLines: ["Hanauer Landstraße 120", "60314 Frankfurt am Main"],
        email: "billing@radhefoods.de",
        phone: "+49 69 1234567",
        website: "https://www.radhefoods.de",
        vatId: "DE123456789",
        taxNumber: "045 123 45678",
        invoiceFooter: "Thank you for shopping with Radhe Foods.",
      },
    });
    expect(api.mock.db().settings.company.name).toBe("Radhe Foods GmbH");
    // The form stands on what was saved.
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("warns while invoices cannot be issued, and names what is missing", async () => {
    api.mock.db().settings.company = {
      name: "Radhe Foods",
      addressLines: [],
      email: "",
      missingForInvoices: [],
    };
    const { user } = renderSection(<CompanySection />, "/settings/company");
    const warning = await screen.findByText("Invoices cannot be issued yet");
    expect(warning.closest("[role='status']")).toHaveTextContent(
      "Still missing: the address, the email address and a VAT id or a tax number.",
    );

    await user.type(
      screen.getByRole("textbox", { name: "Address line 1" }),
      "Hauptstraße 1",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Address line 2" }),
      "60311 Frankfurt",
    );
    await user.type(
      screen.getByRole("textbox", { name: /Email/ }),
      "billing@radhefoods.de",
    );
    await user.type(
      screen.getByRole("textbox", { name: /VAT id/ }),
      "de 123456789",
    );
    await user.click(
      screen.getByRole("button", { name: "Save the company details" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({
      name: "Radhe Foods",
      addressLines: ["Hauptstraße 1", "60311 Frankfurt"],
      email: "billing@radhefoods.de",
      vatId: "DE123456789",
    });
    await waitFor(() =>
      expect(
        screen.queryByText("Invoices cannot be issued yet"),
      ).not.toBeInTheDocument(),
    );
  });

  it("refuses a VAT id the API would refuse, before asking", async () => {
    const { user } = renderSection(<CompanySection />, "/settings/company");
    const vatId = await screen.findByRole("textbox", { name: /VAT id/ });
    await user.clear(vatId);
    await user.type(vatId, "D1");
    await user.click(
      screen.getByRole("button", { name: "Save the company details" }),
    );
    expect(
      await screen.findByText(/A VAT id is two letters of the country/),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});

describe("the delivery fee", () => {
  it("sends the tiers as integer cents, lowest first", async () => {
    const { user } = renderSection(
      <DeliveryFeeSection />,
      "/settings/delivery-fee",
    );
    const from = await screen.findByRole("textbox", {
      name: "Tier 2: order value from",
    });
    expect(
      screen.getByText("From €50.00 delivery is free."),
    ).toBeInTheDocument();

    await user.clear(from);
    await user.type(from, "60");
    await user.click(screen.getByRole("button", { name: "Add a tier" }));
    await user.type(
      screen.getByRole("textbox", { name: "Tier 3: order value from" }),
      "30,50",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Tier 3: delivery fee" }),
      "2.5",
    );
    // The sentences follow what is typed.
    expect(
      screen.getByText("Below €30.50 delivery costs €4.99."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("From €30.50 delivery costs €2.50."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("From €60.00 delivery is free."),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Save the delivery fee" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/settings/delivery-fee",
      body: {
        tiers: [
          { minOrderValue: 0, fee: 499 },
          { minOrderValue: 3050, fee: 250 },
          { minOrderValue: 6000, fee: 0 },
        ],
      },
    });
    expect(api.mock.db().settings.deliveryFee.tiers).toHaveLength(3);
  });

  it("says that the highest tier applies and that placed orders keep their fee", async () => {
    renderSection(<DeliveryFeeSection />, "/settings/delivery-fee");
    expect(
      await screen.findByText("The highest tier an order reaches applies."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Orders that are already placed keep their fee."),
    ).toBeInTheDocument();
  });

  it("does not send tiers that break the rules", async () => {
    const { user } = renderSection(
      <DeliveryFeeSection />,
      "/settings/delivery-fee",
    );
    const first = await screen.findByRole("textbox", {
      name: "Tier 1: order value from",
    });
    await user.clear(first);
    await user.type(first, "50");
    await user.click(
      screen.getByRole("button", { name: "Save the delivery fee" }),
    );

    expect(
      await screen.findByText(/One tier must start at €0\.00/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Another tier already starts at €50.00."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});

describe("orders and returns", () => {
  it("saves each rule through its own endpoint", async () => {
    const { user } = renderSection(<OrdersSection />, "/settings/orders");

    await user.click(await screen.findByRole("radio", { name: "Never" }));
    await user.click(
      screen.getByRole("button", { name: "Save the cancellation rule" }),
    );
    await waitFor(() =>
      expect(writes()).toContainEqual({
        method: "PUT",
        path: "/v1/admin/settings/order-policy",
        body: { customerCancellation: "never" },
      }),
    );

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Method of every new order" }),
      "dhl",
    );
    const german = screen.getByRole("textbox", {
      name: /Delivery estimate \(German\)/,
    });
    await user.clear(german);
    await user.type(german, "3 bis 5 Werktage");
    await user.click(
      screen.getByRole("button", { name: "Save the delivery settings" }),
    );
    await waitFor(() =>
      expect(writes()).toContainEqual({
        method: "PUT",
        path: "/v1/admin/settings/delivery",
        body: {
          defaultMethod: "dhl",
          estimate: { en: "2 to 4 working days", de: "3 bis 5 Werktage" },
        },
      }),
    );

    const days = screen.getByRole("textbox", { name: /Return window/ });
    await user.clear(days);
    await user.type(days, "0");
    // 0 switches return requests off, and the page says so before saving.
    expect(
      screen.getByText("Return requests are switched off"),
    ).toBeInTheDocument();
    // The window for problem reports travels in the same body (5).
    const reportDays = screen.getByRole("textbox", {
      name: /Days to report a problem/,
    });
    await user.clear(reportDays);
    await user.type(reportDays, "21");
    await user.click(
      screen.getByRole("button", { name: "Save the return window" }),
    );
    await waitFor(() =>
      expect(writes()).toContainEqual({
        method: "PUT",
        path: "/v1/admin/settings/return-policy",
        body: { windowDays: 0, issueWindowDays: 21 },
      }),
    );

    expect(writes()).toHaveLength(3);
    const settings = api.mock.db().settings;
    expect(settings.orderPolicy.customerCancellation).toBe("never");
    expect(settings.delivery.defaultMethod).toBe("dhl");
    expect(settings.delivery.estimate.de).toBe("3 bis 5 Werktage");
    expect(settings.returnPolicy.windowDays).toBe(0);
    expect(settings.returnPolicy.issueWindowDays).toBe(21);
  });

  it("explains every cancellation rule", async () => {
    renderSection(<OrdersSection />, "/settings/orders");
    for (const name of [
      "While the order is confirmed",
      "Until the order is dispatched",
      "Never",
    ]) {
      const radio = await screen.findByRole("radio", { name });
      expect(radio).toHaveAccessibleDescription(/Customers/);
    }
    // The demo shop lets customers cancel until dispatch.
    expect(
      screen.getByRole("radio", { name: "Until the order is dispatched" }),
    ).toBeChecked();
  });

  it("needs the delivery estimate in both languages", async () => {
    const { user } = renderSection(<OrdersSection />, "/settings/orders");
    const english = await screen.findByRole("textbox", {
      name: /Delivery estimate \(English\)/,
    });
    await user.clear(english);
    await user.click(
      screen.getByRole("button", { name: "Save the delivery settings" }),
    );
    expect(
      await screen.findByText("The English estimate is required."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("refuses a return window outside 0 to 365 days", async () => {
    const { user } = renderSection(<OrdersSection />, "/settings/orders");
    const days = await screen.findByRole("textbox", { name: /Return window/ });
    await user.clear(days);
    await user.type(days, "366");
    await user.click(
      screen.getByRole("button", { name: "Save the return window" }),
    );
    expect(await screen.findByText("Between 0 and 365.")).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});

describe("the payment settings", () => {
  it("sends the minutes of the payment page as a number", async () => {
    const { user } = renderSection(<PaymentsSection />, "/settings/payments");
    const minutes = await screen.findByRole("textbox", {
      name: /payment page stays open/,
    });
    await user.clear(minutes);
    await user.type(minutes, "120");
    await user.click(
      screen.getByRole("button", { name: "Save the payment settings" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/settings/payments",
      body: { checkoutMinutes: 120 },
    });
  });

  it("keeps to the ranges of the API", async () => {
    const { user } = renderSection(<PaymentsSection />, "/settings/payments");
    const minutes = await screen.findByRole("textbox", {
      name: /payment page stays open/,
    });
    await user.clear(minutes);
    await user.type(minutes, "20");
    await user.click(
      screen.getByRole("button", { name: "Save the payment settings" }),
    );
    expect(
      await screen.findByText("Between 30 and 1,440."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});

describe("the box “Payment methods”", () => {
  const LIST = "The ways of paying the shop offers";
  const box = async () => {
    const heading = await screen.findByRole("heading", {
      name: "Payment methods",
    });
    const section = heading.closest("section");
    if (!section) throw new Error("The box has no section around it");
    return section;
  };
  const names = async (section: HTMLElement) =>
    within(await within(section).findByRole("list", { name: LIST }))
      .getAllByRole("listitem")
      .map((item) => item.textContent);

  it("lists what the shop offers in the order of the API, and where the list comes from", async () => {
    api = installTestApi({ stripe: true });
    await api.signIn();
    renderSection(<PaymentsSection />, "/settings/payments");
    const section = await box();
    expect(await names(section)).toEqual([
      "Credit or debit cardIn German: Kredit- oder DebitkarteVisa, Mastercard, American Express",
      "Apple PayShown to customers whose device has it",
      "Klarna",
      "Google PayShown to customers whose device has it",
      "PayPal",
      // Stripe's own wallet, named since 2026-12-26.
      "LinkShown to customers who saved their card with Link",
    ]);
    expect(within(section).getByText("Read from Stripe")).toBeInTheDocument();
    // The time Stripe was asked last stands beside it.
    const asked = section.querySelector("time")?.getAttribute("datetime");
    expect(Number.isNaN(Date.parse(asked ?? ""))).toBe(false);
    expect(
      within(section).getByText(
        /^Switched on at Stripe, not offered by the shop:/,
      ),
    ).toHaveTextContent(
      "Switched on at Stripe, not offered by the shop: amazon_pay",
    );
    expect(
      within(section).getByText(
        /switched on or off in the Stripe Dashboard \(Settings > Payments > Payment methods\), not here\. The shop follows within about ten minutes\./,
      ),
    ).toBeInTheDocument();
    expect(
      within(section).queryByText("Stripe could not be asked"),
    ).not.toBeInTheDocument();

    // Nothing is set here: no switch, no field, no button, and no call but reading.
    for (const role of ["button", "switch", "checkbox", "textbox"]) {
      expect(within(section).queryAllByRole(role)).toHaveLength(0);
    }
    expect(writes()).toHaveLength(0);
  });

  it("names only what is switched on at Stripe, and nothing that is left out when there is none", async () => {
    api = installTestApi({ stripe: true });
    await api.signIn();
    api.mock.db().stripePaymentMethods = ["card", "klarna"];
    renderSection(<PaymentsSection />, "/settings/payments");
    const section = await box();
    expect(await names(section)).toEqual([
      "Credit or debit cardIn German: Kredit- oder DebitkarteVisa, Mastercard, American Express",
      "Klarna",
    ]);
    expect(within(section).getByText("Read from Stripe")).toBeInTheDocument();
    expect(
      within(section).queryByText(/not offered by the shop/),
    ).not.toBeInTheDocument();
  });

  it("warns while Stripe could not be asked", async () => {
    // Stripe is not connected in the demo (section 18).
    renderSection(<PaymentsSection />, "/settings/payments");
    const section = await box();
    expect(await names(section)).toEqual([
      "Credit or debit cardIn German: Kredit- oder DebitkarteVisa, Mastercard, American Express",
      "PayPal",
    ]);
    const warning = within(section).getByRole("status");
    expect(warning).toHaveTextContent("Stripe could not be asked");
    expect(warning).toHaveTextContent(
      "Meanwhile the shop names cards and PayPal, whatever is switched on at Stripe.",
    );
    expect(warning).toHaveTextContent(
      "the key of the API may not read payment method configurations: a restricted key needs that right",
    );
    expect(
      within(section).queryByText("Read from Stripe"),
    ).not.toBeInTheDocument();
    expect(
      within(section).getByText(/switched on or off in the Stripe Dashboard/),
    ).toBeInTheDocument();
  });

  it("says so when the list could not be read, and leaves the payment setting usable", async () => {
    const real = globalThis.fetch;
    let refuse = true;
    vi.stubGlobal(
      "fetch",
      async (...args: Parameters<typeof fetch>): Promise<Response> => {
        const request = args[0];
        const address =
          typeof request === "string"
            ? request
            : request instanceof URL
              ? request.href
              : request.url;
        if (!refuse || !address.endsWith("/v1/admin/payment-methods")) {
          return real(...args);
        }
        // An API from before 2026-12-25 does not know the call.
        return new Response(
          JSON.stringify({
            statusCode: 404,
            code: "NOT_FOUND",
            message: "Cannot GET /v1/admin/payment-methods",
          }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      },
    );
    const { user } = renderSection(<PaymentsSection />, "/settings/payments");
    const section = await box();
    expect(
      await within(section).findByText(
        "The payment methods could not be loaded",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: /payment page stays open/ }),
    ).toHaveValue("60");

    refuse = false;
    await user.click(
      within(section).getByRole("button", { name: "Try again" }),
    );
    expect(await names(section)).toHaveLength(2);
  });
});

describe("permissions", () => {
  it("shows the settings to a reader, locked", async () => {
    await api.signIn("viewer");
    renderSection(<PaymentsSection />, "/settings/payments", ["settings.read"]);
    const minutes = await screen.findByRole("textbox", {
      name: /payment page stays open/,
    });
    expect(minutes).toHaveValue("60");
    expect(minutes).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Save the payment settings" }),
    ).toBeDisabled();
    expect(
      screen.getByLabelText(
        'Your role does not include "Shop settings: manage".',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Your role can read the settings, not change them."),
    ).toBeInTheDocument();
    // The box "Payment methods" is read with the same permission.
    expect(
      await screen.findByRole("list", {
        name: "The ways of paying the shop offers",
      }),
    ).toBeInTheDocument();
  });

  it("does not ask the API without the right to read the settings", () => {
    renderSection(<CompanySection />, "/settings/company", ["orders.read"]);
    expect(
      screen.getByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("links the sections as tabs and marks the one that is open", async () => {
    renderSection(<DeliveryFeeSection />, "/settings/delivery-fee");
    const nav = screen.getByRole("navigation", {
      name: "Sections of the shop settings",
    });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/settings/company",
      "/settings/shipping",
      "/settings/delivery-fee",
      "/settings/pricing",
      "/settings/order-costs",
      "/settings/orders",
      "/settings/payments",
      "/settings/footer",
      "/settings/cookie-consent",
      "/settings/shopping-carts",
      // Temporary (37): goes when the design of the emails is chosen.
      "/settings/email-testing",
    ]);
    expect(
      within(nav).getByRole("link", { name: "Delivery fee" }),
    ).toHaveAttribute("aria-current", "page");
  });
});

describe("the order costs", () => {
  const field = (name: string) => {
    const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (!found) throw new Error(`No field "${name}" on the page`);
    return found;
  };
  const render = (permissions?: string[]) =>
    renderSection(<OrderCostsSection />, "/settings/order-costs", permissions);

  it("shows what the API has and sends the whole document as whole cents", async () => {
    const { user } = render();
    const save = await screen.findByRole("button", {
      name: "Save the order costs",
    });
    // Until an admin saves something: no costs, no VAT rate of the delivery
    // service, and 1.5 % + 0.25 euros.
    expect(field("deliveryCost")).toHaveValue("0.00");
    expect(field("deliveryCostVatRate")).toHaveValue("");
    expect(field("paymentFee.percent")).toHaveValue("1.5");
    expect(field("paymentFee.fixed")).toHaveValue("0.25");
    expect(save).toBeDisabled();

    await user.clear(field("deliveryCost"));
    await user.type(field("deliveryCost"), "4.5");
    await user.clear(field("packagingCost"));
    await user.type(field("packagingCost"), "0,80");
    await user.click(save);

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/finance/settings",
      // The rate was left empty: it is sent all the same, as `null`.
      body: {
        deliveryCost: 450,
        deliveryCostVatRate: null,
        packagingCost: 80,
        otherCost: 0,
        paymentFee: { percent: 1.5, fixed: 25 },
      },
    });
    expect(api.mock.db().orderCosts.deliveryCost).toBe(450);
    expect(await screen.findByText("Order costs saved")).toBeInTheDocument();
    // The form follows what the API keeps, and has nothing left to save.
    await waitFor(() => expect(field("deliveryCost")).toHaveValue("4.50"));
    expect(save).toBeDisabled();
  });

  it("takes the VAT rate of the delivery service: 19, 0 and empty are three answers", async () => {
    const { user } = render();
    const save = await screen.findByRole("button", {
      name: "Save the order costs",
    });
    const rate = screen.getByRole("textbox", {
      name: /^VAT rate of the delivery service \(%\)/,
    });
    expect(rate).toBe(field("deliveryCostVatRate"));
    // Nothing is filled in for the admin.
    expect(rate).toHaveValue("");
    expect(rate).not.toBeRequired();
    expect(rate).toHaveAccessibleDescription(
      "As on the invoice of your delivery service. Leave empty if you do not know it: no VAT is then taken out. Counts for orders placed from now on.",
    );
    const sent = () =>
      (writes().at(-1)?.body as { deliveryCostVatRate?: unknown })
        .deliveryCostVatRate;

    await user.type(rate, "19");
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(sent()).toBe(1900);
    expect(api.mock.db().orderCosts.deliveryCostVatRate).toBe(1900);
    await waitFor(() => expect(save).toBeDisabled());
    expect(rate).toHaveValue("19");

    // An invoice without VAT.
    await user.clear(rate);
    await user.type(rate, "0");
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(sent()).toBe(0);
    expect(api.mock.db().orderCosts.deliveryCostVatRate).toBe(0);
    await waitFor(() => expect(save).toBeDisabled());
    expect(rate).toHaveValue("0");

    // Not known any more: cleared with `null`, not left out.
    await user.clear(rate);
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes().at(-1)?.body).toHaveProperty("deliveryCostVatRate", null);
    expect(api.mock.db().orderCosts.deliveryCostVatRate).toBeNull();
    await waitFor(() => expect(save).toBeDisabled());
    expect(rate).toHaveValue("");
  });

  it("does not send a VAT rate of the delivery service the API would refuse", async () => {
    const { user } = render();
    const save = await screen.findByRole("button", {
      name: "Save the order costs",
    });
    await user.type(field("deliveryCostVatRate"), "119");
    await user.click(save);
    expect(
      await screen.findByText(
        "A percentage from 0 to 100 with at most two decimals, or empty. Example: 19",
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("keeps the stored rate when a request leaves it out, as the API does", async () => {
    const costs = {
      deliveryCost: 450,
      packagingCost: 80,
      otherCost: 20,
      paymentFee: { percent: 1.5, fixed: 25 },
    };
    await api.request("PUT", "/v1/admin/finance/settings", {
      ...costs,
      deliveryCostVatRate: 1900,
    });
    // A screen from before the rate existed does not send it.
    await api.request("PUT", "/v1/admin/finance/settings", costs);
    expect(api.mock.db().orderCosts.deliveryCostVatRate).toBe(1900);
    await api.request("PUT", "/v1/admin/finance/settings", {
      ...costs,
      deliveryCostVatRate: null,
    });
    expect(api.mock.db().orderCosts.deliveryCostVatRate).toBeNull();
    for (const refused of [10_001, -1, 19.5, "19"]) {
      await expect(
        api.request("PUT", "/v1/admin/finance/settings", {
          ...costs,
          deliveryCostVatRate: refused,
        }),
      ).rejects.toThrow(/answered 400/);
    }
  });

  it("gives an example of the payment fee that follows the inputs", async () => {
    const { user } = render();
    expect(
      await screen.findByText(
        "An order of €50.00 would cost €0.75 + €0.25 = €1.00 in payment fees.",
      ),
    ).toBeInTheDocument();
    await user.clear(field("paymentFee.percent"));
    await user.type(field("paymentFee.percent"), "2.8");
    expect(
      screen.getByText(
        "An order of €50.00 would cost €1.40 + €0.25 = €1.65 in payment fees.",
      ),
    ).toBeInTheDocument();
    await user.clear(field("paymentFee.fixed"));
    expect(
      screen.getByText(
        "The example follows once the percentage and the amount are complete.",
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("says what a change counts for and where product prices come from", async () => {
    render();
    await screen.findByRole("button", { name: "Save the order costs" });
    expect(
      screen.getByText(
        "Counts for orders placed from now on. Earlier orders keep the costs they were placed with.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The payment fee is an estimate. The real fee of each payment replaces it once Stripe reports it.",
      ),
    ).toBeInTheDocument();
    expect(
      screen
        .getByText(/Product prices are calculated on the page/)
        .closest("li"),
    ).toHaveTextContent(
      "Product prices are calculated on the page Pricing & supplier.",
    );
  });

  it("does not send a value the API would refuse", async () => {
    const { user } = render();
    const save = await screen.findByRole("button", {
      name: "Save the order costs",
    });
    await user.clear(field("paymentFee.percent"));
    await user.type(field("paymentFee.percent"), "101");
    await user.click(save);
    expect(
      await screen.findByText(
        "A percentage from 0 to 100 with at most two decimals. Example: 1.5",
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("is read-only without the right to change order costs", async () => {
    render(["finance.read"]);
    const save = await screen.findByRole("button", {
      name: "Save the order costs",
    });
    expect(save).toBeDisabled();
    expect(field("deliveryCost")).toBeDisabled();
    expect(
      screen.getByLabelText(
        'Your role does not include "Costs and profit: manage".',
      ),
    ).toBeInTheDocument();
  });

  it("opens for a role that holds only costs and profit, with its tab alone", async () => {
    render(["finance.read", "finance.manage"]);
    await screen.findByRole("button", { name: "Save the order costs" });
    const nav = screen.getByRole("navigation", {
      name: "Sections of the shop settings",
    });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/settings/order-costs"]);
    // The other settings are not this role's: they are not asked for.
    expect(api.calls.map((call) => call.path)).toEqual([
      "/v1/admin/finance/settings",
    ]);
  });

  it("stays shut, tab and page, without the right to see costs and profit", async () => {
    render(["settings.read", "settings.manage"]);
    expect(
      await screen.findByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Costs and profit: read/)).toBeInTheDocument();
    const nav = screen.getByRole("navigation", {
      name: "Sections of the shop settings",
    });
    expect(
      within(nav).queryByRole("link", { name: "Order costs" }),
    ).not.toBeInTheDocument();
    expect(
      api.calls.some((call) => call.path.startsWith("/v1/admin/finance")),
    ).toBe(false);
  });
});
