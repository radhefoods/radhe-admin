// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingContact, BillingContactInput } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { BILLING_LANGUAGE_KEY } from "../language";
import { BillingContactNewView, BillingContactView } from "./contact-view";
import { BillingContactsView } from "./contacts-view";

// The contacts of Billing & Accounting against the mock API: the form, the
// VAT ID check with its three answers and the confirmation by hand, archive
// and restore, and a role that may only read. Every contact is made by the
// test itself.

vi.setConfig({ testTimeout: 30_000 });

let api: TestApi;

const CONTACTS = "/v1/admin/billing/contacts";
const READ_ONLY = ["billing.read"];

/** The requests that change something. */
const writes = () => api.calls.filter((call) => call.method !== "GET");

function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

/** A contact of the test, created through the API. */
async function contact(
  input: Partial<BillingContactInput> = {},
): Promise<BillingContact> {
  const created = await api.request<BillingContact>("POST", CONTACTS, {
    roles: ["customer"],
    customerType: "b2b",
    name: "Gewürzhaus Müller GmbH",
    address: {
      street: "Marktstraße 4",
      postalCode: "55116",
      city: "Mainz",
      countryCode: "DE",
    },
    ...input,
  });
  api.calls.length = 0;
  return created;
}

const stored = (id: string) =>
  api.request<BillingContact>("GET", `${CONTACTS}/${id}`);

/** The card of the VAT ID check on the page of a contact. */
const vatCard = () => screen.findByRole("region", { name: "VAT ID check" });

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

afterEach(() => {
  window.localStorage.removeItem(BILLING_LANGUAGE_KEY);
});

describe("the list of contacts", () => {
  it("lists the contacts and leads to the form of a new one", async () => {
    await contact();
    await contact({ name: "Mühle Sonnenkorn KG", roles: ["supplier"] });
    renderPanel(<BillingContactsView />, { path: "/billing/contacts" });

    expect(
      (await screen.findAllByRole("link", { name: "Gewürzhaus Müller GmbH" }))
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("link", { name: "Mühle Sonnenkorn KG" }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "New contact" })).toHaveAttribute(
      "href",
      "/billing/contacts/new",
    );
  });

  it("asks the API for the role in the address", async () => {
    await contact();
    await contact({ name: "Mühle Sonnenkorn KG", roles: ["supplier"] });
    renderPanel(<BillingContactsView />, {
      path: "/billing/contacts?role=supplier",
    });

    expect(
      (await screen.findAllByRole("link", { name: "Mühle Sonnenkorn KG" }))
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("link", { name: "Gewürzhaus Müller GmbH" }),
    ).not.toBeInTheDocument();
    expect(
      api.calls.some(
        (call) =>
          call.path.startsWith(`${CONTACTS}?`) &&
          call.path.includes("role=supplier"),
      ),
    ).toBe(true);
  });

  it("speaks German when the admin chose it", async () => {
    window.localStorage.setItem(BILLING_LANGUAGE_KEY, "de");
    await contact();
    renderPanel(<BillingContactsView />, { path: "/billing/contacts" });

    expect(
      await screen.findByRole("heading", { name: "Kontakte" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Neuer Kontakt" }),
    ).toBeInTheDocument();
  });
});

describe("the form of a contact", () => {
  it("creates a contact and opens its page", async () => {
    const { user } = renderPanel(<BillingContactNewView />, {
      path: "/billing/contacts/new",
    });

    await user.type(field("name"), "Feinkost Arslan e.K.");
    await user.type(field("street"), "Hafenweg 12");
    await user.type(field("postalCode"), "20457");
    await user.type(field("city"), "Hamburg");
    await user.type(field("email"), "buchhaltung@arslan.example");
    await user.type(field("paymentTermDays"), "21");
    await user.click(screen.getByRole("button", { name: "Create contact" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const call = writes()[0];
    expect(`${call?.method} ${call?.path}`).toBe(`POST ${CONTACTS}`);
    expect(call?.body).toMatchObject({
      roles: ["customer"],
      customerType: "b2b",
      name: "Feinkost Arslan e.K.",
      address: {
        street: "Hafenweg 12",
        postalCode: "20457",
        city: "Hamburg",
        countryCode: "DE",
      },
      email: "buchhaltung@arslan.example",
      paymentTermDays: 21,
      language: "de",
      cashAccounting: false,
    });
    // An empty field is left out: the API refuses keys it does not know
    // and reads a missing one as "not provided".
    expect(call?.body).not.toHaveProperty("vatId");
    expect(call?.body).not.toHaveProperty("customerId");

    await waitFor(() =>
      expect(testNavigation.location).toMatch(
        /^\/billing\/contacts\/[0-9a-f]{24}$/,
      ),
    );
  });

  it("starts a new supplier when the address asks for one", async () => {
    renderPanel(<BillingContactNewView />, {
      path: "/billing/contacts/new?role=supplier",
    });
    expect(
      await screen.findByRole("checkbox", { name: "Supplier" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Customer" }),
    ).not.toBeChecked();
  });

  it("does not send a contact without a role or a name", async () => {
    const { user } = renderPanel(<BillingContactNewView />, {
      path: "/billing/contacts/new",
    });
    await user.click(screen.getByRole("checkbox", { name: "Customer" }));
    await user.click(screen.getByRole("button", { name: "Create contact" }));

    expect(
      await screen.findByText("Choose at least one role."),
    ).toBeInTheDocument();
    expect(screen.getByText("Fill this in.")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("saves a change with the whole contact", async () => {
    const made = await contact({ contactPerson: "Jana Müller" });
    const { user } = renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    await screen.findByRole("heading", { name: "Gewürzhaus Müller GmbH" });
    await user.clear(field("city"));
    await user.type(field("city"), "Wiesbaden");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const call = writes()[0];
    expect(`${call?.method} ${call?.path}`).toBe(`PUT ${CONTACTS}/${made.id}`);
    expect(call?.body).toMatchObject({
      roles: ["customer"],
      name: "Gewürzhaus Müller GmbH",
      contactPerson: "Jana Müller",
      address: { city: "Wiesbaden", countryCode: "DE" },
    });
    expect((await stored(made.id)).address.city).toBe("Wiesbaden");
    expect(await screen.findByText("Contact saved")).toBeInTheDocument();
  });
});

describe("the VAT ID check", () => {
  it("asks the API and shows what it answered", async () => {
    const made = await contact({ vatId: "ATU12345678" });
    const { user } = renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    const card = await vatCard();
    expect(card).toHaveTextContent("Not checked yet.");
    await user.click(
      within(card).getByRole("button", { name: "Check VAT ID" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      method: "POST",
      path: `${CONTACTS}/${made.id}/vat-id-check`,
    });
    // No manual confirmation was asked for.
    expect(writes()[0]?.body ?? {}).toEqual({});

    const check = (await stored(made.id)).vatIdCheck;
    expect(check).not.toBeNull();
    const word = {
      valid: "Valid",
      invalid: "Not valid",
      unavailable: "No answer",
    };
    await waitFor(() =>
      expect(card).toHaveTextContent(word[check?.status ?? "valid"]),
    );
    expect(card).toHaveTextContent("ATU12345678");
    if (check?.requestId) expect(card).toHaveTextContent(check.requestId);
    expect(
      within(card).getByRole("button", { name: "Check again" }),
    ).toBeInTheDocument();
  });

  it("shows a number the EU does not know as not valid", async () => {
    // The mock answers "invalid" for a VAT ID that ends with 000.
    const made = await contact({ vatId: "ATU12345000" });
    const { user } = renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    const card = await vatCard();
    await user.click(
      within(card).getByRole("button", { name: "Check VAT ID" }),
    );
    await waitFor(() => expect(card).toHaveTextContent("Not valid"));
    expect((await stored(made.id)).vatIdCheck?.status).toBe("invalid");
  });

  it("says plainly when the service gave no answer, and takes a confirmation by hand", async () => {
    // The mock answers "unavailable" for a VAT ID that starts with XX.
    const made = await contact({ vatId: "XX123456789" });
    const { user } = renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    const card = await vatCard();
    await user.click(
      within(card).getByRole("button", { name: "Check VAT ID" }),
    );
    // `status: "unavailable"` is an answer, not an error.
    await waitFor(() => expect(card).toHaveTextContent("No answer"));
    expect(card).toHaveTextContent("The service of the EU gave no answer");
    expect((await stored(made.id)).vatIdCheck?.status).toBe("unavailable");

    api.calls.length = 0;
    await user.click(
      within(card).getByRole("button", { name: "Confirm by hand" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", {
      name: "Record the confirmation",
    });
    // Without a note nothing is recorded.
    expect(confirm).toBeDisabled();
    await user.type(
      within(dialog).getByLabelText("How the number was confirmed"),
      "Tax office by phone, reference 4711",
    );
    await user.click(confirm);

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      method: "POST",
      path: `${CONTACTS}/${made.id}/vat-id-check`,
      body: { manual: true, note: "Tax office by phone, reference 4711" },
    });
    await waitFor(() => expect(card).toHaveTextContent("Confirmed by hand"));
    expect(card).toHaveTextContent("Tax office by phone, reference 4711");
    expect(card).toHaveTextContent("Valid");
  });

  it("offers no check while the contact has no saved VAT ID", async () => {
    const made = await contact();
    const { user } = renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    const card = await vatCard();
    expect(card).toHaveTextContent("This contact has no VAT ID.");
    expect(
      within(card).getByRole("button", { name: "Check VAT ID" }),
    ).toBeDisabled();

    // A typed number is not the saved one: it is saved first.
    await user.type(field("vatId"), "ATU12345678");
    expect(
      within(card).getByRole("button", { name: "Check VAT ID" }),
    ).toBeDisabled();
    expect(writes()).toEqual([]);
  });
});

describe("archive and restore", () => {
  it("archives a contact after a confirmation and brings it back", async () => {
    const made = await contact();
    const { user } = renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    await user.click(await screen.findByRole("button", { name: "Archive" }));
    let dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Archive Gewürzhaus Müller GmbH?");
    // Nothing happened yet: the question comes first.
    expect(writes()).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: "Archive the contact" }),
    );

    await waitFor(() =>
      expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
        `POST ${CONTACTS}/${made.id}/archive`,
      ]),
    );
    expect((await stored(made.id)).archivedAt).not.toBeNull();
    await user.click(await screen.findByRole("button", { name: "Restore" }));
    dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Restore the contact" }),
    );

    await waitFor(() =>
      expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
        `POST ${CONTACTS}/${made.id}/archive`,
        `POST ${CONTACTS}/${made.id}/restore`,
      ]),
    );
    expect((await stored(made.id)).archivedAt).toBeNull();
    expect(
      await screen.findByRole("button", { name: "Archive" }),
    ).toBeInTheDocument();
  });

  it("links to the documents and the entries of the contact", async () => {
    const made = await contact();
    renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    expect(
      await screen.findByRole("link", { name: "Documents of this contact" }),
    ).toHaveAttribute("href", `/billing/documents?contactId=${made.id}`);
    expect(
      screen.getByRole("link", { name: "Expenses and income of this contact" }),
    ).toHaveAttribute("href", `/billing/entries?contactId=${made.id}`);
  });
});

describe("a role that may only read", () => {
  it("shows the list and offers no new contact", async () => {
    await contact();
    renderPanel(<BillingContactsView />, {
      path: "/billing/contacts",
      permissions: READ_ONLY,
    });

    expect(
      (await screen.findAllByRole("link", { name: "Gewürzhaus Müller GmbH" }))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "New contact" })).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: "New contact" }),
    ).not.toBeInTheDocument();
  });

  it("shows a contact with everything and changes nothing", async () => {
    const made = await contact({ vatId: "ATU12345678" });
    renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
      permissions: READ_ONLY,
    });

    await screen.findByRole("heading", { name: "Gewürzhaus Müller GmbH" });
    expect(
      screen.getByText(
        "Your role may look at billing and accounting, and cannot change anything.",
      ),
    ).toBeInTheDocument();
    expect(field("name")).toHaveValue("Gewürzhaus Müller GmbH");
    expect(field("name")).toBeDisabled();
    expect(field("vatId")).toHaveValue("ATU12345678");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Archive" })).toBeDisabled();
    const card = await vatCard();
    expect(
      within(card).getByRole("button", { name: "Check VAT ID" }),
    ).toBeDisabled();
    expect(
      within(card).queryByRole("button", { name: "Confirm by hand" }),
    ).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });
});
