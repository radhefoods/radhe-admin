// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingSettingsResult } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { billingMoneyInput } from "../format";
import { BillingSettingsView } from "./settings-view";

// The page shows what the API answers and sends the whole object back:
// every expectation is read through the API in the test, not taken from
// the demo data.

let api: TestApi;

vi.setConfig({ testTimeout: 60_000 });

const PATH = "/v1/admin/billing/settings";

const writes = () => api.calls.filter((call) => call.method !== "GET");

const settingsOf = () => api.request<BillingSettingsResult>("GET", PATH);

/** A field of the form by the name the form gives it. */
function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

async function renderSettings(permissions?: string[]) {
  const rendered = renderPanel(<BillingSettingsView />, {
    path: "/billing/settings",
    permissions,
  });
  await screen.findByRole("form", {
    name: "Settings of billing and accounting",
  });
  return rendered;
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the settings of billing", () => {
  it("shows the settings as the API answers them", async () => {
    const { settings, companyMissing, archiveEnabled } = await settingsOf();
    api.calls.length = 0;
    await renderSettings();

    expect(field("paymentTermDays")).toHaveValue(
      String(settings.paymentTermDays),
    );
    expect(field("smallInvoiceLimit")).toHaveValue(
      billingMoneyInput(settings.smallInvoiceLimit, "en"),
    );
    expect(field("thresholds.turnover")).toHaveValue(
      billingMoneyInput(settings.thresholds.turnover, "en"),
    );
    expect(field("bank.iban")).toHaveValue(settings.bank.iban);
    expect(field("vatReturn.interval")).toHaveValue(
      settings.vatReturn.interval,
    );
    expect(field("texts.invoiceIntro.de")).toHaveValue(
      settings.texts.invoiceIntro.de,
    );
    // A row per VAT rate, a level per reminder, a block per category.
    settings.vatRates.forEach((_, index) => field(`vatRates.${index}.rate`));
    settings.reminders.forEach((level, index) => {
      expect(field(`reminders.${index}.fee`)).toHaveValue(
        billingMoneyInput(level.fee, "en"),
      );
    });
    settings.categories.forEach((category, index) => {
      expect(field(`categories.${index}.account`)).toHaveValue(
        category.account,
      );
    });

    // The two notices follow the answer.
    const company = screen.queryByRole("link", {
      name: "Open the company settings",
    });
    if (companyMissing.length > 0) {
      expect(company).toHaveAttribute("href", "/settings/company");
    } else {
      expect(company).not.toBeInTheDocument();
    }
    const archive = screen.queryByText("The archive is switched off");
    if (archiveEnabled) expect(archive).not.toBeInTheDocument();
    else expect(archive).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("saves without a change, and again after changing the payment term", async () => {
    const before = (await settingsOf()).settings;
    const days = before.paymentTermDays === 30 ? 21 : 30;
    api.calls.length = 0;
    const { user, unhandled } = await renderSettings();

    // The note and the account of tax-free deliveries within the EU are gone.
    expect(
      document.querySelector('[name^="texts.intraCommunity"]'),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('[name="datev.intraCommunity"]'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    // The form sends what the API answered, and nothing the API does not know.
    expect(writes()[0]?.method).toBe("PUT");
    expect(writes()[0]?.body).toEqual(before);
    expect(JSON.stringify(writes()[0]?.body)).not.toContain("intraCommunity");
    await screen.findByText("Settings saved");
    expect((await settingsOf()).settings).toEqual(before);

    await user.clear(field("paymentTermDays"));
    await user.type(field("paymentTermDays"), String(days));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.body).toEqual({ ...before, paymentTermDays: days });
    expect(JSON.stringify(writes()[1]?.body)).not.toContain("intraCommunity");
    await waitFor(async () =>
      expect((await settingsOf()).settings.paymentTermDays).toBe(days),
    );
    expect(unhandled).toEqual([]);
  });

  it("saves the whole object with what was changed", async () => {
    const before = (await settingsOf()).settings;
    const days = before.paymentTermDays === 30 ? 21 : 30;
    api.calls.length = 0;
    const { user, unhandled } = await renderSettings();

    await user.clear(field("paymentTermDays"));
    await user.type(field("paymentTermDays"), String(days));
    await user.clear(field("bank.accountHolder"));
    await user.type(field("bank.accountHolder"), "Radhe Foods Test");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const [call] = writes();
    expect(call?.method).toBe("PUT");
    expect(call?.path).toBe(PATH);
    // One save sends everything: what was not touched goes back as it came.
    expect(call?.body).toEqual({
      ...before,
      paymentTermDays: days,
      bank: { ...before.bank, accountHolder: "Radhe Foods Test" },
    });

    // The toasts of the test before can still be on the page.
    await screen.findAllByText("Settings saved");
    const after = (await settingsOf()).settings;
    expect(after.paymentTermDays).toBe(days);
    expect(after.bank.accountHolder).toBe("Radhe Foods Test");
    // The form holds the answer: nothing is left to save.
    expect(field("paymentTermDays")).toHaveValue(String(days));
    expect(
      screen.queryByText("There are changes that are not saved."),
    ).not.toBeInTheDocument();
    expect(unhandled).toEqual([]);
  });

  it("sends nothing while a field is wrong, and says so at the field", async () => {
    api.calls.length = 0;
    const { user } = await renderSettings();

    await user.clear(field("paymentTermDays"));
    await user.type(field("paymentTermDays"), "soon");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(field("paymentTermDays")).toHaveAttribute("aria-invalid", "true"),
    );
    expect(writes()).toEqual([]);
  });

  it("shows everything and changes nothing with billing.read only", async () => {
    const { settings } = await settingsOf();
    api.calls.length = 0;
    await renderSettings(["billing.read"]);

    expect(field("paymentTermDays")).toHaveValue(
      String(settings.paymentTermDays),
    );
    for (const name of [
      "paymentTermDays",
      "bank.iban",
      "vatReturn.interval",
      "texts.invoiceIntro.de",
      "categories.0.account",
    ]) {
      expect(field(name)).toBeDisabled();
    }
    for (const button of screen.queryAllByRole("button")) {
      // A message of an earlier save may still be on the screen: its close button is not the page's.
      if (button.closest("[data-sonner-toast]")) continue;
      // Adding and removing rows is switched off with the fields.
      expect(button).toBeDisabled();
    }
    expect(
      screen.queryByRole("button", { name: "Save changes" }),
    ).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("asks for the VAT rate of the fee only with the reverse charge, and keeps it without", async () => {
    const before = (await settingsOf()).settings;
    expect(before.paymentFees.treatment).toBe("reverse_charge");
    api.calls.length = 0;
    const { user } = await renderSettings();

    const treatment = field("paymentFees.treatment");
    expect(treatment).toHaveValue("reverse_charge");
    expect(
      within(treatment)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Reverse charge (§ 13b UStG)", "No VAT"]);
    expect(field("paymentFees.vatRate")).toBeInTheDocument();

    await user.selectOptions(treatment, "no_vat");
    await waitFor(() =>
      expect(
        document.querySelector('[name="paymentFees.vatRate"]'),
      ).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    // The rate goes back as it was saved.
    expect(writes()[0]?.body).toEqual({
      ...before,
      paymentFees: { treatment: "no_vat", vatRate: before.paymentFees.vatRate },
    });
    await waitFor(async () =>
      expect((await settingsOf()).settings.paymentFees.treatment).toBe(
        "no_vat",
      ),
    );
  });
});
