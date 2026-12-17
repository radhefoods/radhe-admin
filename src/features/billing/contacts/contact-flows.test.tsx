// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingContact, BillingContactInput } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { BILLING_LANGUAGE_KEY } from "../language";
import { BillingContactNewView, BillingContactView } from "./contact-view";
import { BillingContactsView } from "./contacts-view";

// The contacts of Billing & Accounting against the mock API: the list, the
// form with the tax details of a supplier, archive and restore, and a role
// that may only read. Billing sells to consumers only, so a contact has no
// kind of customer. Every contact is made by the test itself.

vi.setConfig({ testTimeout: 30_000 });

let api: TestApi;

const CONTACTS = "/v1/admin/billing/contacts";
const READ_ONLY = ["billing.read"];

/** The requests that change something. */
const writes = () => api.calls.filter((call) => call.method !== "GET");

/** The requests that read the list. */
const listReads = () =>
  api.calls.filter(
    (call) =>
      call.method === "GET" &&
      (call.path === CONTACTS || call.path.startsWith(`${CONTACTS}?`)),
  );

function field(name: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

const hasField = (name: string) =>
  document.querySelector(`[name="${name}"]`) !== null;

/** A contact of the test, created through the API. */
async function contact(
  input: Partial<BillingContactInput> = {},
): Promise<BillingContact> {
  const created = await api.request<BillingContact>("POST", CONTACTS, {
    roles: ["customer"],
    name: "Anna Schmidt",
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
      (await screen.findAllByRole("link", { name: "Anna Schmidt" })).length,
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
      screen.queryByRole("link", { name: "Anna Schmidt" }),
    ).not.toBeInTheDocument();
    expect(
      api.calls.some(
        (call) =>
          call.path.startsWith(`${CONTACTS}?`) &&
          call.path.includes("role=supplier"),
      ),
    ).toBe(true);
  });

  it("has no filter and no column for a kind of customer", async () => {
    await contact();
    // An address of the time before: the kind of customer is not read from it.
    renderPanel(<BillingContactsView />, {
      path: "/billing/contacts?customerType=b2b",
    });

    expect(
      (await screen.findAllByRole("link", { name: "Anna Schmidt" })).length,
    ).toBeGreaterThan(0);
    // The filters and columns that stay are there.
    expect(
      screen.getAllByRole("button", { name: "Role" }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("columnheader", { name: "Name" }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: /Customer type/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("columnheader", { name: "Type" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("B2B")).not.toBeInTheDocument();
    expect(screen.queryByText("B2C")).not.toBeInTheDocument();

    expect(listReads().length).toBeGreaterThan(0);
    for (const call of listReads()) {
      expect(call.path).not.toContain("customerType");
    }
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

    await user.type(field("name"), "Feinkost Arslan");
    await user.type(field("street"), "Hafenweg 12");
    await user.type(field("postalCode"), "20457");
    await user.type(field("city"), "Hamburg");
    await user.type(field("email"), "post@arslan.example");
    // A customer has no kind, no payment term and no tax details to fill in.
    expect(hasField("customerType")).toBe(false);
    expect(hasField("paymentTermDays")).toBe(false);
    expect(hasField("buyerReference")).toBe(false);
    expect(hasField("vatId")).toBe(false);
    expect(hasField("taxNumber")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Create contact" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const call = writes()[0];
    expect(`${call?.method} ${call?.path}`).toBe(`POST ${CONTACTS}`);
    expect(call?.body).toMatchObject({
      roles: ["customer"],
      name: "Feinkost Arslan",
      address: {
        street: "Hafenweg 12",
        postalCode: "20457",
        city: "Hamburg",
        countryCode: "DE",
      },
      email: "post@arslan.example",
      language: "de",
      cashAccounting: false,
    });
    // The API refuses a field it does not know, and reads a missing one as
    // "not provided".
    for (const gone of [
      "customerType",
      "paymentTermDays",
      "buyerReference",
      "customerId",
      "vatId",
      "taxNumber",
    ]) {
      expect(call?.body).not.toHaveProperty(gone);
    }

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

  it("takes the VAT ID and the tax number of a supplier", async () => {
    const { user } = renderPanel(<BillingContactNewView />, {
      path: "/billing/contacts/new?role=supplier",
    });

    await user.type(field("name"), "Tandoor Imports B.V.");
    await user.clear(field("countryCode"));
    await user.type(field("countryCode"), "NL");
    await user.type(field("vatId"), "NL123456789B01");
    await user.type(field("taxNumber"), "26/123/45678");
    await user.click(screen.getByRole("button", { name: "Create contact" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const call = writes()[0];
    expect(call?.body).toMatchObject({
      roles: ["supplier"],
      name: "Tandoor Imports B.V.",
      address: { countryCode: "NL" },
      vatId: "NL123456789B01",
      taxNumber: "26/123/45678",
    });
    await waitFor(() =>
      expect(testNavigation.location).toMatch(
        /^\/billing\/contacts\/[0-9a-f]{24}$/,
      ),
    );
    const id = testNavigation.location.split("/").pop() ?? "";
    const saved = await stored(id);
    expect(saved.vatId).toBe("NL123456789B01");
    expect(saved.taxNumber).toBe("26/123/45678");
  });

  it("says at the field when the VAT ID has not the form of its country", async () => {
    const { user } = renderPanel(<BillingContactNewView />, {
      path: "/billing/contacts/new?role=supplier",
    });

    await user.type(field("name"), "Rhein-Main Verpackung GmbH");
    // A German VAT ID has nine digits.
    await user.type(field("vatId"), "DE12345");
    await user.click(screen.getByRole("button", { name: "Create contact" }));

    await waitFor(() =>
      expect(field("vatId")).toHaveAttribute("aria-invalid", "true"),
    );
    // The API refused it: the page stays on the form.
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${CONTACTS}`,
    ]);
    expect(testNavigation.location).toMatch(/^\/billing\/contacts\/new/);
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

    await screen.findByRole("heading", { name: "Anna Schmidt" });
    await user.clear(field("city"));
    await user.type(field("city"), "Wiesbaden");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const call = writes()[0];
    expect(`${call?.method} ${call?.path}`).toBe(`PUT ${CONTACTS}/${made.id}`);
    expect(call?.body).toMatchObject({
      roles: ["customer"],
      name: "Anna Schmidt",
      contactPerson: "Jana Müller",
      address: { city: "Wiesbaden", countryCode: "DE" },
    });
    expect(call?.body).not.toHaveProperty("customerType");
    expect(call?.body).not.toHaveProperty("customerId");
    expect((await stored(made.id)).address.city).toBe("Wiesbaden");
    expect(await screen.findByText("Contact saved")).toBeInTheDocument();
  });

  it("does not send the tax details of a supplier once the role is unticked", async () => {
    const made = await contact({
      name: "Gewürzkontor Hamburg GmbH",
      roles: ["customer", "supplier"],
      vatId: "DE123456789",
      taxNumber: "22/456/01234",
      cashAccounting: true,
    });
    const { user } = renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
    });

    await screen.findByRole("heading", { name: "Gewürzkontor Hamburg GmbH" });
    expect(field("vatId")).toHaveValue("DE123456789");
    expect(field("taxNumber")).toHaveValue("22/456/01234");
    await user.click(screen.getByRole("checkbox", { name: "Supplier" }));
    // The fields of a supplier leave the form with the role.
    expect(hasField("vatId")).toBe(false);
    expect(hasField("taxNumber")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const call = writes()[0];
    expect(call?.body).toMatchObject({
      roles: ["customer"],
      cashAccounting: false,
    });
    expect(call?.body).not.toHaveProperty("vatId");
    expect(call?.body).not.toHaveProperty("taxNumber");
    const saved = await stored(made.id);
    expect(saved.roles).toEqual(["customer"]);
    expect(saved.vatId).toBeNull();
    expect(saved.taxNumber).toBeNull();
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
    expect(dialog).toHaveTextContent("Archive Anna Schmidt?");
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
    // The check of a VAT ID is gone with the sales to businesses.
    expect(
      screen.queryByRole("button", { name: "Check VAT ID" }),
    ).not.toBeInTheDocument();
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
      (await screen.findAllByRole("link", { name: "Anna Schmidt" })).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "New contact" })).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: "New contact" }),
    ).not.toBeInTheDocument();
  });

  it("shows a contact with everything and changes nothing", async () => {
    const made = await contact({
      name: "Mühle Sonnenkorn KG",
      roles: ["supplier"],
      vatId: "ATU12345678",
    });
    renderPanel(<BillingContactView />, {
      path: `/billing/contacts/${made.id}`,
      params: { id: made.id },
      permissions: READ_ONLY,
    });

    await screen.findByRole("heading", { name: "Mühle Sonnenkorn KG" });
    expect(
      screen.getByText(
        "Your role may look at billing and accounting, and cannot change anything.",
      ),
    ).toBeInTheDocument();
    expect(field("name")).toHaveValue("Mühle Sonnenkorn KG");
    expect(field("name")).toBeDisabled();
    expect(field("vatId")).toHaveValue("ATU12345678");
    expect(field("vatId")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Archive" })).toBeDisabled();
    expect(writes()).toEqual([]);
  });
});
