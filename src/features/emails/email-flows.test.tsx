// @vitest-environment jsdom
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { typeLabel } from "@/features/notifications/labels";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type { ComposedEmail, ComposedEmailInput } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { installUpload } from "@/test/upload";
import { CustomerEmails } from "./customer-emails";
import { EmailView } from "./email-view";
import { EmailsView } from "./emails-view";

// The email composer (44), against the mock API: the list with its tabs,
// the composer with everything it asks of the API, the page of a sent
// email, the card of a customer and the tab "Email Settings".

const PAGE = "/communication/emails";
const BASE = "/v1/admin/emails";
const TESTER = "tester@radhefoods.de";

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const paths = () => api.calls.map((call) => decodeURIComponent(call.path));
const lastWrite = () => writes().at(-1);

type User = ReturnType<typeof renderPanel>["user"];

const customers = () =>
  db().customers.filter(
    (entry) => entry.status === "active" && Boolean(entry.email),
  );
const withNews = () =>
  customers().find((entry) => entry.communication.marketingOptIn)!;
const withoutNews = () =>
  customers().find(
    (entry) =>
      !entry.communication.marketingOptIn && entry.kind === "registered",
  )!;

async function createDraft(
  input: ComposedEmailInput = {},
): Promise<ComposedEmail> {
  const { email } = await api.request<{ email: ComposedEmail }>(
    "POST",
    BASE,
    input,
  );
  api.calls.length = 0;
  return email;
}

const READY: ComposedEmailInput = {
  senderId: "default",
  subject: "About your order",
  body: "<p>Dear customer</p>",
  to: [{ email: "a@example.com" }],
};

/** The editor behind the text field: the library keeps it on the element. */
const editorOf = (box: HTMLElement): Editor =>
  (box as HTMLElement & { editor: Editor }).editor;

async function openEmail(id: string, permissions?: string[]) {
  const view = renderPanel(<EmailView />, {
    path: `${PAGE}/${id}`,
    params: { id },
    permissions,
  });
  return view;
}

/** Opens a draft in the composer and waits for the form and its senders. */
async function openDraft(
  input: ComposedEmailInput = {},
  permissions?: string[],
) {
  const email = await createDraft(input);
  const view = await openEmail(email.id, permissions);
  const box = await screen.findByRole("textbox", { name: "Text of the email" });
  await screen.findByRole("option", { name: "Radhe Foods Support" });
  return { ...view, email, box, editor: editorOf(box) };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const field = (name: string | RegExp) => screen.getByRole("combobox", { name });
const stored = (id: string) =>
  db().composedEmails.find((entry) => entry.id === id)!;

function write(editor: Editor, text: string): void {
  act(() => {
    editor.commands.insertContent(text);
  });
}

async function save(user: User) {
  await user.click(button("Save as draft"));
  await screen.findAllByText("Draft saved");
  await waitFor(() => expect(button("Save as draft")).toBeDisabled());
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the list of emails", () => {
  const table = (name: string) => screen.findByRole("table", { name });

  it("shows the drafts first, and the sent emails with their status on the second tab", async () => {
    const { user } = renderPanel(<EmailsView />, { path: PAGE });
    const drafts = await table("Drafts, last saved first");
    await within(drafts).findByRole("link", { name: "About your return" });
    expect(paths()).toContain(
      `${BASE}?status=draft&sort=updatedAt:desc&limit=25`,
    );
    // A draft without a subject still has a link to open it.
    expect(
      within(drafts).getByRole("link", { name: "No subject yet" }),
    ).toBeInTheDocument();
    expect(within(drafts).getAllByRole("row")).toHaveLength(4);

    await user.click(screen.getByRole("tab", { name: "Sent" }));
    const sent = await table("Sent emails, newest first");
    const failed = (
      await within(sent).findByRole("link", { name: "Your invoice copy" })
    ).closest("tr")!;
    expect(within(failed).getByText("Failed")).toBeInTheDocument();
    const mangoes = within(sent)
      .getByRole("link", { name: "Fresh mangoes are back" })
      .closest("tr")!;
    expect(within(mangoes).getByText("Bounced")).toBeInTheDocument();
    expect(within(mangoes).getByText("Marketing")).toBeInTheDocument();
    expect(paths()).toContain(`${BASE}?status=sent&sort=sentAt:desc&limit=25`);
    expect(testNavigation.location).toBe(`${PAGE}?tab=sent`);
    // The server gets delivery reports: nothing to say about them.
    expect(screen.queryByText(/no delivery reports/)).toBeNull();
  });

  it("filters by category and searches, as the API does", async () => {
    const { user } = renderPanel(<EmailsView />, {
      path: `${PAGE}?tab=sent&category=marketing`,
    });
    const sent = await table("Sent emails, newest first");
    await within(sent).findByRole("link", { name: "Fresh mangoes are back" });
    expect(within(sent).getAllByRole("row")).toHaveLength(2);
    expect(paths()).toContain(
      `${BASE}?status=sent&category=marketing&sort=sentAt:desc&limit=25`,
    );
    await user.click(screen.getByRole("button", { name: "Clear the filters" }));
    await within(sent).findByRole("link", { name: "Your invoice copy" });
    await user.type(
      screen.getByRole("searchbox", { name: "Search the emails" }),
      "invoice",
    );
    await waitFor(() =>
      expect(within(sent).getAllByRole("row")).toHaveLength(2),
    );
    expect(paths().some((path) => path.includes("q=invoice"))).toBe(true);
  });

  it("says once that the status ends at “Sent” while there are no delivery reports", async () => {
    api = installTestApi({ deliveryReports: false });
    await api.signIn();
    const { user } = renderPanel(<EmailsView />, { path: PAGE });
    await table("Drafts, last saved first");
    expect(screen.queryByText(/no delivery reports/)).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Sent" }));
    await table("Sent emails, newest first");
    expect(await screen.findAllByText(/gets no delivery reports/)).toHaveLength(
      1,
    );
  });

  it("starts a draft with “New email” and opens it", async () => {
    const { user } = renderPanel(<EmailsView />, { path: PAGE });
    await table("Drafts, last saved first");
    const before = db().composedEmails.length;
    await user.click(screen.getAllByRole("button", { name: "New email" })[0]!);
    await waitFor(() => expect(db().composedEmails).toHaveLength(before + 1));
    expect(lastWrite()).toMatchObject({ method: "POST", path: BASE, body: {} });
    const created = db().composedEmails[0]!;
    await waitFor(() =>
      expect(testNavigation.location).toBe(`${PAGE}/${created.id}`),
    );
  });

  it("is read-only without the permission to write", async () => {
    renderPanel(<EmailsView />, {
      path: PAGE,
      permissions: ["notifications.read"],
    });
    await table("Drafts, last saved first");
    expect(
      screen.getAllByRole("button", { name: "New email" })[0],
    ).toBeDisabled();
  });
});

describe("the composer", () => {
  it("marks what is missing, and lets the email go only when nothing is", async () => {
    const { user, editor, email } = await openDraft();
    const missing = screen.getByRole("status");
    expect(
      within(missing).getByText("Before this email can be sent"),
    ).toBeInTheDocument();
    expect(within(missing).getAllByRole("listitem")).toHaveLength(3);
    expect(
      screen.getAllByText("Add at least one recipient in To."),
    ).toHaveLength(2);
    expect(screen.getAllByText("Enter a subject.")).toHaveLength(2);
    expect(button("Send")).toBeDisabled();
    expect(button("Save as draft")).toBeDisabled();
    expect(button("Send test email")).toBeDisabled();

    // A part that was changed is asked of the API again with the next save.
    await user.type(screen.getByRole("textbox", { name: "Subject" }), "Hello");
    expect(screen.queryByText("Enter a subject.")).toBeNull();
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
    write(editor, "Text");
    await user.type(field("To"), "a@example.com{Enter}");
    expect(
      within(screen.getByRole("list", { name: "Recipients in To" })).getByText(
        "a@example.com",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Before this email can be sent")).toBeNull();
    expect(button("Send")).toBeEnabled();

    await save(user);
    expect(lastWrite()).toMatchObject({
      method: "PATCH",
      path: `${BASE}/${email.id}`,
      body: {
        senderId: email.senderId,
        category: "customer_service",
        locale: "en",
        to: [{ email: "a@example.com" }],
        cc: [],
        bcc: [],
        individual: false,
        subject: "Hello",
        body: "<p>Text</p>",
        signature: { enabled: true, text: null },
      },
    });
    expect(screen.queryByText("Not saved yet")).toBeNull();
    expect(button("Save as draft")).toBeDisabled();
    expect(stored(email.id)).toMatchObject({
      subject: "Hello",
      body: "<p>Text</p>",
    });
  });

  it("puts the cleaned text of the API back into the editor after a save", async () => {
    const { user, editor, email } = await openDraft(READY);
    // The API answers a text that differs from what was sent: whatever it
    // cleaned, its answer is what the editor holds afterwards.
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      async (...args: Parameters<typeof fetch>): Promise<Response> => {
        const response = await real(...args);
        if (args[1]?.method !== "PATCH") return response;
        const data = (await response.json()) as { email: ComposedEmail };
        data.email.body = "<h2>Title</h2><p>As the API stored it</p>";
        return new Response(JSON.stringify(data), {
          status: response.status,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    write(editor, "Typed ");
    await save(user);
    expect(lastWrite()?.body).toMatchObject({
      body: "<p>Typed Dear customer</p>",
    });
    expect(stored(email.id).body).toBe("<p>Typed Dear customer</p>");
    await waitFor(() =>
      expect(editor.getHTML()).toBe(
        "<h2>Title</h2><p>As the API stored it</p>",
      ),
    );
    // The text of the API is the saved one: nothing is open.
    expect(screen.queryByText("Not saved yet")).toBeNull();
    expect(button("Save as draft")).toBeDisabled();
  });

  it("finds a customer while typing, takes a typed address, and names an address once", async () => {
    const known = customers()[0]!;
    const { user, email } = await openDraft({ ...READY, to: [] });
    const to = field("To");
    await user.type(to, known.firstName!.slice(0, 4).toLowerCase());
    const offered = await screen.findByRole("listbox", {
      name: "Customers for To",
    });
    await user.click(
      (await within(offered).findByText(known.email)).closest("li")!,
    );
    const chosen = screen.getByRole("list", { name: "Recipients in To" });
    expect(
      within(chosen).getByText(known.email.toLowerCase()),
    ).toBeInTheDocument();
    expect(
      paths().some((path) => path.startsWith("/v1/admin/customers?q=")),
    ).toBe(true);

    // The same address again, in another line: said, not added.
    await user.type(field("CC"), `${known.email}{Enter}`);
    expect(
      screen.getByText(`${known.email.toLowerCase()} is in To already.`),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Recipients in CC" })).toBeNull();
    await user.clear(field("CC"));
    await user.type(field("CC"), "not an address{Enter}");
    expect(screen.getByText(/is not an email address/)).toBeInTheDocument();
    await user.clear(field("CC"));
    await user.type(field("CC"), "Copy@Example.com{Enter}");

    await save(user);
    expect(lastWrite()?.body).toMatchObject({
      to: [{ customerId: known.id }],
      cc: [{ email: "copy@example.com" }],
    });
    expect(stored(email.id).cc).toEqual([{ email: "copy@example.com" }]);

    await user.click(button(`Remove ${known.email.toLowerCase()}`));
    expect(screen.queryByRole("list", { name: "Recipients in To" })).toBeNull();
  });

  it("hides CC, BCC and the switch for a marketing email and marks who did not ask for news", async () => {
    const yes = withNews();
    const no = withoutNews();
    const { user, email } = await openDraft({
      ...READY,
      to: [{ customerId: yes.id }, { customerId: no.id }],
      cc: [{ email: "copy@example.com" }],
    });
    expect(field("CC")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Send separately to each recipient" }),
    ).toBeInTheDocument();

    await user.selectOptions(field("Category"), "marketing");
    expect(screen.queryByRole("combobox", { name: "CC" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "BCC" })).toBeNull();
    expect(
      screen.queryByRole("switch", {
        name: "Send separately to each recipient",
      }),
    ).toBeNull();
    expect(
      screen.getByText(/The 1 address in CC and BCC of this draft is removed/),
    ).toBeInTheDocument();

    await save(user);
    expect(lastWrite()?.body).toMatchObject({
      category: "marketing",
      cc: [],
      bcc: [],
    });
    expect(lastWrite()?.body).not.toHaveProperty("individual");
    const chips = screen.getByRole("list", { name: "Recipients in To" });
    expect(within(chips).getAllByText("Did not ask for news")).toHaveLength(1);
    const marked = within(chips)
      .getByText("Did not ask for news")
      .closest("li")!;
    expect(
      within(marked).getByText(no.email.toLowerCase()),
    ).toBeInTheDocument();
    expect(button("Send")).toBeDisabled();

    await user.click(button("Remove this address from To"));
    await screen.findAllByText("1 address removed from To");
    expect(stored(email.id).to.map((entry) => entry.customerId)).toEqual([
      yes.id,
    ]);
    expect(screen.queryByText("Did not ask for news")).toBeNull();
    expect(button("Send")).toBeEnabled();
  });

  it("asks before it sends, with the number of recipients, and then shows the sent email", async () => {
    const { user, email } = await openDraft({
      ...READY,
      to: [{ email: "a@example.com" }, { email: "b@example.com" }],
    });
    await user.type(screen.getByRole("textbox", { name: "Subject" }), " 12");
    await user.click(button("Send"));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Send this email to 2 recipients now?",
    });
    // The form was saved first.
    expect(stored(email.id).subject).toBe("About your order 12");
    expect(
      within(dialog).getByText(/cannot be changed, stopped or sent again/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("About your order 12")).toBeInTheDocument();
    expect(stored(email.id).status).toBe("draft");

    await user.click(
      within(dialog).getByRole("button", { name: "Send the email" }),
    );
    await screen.findByText("The email is on its way");
    expect(lastWrite()).toMatchObject({
      method: "POST",
      path: `${BASE}/${email.id}/send`,
    });
    expect(stored(email.id).status).toBe("sent");
    // The page is the history now.
    const messages = await screen.findByRole("table", {
      name: /^The messages of the email/,
    });
    expect(
      within(messages).getByRole("link", {
        name: /a@example.com, b@example.com/,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save as draft" })).toBeNull();
  });

  it("sends nothing and offers to remove the addresses when consent is missing", async () => {
    const yes = withNews();
    const { user, email } = await openDraft({
      ...READY,
      category: "marketing",
      to: [{ customerId: yes.id }, { email: "a@example.com" }],
    });
    // Not known to the page: the address was a subscriber when it was saved.
    db().newsletterSubscribers.push({
      ...db().newsletterSubscribers[0]!,
      id: "66f0000000000000000000ff",
      email: "a@example.com",
      status: "subscribed",
    });
    await user.click(button("Remove this address from To"));
    await screen.findAllByText("1 address removed from To");
    expect(button("Send")).toBeEnabled();
    yes.communication.marketingOptIn = false;

    await user.click(button("Send"));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Send the email",
      }),
    );
    const refused = await screen.findByRole("alertdialog", {
      name: "Nothing was sent: some recipients did not ask for news",
    });
    expect(
      within(refused).getByText(yes.email.toLowerCase()),
    ).toBeInTheDocument();
    expect(stored(email.id).status).toBe("draft");
    await user.click(
      within(refused).getByRole("button", {
        name: "Remove the address from To",
      }),
    );
    await screen.findAllByText("1 address removed from To");
    expect(stored(email.id).to).toEqual([]);
  });

  it("shows the preview of the API in a frame that runs nothing", async () => {
    const { user, editor, email } = await openDraft(READY);
    write(editor, "More ");
    await user.click(button("Preview"));
    const dialog = await screen.findByRole("dialog", { name: "Preview" });
    // Saved first, then asked for.
    const order = api.calls.map((call) => `${call.method} ${call.path}`);
    expect(order.indexOf(`PATCH ${BASE}/${email.id}`)).toBeLessThan(
      order.indexOf(`GET ${BASE}/${email.id}/preview`),
    );
    const frame = within(dialog).getByTitle("Preview of the email");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toContain("Dear customer");
    expect(frame.getAttribute("srcdoc")).toContain("Warm regards, Team Radhe");
    // The logo above the signature is drawn by the API, not by the panel.
    expect(frame.getAttribute("srcdoc")).toContain("data-signature-logo");
    expect(within(dialog).getByText("About your order")).toBeInTheDocument();
  });

  it("sends a test email to the admin or another address, and says why the provider refused", async () => {
    const { user, email } = await openDraft(READY);
    await user.click(button("Send test email"));
    const dialog = await screen.findByRole("dialog", {
      name: "Send a test email",
    });
    const address = within(dialog).getByRole("textbox", {
      name: "Send the test to",
    });
    expect(address).toHaveValue(TESTER);
    await user.clear(address);
    await user.type(address, "me@example.com");
    await user.click(
      within(dialog).getByRole("button", { name: "Send test email" }),
    );
    await screen.findByText("Test email sent to me@example.com");
    expect(lastWrite()).toMatchObject({
      method: "POST",
      path: `${BASE}/${email.id}/test`,
      body: { to: "me@example.com" },
    });

    // A sender the provider does not know: its reason is shown as it came.
    await user.selectOptions(field("From"), "Radhe Foods Orders");
    await user.click(button("Send test email"));
    const again = await screen.findByRole("dialog", {
      name: "Send a test email",
    });
    await user.click(
      within(again).getByRole("button", { name: "Send test email" }),
    );
    expect(
      await within(again).findByText(
        /The mail provider did not take the test email: Email address is not verified/,
      ),
    ).toBeInTheDocument();
    expect(stored(email.id).status).toBe("draft");
  });

  it("discards a draft after a question", async () => {
    const { user, email } = await openDraft(READY);
    await user.click(button("Discard draft"));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Discard this draft?",
    });
    expect(db().composedEmails.some((entry) => entry.id === email.id)).toBe(
      true,
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Discard the draft" }),
    );
    await waitFor(() => expect(testNavigation.location).toBe(PAGE));
    expect(db().composedEmails.some((entry) => entry.id === email.id)).toBe(
      false,
    );
    expect(lastWrite()).toMatchObject({
      method: "DELETE",
      path: `${BASE}/${email.id}`,
    });
  });

  it("switches the signature off, writes other lines, and goes back to the standard", async () => {
    const { user, email } = await openDraft(READY);
    const lines = screen.getByRole("textbox", {
      name: /Standard signature, English/,
    });
    expect((lines as HTMLTextAreaElement).value).toContain("Team Radhe");
    // The standard signature follows the language of the email.
    await user.selectOptions(field("Language"), "de");
    expect(
      (
        screen.getByRole("textbox", {
          name: /Standard signature, German/,
        }) as HTMLTextAreaElement
      ).value,
    ).toContain("Herzliche Grüße");

    await user.clear(
      screen.getByRole("textbox", { name: /Standard signature, German/ }),
    );
    await user.type(
      screen.getByRole("textbox", { name: "Signature of this email" }),
      "Bis bald",
    );
    await save(user);
    expect(lastWrite()?.body).toMatchObject({
      locale: "de",
      signature: { enabled: true, text: "Bis bald" },
    });
    expect(stored(email.id).signatureText).toBe("Bis bald");

    await user.click(button("Use the standard signature"));
    await save(user);
    expect(lastWrite()?.body).toMatchObject({
      signature: { enabled: true, text: null },
    });
    expect(stored(email.id).signatureText).toBeUndefined();

    await user.click(
      screen.getByRole("switch", { name: "End the email with a signature" }),
    );
    expect(screen.queryByRole("textbox", { name: /signature/i })).toBeNull();
    await save(user);
    expect(stored(email.id).signatureEnabled).toBe(false);
  });

  it("attaches files at once, refuses a wrong ending before the upload, and removes a file", async () => {
    installUpload("works");
    const { user, email } = await openDraft(READY);
    const input = screen.getByLabelText("Choose files to attach");
    const pdf = new File(
      [new TextEncoder().encode("%PDF-1.7\n")],
      "offer.pdf",
      {
        type: "application/pdf",
      },
    );
    await user.upload(input, pdf);
    const files = await screen.findByRole("list", { name: "Attached files" });
    expect(within(files).getByText("offer.pdf")).toBeInTheDocument();
    expect(stored(email.id).attachments.map((file) => file.name)).toEqual([
      "offer.pdf",
    ]);
    // The draft itself was not saved for it.
    expect(writes().map((call) => call.method)).toEqual(["POST"]);

    const before = writes().length;
    // A file the dialog of the browser would not offer: dropped on the field.
    fireEvent.change(input, {
      target: {
        files: [
          new File(["x"], "tool.exe", { type: "application/octet-stream" }),
        ],
      },
    });
    expect(
      await screen.findByText(/tool.exe cannot be attached/),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(before);

    await user.click(button("Remove offer.pdf"));
    await waitFor(() => expect(stored(email.id).attachments).toEqual([]));
    expect(await screen.findByText(/No file is attached/)).toBeInTheDocument();
  });

  it("can be read, and not changed, without the permission to write", async () => {
    await openDraft(READY, ["notifications.read", "customers.read"]);
    expect(screen.getByRole("textbox", { name: "Subject" })).toBeDisabled();
    expect(field("From")).toBeDisabled();
    expect(field("To")).toBeDisabled();
    expect(
      screen.getByRole("textbox", { name: "Text of the email" }),
    ).toHaveAttribute("contenteditable", "false");
    for (const name of [
      "Send",
      "Save as draft",
      "Discard draft",
      "Send test email",
    ]) {
      expect(button(name)).toBeDisabled();
    }
    expect(button("Preview")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Picture" })).toBeNull();
  });

  it("says that an email does not exist", async () => {
    await openEmail("66f0000000000000000fffff");
    expect(
      await screen.findByText("This email does not exist"),
    ).toBeInTheDocument();
  });
});

describe("a sent email", () => {
  const sentWith = (subject: string) =>
    db().composedEmails.find((entry) => entry.subject === subject)!;

  it("shows the text, who it went to, and what became of every message", async () => {
    const email = sentWith("Fresh mangoes are back");
    await openEmail(email.id);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Fresh mangoes are back",
      }),
    ).toBeInTheDocument();
    const frame = await screen.findByTitle("The email as it was sent");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toContain("Alphonso and Kesar");
    expect(frame.getAttribute("srcdoc")).toContain("Unsubscribe");
    expect(
      screen.getByText("Separately to each recipient"),
    ).toBeInTheDocument();

    const messages = screen.getByRole("table", {
      name: /^The messages of the email/,
    });
    const rows = within(messages).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Delivered")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Bounced")).toBeInTheDocument();
    expect(
      within(rows[1]!).getByText(/550 5.1.1 user unknown/),
    ).toBeInTheDocument();
    // Nothing failed: nothing to send again.
    expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("sends a failed message again through the notifications", async () => {
    const email = sentWith("Your invoice copy");
    const { user } = await openEmail(email.id);
    const messages = await screen.findByRole("table", {
      name: /^The messages of the email/,
    });
    const row = within(messages).getAllByRole("row")[1]!;
    expect(within(row).getByText("Failed")).toBeInTheDocument();
    expect(
      within(row).getByText("Throttling: Maximum sending rate exceeded."),
    ).toBeInTheDocument();
    const message = db().notifications.find(
      (entry) => entry.emailId === email.id,
    )!;
    await user.click(within(row).getByRole("button", { name: "Send again" }));
    await screen.findByText("The message is queued again");
    expect(lastWrite()).toMatchObject({
      method: "POST",
      path: `/v1/admin/notifications/${message.id}/retry`,
    });
    // The page reads the email again.
    await waitFor(() =>
      expect(
        within(
          within(
            screen.getByRole("table", { name: /^The messages of the email/ }),
          ).getAllByRole("row")[1]!,
        ).getByText("Sent"),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
  });
});

describe("the card of a customer", () => {
  it("lists what was written to the customer and starts a draft to them", async () => {
    const email = db().composedEmails.find(
      (entry) => entry.subject === "Your question about the delivery",
    )!;
    const customer = db().customers.find(
      (entry) => entry.id === email.to[0]!.customerId,
    )!;
    const { user } = renderPanel(<CustomerEmails customer={customer} />, {
      path: `/customers/${customer.id}`,
    });
    const list = await screen.findByRole("list", { name: /^Emails to/ });
    expect(
      within(list).getByRole("link", {
        name: "Your question about the delivery",
      }),
    ).toHaveAttribute("href", `${PAGE}/${email.id}`);
    expect(paths()).toContain(
      `${BASE}?customerId=${customer.id}&status=sent&sort=sentAt:desc&limit=5`,
    );

    await user.click(screen.getByRole("button", { name: "Write email" }));
    await waitFor(() =>
      expect(lastWrite()).toMatchObject({
        method: "POST",
        path: BASE,
        body: { to: [{ customerId: customer.id }] },
      }),
    );
    const created = db().composedEmails[0]!;
    expect(created.to).toEqual([
      { email: customer.email.toLowerCase(), customerId: customer.id },
    ]);
    await waitFor(() =>
      expect(testNavigation.location).toBe(`${PAGE}/${created.id}`),
    );
  });

  it("shows nothing to a role that may not read messages", () => {
    const customer = customers()[0]!;
    renderPanel(<CustomerEmails customer={customer} />, {
      permissions: ["customers.read"],
    });
    expect(screen.queryByText("Emails")).toBeNull();
    expect(screen.queryByRole("button", { name: "Write email" })).toBeNull();
    expect(api.calls).toEqual([]);
  });
});

describe("the tab “Email Settings”", () => {
  const SETTINGS = `${PAGE}?tab=settings`;

  async function openSettings(permissions?: string[]) {
    const view = renderPanel(<EmailsView />, {
      path: SETTINGS,
      permissions,
    });
    return view;
  }

  it("is the third tab of the emails, and asks for the setting only", async () => {
    const { user } = renderPanel(<EmailsView />, { path: PAGE });
    await screen.findByRole("table", { name: "Drafts, last saved first" });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Drafts",
      "Sent",
      "Email Settings",
    ]);
    api.calls.length = 0;
    await user.click(screen.getByRole("tab", { name: "Email Settings" }));
    await screen.findByRole("group", { name: "Radhe Foods Support" });
    expect(testNavigation.location).toBe(SETTINGS);
    expect(screen.getByText("Senders")).toBeInTheDocument();
    expect(screen.getByText("Signature")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    // The lists are not asked for behind the settings.
    expect(paths().filter((path) => path.startsWith(`${BASE}?`))).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it("shows the sender of the server as fixed and what the provider knows of each address", async () => {
    await openSettings();
    const support = await screen.findByRole("group", {
      name: "Radhe Foods Support",
    });
    expect(within(support).getByText("Verified")).toBeInTheDocument();
    expect(
      within(support).getByRole("radio", { name: "Default sender" }),
    ).toBeChecked();
    const orders = screen.getByRole("group", { name: "Radhe Foods Orders" });
    expect(within(orders).getByText("Not verified")).toBeInTheDocument();
    expect(
      within(orders).getByRole("textbox", { name: /Reply address/ }),
    ).toHaveValue("support@radhefoods.de");
    expect(screen.getByText("Sender of the server")).toBeInTheDocument();
    expect(screen.getByText("info@radhefoods.de")).toBeInTheDocument();
    expect(screen.getByText("A sender is not verified")).toBeInTheDocument();
    expect(
      screen.getByText(
        /An address must be of radhefoods.de and must be verified/,
      ),
    ).toBeInTheDocument();
    expect(button("Save senders and signature")).toBeDisabled();
  });

  it("checks a new sender before the request and saves everything with one call", async () => {
    const { user } = await openSettings();
    await screen.findByRole("group", { name: "Radhe Foods Support" });
    await user.click(button("Add a sender"));
    const added = screen.getByRole("group", { name: "Sender 3" });
    await user.type(
      within(added).getByRole("textbox", { name: /^Name/ }),
      "News",
    );
    const address = within(added).getByRole("textbox", { name: /^Address/ });
    await user.type(address, "news@example.com");
    await user.click(button("Save senders and signature"));
    expect(
      await screen.findByText("A sender must be an address of radhefoods.de."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.clear(address);
    await user.type(address, "News@radhefoods.de");
    const news = screen.getByRole("group", { name: "News" });
    await user.click(
      within(news).getByRole("radio", { name: "Default sender" }),
    );
    const english = screen.getByRole("textbox", { name: "English" });
    await user.clear(english);
    await user.type(english, "Bye");
    await user.click(button("Save senders and signature"));
    await screen.findAllByText("Senders and signature saved");

    const [support, orders] = db().emailComposer.senders;
    expect(lastWrite()).toMatchObject({
      method: "PUT",
      path: `${BASE}/settings`,
      body: {
        senders: [
          { id: support!.id, address: "support@radhefoods.de", isActive: true },
          { id: orders!.id, replyTo: "support@radhefoods.de" },
          { name: "News", address: "news@radhefoods.de", replyTo: null },
        ],
        defaultSender: "news@radhefoods.de",
        signature: { enabled: true, text: { en: "Bye" } },
      },
    });
    const saved = db().emailComposer;
    expect(saved.senders).toHaveLength(3);
    expect(saved.defaultSenderId).toBe(saved.senders[2]!.id);
    expect(saved.signature.text.en).toBe("Bye");
    // The new address is one the provider does not know yet.
    expect(
      within(await screen.findByRole("group", { name: "News" })).getByText(
        "Not verified",
      ),
    ).toBeInTheDocument();
    expect(button("Save senders and signature")).toBeDisabled();
  });

  it("gives the default back to the sender of the server when its sender is switched off or removed", async () => {
    const { user } = await openSettings();
    const support = await screen.findByRole("group", {
      name: "Radhe Foods Support",
    });
    await user.click(
      within(support).getByRole("switch", {
        name: "Can be chosen in an email",
      }),
    );
    expect(
      within(support).getByRole("radio", { name: "Default sender" }),
    ).toBeDisabled();
    expect(
      screen.getAllByRole("radio", { name: "Default sender" })[0],
    ).toBeChecked();
    await user.click(button("Remove the sender Radhe Foods Orders"));
    await user.click(button("Save senders and signature"));
    await screen.findAllByText("Senders and signature saved");
    expect(lastWrite()?.body).toMatchObject({ defaultSender: "default" });
    expect(db().emailComposer.senders.map((sender) => sender.isActive)).toEqual(
      [false],
    );
    expect(db().emailComposer.defaultSenderId).toBeNull();
  });

  it("shows what is saved, and saves the switch of the logo beside everything else", async () => {
    const { user } = await openSettings();
    await screen.findByRole("group", { name: "Radhe Foods Support" });
    const saved = db().emailComposer;
    expect(screen.getByRole("textbox", { name: "English" })).toHaveValue(
      saved.signature.text.en,
    );
    expect(screen.getByRole("textbox", { name: "German" })).toHaveValue(
      saved.signature.text.de,
    );
    expect(
      screen.getByRole("switch", {
        name: "A new email starts with the signature switched on",
      }),
    ).toBeChecked();
    const logo = screen.getByRole("switch", {
      name: "Show the logo above the signature",
    });
    expect(logo).toBeChecked();
    // Nothing was changed: nothing can be saved.
    expect(button("Save senders and signature")).toBeDisabled();

    const [support, orders] = saved.senders;
    const text = { ...saved.signature.text };
    await user.click(logo);
    await user.click(button("Save senders and signature"));
    await screen.findAllByText("Senders and signature saved");
    // One call with the whole setting, as it was, and the switch.
    expect(writes()).toHaveLength(1);
    expect(lastWrite()).toEqual({
      method: "PUT",
      path: `${BASE}/settings`,
      body: {
        senders: [
          {
            id: support!.id,
            name: support!.name,
            address: support!.address,
            replyTo: null,
            isActive: true,
          },
          {
            id: orders!.id,
            name: orders!.name,
            address: orders!.address,
            replyTo: "support@radhefoods.de",
            isActive: true,
          },
        ],
        defaultSender: support!.id,
        signature: { enabled: true, logo: false, text },
      },
    });
    expect(db().emailComposer.signature).toEqual({
      enabled: true,
      logo: false,
      text,
    });
    expect(logo).not.toBeChecked();
    expect(button("Save senders and signature")).toBeDisabled();
  });

  it("leaves the switch of the logo out for an API that does not answer it", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      async (...args: Parameters<typeof fetch>): Promise<Response> => {
        const response = await real(...args);
        const request = args[0];
        const address =
          typeof request === "string"
            ? request
            : request instanceof URL
              ? request.href
              : request.url;
        const method =
          args[1]?.method ??
          (request instanceof Request ? request.method : "GET");
        if (!address.endsWith(`${BASE}/settings`) || method !== "GET") {
          return response;
        }
        const answer = (await response.json()) as {
          settings: { signature: { logo?: boolean } };
        };
        delete answer.settings.signature.logo;
        return new Response(JSON.stringify(answer), {
          status: response.status,
          headers: response.headers,
        });
      },
    );
    const { user } = await openSettings();
    await screen.findByRole("group", { name: "Radhe Foods Support" });
    expect(
      screen.queryByRole("switch", {
        name: "Show the logo above the signature",
      }),
    ).toBeNull();
    const english = screen.getByRole("textbox", { name: "English" });
    await user.type(english, "!");
    await user.click(button("Save senders and signature"));
    await screen.findAllByText("Senders and signature saved");
    const body = lastWrite()?.body as { signature: Record<string, unknown> };
    expect(Object.keys(body.signature).sort()).toEqual(["enabled", "text"]);
  });

  it("asks before another tab takes the place of unsaved changes", async () => {
    const { user } = await openSettings();
    await screen.findByRole("group", { name: "Radhe Foods Support" });
    const english = screen.getByRole("textbox", { name: "English" });
    await user.type(english, " and more");
    await user.click(screen.getByRole("tab", { name: "Drafts" }));
    const question = await screen.findByRole("alertdialog", {
      name: "Leave without saving?",
    });
    await user.click(within(question).getByRole("button", { name: "Stay" }));
    expect(testNavigation.location).toBe(SETTINGS);
    expect(screen.getByRole("textbox", { name: "English" })).toHaveValue(
      `${db().emailComposer.signature.text.en} and more`,
    );

    await user.click(screen.getByRole("tab", { name: "Drafts" }));
    await user.click(
      within(
        await screen.findByRole("alertdialog", {
          name: "Leave without saving?",
        }),
      ).getByRole("button", { name: "Leave without saving" }),
    );
    await screen.findByRole("table", { name: "Drafts, last saved first" });
    expect(testNavigation.location).toBe(PAGE);
    expect(writes()).toEqual([]);
    // Nothing is held back once the form is gone.
    await user.click(screen.getByRole("tab", { name: "Sent" }));
    await screen.findByRole("table", { name: "Sent emails, newest first" });
  });

  it("can be read, and not changed, without settings.manage", async () => {
    const { user } = await openSettings(["notifications.read"]);
    const support = await screen.findByRole("group", {
      name: "Radhe Foods Support",
    });
    expect(within(support).getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Sender of the server")).toBeInTheDocument();
    expect(
      within(support).getByRole("textbox", { name: /^Address/ }),
    ).toHaveValue("support@radhefoods.de");
    expect(
      within(support).getByRole("radio", { name: "Default sender" }),
    ).toBeChecked();
    for (const control of [
      ...screen.getAllByRole("textbox"),
      ...screen.getAllByRole("switch"),
      ...screen.getAllByRole("radio"),
      button("Add a sender"),
      button("Remove the sender Radhe Foods Orders"),
      button("Save senders and signature"),
    ]) {
      expect(control).toBeDisabled();
    }
    expect(
      screen.getByText(
        "Your role can read the email settings, not change them.",
      ),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("switch", {
        name: "Show the logo above the signature",
      }),
    );
    expect(writes()).toEqual([]);
    expect(paths()).toEqual([`${BASE}/settings`]);
  });
});

describe("the words", () => {
  it("names the type of a written email in the notifications log", () => {
    expect(typeLabel("composed_email")).toBe("Email written by an admin");
  });

  it("has a text for every refusal of the composer", () => {
    const error = (code: string, message: string, details?: unknown) =>
      new ApiError({ status: 409, code, message, details });
    expect(
      errorMessage(
        error("EMAIL_NOT_READY", "x", {
          problems: [
            { code: "subject", message: "The subject is empty." },
            { code: "body", message: "The text is empty." },
          ],
        }),
      ),
    ).toContain("Enter a subject.");
    expect(
      errorMessage(
        error("EMAIL_MARKETING_CONSENT_MISSING", "x", {
          addresses: ["a@example.com"],
        }),
      ),
    ).toContain("a@example.com");
    expect(
      errorMessage(
        error("EMAIL_SENDER_INVALID", "x", {
          address: "a@example.com",
          domain: "radhefoods.de",
        }),
      ),
    ).toContain("radhefoods.de");
    expect(
      errorMessage(
        error(
          "EMAIL_TEST_FAILED",
          "The mail provider did not take the test email: no.",
        ),
      ),
    ).toBe("The mail provider did not take the test email: no.");
    for (const code of [
      "EMAIL_NOT_FOUND",
      "EMAIL_NOT_DRAFT",
      "EMAIL_RECIPIENT_INVALID",
      "EMAIL_FILE_INVALID",
      "EMAIL_FILE_NOT_FOUND",
    ]) {
      expect(errorMessage(error(code, "x")), code).not.toBe("x");
      expect(errorMessage(error(code, "x")).length, code).toBeGreaterThan(10);
    }
  });
});
