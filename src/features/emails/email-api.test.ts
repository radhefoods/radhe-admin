import { File as NodeFile } from "node:buffer";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  ComposedEmail,
  ComposedEmailSummary,
  CursorResult,
  EmailComposerSettings,
  Notification,
} from "@/lib/api/types";
import { API_URL, installTestApi, type TestApi } from "@/test/api";
import { png } from "@/test/png";

// The email composer (44) of the mock API, call by call: what the panel is
// built against. The rules are the ones of
// docs/reference/backend/email-composer.md.

const BASE = "/v1/admin/emails";

let api: TestApi;
const db = () => api.mock.db();

interface Answer<T> {
  status: number;
  data: T;
  error?: { code: string; message: string; details?: unknown };
}

/** A call that may be refused: the status and the body, whatever it is. */
async function call<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer<T>> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const data = (text ? JSON.parse(text) : undefined) as T & {
    error?: Answer<T>["error"];
  };
  return { status: response.status, data, error: data?.error };
}

async function upload<T = unknown>(
  path: string,
  field: string,
  files: { name: string; bytes: Uint8Array; type?: string }[],
): Promise<Answer<T>> {
  const form = new FormData();
  for (const file of files) {
    form.append(
      field,
      new NodeFile([file.bytes], file.name, {
        type: file.type ?? "application/octet-stream",
      }) as unknown as File,
    );
  }
  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    body: form,
  });
  const data = (await response.json()) as T & { error?: Answer<T>["error"] };
  return { status: response.status, data, error: data?.error };
}

const text = (value: string) => new TextEncoder().encode(value);
const PDF = text("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");

async function draft(input: unknown = {}): Promise<ComposedEmail> {
  return (await api.request<{ email: ComposedEmail }>("POST", BASE, input))
    .email;
}

async function patch(id: string, input: unknown): Promise<ComposedEmail> {
  return (
    await api.request<{ email: ComposedEmail }>("PATCH", `${BASE}/${id}`, input)
  ).email;
}

const settings = async () =>
  (
    await api.request<{ settings: EmailComposerSettings }>(
      "GET",
      `${BASE}/settings`,
    )
  ).settings;

const customer = (
  test: (entry: ReturnType<typeof db>["customers"][number]) => boolean,
) => {
  const found = db().customers.find(
    (entry) => entry.status === "active" && Boolean(entry.email) && test(entry),
  );
  if (!found) throw new Error("The demo data has no such customer");
  return found;
};
const withNews = () => customer((entry) => entry.communication.marketingOptIn);
const withoutNews = () =>
  customer(
    (entry) =>
      !entry.communication.marketingOptIn && entry.kind === "registered",
  );

const ready = {
  subject: "Hello",
  body: "<p>Text</p>",
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the senders and the signature", () => {
  it("answers the sender of the server first, the default, the limits", async () => {
    const answer = await settings();
    expect(answer.senders[0]).toMatchObject({
      id: "default",
      builtIn: true,
      isActive: true,
      isDefault: false,
      verification: "verified",
    });
    expect(answer.senders.map((sender) => sender.address)).toEqual([
      "info@radhefoods.de",
      "support@radhefoods.de",
      "orders@radhefoods.de",
    ]);
    expect(answer.senders[1]).toMatchObject({
      isDefault: true,
      verification: "verified",
    });
    expect(answer.senders[2]).toMatchObject({
      replyTo: "support@radhefoods.de",
      verification: "not_verified",
    });
    expect(answer.senderDomain).toBe("radhefoods.de");
    expect(answer.deliveryReports).toBe(true);
    expect(answer.limits).toMatchObject({
      attachments: 10,
      attachmentBytes: 5 * 1024 * 1024,
      images: 8,
      imageBytes: 2 * 1024 * 1024,
    });
    expect(answer.limits.attachmentEndings).toContain("pdf");
    // The signature the API starts with since 2026-12-25: the logo and two lines.
    expect(answer.signature).toEqual({
      enabled: true,
      logo: true,
      text: {
        en: "Warm regards, Team Radhe\nwww.radhefoods.de",
        de: "Herzliche Grüße, Ihr Team Radhe\nwww.radhefoods.de",
      },
    });
  });

  it("saves the whole setting, with a new sender as the default by its address", async () => {
    const before = await settings();
    const kept = before.senders[1]!;
    const saved = (
      await api.request<{ settings: EmailComposerSettings }>(
        "PUT",
        `${BASE}/settings`,
        {
          senders: [
            { id: kept.id, name: "Support", address: kept.address },
            { name: "News", address: "News@RadheFoods.de", isActive: true },
          ],
          defaultSender: "news@radhefoods.de",
          signature: { enabled: false, text: { en: " Bye ", de: "" } },
        },
      )
    ).settings;
    expect(saved.senders.map((sender) => sender.name)).toEqual([
      "Radhe Foods",
      "Support",
      "News",
    ]);
    expect(saved.senders[1]!.id).toBe(kept.id);
    expect(saved.senders[2]).toMatchObject({
      address: "news@radhefoods.de",
      isDefault: true,
      replyTo: null,
    });
    expect(saved.senders[2]!.id).toMatch(/^[a-f0-9]{12}$/);
    // Without `logo` in the request the switch of the logo stays as it was.
    expect(saved.signature).toEqual({
      enabled: false,
      logo: true,
      text: { en: "Bye", de: "" },
    });
    // A new draft starts with the default sender and the switch of the setting.
    const email = await draft();
    expect(email.senderId).toBe(saved.senders[2]!.id);
    expect(email.signature).toEqual({
      enabled: false,
      text: null,
      custom: false,
    });
  });

  it("refuses another domain, an address twice and a default that is off", async () => {
    const signature = { enabled: true, text: { en: "", de: "" } };
    const put = (body: object) =>
      call("PUT", `${BASE}/settings`, { signature, ...body });
    const other = await put({
      senders: [{ name: "Other", address: "shop@example.com" }],
    });
    expect(other.status).toBe(400);
    expect(other.error).toMatchObject({
      code: "EMAIL_SENDER_INVALID",
      details: { address: "shop@example.com", domain: "radhefoods.de" },
    });
    const twice = await put({
      senders: [
        { name: "A", address: "a@radhefoods.de" },
        { name: "B", address: "a@radhefoods.de" },
      ],
    });
    expect(twice.error).toMatchObject({
      code: "EMAIL_SENDER_INVALID",
      details: { address: "a@radhefoods.de" },
    });
    const server = await put({
      senders: [{ name: "Again", address: "info@radhefoods.de" }],
    });
    expect(server.error?.code).toBe("EMAIL_SENDER_INVALID");
    const off = await put({
      senders: [{ name: "A", address: "a@radhefoods.de", isActive: false }],
      defaultSender: "a@radhefoods.de",
    });
    expect(off.error).toMatchObject({
      code: "EMAIL_SENDER_INVALID",
      details: { defaultSender: "a@radhefoods.de" },
    });
    // Nothing of a refused request was kept.
    expect((await settings()).senders).toHaveLength(3);
  });

  it("needs settings.manage to save and notifications.read to read", async () => {
    await api.signIn("viewer");
    expect((await call("GET", `${BASE}/settings`)).status).toBe(200);
    const refused = await call("PUT", `${BASE}/settings`, {
      senders: [],
      signature: { enabled: true, text: { en: "", de: "" } },
    });
    expect(refused.status).toBe(403);
  });
});

describe("a draft", () => {
  it("starts empty, with the default sender, and says what is missing", async () => {
    const email = await draft();
    expect(email).toMatchObject({
      status: "draft",
      category: "customer_service",
      locale: "en",
      individual: false,
      subject: "",
      body: "",
      to: [],
      delivery: null,
      messages: [],
    });
    expect(email.from?.address).toBe("support@radhefoods.de");
    expect(email.signature).toMatchObject({ enabled: true, custom: false });
    expect(email.signature.text).toContain("Warm regards");
    expect(email.problems.map((problem) => problem.code)).toEqual([
      "recipient",
      "subject",
      "body",
    ]);
  });

  it("written to a customer takes the language of that customer", async () => {
    const german = customer((entry) => entry.locale === "de");
    const email = await draft({ to: [{ customerId: german.id }] });
    expect(email.locale).toBe("de");
    expect(email.to).toEqual([
      {
        email: german.email.toLowerCase(),
        customer: expect.objectContaining({ id: german.id }),
        marketingConsent: null,
      },
    ]);
    expect(email.signature.text).toContain("Herzliche Grüße");
  });

  it("refuses a customer who closed the account, and a sender that is gone", async () => {
    const closed = db().customers.find((entry) => entry.status === "deleted");
    expect(closed).toBeDefined();
    const refused = await call("POST", BASE, {
      to: [{ customerId: closed!.id }],
    });
    expect(refused.status).toBe(400);
    expect(refused.error).toMatchObject({
      code: "EMAIL_RECIPIENT_INVALID",
      details: { customerId: closed!.id },
    });
    const sender = await call("POST", BASE, { senderId: "aaaaaaaaaaaa" });
    expect(sender.error).toMatchObject({
      code: "EMAIL_SENDER_INVALID",
      details: { senderId: "aaaaaaaaaaaa" },
    });
  });

  it("stores the text cleaned and names an address once", async () => {
    const known = customer(() => true);
    const email = await draft();
    const saved = await patch(email.id, {
      subject: "  Two   words ",
      body: '<h1 style="color:red">Title</h1><p style="text-align:justify"><span style="font-size:40px">Big</span> <a href="https://example.com" target="_blank">link</a></p><script>x()</script><img src="https://example.com/a.png">',
      to: [{ email: known.email.toUpperCase() }, { email: "b@example.com" }],
      cc: [{ email: "b@example.com" }, { email: "c@example.com" }],
      bcc: [{ email: "c@example.com" }, { customerId: known.id }],
    });
    expect(saved.subject).toBe("Two words");
    expect(saved.body).toBe(
      '<h2>Title</h2><p>Big <a href="https://example.com">link</a></p>',
    );
    // A typed address of a customer is linked to that customer.
    expect(saved.to.map((entry) => [entry.email, entry.customer?.id])).toEqual([
      [known.email.toLowerCase(), known.id],
      ["b@example.com", undefined],
    ]);
    expect(saved.cc.map((entry) => entry.email)).toEqual(["c@example.com"]);
    expect(saved.bcc).toEqual([]);
    expect(saved.problems).toEqual([]);
    expect(saved.updatedBy).not.toBeNull();
  });

  it("keeps lines of its own for the signature until they are given back", async () => {
    const email = await draft();
    const own = await patch(email.id, {
      signature: { text: " Cheers \n Me " },
    });
    expect(own.signature).toEqual({
      enabled: true,
      text: "Cheers \n Me",
      custom: true,
    });
    // Switched off, the lines are kept and not shown.
    const off = await patch(email.id, { signature: { enabled: false } });
    expect(off.signature).toEqual({ enabled: false, text: null, custom: true });
    const on = await patch(email.id, { signature: { enabled: true } });
    expect(on.signature.text).toBe("Cheers \n Me");
    const standard = await patch(email.id, { signature: { text: null } });
    expect(standard.signature.custom).toBe(false);
    expect(standard.signature.text).toContain("Warm regards");
    // The standard signature follows the language of the email.
    const german = await patch(email.id, { locale: "de" });
    expect(german.signature.text).toContain("Herzliche Grüße");
  });

  it("says that copies do not go with an email to each address on its own", async () => {
    const email = await draft({
      ...ready,
      to: [{ email: "a@example.com" }],
      cc: [{ email: "b@example.com" }],
      individual: true,
    });
    expect(email.problems.map((problem) => problem.code)).toEqual(["copies"]);
    const refused = await call("POST", `${BASE}/${email.id}/send`);
    expect(refused.status).toBe(409);
    expect(refused.error).toMatchObject({
      code: "EMAIL_NOT_READY",
      details: { problems: [{ code: "copies" }] },
    });
  });

  it("is discarded with its files, and a sent email is not", async () => {
    const email = await draft();
    expect((await call("DELETE", `${BASE}/${email.id}`)).status).toBe(204);
    const gone = await call("GET", `${BASE}/${email.id}`);
    expect(gone.status).toBe(404);
    expect(gone.error?.code).toBe("EMAIL_NOT_FOUND");
    const sent = db().composedEmails.find((entry) => entry.status === "sent")!;
    for (const [method, path, body] of [
      ["DELETE", `${BASE}/${sent.id}`, undefined],
      ["PATCH", `${BASE}/${sent.id}`, { subject: "x" }],
      ["POST", `${BASE}/${sent.id}/send`, undefined],
    ] as const) {
      const refused = await call(method, path, body);
      expect(refused.status).toBe(409);
      expect(refused.error?.code).toBe("EMAIL_NOT_DRAFT");
    }
  });
});

describe("a marketing draft", () => {
  it("says for every address whether it asked for news, and is refused as a whole", async () => {
    const yes = withNews();
    const no = withoutNews();
    const email = await draft({
      ...ready,
      category: "marketing",
      to: [
        { customerId: yes.id },
        { customerId: no.id },
        { email: "stranger@example.com" },
      ],
    });
    expect(email.individual).toBe(true);
    expect(email.to.map((entry) => entry.marketingConsent)).toEqual([
      true,
      false,
      false,
    ]);
    const addresses = [no.email.toLowerCase(), "stranger@example.com"];
    expect(email.problems).toEqual([
      expect.objectContaining({ code: "consent", addresses }),
    ]);
    const before = db().notifications.length;
    const refused = await call("POST", `${BASE}/${email.id}/send`);
    expect(refused.status).toBe(409);
    expect(refused.error).toMatchObject({
      code: "EMAIL_MARKETING_CONSENT_MISSING",
      details: { addresses },
    });
    expect(db().notifications).toHaveLength(before);

    // Without them it leaves: one message per address.
    const cleared = await patch(email.id, { to: [{ customerId: yes.id }] });
    expect(cleared.problems).toEqual([]);
    const sent = (
      await api.request<{ email: ComposedEmail }>(
        "POST",
        `${BASE}/${email.id}/send`,
      )
    ).email;
    expect(sent.status).toBe("sent");
    expect(sent.messages).toHaveLength(1);
    // Consent is a matter of the draft only.
    expect(sent.to[0]!.marketingConsent).toBeNull();
  });

  it("takes an address of the newsletter that has no account", async () => {
    const subscriber = db().newsletterSubscribers.find(
      (entry) =>
        entry.status === "subscribed" &&
        !db().customers.some(
          (known) => known.email.toLowerCase() === entry.email,
        ),
    );
    expect(subscriber).toBeDefined();
    const email = await draft({
      category: "marketing",
      to: [{ email: subscriber!.email }],
    });
    expect(email.to[0]!.marketingConsent).toBe(true);
  });
});

describe("sending", () => {
  it("sends one email to all, with the copies, and fixes the email", async () => {
    const known = customer(() => true);
    const email = await draft({
      ...ready,
      senderId: "default",
      to: [{ customerId: known.id }, { email: "b@example.com" }],
      cc: [{ email: "c@example.com" }],
      signature: { text: "Bye" },
    });
    const sent = (
      await api.request<{ email: ComposedEmail }>(
        "POST",
        `${BASE}/${email.id}/send`,
      )
    ).email;
    expect(sent).toMatchObject({
      status: "sent",
      problems: [],
      from: { name: "Radhe Foods", address: "info@radhefoods.de" },
      signature: { enabled: true, text: "Bye", custom: false },
    });
    expect(sent.sentAt).not.toBeNull();
    expect(sent.sentBy).not.toBeNull();
    expect(sent.messages).toHaveLength(1);
    expect(sent.messages[0]).toMatchObject({
      to: `${known.email.toLowerCase()}, b@example.com`,
      cc: ["c@example.com"],
      bcc: [],
    });
    expect(sent.delivery).toMatchObject({ messages: 1 });

    // Every message is a notification of the log.
    const log = await api.request<CursorResult<Notification>>(
      "GET",
      `/v1/admin/notifications?emailId=${email.id}`,
    );
    expect(log.items).toHaveLength(1);
    expect(log.items[0]).toMatchObject({
      id: sent.messages[0]!.id,
      type: "composed_email",
      emailId: email.id,
      from: '"Radhe Foods" <info@radhefoods.de>',
      cc: ["c@example.com"],
      // Several recipients: the message belongs to no single customer.
      customerId: null,
    });
    const typed = await api.request<CursorResult<Notification>>(
      "GET",
      "/v1/admin/notifications?type=composed_email&limit=100",
    );
    expect(typed.items.every((entry) => entry.emailId !== null)).toBe(true);
  });

  it("sends one email per address when asked to, and tells which bounced", async () => {
    const known = customer(() => true);
    const email = await draft({
      ...ready,
      individual: true,
      to: [{ customerId: known.id }, { email: "nobody@example.invalid" }],
    });
    const sent = (
      await api.request<{ email: ComposedEmail }>(
        "POST",
        `${BASE}/${email.id}/send`,
      )
    ).email;
    expect(
      sent.messages.map((message) => [message.to, message.status]),
    ).toEqual([
      // Taken by the provider; no report yet.
      [known.email.toLowerCase(), "sent"],
      ["nobody@example.invalid", "bounced"],
    ]);
    expect(sent.delivery).toMatchObject({
      status: "bounced",
      messages: 2,
      counts: { sent: 1, bounced: 1, delivered: 0 },
    });
    // A message to one customer is a message of that customer.
    const first = db().notifications.find(
      (entry) => entry.id === sent.messages[0]!.id,
    );
    expect(first?.customerId).toBe(known.id);
  });

  it("ends at “sent” on a server without delivery reports", async () => {
    api = installTestApi({ deliveryReports: false });
    await api.signIn();
    expect((await settings()).deliveryReports).toBe(false);
    const email = await draft({
      ...ready,
      individual: true,
      to: [{ email: "a@example.com" }, { email: "nobody@example.invalid" }],
    });
    const sent = (
      await api.request<{ email: ComposedEmail }>(
        "POST",
        `${BASE}/${email.id}/send`,
      )
    ).email;
    expect(sent.messages.map((message) => message.status)).toEqual([
      "sent",
      "sent",
    ]);
    expect(sent.messages.every((message) => message.delivery === null)).toBe(
      true,
    );
    expect(sent.delivery?.status).toBe("sent");
  });

  it("sends a failed message again through the notifications", async () => {
    const failed = db()
      .composedEmails.filter((entry) => entry.status === "sent")
      .map((entry) => entry.id);
    let target: ComposedEmail | undefined;
    for (const id of failed) {
      const email = (
        await api.request<{ email: ComposedEmail }>("GET", `${BASE}/${id}`)
      ).email;
      if (email.delivery?.status === "failed") target = email;
    }
    expect(target).toBeDefined();
    const message = target!.messages[0]!;
    expect(message).toMatchObject({ status: "failed", attempts: 6 });
    expect(message.error).toContain("Throttling");
    await api.request("POST", `/v1/admin/notifications/${message.id}/retry`);
    const again = (
      await api.request<{ email: ComposedEmail }>(
        "GET",
        `${BASE}/${target!.id}`,
      )
    ).email;
    // The mock's provider takes a message at once.
    expect(again.messages[0]).toMatchObject({
      status: "sent",
      attempts: 1,
      error: null,
    });
    expect(again.delivery?.status).toBe("sent");
  });
});

describe("the test email", () => {
  it("goes to the admin or to the address given, and is no part of the history", async () => {
    const email = await draft({ ...ready, senderId: "default" });
    const before = db().notifications.length;
    const own = await api.request<{ test: { to: string } }>(
      "POST",
      `${BASE}/${email.id}/test`,
      {},
    );
    expect(own.test.to).toBe("owner@radhefoods.de");
    const other = await api.request<{ test: { to: string } }>(
      "POST",
      `${BASE}/${email.id}/test`,
      { to: "Me@Example.com" },
    );
    expect(other.test.to).toBe("me@example.com");
    expect(db().notifications).toHaveLength(before);
  });

  it("needs a subject and a text, and says why the provider refused", async () => {
    const empty = await draft();
    const refused = await call("POST", `${BASE}/${empty.id}/test`, {});
    expect(refused.status).toBe(409);
    expect(refused.error).toMatchObject({
      code: "EMAIL_NOT_READY",
      details: { problems: [{ code: "subject" }, { code: "body" }] },
    });
    const orders = (await settings()).senders[2]!;
    const email = await draft({ ...ready, senderId: orders.id });
    const failed = await call("POST", `${BASE}/${email.id}/test`, {});
    expect(failed.status).toBe(503);
    expect(failed.error?.code).toBe("EMAIL_TEST_FAILED");
    expect(failed.error?.message).toContain(
      "The mail provider did not take the test email: Email address is not verified.",
    );
  });
});

describe("the preview", () => {
  it("is the text with the signature and the foot, drawn by the API", async () => {
    const email = await draft({
      subject: "Hello",
      body: "<p>Dear customer</p>",
      locale: "de",
    });
    const { preview } = await api.request<{
      preview: { subject: string; html: string; text: string };
    }>("GET", `${BASE}/${email.id}/preview`);
    expect(preview.subject).toBe("Hello");
    expect(preview.html).toContain("<p>Dear customer</p>");
    expect(preview.html).toContain("Herzliche Grüße");
    expect(preview.html).not.toContain("Abbestellen");
    expect(preview.text).toContain("Dear customer");
    await patch(email.id, { category: "marketing" });
    const marketing = await api.request<{ preview: { html: string } }>(
      "GET",
      `${BASE}/${email.id}/preview`,
    );
    expect(marketing.preview.html).toContain("Abbestellen");
  });

  it("has the logo above the signature while the setting has it on, and a sent email keeps what it left with", async () => {
    const htmlOf = async (id: string) =>
      (
        await api.request<{ preview: { html: string } }>(
          "GET",
          `${BASE}/${id}/preview`,
        )
      ).preview.html;
    const LOGO = "data-signature-logo";
    const email = await draft({ ...ready, to: [{ email: "a@example.com" }] });
    const first = await htmlOf(email.id);
    expect(first).toContain(LOGO);
    // The web address of the signature is a link by itself.
    expect(first).toContain(
      '<a href="https://www.radhefoods.de" style="color:inherit">www.radhefoods.de</a>',
    );
    // No signature, no logo.
    await patch(email.id, { signature: { enabled: false } });
    expect(await htmlOf(email.id)).not.toContain(LOGO);
    await patch(email.id, { signature: { enabled: true } });
    await api.request("POST", `${BASE}/${email.id}/send`);

    const before = await settings();
    const put = (signature: object) =>
      api.request<{ settings: EmailComposerSettings }>(
        "PUT",
        `${BASE}/settings`,
        {
          senders: before.senders
            .filter((sender) => !sender.builtIn)
            .map(({ id, name, address, replyTo, isActive }) => ({
              id,
              name,
              address,
              replyTo,
              isActive,
            })),
          signature,
        },
      );
    const off = await put({ ...before.signature, logo: false });
    expect(off.settings.signature).toEqual({
      ...before.signature,
      logo: false,
    });
    // Nothing but the switch changed.
    expect(off.settings.senders).toEqual(before.senders);
    // The email that left keeps its logo; a draft follows the setting.
    expect(await htmlOf(email.id)).toContain(LOGO);
    const later = await draft(ready);
    expect(await htmlOf(later.id)).not.toContain(LOGO);
    // Left out, the switch stays off.
    const kept = await put({
      enabled: before.signature.enabled,
      text: before.signature.text,
    });
    expect(kept.settings.signature.logo).toBe(false);
  });
});

describe("files and pictures", () => {
  it("attaches, downloads and removes a file", async () => {
    const email = await draft();
    const attached = await upload<{ email: ComposedEmail }>(
      `${BASE}/${email.id}/attachments`,
      "files",
      [
        { name: "C:\\docs\\Offer 2026.pdf", bytes: PDF },
        { name: "notes.txt", bytes: text("hello") },
      ],
    );
    expect(attached.status).toBe(201);
    const files = attached.data.email.attachments;
    expect(
      files.map((file) => [file.name, file.contentType, file.size]),
    ).toEqual([
      ["Offer 2026.pdf", "application/pdf", PDF.length],
      ["notes.txt", "text/plain; charset=utf-8", 5],
    ]);
    const response = await fetch(
      `${API_URL}${BASE}/${email.id}/attachments/${files[0]!.id}`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF);

    const removed = await api.request<{ email: ComposedEmail }>(
      "DELETE",
      `${BASE}/${email.id}/attachments/${files[0]!.id}`,
    );
    expect(removed.email.attachments.map((file) => file.name)).toEqual([
      "notes.txt",
    ]);
    const missing = await call(
      "GET",
      `${BASE}/${email.id}/attachments/${files[0]!.id}`,
    );
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe("EMAIL_FILE_NOT_FOUND");
  });

  it("refuses a file whose content is not what its ending says, and keeps none of the upload", async () => {
    const email = await draft();
    const refused = await upload(`${BASE}/${email.id}/attachments`, "files", [
      { name: "ok.pdf", bytes: PDF },
      { name: "program.pdf", bytes: text("MZ\u0090\u0000") },
      { name: "script.sh", bytes: text("#!/bin/sh") },
    ]);
    expect(refused.status).toBe(400);
    expect(refused.error).toMatchObject({
      code: "EMAIL_FILE_INVALID",
      details: { files: ["program.pdf", "script.sh"] },
    });
    const now = await api.request<{ email: ComposedEmail }>(
      "GET",
      `${BASE}/${email.id}`,
    );
    expect(now.email.attachments).toEqual([]);
  });

  it("limits the number and the size of the files", async () => {
    const email = await draft();
    const many = await upload(
      `${BASE}/${email.id}/attachments`,
      "files",
      Array.from({ length: 10 }, (_, index) => ({
        name: `${index}.txt`,
        bytes: text("a"),
      })),
    );
    expect(many.status).toBe(201);
    const over = await upload(`${BASE}/${email.id}/attachments`, "files", [
      { name: "one-more.txt", bytes: text("a") },
    ]);
    expect(over.error).toMatchObject({
      code: "EMAIL_FILE_INVALID",
      details: { maxFiles: 10 },
    });
    const other = await draft();
    const big = new Uint8Array(3 * 1024 * 1024).fill(97);
    await upload(`${BASE}/${other.id}/attachments`, "files", [
      { name: "a.txt", bytes: big },
    ]);
    const heavy = await upload(`${BASE}/${other.id}/attachments`, "files", [
      { name: "b.txt", bytes: big },
    ]);
    expect(heavy.error).toMatchObject({
      code: "EMAIL_FILE_INVALID",
      details: { maxBytes: 5 * 1024 * 1024, bytes: 6 * 1024 * 1024 },
    });
  });

  it("keeps in the text only a picture that was uploaded to the email", async () => {
    const email = await draft();
    const stored = await upload<{
      image: { id: string; url: string; width: number; height: number };
    }>(`${BASE}/${email.id}/images`, "file", [
      { name: "mango.png", bytes: png(2048, 1024), type: "image/png" },
    ]);
    expect(stored.status).toBe(201);
    const { image } = stored.data;
    // Stored at most 1024 pixels wide.
    expect(image).toMatchObject({ width: 1024, height: 512 });
    expect(image.url).toMatch(/^http:\/\/localhost:3000\/media\/upload\//);
    expect((await fetch(image.url)).status).toBe(200);

    const saved = await patch(email.id, {
      body: `<p><img src="${image.url}" alt="A mango"><img src="https://example.com/x.png"></p>`,
    });
    expect(saved.body).toBe(`<p><img src="${image.url}" alt="A mango" /></p>`);
    expect(saved.images).toEqual([image]);
    expect(saved.problems.map((problem) => problem.code)).not.toContain("body");

    const refused = await upload(`${BASE}/${email.id}/images`, "file", [
      { name: "doc.pdf", bytes: PDF },
    ]);
    expect(refused.status).toBe(400);
    expect(refused.error).toMatchObject({
      code: "EMAIL_FILE_INVALID",
      message: "A picture must be a JPEG, PNG or WebP file.",
    });
  });
});

describe("the list", () => {
  const list = async (query: string) =>
    api.request<CursorResult<ComposedEmailSummary>>("GET", `${BASE}?${query}`);

  it("filters by status, category, search and customer, and counts the same", async () => {
    const drafts = await list("status=draft&sort=updatedAt:desc");
    expect(drafts.items.length).toBeGreaterThan(0);
    expect(drafts.items.every((email) => email.status === "draft")).toBe(true);
    // A list entry has no text.
    expect(drafts.items[0]).not.toHaveProperty("body");
    expect(drafts.items[0]).not.toHaveProperty("problems");

    const sent = await list("status=sent&sort=sentAt:desc");
    expect(sent.items.every((email) => email.delivery !== null)).toBe(true);
    const dates = sent.items.map((email) => email.sentAt);
    expect([...dates].sort().reverse()).toEqual(dates);

    const marketing = await list("status=sent&category=marketing");
    expect(marketing.items.map((email) => email.subject)).toEqual([
      "Fresh mangoes are back",
    ]);
    const found = await list("q=mangoes");
    expect(found.items.map((email) => email.subject)).toEqual([
      "Fresh mangoes are back",
    ]);
    const count = await api.request<{ total: number }>(
      "GET",
      `${BASE}/count?status=sent`,
    );
    expect(count.total).toBe(sent.items.length);

    const first = sent.items.find((email) => email.to[0]?.customer)!;
    const customerId = first.to[0]!.customer!.id;
    const theirs = await list(`customerId=${customerId}&status=sent`);
    expect(theirs.items.length).toBeGreaterThan(0);
    expect(
      theirs.items.every((email) =>
        [...email.to, ...email.cc, ...email.bcc].some(
          (entry) => entry.customer?.id === customerId,
        ),
      ),
    ).toBe(true);
  });

  it("is closed to a role without notifications.read, and writing to one without manage", async () => {
    await api.signIn("viewer");
    const refused = await call("POST", BASE, {});
    expect(refused.status).toBe(403);
  });
});
