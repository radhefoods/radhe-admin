// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillingCategory,
  BillingContact,
  BillingEntryInput,
  BillingEntryResult,
  BillingSettingsResult,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { installUpload } from "@/test/upload";
import { billingMoneyInput } from "../format";
import { BillingEntriesView } from "./entries-view";
import { BillingEntryEditView, BillingEntryNewView } from "./entry-form";
import { BillingEntryView } from "./entry-view";

// Expenses and other income against the mock API: an expense with an
// uploaded receipt, an e-invoice read into the form, the payments and the
// void of an entry, what the API refuses at its field, and a role that may
// only read. Every entry is made by the test itself.

vi.setConfig({ testTimeout: 30_000 });

let api: TestApi;
let settings: BillingSettingsResult["settings"];
let expenseCategory: BillingCategory;
let incomeCategory: BillingCategory;

const BILLING = "/v1/admin/billing";
const ENTRIES = `${BILLING}/entries`;
const FILES = `${BILLING}/files`;
const READ_ONLY = ["billing.read"];
const today = berlinDay();

type User = ReturnType<typeof renderPanel>["user"];

/** The requests that change something. */
const writes = () => api.calls.filter((call) => call.method !== "GET");
const written = () => writes().map((call) => `${call.method} ${call.path}`);

function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

/** The field of the supplier or payer: a text field that offers contacts. */
const party = (label: RegExp = /Supplier/) =>
  screen.getByRole<HTMLInputElement>("combobox", { name: label });

/** A day typed into a date field. */
const setDay = (name: string, day: string) =>
  fireEvent.change(field(name), { target: { value: day } });

/** An entry of the test, created through the API: an open expense of 107.00. */
async function entry(
  input: Partial<BillingEntryInput> = {},
): Promise<BillingEntryResult> {
  const created = await api.request<BillingEntryResult>("POST", ENTRIES, {
    type: "expense",
    date: today,
    partyName: "Mühle Sonnenkorn KG",
    number: "RE-2026-118",
    description: "Wheat flour, 20 sacks",
    category: expenseCategory.key,
    lines: [{ vatRate: 700, amount: 10_700 }],
    ...input,
  });
  api.calls.length = 0;
  return created;
}

const stored = (id: string) =>
  api.request<BillingEntryResult>("GET", `${ENTRIES}/${id}`);

/** A receipt the archive takes: the first bytes say it is a PDF. */
const pdf = (name: string) =>
  new File(["%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"], name, {
    type: "application/pdf",
  });

/** An electronic invoice (CII, the XML of an XRechnung): 100.00 net at 7 %. */
const eInvoice = (name = "rechnung-0457.xml") =>
  new File(
    [
      `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>RE-2026-0457</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261201</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Basmati rice 25 kg</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>25.00</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">4</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>7</ram:RateApplicablePercent></ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>100.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Reishandel Nord GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:PostcodeCode>20095</ram:PostcodeCode><ram:LineOne>Speicherstraße 8</ram:LineOne><ram:CityName>Hamburg</ram:CityName><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE123456789</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty><ram:Name>Radhe Foods</ram:Name></ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>
      <ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">20261130</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:ApplicableTradeTax><ram:CalculatedAmount>7.00</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>100.00</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>7</ram:RateApplicablePercent></ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>100.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">7.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>107.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>107.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`,
    ],
    name,
    { type: "application/xml" },
  );

/** Fills what a form still lacks after an e-invoice was read into it. */
async function complete(user: User) {
  if (party().value === "") await user.type(party(), "Reishandel Nord GmbH");
  if (field("date").value === "") setDay("date", today);
  if (field("description").value === "") {
    await user.type(field("description"), "Basmati rice 25 kg");
  }
  if (field("lines.0.amount").value === "") {
    await user.type(field("lines.0.amount"), "100.00");
  }
  await user.selectOptions(field("category"), expenseCategory.key);
}

/** Reads the e-invoice into the form of a new expense. */
async function readEInvoice(user: User) {
  await user.upload(
    await screen.findByLabelText("Choose an electronic invoice"),
    eInvoice(),
  );
  await waitFor(() => expect(written()).toContain(`POST ${ENTRIES}/e-invoice`));
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  settings = (
    await api.request<BillingSettingsResult>("GET", `${BILLING}/settings`)
  ).settings;
  const category = (type: BillingCategory["type"]) => {
    const found = settings.categories.find(
      (entry) => entry.type === type && entry.active,
    );
    if (!found) throw new Error(`No active ${type} category in the settings`);
    return found;
  };
  expenseCategory = category("expense");
  incomeCategory = category("income");
  api.calls.length = 0;
});

describe("the list of expenses and income", () => {
  it("lists the entries and leads to the two forms", async () => {
    await entry();
    renderPanel(<BillingEntriesView />, { path: "/billing/entries" });

    expect(
      (await screen.findAllByRole("link", { name: "Mühle Sonnenkorn KG" }))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "New expense" })).toHaveAttribute(
      "href",
      "/billing/entries/new",
    );
    expect(screen.getByRole("link", { name: "New income" })).toHaveAttribute(
      "href",
      "/billing/entries/new?type=income",
    );
  });

  it("asks the API for the filters in the address", async () => {
    const made = await entry();
    renderPanel(<BillingEntriesView />, {
      path: `/billing/entries?type=expense&state=open&from=${today}&q=Sonnenkorn`,
    });

    expect(
      (await screen.findAllByRole("link", { name: "Mühle Sonnenkorn KG" }))
        .length,
    ).toBeGreaterThan(0);
    const asked = api.calls.find((call) => call.path.startsWith(`${ENTRIES}?`));
    expect(asked?.path).toContain("type=expense");
    expect(asked?.path).toContain("state=open");
    expect(asked?.path).toContain(`from=${today}`);
    expect(asked?.path).toContain("q=Sonnenkorn");
    expect(made.entry.state).toBe("open");
  });
});

describe("an expense with a receipt", () => {
  it("uploads the receipt first and saves the entry with its id", async () => {
    installUpload("works");
    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });

    await user.upload(
      await screen.findByLabelText("Choose receipt files"),
      pdf("receipt-118.pdf"),
    );
    await waitFor(() => expect(written()).toEqual([`POST ${FILES}`]));
    expect(await screen.findByText("receipt-118.pdf")).toBeInTheDocument();

    await user.type(party(), "Mühle Sonnenkorn KG");
    setDay("date", today);
    await user.type(field("number"), "RE-2026-118");
    await user.type(field("description"), "Wheat flour, 20 sacks");
    await user.selectOptions(field("category"), expenseCategory.key);
    await user.type(field("lines.0.amount"), "107.00");
    setDay("paidOn", today);
    await user.click(screen.getByRole("button", { name: "Save expense" }));

    await waitFor(() =>
      expect(written()).toEqual([`POST ${FILES}`, `POST ${ENTRIES}`]),
    );
    const body = writes()[1]?.body as BillingEntryInput;
    expect(body).toMatchObject({
      type: "expense",
      date: today,
      partyName: "Mühle Sonnenkorn KG",
      number: "RE-2026-118",
      description: "Wheat flour, 20 sacks",
      category: expenseCategory.key,
      taxTreatment: "domestic",
      amountsIncludeVat: true,
      // Whole cents, and the rate the settings name as the default.
      lines: [{ vatRate: settings.defaultVatRate, amount: 10_700 }],
      validInvoice: true,
      supplierCashAccounting: false,
      paid: { date: today, method: "bank_transfer" },
    });
    expect(body.fileIds).toHaveLength(1);
    // What does not belong to this entry is left out.
    expect(body).not.toHaveProperty("contactId");
    expect(body).not.toHaveProperty("importVat");
    expect(body.lines[0]).not.toHaveProperty("vat");

    await waitFor(() =>
      expect(testNavigation.location).toMatch(
        /^\/billing\/entries\/[0-9a-f]{24}$/,
      ),
    );
    const id = testNavigation.location.split("/").pop() ?? "";
    const saved = await stored(id);
    expect(saved.files.map((file) => file.name)).toEqual(["receipt-118.pdf"]);
    expect(saved.files[0]?.id).toBe(body.fileIds?.[0]);
    expect(saved.entry.state).toBe("paid");
  });

  it("takes a supplier from the contacts with the role supplier", async () => {
    const supplier = await api.request<BillingContact>(
      "POST",
      `${BILLING}/contacts`,
      {
        roles: ["supplier"],
        name: "Mühle Sonnenkorn KG",
        vatId: "DE123456789",
        address: { city: "Worms", countryCode: "DE" },
        cashAccounting: true,
      },
    );
    api.calls.length = 0;
    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });
    await screen.findByLabelText("Choose receipt files");

    await user.type(party(), "Sonnen");
    await user.click(
      await screen.findByRole("option", { name: /Mühle Sonnenkorn KG/ }),
    );
    expect(
      api.calls.some(
        (call) =>
          call.path.startsWith(`${BILLING}/contacts?`) &&
          call.path.includes("role=supplier") &&
          call.path.includes("q=Sonnen"),
      ),
    ).toBe(true);
    expect(party()).toHaveValue("Mühle Sonnenkorn KG");
    expect(field("partyCountry")).toHaveValue("DE");
    // The contact says how the supplier is taxed.
    expect(
      screen.getByRole("checkbox", { name: "Supplier taxed on payments" }),
    ).toBeChecked();

    setDay("date", today);
    await user.type(field("description"), "Wheat flour, 20 sacks");
    await user.selectOptions(field("category"), expenseCategory.key);
    await user.type(field("lines.0.amount"), "53.50");
    await user.click(screen.getByRole("button", { name: "Save expense" }));

    await waitFor(() => expect(written()).toEqual([`POST ${ENTRIES}`]));
    expect(writes()[0]?.body).toMatchObject({
      contactId: supplier.id,
      partyName: "Mühle Sonnenkorn KG",
      partyCountry: "DE",
      supplierCashAccounting: true,
      lines: [{ amount: 5350 }],
    });
    expect(writes()[0]?.body).not.toHaveProperty("fileIds");
    expect(writes()[0]?.body).not.toHaveProperty("paid");
  });

  it("does not send a form that lacks what the API needs", async () => {
    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });
    await user.click(
      await screen.findByRole("button", { name: "Save expense" }),
    );

    expect(
      (await screen.findAllByText("Fill this in.")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText("Enter an amount, for example 19.90."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("says a duplicate plainly at the invoice number", async () => {
    await entry();
    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });
    await screen.findByLabelText("Choose receipt files");

    await user.type(party(), "Mühle Sonnenkorn KG");
    setDay("date", today);
    await user.type(field("number"), "RE-2026-118");
    await user.type(field("description"), "The same invoice again");
    await user.selectOptions(field("category"), expenseCategory.key);
    await user.type(field("lines.0.amount"), "107.00");
    await user.click(screen.getByRole("button", { name: "Save expense" }));

    expect(
      await screen.findByText(
        "An entry with this supplier and this invoice number exists already.",
      ),
    ).toBeInTheDocument();
    expect(field("number")).toHaveAttribute("aria-invalid", "true");
    expect(testNavigation.location).toBe("/billing/entries/new");
  });

  it("puts a refusal of the tax treatment at the field the API names", async () => {
    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });
    await screen.findByLabelText("Choose receipt files");

    await user.type(party(), "Mühle Sonnenkorn KG");
    // Goods from the EU, and a supplier in Germany: the API refuses the country.
    await user.type(field("partyCountry"), "de");
    await user.selectOptions(field("taxTreatment"), "eu_acquisition");
    setDay("date", today);
    await user.type(field("description"), "Olive oil");
    await user.selectOptions(field("category"), expenseCategory.key);
    await user.type(field("lines.0.amount"), "200.00");
    await user.click(screen.getByRole("button", { name: "Save expense" }));

    await waitFor(() => expect(written()).toEqual([`POST ${ENTRIES}`]));
    const body = writes()[0]?.body as BillingEntryInput;
    expect(body).toMatchObject({
      taxTreatment: "eu_acquisition",
      partyCountry: "DE",
    });
    // The buyer owes the VAT: the amount is net, and never at the rate 0.
    expect(body).not.toHaveProperty("amountsIncludeVat");
    expect(body.lines[0]?.vatRate).not.toBe(0);
    expect(
      await screen.findByText("This country does not fit the tax treatment."),
    ).toBeInTheDocument();
    expect(field("partyCountry")).toHaveAttribute("aria-invalid", "true");
    expect(testNavigation.location).toBe("/billing/entries/new");
  });
});

describe("an e-invoice read into the form", () => {
  it("fills the form, keeps the file as the receipt and saves the entry", async () => {
    installUpload("works");
    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });

    await readEInvoice(user);
    expect(
      await screen.findByRole("region", { name: "What the invoice states" }),
    ).toBeInTheDocument();
    // The form took what the invoice states.
    await waitFor(() => expect(party()).not.toHaveValue(""));
    expect(field("number")).not.toHaveValue("");
    expect(field("lines.0.amount")).not.toHaveValue("");
    // The file of the invoice is the receipt of the entry.
    expect(await screen.findByText("rechnung-0457.xml")).toBeInTheDocument();

    await complete(user);
    await user.click(screen.getByRole("button", { name: "Save expense" }));

    await waitFor(() =>
      expect(written()).toEqual([
        `POST ${ENTRIES}/e-invoice`,
        `POST ${ENTRIES}`,
      ]),
    );
    const body = writes()[1]?.body as BillingEntryInput;
    expect(body.type).toBe("expense");
    expect(body.fileIds).toHaveLength(1);
    await waitFor(() =>
      expect(testNavigation.location).toMatch(
        /^\/billing\/entries\/[0-9a-f]{24}$/,
      ),
    );
    const id = testNavigation.location.split("/").pop() ?? "";
    expect((await stored(id)).files.map((file) => file.name)).toEqual([
      "rechnung-0457.xml",
    ]);
  });

  it("links to the entry that has the invoice already instead of saving it twice", async () => {
    installUpload("works");
    const first = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });
    await readEInvoice(first.user);
    await screen.findByRole("region", { name: "What the invoice states" });
    await complete(first.user);
    await first.user.click(
      screen.getByRole("button", { name: "Save expense" }),
    );
    await waitFor(() =>
      expect(testNavigation.location).toMatch(
        /^\/billing\/entries\/[0-9a-f]{24}$/,
      ),
    );
    const id = testNavigation.location.split("/").pop() ?? "";
    first.unmount();
    api.calls.length = 0;

    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
    });
    await readEInvoice(user);

    expect(
      await screen.findByText("This invoice is entered already"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open the entry" }),
    ).toHaveAttribute("href", `/billing/entries/${id}`);
    // Nothing was filled in, and nothing can be saved a second time.
    expect(field("number")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Save expense" })).toBeDisabled();
    expect(written()).toEqual([`POST ${ENTRIES}/e-invoice`]);
  });
});

describe("an income", () => {
  it("is saved without any field of the VAT", async () => {
    const { user } = renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new?type=income",
    });
    await screen.findByLabelText("Choose receipt files");

    expect(
      screen.getByRole("heading", { name: "New income" }),
    ).toBeInTheDocument();
    expect(document.querySelector('[name="taxTreatment"]')).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Read e-invoice" }),
    ).not.toBeInTheDocument();

    await user.type(party(/Payer/), "Sparkasse Mainz");
    setDay("date", today);
    await user.type(field("description"), "Interest for the quarter");
    await user.selectOptions(field("category"), incomeCategory.key);
    await user.type(field("lines.0.amount"), "12.40");
    await user.click(screen.getByRole("button", { name: "Save income" }));

    await waitFor(() => expect(written()).toEqual([`POST ${ENTRIES}`]));
    const body = writes()[0]?.body as BillingEntryInput;
    expect(body).toMatchObject({
      type: "income",
      partyName: "Sparkasse Mainz",
      category: incomeCategory.key,
      lines: [{ vatRate: 0, amount: 1240 }],
    });
    for (const key of [
      "taxTreatment",
      "amountsIncludeVat",
      "importVat",
      "validInvoice",
      "supplierCashAccounting",
    ]) {
      expect(body).not.toHaveProperty(key);
    }
    await waitFor(() =>
      expect(testNavigation.location).toMatch(
        /^\/billing\/entries\/[0-9a-f]{24}$/,
      ),
    );
  });
});

describe("the form of an existing entry", () => {
  it("shows the lines as they are stored and sends them back unchanged", async () => {
    const made = await entry({
      lines: [{ vatRate: 700, amount: 10_700, vat: 700 }],
    });
    const before = made.entry;
    const { user } = renderPanel(<BillingEntryEditView />, {
      path: `/billing/entries/${before.id}/edit`,
      params: { id: before.id },
    });

    await screen.findByRole("heading", { name: "Change expense" });
    const line = before.lines[0];
    expect(field("lines.0.amount")).toHaveValue(
      billingMoneyInput(line?.gross, "en"),
    );
    expect(field("lines.0.vat")).toHaveValue(
      billingMoneyInput(line?.vat, "en"),
    );
    expect(field("lines.0.vatRate")).toHaveValue(String(line?.vatRate));
    // A payment is recorded on the page of the entry, not here.
    expect(document.querySelector('[name="paidOn"]')).toBeNull();

    await user.clear(field("description"));
    await user.type(field("description"), "Wheat flour, 20 sacks of 25 kg");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(written()).toEqual([`PUT ${ENTRIES}/${before.id}`]),
    );
    const body = writes()[0]?.body as BillingEntryInput;
    expect(body).toMatchObject({
      type: "expense",
      description: "Wheat flour, 20 sacks of 25 kg",
      amountsIncludeVat: true,
      lines: [{ vatRate: line?.vatRate, amount: line?.gross, vat: line?.vat }],
    });
    expect(body).not.toHaveProperty("paid");
    expect(body).not.toHaveProperty("fileIds");

    const after = (await stored(before.id)).entry;
    expect(after.lines).toEqual(before.lines);
    expect(after.gross).toBe(before.gross);
    await waitFor(() =>
      expect(testNavigation.location).toBe(`/billing/entries/${before.id}`),
    );
  });
});

describe("the page of an entry", () => {
  it("records a payment with the open amount and today, and voids it with a reason", async () => {
    const made = await entry();
    const id = made.entry.id;
    const { user } = renderPanel(<BillingEntryView />, {
      path: `/billing/entries/${id}`,
      params: { id },
    });

    await screen.findByRole("heading", { name: "Mühle Sonnenkorn KG" });
    const payments = screen.getByRole("region", { name: "Payments" });
    expect(payments).toHaveTextContent("No payment recorded.");
    await user.click(
      within(payments).getByRole("button", { name: "Record payment" }),
    );
    let dialog = await screen.findByRole("alertdialog");
    // The amount is the API's `outstanding`, the day is today.
    expect(within(dialog).getByLabelText(/^Amount/)).toHaveValue(
      billingMoneyInput(made.entry.outstanding, "en"),
    );
    expect(within(dialog).getByLabelText(/^Day/)).toHaveValue(today);
    await user.click(
      within(dialog).getByRole("button", { name: "Record payment" }),
    );

    await waitFor(() =>
      expect(written()).toEqual([`POST ${ENTRIES}/${id}/payments`]),
    );
    expect(writes()[0]?.body).toEqual({
      amount: made.entry.outstanding,
      date: today,
      method: "bank_transfer",
    });
    const paid = (await stored(id)).entry;
    expect(paid.state).toBe("paid");
    const list = await within(payments).findByRole("list", {
      name: "Payments of the entry",
    });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);

    await user.click(
      within(list).getByRole("button", { name: /^Void the payment of/ }),
    );
    dialog = await screen.findByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", {
      name: "Void the payment",
    });
    // The API keeps the reason: without one nothing is sent.
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Reason"), "Booked twice");
    await user.click(confirm);

    const paymentId = paid.payments[0]?.id;
    await waitFor(() =>
      expect(written()).toEqual([
        `POST ${ENTRIES}/${id}/payments`,
        `POST ${ENTRIES}/${id}/payments/${paymentId}/void`,
      ]),
    );
    expect(writes()[1]?.body).toEqual({ reason: "Booked twice" });
    expect((await stored(id)).entry.state).toBe("open");
    await waitFor(() => expect(list).toHaveTextContent("Reason: Booked twice"));
  });

  it("voids the entry with a reason and offers no change afterwards", async () => {
    const made = await entry();
    const id = made.entry.id;
    const { user } = renderPanel(<BillingEntryView />, {
      path: `/billing/entries/${id}`,
      params: { id },
    });

    expect(await screen.findByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      `/billing/entries/${id}/edit`,
    );
    await user.click(screen.getByRole("button", { name: "Void entry" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.type(
      within(dialog).getByLabelText("Reason"),
      "Entered for the wrong company",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Void the entry" }),
    );

    await waitFor(() =>
      expect(written()).toEqual([`POST ${ENTRIES}/${id}/void`]),
    );
    expect(writes()[0]?.body).toEqual({
      reason: "Entered for the wrong company",
    });
    expect((await stored(id)).entry.state).toBe("void");
    expect(
      await screen.findByText("Reason: Entered for the wrong company"),
    ).toBeInTheDocument();
    // Nothing of a void entry can be changed.
    expect(
      screen.queryByRole("link", { name: "Edit" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Void entry" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Record payment" }),
    ).not.toBeInTheDocument();
  });

  it("says in words when the input VAT counts, with the figures of the API", async () => {
    const made = await entry();
    const id = made.entry.id;
    renderPanel(<BillingEntryView />, {
      path: `/billing/entries/${id}`,
      params: { id },
    });

    const card = await screen.findByRole("region", { name: "Input VAT" });
    const { basis } = made.entry.inputVat;
    const start: Record<string, string> = {
      receipt: "counts with the receipt",
      payment: "the supplier is taxed on payments",
      self_assessed: "is the VAT you owe and deduct yourself",
      import: "of import VAT counts",
      no_valid_invoice: "No input VAT counts: there is no valid invoice.",
      none: "This entry carries no input VAT.",
    };
    expect(card).toHaveTextContent(start[basis] ?? "");
    expect(screen.getByRole("region", { name: "Receipts" })).toHaveTextContent(
      "No files.",
    );
  });
});

describe("a role that may only read", () => {
  it("shows the list and offers no new entry", async () => {
    await entry();
    renderPanel(<BillingEntriesView />, {
      path: "/billing/entries",
      permissions: READ_ONLY,
    });

    expect(
      (await screen.findAllByRole("link", { name: "Mühle Sonnenkorn KG" }))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "New expense" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "New income" })).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: "New expense" }),
    ).not.toBeInTheDocument();
  });

  it("shows an entry with everything and changes nothing", async () => {
    const made = await entry({
      paid: { date: today, method: "bank_transfer" },
    });
    const id = made.entry.id;
    renderPanel(<BillingEntryView />, {
      path: `/billing/entries/${id}`,
      params: { id },
      permissions: READ_ONLY,
    });

    await screen.findByRole("heading", { name: "Mühle Sonnenkorn KG" });
    expect(
      screen.getByText(
        "Your role may look at billing and accounting, and cannot change anything.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Entry" })).toHaveTextContent(
      "Wheat flour, 20 sacks",
    );
    const payments = screen.getByRole("region", { name: "Payments" });
    expect(
      within(payments).getByRole("button", { name: "Record payment" }),
    ).toBeDisabled();
    expect(
      within(payments).getByRole("button", { name: /^Void the payment of/ }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Void entry" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: "Edit" }),
    ).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("shows the form with its fields closed", async () => {
    renderPanel(<BillingEntryNewView />, {
      path: "/billing/entries/new",
      permissions: READ_ONLY,
    });

    await screen.findByLabelText("Choose receipt files");
    expect(field("description")).toBeDisabled();
    expect(field("lines.0.amount")).toBeDisabled();
    expect(party()).toBeDisabled();
    expect(screen.getByLabelText("Choose receipt files")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Upload receipts" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Read e-invoice" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save expense" })).toBeDisabled();
    expect(writes()).toEqual([]);
  });
});
