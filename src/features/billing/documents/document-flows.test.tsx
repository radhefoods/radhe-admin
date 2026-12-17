// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UiTextProvider } from "@/components/ui/text";
import type {
  BillingContact,
  BillingDocumentInput,
  BillingDocumentResult,
  BillingDocumentRow,
  BillingPreview,
  PageResult,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { billingMoney, billingMoneyInput, billingRate } from "../format";
import { BILLING_LANGUAGE_KEY } from "../language";
import { BILLING_TEXT } from "../text";
import { billingUiText } from "../use-billing";
import {
  BillingDocumentEditView,
  BillingDocumentNewView,
} from "./document-form";
import { BillingDocumentView } from "./document-view";
import { BillingDocumentsView } from "./documents-view";

// The checks the brief asks for before the area is finished (documents).
// Every figure a test expects is read through the API in the test: the
// pages compute nothing, so what they show must be what the API answered.

let api: TestApi;

vi.setConfig({ testTimeout: 60_000 });

const BASE = "/v1/admin/billing";
const READ_ONLY = ["billing.read"];
const en = BILLING_TEXT.en;
const de = BILLING_TEXT.de;
const d = en.documents;
const money = (cents: number) => billingMoney(cents, "en");

const writes = () => api.calls.filter((call) => call.method !== "GET");
const posts = (path: string) =>
  api.calls.filter((call) => call.method === "POST" && call.path === path);

async function contact(name = "Mira Albrecht"): Promise<BillingContact> {
  return api.request<BillingContact>("POST", `${BASE}/contacts`, {
    roles: ["customer"],
    name,
    address: {
      street: "Aachener Str. 12",
      postalCode: "50674",
      city: "Köln",
      countryCode: "DE",
    },
    email: "mira.albrecht@example.com",
  });
}

/** An invoice made through the API: two lines, 7 % and 19 %, issued unless said otherwise. */
async function invoice(
  changes: Partial<BillingDocumentInput> = {},
): Promise<BillingDocumentResult> {
  const customer = await contact();
  const result = await api.request<BillingDocumentResult>(
    "POST",
    `${BASE}/documents`,
    {
      kind: "invoice",
      contactId: customer.id,
      lines: [
        {
          description: "Basmati Reis 5 kg",
          quantity: 4,
          unitPrice: 1250,
          vatRate: 700,
        },
        {
          description: "Edelstahl Dose",
          quantity: 2,
          unitPrice: 2500,
          vatRate: 1900,
        },
      ],
      issue: true,
      ...changes,
    },
  );
  api.calls.length = 0;
  return result;
}

const documentOf = (id: string) =>
  api.request<BillingDocumentResult>("GET", `${BASE}/documents/${id}`);

function renderDocument(id: string, permissions?: string[]) {
  return renderPanel(<BillingDocumentView />, {
    path: `/billing/documents/${id}`,
    params: { id },
    permissions,
  });
}

function renderNew(path = "/billing/documents/new", permissions?: string[]) {
  return renderPanel(<BillingDocumentNewView />, { path, permissions });
}

const lineOf = (number: number) =>
  within(screen.getByRole("listitem", { name: d.lineNumber(number) }));

beforeEach(async () => {
  window.localStorage.setItem(BILLING_LANGUAGE_KEY, "en");
  api = installTestApi();
  await api.signIn();
});

describe("a new invoice", () => {
  it("shows the bill the preview answered, and the issued invoice has the same amounts", async () => {
    const customer = await contact();
    api.calls.length = 0;
    const { user } = renderNew();

    // The customer: found by name, picked from the list.
    const search = await screen.findByRole("combobox", {
      name: d.customerSearch,
    });
    expect(search).toHaveFocus();
    await user.type(search, "Mira Albrecht");
    await user.click(
      await screen.findByRole("option", { name: /Mira Albrecht/ }),
    );
    expect(await screen.findByText("Aachener Str. 12")).toBeInTheDocument();

    // A line at 7 %, one at 19 %, and shipping.
    const first = lineOf(1);
    await user.type(first.getByLabelText(d.lineDescription), "Reis");
    await user.clear(first.getByLabelText(d.linePrice));
    await user.type(first.getByLabelText(d.linePrice), "53,50");
    await user.selectOptions(first.getByLabelText(d.lineRate), "700");
    await user.click(screen.getByRole("button", { name: d.addLine }));
    const second = lineOf(2);
    await user.type(second.getByLabelText(d.lineDescription), "Dose");
    await user.type(second.getByLabelText(d.linePrice), "59,50");
    await user.selectOptions(second.getByLabelText(d.lineRate), "1900");
    await user.type(screen.getByLabelText(d.shipping), "11,30");

    // What the form asked the preview last is what the API is asked here.
    // Prices with VAT, and no kind of customer: the API refuses the field.
    const input = {
      taxTreatment: "domestic",
      lines: [
        { description: "Reis", quantity: 1, unitPrice: 5350, vatRate: 700 },
        { description: "Dose", quantity: 1, unitPrice: 5950, vatRate: 1900 },
      ],
      shipping: 1130,
    };
    await waitFor(() =>
      expect(posts(`${BASE}/documents/preview`).at(-1)?.body).toEqual(input),
    );
    const preview = await api.request<BillingPreview>(
      "POST",
      `${BASE}/documents/preview`,
      input,
    );
    // The example of the contract (rule 6): shipping is split by rate, and
    // the VAT is taken out of each rate once.
    expect(preview).not.toHaveProperty("pricesIncludeVat");
    expect(preview.totals.byRate.map((rate) => [rate.net, rate.vat])).toEqual([
      [5500, 385],
      [5500, 1045],
    ]);
    expect(preview.totals.gross).toBe(12430);
    expect(preview.totals.net).toBe(11000);

    const bill = within(
      await screen.findByRole("table", { name: d.sectionBill }),
    );
    // The bill: the total, the VAT each rate holds, then the net amount.
    const rowOf = async (label: string) =>
      within(
        await bill.findByRole("row", {
          name: (name) => name.startsWith(label),
        }),
      );
    await waitFor(async () =>
      expect(
        (await rowOf(d.billTotal)).getByText(money(preview.totals.gross)),
      ).toBeInTheDocument(),
    );
    for (const rate of preview.totals.byRate) {
      const row = await rowOf(
        d.billIncludesVat(billingRate(rate.vatRate, "en")),
      );
      expect(row.getByText(money(rate.vat))).toBeInTheDocument();
    }
    expect(
      (await rowOf(d.billNet)).getByText(money(preview.totals.net)),
    ).toBeInTheDocument();
    // No sum was made in the browser: the line totals are the preview's too.
    expect(
      first.getByText(money(preview.lines[0]?.lineTotal ?? -1)),
    ).toBeInTheDocument();

    // Issue: one request, with the key of this form, then the page of the document.
    await user.click(screen.getByRole("button", { name: d.issueNow.invoice }));
    await waitFor(() =>
      expect(testNavigation.history.at(-1)).toMatch(
        /^\/billing\/documents\/[a-f0-9]{24}$/,
      ),
    );
    const created = posts(`${BASE}/documents`);
    expect(created).toHaveLength(1);
    expect(created[0]?.body).toMatchObject({
      kind: "invoice",
      contactId: customer.id,
      language: "de",
      issue: true,
      shipping: 1130,
    });
    expect(created[0]?.body).not.toHaveProperty("customerType");
    expect(created[0]?.body).not.toHaveProperty("vatIdConfirmation");
    expect(
      (created[0]?.body as { idempotencyKey: string }).idempotencyKey,
    ).toMatch(/^[\w-]{8,100}$/);
    expect(created[0]?.body).not.toHaveProperty("buyer");

    const id = testNavigation.history.at(-1)?.split("/").at(-1) ?? "";
    const issued = await documentOf(id);
    expect(issued.document.status).toBe("issued");
    expect(issued.document.number).toMatch(/^INV-/);
    expect(issued.document.totals).toEqual(preview.totals);
    expect(issued.document.gross).toBe(preview.totals.gross);
  });

  it("creates one invoice when Issue is clicked twice", async () => {
    await contact();
    api.calls.length = 0;
    const { user } = renderNew();
    const search = await screen.findByRole("combobox", {
      name: d.customerSearch,
    });
    await user.type(search, "Mira Albrecht");
    await user.click(
      await screen.findByRole("option", { name: /Mira Albrecht/ }),
    );
    const line = lineOf(1);
    await user.type(line.getByLabelText(d.lineDescription), "Reis");
    await user.type(line.getByLabelText(d.linePrice), "12,50");

    await user.dblClick(
      screen.getByRole("button", { name: d.issueNow.invoice }),
    );
    await waitFor(() => expect(testNavigation.history).toHaveLength(1));
    const created = posts(`${BASE}/documents`);
    expect(created).toHaveLength(1);

    // And were the request sent again all the same, the API answers the same invoice.
    const first = await documentOf(
      testNavigation.history[0]?.split("/").at(-1) ?? "",
    );
    const again = await api.request<BillingDocumentResult>(
      "POST",
      `${BASE}/documents`,
      created[0]?.body,
    );
    expect(again.document.id).toBe(first.document.id);
    expect(again.document.number).toBe(first.document.number);
    const all = await api.request<PageResult<BillingDocumentRow>>(
      "GET",
      `${BASE}/documents?kind=invoice&q=Mira%20Albrecht`,
    );
    expect(
      all.items.filter((row) => row.number === first.document.number),
    ).toHaveLength(1);
  });

  it("refuses an invoice above 250 € without the customer's address, at the field", async () => {
    const { user } = renderNew();
    await user.click(
      (await screen.findAllByRole("button", { name: d.newCustomer })).at(
        -1,
      ) as HTMLElement,
    );
    await user.type(
      screen.getByLabelText(new RegExp(`^${d.buyerName}`)),
      "Café Sonne",
    );
    const line = lineOf(1);
    await user.type(line.getByLabelText(d.lineDescription), "Catering");
    await user.type(line.getByLabelText(d.linePrice), "300,00");

    await user.click(screen.getByRole("button", { name: d.issueNow.invoice }));

    const street = await screen.findByLabelText(
      new RegExp(`^${d.buyerStreet}`),
    );
    await waitFor(() =>
      expect(street).toHaveAccessibleDescription(
        "The customer's full address is missing.",
      ),
    );
    expect(street).toBeInvalid();
    expect(screen.getByText(d.cannotIssue)).toBeInTheDocument();
    expect(testNavigation.history).toHaveLength(0);
    // Nothing was issued: the API refused, and no draft was left behind either.
    const all = await api.request<PageResult<BillingDocumentRow>>(
      "GET",
      `${BASE}/documents?q=Caf%C3%A9%20Sonne`,
    );
    expect(all.items.filter((row) => row.status !== "draft")).toHaveLength(0);
  });

  it("says in German what is missing", async () => {
    window.localStorage.setItem(BILLING_LANGUAGE_KEY, "de");
    const { user } = renderPanel(
      <UiTextProvider text={billingUiText("de")}>
        <BillingDocumentNewView />
      </UiTextProvider>,
      { path: "/billing/documents/new" },
    );
    expect(
      await screen.findByRole("heading", {
        name: de.documents.formNew.invoice,
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("combobox", {
        name: de.documents.customerSearch,
      }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: de.documents.issueNow.invoice }),
    );
    expect(
      await screen.findByText(de.documents.customerRequired),
    ).toBeInTheDocument();
    expect(screen.getByText(de.documents.linesRequired)).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});

describe("the payments of an invoice", () => {
  it("goes from open to partial to paid, and refuses more than is owed", async () => {
    const { document } = await invoice();
    expect(document.payment).toBe("open");
    const gross = document.gross;
    const { user } = renderDocument(document.id);

    // The dialog starts with what the API says is owed.
    await user.click(
      await screen.findByRole("button", { name: d.recordPayment }),
    );
    let dialog = within(await screen.findByRole("dialog"));
    const amount = dialog.getByLabelText(new RegExp(`^${d.paymentAmount}`));
    expect(amount).toHaveValue(billingMoneyInput(gross, "en"));

    // More than is owed: the sentence of BILLING_PAYMENT_INVALID, nothing recorded.
    await user.clear(amount);
    await user.type(amount, "9999");
    await user.click(dialog.getByRole("button", { name: d.paymentConfirm }));
    expect(
      await dialog.findByText(en.errors.paymentAboveOwed(money(gross))),
    ).toBeInTheDocument();
    expect((await documentOf(document.id)).payments).toHaveLength(0);

    // A part of it.
    await user.clear(amount);
    await user.type(amount, "40");
    await user.click(dialog.getByRole("button", { name: d.paymentConfirm }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    let stored = await documentOf(document.id);
    expect(stored.document.payment).toBe("partial");
    expect(stored.document.outstanding).toBe(gross - 4000);
    expect(
      await screen.findByText(en.common.payment.partial),
    ).toBeInTheDocument();

    // The rest: the dialog offers exactly what is left.
    await user.click(screen.getByRole("button", { name: d.recordPayment }));
    dialog = within(await screen.findByRole("dialog"));
    expect(
      dialog.getByText(d.paymentAmountHint(money(stored.document.outstanding))),
    ).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: d.paymentConfirm }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    stored = await documentOf(document.id);
    expect(stored.document.payment).toBe("paid");
    expect(stored.document.outstanding).toBe(0);
    // Nothing is owed: no payment is offered any more.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: d.recordPayment }),
      ).not.toBeInTheDocument(),
    );
  });
});

describe("correcting and cancelling an invoice", () => {
  it("links the correction and the cancellation invoice to the invoice, and offers no editing", async () => {
    const { document } = await invoice();
    const number = document.number ?? "";
    const { user, unmount } = renderDocument(document.id);

    // Issued: locked, nothing to edit or delete.
    expect(await screen.findByText(d.lockedBadge)).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: d.edit }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: d.delete }),
    ).not.toBeInTheDocument();

    // One unit of the first line is taken back.
    await user.click(screen.getByRole("button", { name: d.correct }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(
      dialog.getByLabelText(d.correctQuantityOf("Basmati Reis 5 kg")),
      "1",
    );
    await user.type(
      dialog.getByLabelText(new RegExp(`^${d.correctReason}`)),
      "One bag was damaged",
    );
    await user.click(dialog.getByRole("button", { name: d.correctConfirm }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    let stored = await documentOf(document.id);
    expect(stored.corrections).toHaveLength(1);
    const correction = stored.corrections[0] as BillingDocumentRow;
    expect(correction.kind).toBe("correction");
    expect(correction.originalNumber).toBe(number);
    expect(
      await screen.findByRole("link", { name: correction.number ?? "" }),
    ).toHaveAttribute("href", `/billing/documents/${correction.id}`);

    // Then the rest is cancelled, with a reason.
    await user.click(screen.getByRole("button", { name: d.cancelInvoice }));
    const confirm = within(await screen.findByRole("alertdialog"));
    expect(confirm.getByText(d.cancelTitle(number))).toBeInTheDocument();
    const issue = confirm.getByRole("button", { name: d.cancelConfirm });
    expect(issue).toBeDisabled();
    await user.type(confirm.getByLabelText(d.cancelReason), "Ordered twice");
    await user.click(issue);
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    stored = await documentOf(document.id);
    expect(stored.corrections.map((row) => row.kind).sort()).toEqual([
      "cancellation",
      "correction",
    ]);
    const cancellation = stored.corrections.find(
      (row) => row.kind === "cancellation",
    ) as BillingDocumentRow;
    expect(
      await screen.findByRole("link", { name: cancellation.number ?? "" }),
    ).toHaveAttribute("href", `/billing/documents/${cancellation.id}`);
    // A cancelled invoice takes no further correction, cancellation or payment.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: d.cancelInvoice }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: d.correct }),
    ).not.toBeInTheDocument();
    unmount();

    // Both name the invoice they belong to, as a link to it.
    for (const row of [correction, cancellation]) {
      const page = renderDocument(row.id);
      const link = await screen.findByRole("link", { name: number });
      expect(link).toHaveAttribute("href", `/billing/documents/${document.id}`);
      expect(
        screen.queryByRole("link", { name: d.edit }),
      ).not.toBeInTheDocument();
      page.unmount();
    }
  });

  it("offers the PDF of an issued invoice and no electronic invoice", async () => {
    const { document } = await invoice();
    renderDocument(document.id);
    expect(
      await screen.findByRole("button", { name: d.downloadPdf }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: /xml|xrechnung/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/xrechnung|zugferd/i)).not.toBeInTheDocument();
    expect(document).not.toHaveProperty("eInvoice");
    // The API has no such call any more.
    await expect(
      api.request("GET", `${BASE}/documents/${document.id}/xml`),
    ).rejects.toThrow(/answered 404/);
  });

  it("sends the admin away from the form of an issued document", async () => {
    const { document } = await invoice();
    renderPanel(<BillingDocumentEditView />, {
      path: `/billing/documents/${document.id}/edit`,
      params: { id: document.id },
    });
    expect(await screen.findByText(d.lockedTitle)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: d.saveDraft }),
    ).not.toBeInTheDocument();
  });
});

describe("a draft", () => {
  it("is changed in the form and issued from it with a second request", async () => {
    const { document } = await invoice({ issue: false });
    expect(document.status).toBe("draft");
    const { user } = renderPanel(<BillingDocumentEditView />, {
      path: `/billing/documents/${document.id}/edit`,
      params: { id: document.id },
    });
    const first = within(
      await screen.findByRole("listitem", { name: d.lineNumber(1) }),
    );
    const quantity = first.getByLabelText(d.lineQuantity);
    await user.clear(quantity);
    await user.type(quantity, "6");
    await user.click(screen.getByRole("button", { name: d.issueNow.invoice }));
    await waitFor(() =>
      expect(testNavigation.history.at(-1)).toBe(
        `/billing/documents/${document.id}`,
      ),
    );
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual(
      expect.arrayContaining([
        `PUT ${BASE}/documents/${document.id}`,
        `POST ${BASE}/documents/${document.id}/issue`,
      ]),
    );
    // The issue of a stored draft sends no body.
    expect(
      posts(`${BASE}/documents/${document.id}/issue`).map((call) => call.body),
    ).toEqual([undefined]);
    const stored = await documentOf(document.id);
    expect(stored.document.status).toBe("issued");
    expect(stored.document.lines[0]?.quantity).toBe(6);
  });
});

describe("a role that may only read", () => {
  it("sees the list and the document, and can change nothing", async () => {
    const { document } = await invoice();
    const list = renderPanel(<BillingDocumentsView />, {
      path: "/billing/documents",
      permissions: READ_ONLY,
    });
    expect(
      (await screen.findAllByRole("link", { name: document.number ?? "" }))
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("link", { name: d.newInvoice }),
    ).not.toBeInTheDocument();
    list.unmount();

    renderDocument(document.id, READ_ONLY);
    expect(await screen.findByText(en.common.readOnly)).toBeInTheDocument();
    // Reading stays whole: the PDF can be fetched.
    expect(screen.getByRole("button", { name: d.downloadPdf })).toBeEnabled();
    // Everything that changes something is there and disabled.
    for (const name of [d.recordPayment, d.send, d.correct, d.cancelInvoice]) {
      expect(screen.getByRole("button", { name })).toBeDisabled();
    }
    expect(writes()).toHaveLength(0);
  });

  it("does not open the form", async () => {
    renderNew("/billing/documents/new", READ_ONLY);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: d.saveDraft }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("combobox", { name: d.customerSearch }),
    ).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});

describe("the list of documents", () => {
  it("shows a row and a phone card per document, with the API's figures, in both languages", async () => {
    const { document } = await invoice();
    const english = renderPanel(<BillingDocumentsView />, {
      path: "/billing/documents?kind=invoice",
    });
    // The table and the cards are both in the page; the width decides which is seen.
    const links = await screen.findAllByRole("link", {
      name: document.number ?? "",
    });
    expect(links).toHaveLength(2);
    // The list asks for no kind of customer and offers no filter for one.
    expect(
      api.calls.filter((call) => call.path.includes("customerType")),
    ).toHaveLength(0);
    expect(
      screen.queryByRole("combobox", { name: /^customer$/i }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText(money(document.gross)).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByRole("link", { name: d.newInvoice })).toHaveAttribute(
      "href",
      "/billing/documents/new",
    );
    english.unmount();

    window.localStorage.setItem(BILLING_LANGUAGE_KEY, "de");
    renderPanel(
      <UiTextProvider text={billingUiText("de")}>
        <BillingDocumentsView />
      </UiTextProvider>,
      { path: "/billing/documents?kind=invoice" },
    );
    expect(
      await screen.findByRole("heading", { name: de.documents.title }),
    ).toBeInTheDocument();
    expect(
      (await screen.findAllByText(billingMoney(document.gross, "de"))).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("link", { name: de.documents.newInvoice }),
    ).toBeInTheDocument();
  });
});
