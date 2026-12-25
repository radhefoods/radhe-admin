import { describe, expect, it } from "vitest";
import type { ComposedEmail, EmailProblem } from "@/lib/api/types";
import {
  changedFields,
  draftOf,
  inputOf,
  mergedDraft,
  openProblems,
  withoutAddresses,
  type Draft,
} from "./draft";
import {
  fileSize,
  isEmailAddress,
  messageCount,
  recipientCount,
  recipientsLine,
  splitAddresses,
} from "./labels";

const anna = {
  id: "66f000000000000000000001",
  name: "Anna Schmidt",
  email: "anna@example.com",
};

function email(part: Partial<ComposedEmail> = {}): ComposedEmail {
  return {
    id: "66f0000000000000000000aa",
    status: "draft",
    category: "customer_service",
    locale: "en",
    senderId: "default",
    from: { name: "Radhe Foods", address: "info@radhefoods.de", replyTo: null },
    to: [
      { email: "anna@example.com", customer: anna, marketingConsent: null },
      { email: "b@example.com", customer: null, marketingConsent: null },
    ],
    cc: [{ email: "c@example.com", customer: null }],
    bcc: [],
    individual: false,
    subject: "Hello",
    body: "<p>Text</p>",
    signature: { enabled: true, text: "Warm regards", custom: false },
    attachments: [],
    images: [],
    problems: [],
    delivery: null,
    messages: [],
    createdBy: null,
    updatedBy: null,
    sentBy: null,
    sentAt: null,
    createdAt: "2026-12-25T10:00:00.000Z",
    updatedAt: "2026-12-25T10:00:00.000Z",
    ...part,
  };
}

describe("what a save sends", () => {
  it("names a customer by id and a typed address as typed", () => {
    expect(inputOf(draftOf(email()), "<p>Text</p>")).toEqual({
      senderId: "default",
      category: "customer_service",
      locale: "en",
      to: [{ customerId: anna.id }, { email: "b@example.com" }],
      cc: [{ email: "c@example.com" }],
      bcc: [],
      individual: false,
      subject: "Hello",
      body: "<p>Text</p>",
      // The standard signature: no lines of its own.
      signature: { enabled: true, text: null },
    });
  });

  it("sends a marketing email without copies and leaves the switch alone", () => {
    const input = inputOf(
      { ...draftOf(email()), category: "marketing", individual: false },
      "",
    );
    expect(input.cc).toEqual([]);
    expect(input.bcc).toEqual([]);
    expect(input).not.toHaveProperty("individual");
  });

  it("sends lines of its own, gives empty ones back, and leaves hidden ones alone", () => {
    const own = draftOf(
      email({ signature: { enabled: true, text: "Cheers", custom: true } }),
    );
    expect(own).toMatchObject({
      signatureKind: "own",
      signatureText: "Cheers",
    });
    expect(inputOf(own, "").signature).toEqual({
      enabled: true,
      text: "Cheers",
    });
    expect(inputOf({ ...own, signatureText: "  \n " }, "").signature).toEqual({
      enabled: true,
      text: null,
    });
    // Switched off, the API keeps the lines and does not show them.
    const stored = draftOf(
      email({ signature: { enabled: false, text: null, custom: true } }),
    );
    expect(stored.signatureKind).toBe("stored");
    expect(
      inputOf({ ...stored, signatureEnabled: true }, "").signature,
    ).toEqual({ enabled: true });
  });
});

describe("what changed since the last save", () => {
  const saved = draftOf(email());

  it("is nothing for the draft as it came", () => {
    expect(changedFields(draftOf(email()), saved).size).toBe(0);
  });

  it("names the parts that differ", () => {
    const form: Draft = {
      ...saved,
      subject: "Other",
      to: saved.to.slice(0, 1),
      signatureKind: "own",
      signatureText: "Bye",
    };
    expect([...changedFields(form, saved)].sort()).toEqual([
      "signatureKind",
      "signatureText",
      "subject",
      "to",
    ]);
  });

  it("does not count what only the API knows of a recipient", () => {
    const form: Draft = {
      ...saved,
      to: saved.to.map((entry) => ({ ...entry, marketingConsent: false })),
    };
    expect(changedFields(form, saved).size).toBe(0);
  });

  it("counts a typed address the API linked to a customer", () => {
    const typed: Draft = {
      ...saved,
      to: [
        { email: "anna@example.com", customer: null, marketingConsent: null },
      ],
    };
    expect([...changedFields(typed, saved)]).toEqual(["to"]);
  });
});

describe("the form after an answer of the API", () => {
  const base = draftOf(email());

  it("takes the answer where nothing was typed and keeps what was", () => {
    const form: Draft = { ...base, subject: "Typed on" };
    const next = draftOf(
      email({
        subject: "Stored",
        category: "marketing",
        to: [
          {
            email: "anna@example.com",
            customer: anna,
            marketingConsent: false,
          },
        ],
      }),
    );
    const merged = mergedDraft(form, base, next);
    expect(merged.subject).toBe("Typed on");
    expect(merged.category).toBe("marketing");
    expect(merged.to).toEqual(next.to);
  });
});

describe("the problems that still stand", () => {
  const problems: EmailProblem[] = [
    { code: "recipient", message: "" },
    { code: "subject", message: "" },
    { code: "body", message: "" },
    { code: "copies", message: "" },
    { code: "consent", message: "", addresses: ["a@example.com"] },
  ];
  const codes = (changed: Parameters<typeof openProblems>[1]) =>
    openProblems(problems, changed).map((problem) => problem.code);

  it("are all of them while nothing was changed", () => {
    expect(codes(new Set())).toHaveLength(5);
  });

  it("drop the one whose part of the form was changed", () => {
    expect(codes(new Set(["subject"]))).not.toContain("subject");
    expect(codes(new Set(["body"]))).not.toContain("body");
    expect(codes(new Set(["to"]))).toEqual(["subject", "body", "copies"]);
    expect(codes(new Set(["category"]))).toEqual([
      "recipient",
      "subject",
      "body",
    ]);
    expect(codes(new Set(["individual"]))).not.toContain("copies");
  });
});

describe("the small rules", () => {
  it("takes addresses out of To, whatever their case", () => {
    const draft = draftOf(email());
    expect(
      withoutAddresses(draft, ["B@Example.com"]).to.map((entry) => entry.email),
    ).toEqual(["anna@example.com"]);
  });

  it("splits typed and pasted addresses", () => {
    expect(splitAddresses(" A@x.de, b@x.de;c@x.de\nd@x.de ")).toEqual([
      "a@x.de",
      "b@x.de",
      "c@x.de",
      "d@x.de",
    ]);
    expect(isEmailAddress("a@x.de")).toBe(true);
    expect(isEmailAddress("a@x")).toBe(false);
    expect(isEmailAddress("anna")).toBe(false);
  });

  it("says who an email goes to and how many leave", () => {
    const sample = email();
    expect(recipientsLine(sample.to)).toBe("Anna Schmidt and 1 more");
    expect(recipientsLine([])).toBe("Nobody yet");
    expect(recipientCount(sample)).toBe("2 recipients and 1 copy");
    expect(messageCount(sample)).toBe(1);
    expect(messageCount({ ...sample, individual: true })).toBe(2);
    expect(messageCount({ ...sample, to: [] })).toBe(0);
  });

  it("writes the size of a file", () => {
    expect(fileSize(12)).toBe("12 B");
    expect(fileSize(340 * 1024)).toBe("340 KB");
    expect(fileSize(1.25 * 1024 * 1024)).toBe("1.3 MB");
  });
});
