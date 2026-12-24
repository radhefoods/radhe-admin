import { describe, expect, it } from "vitest";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type { DiscountCode } from "@/lib/api/types";
import {
  discountDefaults,
  discountErrorField,
  discountSchema,
  emailProblems,
  losesEmails,
  splitEmails,
  toDiscountInput,
  toDiscountPatch,
  type DiscountFormValues,
} from "./discount-schema";
import {
  eligibilityText,
  inUse,
  periodText,
  usesText,
  valueText,
} from "./rules";
import { scopeText } from "./scope-fields";

const values = (
  over: Partial<DiscountFormValues> = {},
): DiscountFormValues => ({
  code: "DIWALI10",
  generate: false,
  note: "",
  type: "percent",
  value: "10",
  appliesToSaleItems: true,
  scopeMode: "all",
  categoryIds: [],
  brands: [],
  customerEligibility: "all",
  eligibleEmails: [],
  emailEntry: "",
  minOrderValue: "",
  startsAt: "",
  expiresAt: "",
  maxUses: "",
  oncePerCustomer: false,
  isActive: true,
  ...over,
});

const issues = (over: Partial<DiscountFormValues>) => {
  const result = discountSchema.safeParse(values(over));
  return result.success
    ? []
    : result.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      );
};

const code: DiscountCode = {
  id: "c1",
  code: "DIWALI10",
  note: "Diwali newsletter",
  type: "percent",
  value: 10,
  appliesToSaleItems: true,
  scope: { kind: "all", categories: [], brands: [] },
  customerEligibility: "all",
  eligibleEmails: [],
  minOrderValue: null,
  startsAt: null,
  expiresAt: "2026-11-15T23:00:00.000Z",
  maxUses: 100,
  oncePerCustomer: true,
  isActive: true,
  usedCount: 12,
  reservedCount: 1,
  remainingUses: 87,
  state: "active",
  createdBy: { id: "a1", name: "Vrushabh" },
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
};

describe("the rules of a discount code", () => {
  it("checks the text of the code the way the API will, unless it is generated", () => {
    expect(issues({ code: "ABC" })).toEqual(["code: 4 to 20 characters."]);
    expect(issues({ code: "-DIWALI" })).toEqual([
      expect.stringContaining("code: Letters, digits and hyphens"),
    ]);
    expect(issues({ code: "DIW ALI" })).toHaveLength(1);
    expect(issues({ code: "diwali-10" })).toEqual([]);
    expect(issues({ code: "" })).toEqual([
      "code: Enter the code, or let the API generate one.",
    ]);
    expect(issues({ code: "", generate: true })).toEqual([]);
  });

  it("takes a whole percent between 1 and 100, or an amount up to €10,000.00", () => {
    expect(issues({ value: "" })).toEqual(["value: Enter the percentage."]);
    expect(issues({ value: "10.5" })).toEqual([
      "value: Enter a whole percentage. Example: 10",
    ]);
    expect(issues({ value: "101" })).toEqual([
      "value: Between 1 and 100 percent.",
    ]);
    expect(issues({ type: "fixed", value: "" })).toEqual([
      "value: Enter the amount.",
    ]);
    expect(issues({ type: "fixed", value: "5,00" })).toEqual([]);
    expect(issues({ type: "fixed", value: "10000.01" })).toEqual([
      "value: At most €10,000.00.",
    ]);
  });

  it("checks the minimum, the limit and the period", () => {
    expect(issues({ minOrderValue: "abc" })).toEqual([
      "minOrderValue: This is not an amount. Example: 25.00",
    ]);
    expect(issues({ maxUses: "0" })).toEqual([
      "maxUses: Between 1 and 1,000,000.",
    ]);
    expect(issues({ maxUses: "1.5" })).toEqual([
      "maxUses: Enter a whole number, or leave it empty.",
    ]);
    expect(
      issues({ startsAt: "2026-11-20T10:00", expiresAt: "2026-11-20T09:00" }),
    ).toEqual(["expiresAt: The end must come after the start."]);
  });

  it("sends the API cents, a percent, instants and numbers, leaving out what is empty", () => {
    expect(
      toDiscountInput(
        values({
          code: "summer-5",
          note: " Summer ",
          type: "fixed",
          value: "5,00",
          minOrderValue: "25",
          maxUses: "50",
          expiresAt: "2026-08-31T23:59",
          oncePerCustomer: true,
        }),
      ),
    ).toEqual({
      code: "SUMMER-5",
      note: "Summer",
      type: "fixed",
      value: 500,
      appliesToSaleItems: true,
      customerEligibility: "all",
      minOrderValue: 2500,
      maxUses: 50,
      expiresAt: "2026-08-31T23:59:00+02:00",
      oncePerCustomer: true,
      isActive: true,
    });
    // Generated: no code at all.
    expect(
      toDiscountInput(values({ code: "", generate: true })),
    ).not.toHaveProperty("code");
  });

  it("patches only what changed and clears an emptied optional field with null", () => {
    const before = discountDefaults(code);
    expect(toDiscountPatch(before, code)).toEqual({});
    expect(
      toDiscountPatch(
        { ...before, note: "Diwali", maxUses: "", expiresAt: "" },
        code,
      ),
    ).toEqual({ note: "Diwali", maxUses: null, expiresAt: null });
    // The kind and the value go together: cents mean nothing without the kind.
    expect(
      toDiscountPatch({ ...before, type: "fixed", value: "5" }, code),
    ).toEqual({
      type: "fixed",
      value: 500,
    });
    expect(toDiscountPatch({ ...before, isActive: false }, code)).toEqual({
      isActive: false,
    });
  });

  it("says what a code is worth, how often it was used, and when it runs", () => {
    expect(valueText(code)).toBe("10 %");
    expect(valueText({ type: "fixed", value: 500 })).toBe("€5.00");
    expect(usesText(code)).toBe("12 of 100 · 1 at checkout");
    expect(usesText({ usedCount: 3, maxUses: null, reservedCount: 2 })).toBe(
      "3 · unlimited · 2 at checkout",
    );
    expect(usesText({ usedCount: 12, maxUses: 100, reservedCount: 0 })).toBe(
      "12 of 100",
    );
    expect(usesText({ usedCount: 3, maxUses: null, reservedCount: 0 })).toBe(
      "3 · unlimited",
    );
    const format = (value: string) => value.slice(0, 10);
    expect(periodText(code, format)).toBe("Until 2026-11-15");
    expect(
      periodText({ startsAt: "2026-11-01", expiresAt: null }, format),
    ).toBe("From 2026-11-01");
    expect(periodText({ startsAt: null, expiresAt: null }, format)).toBe(
      "Always",
    );
    expect(inUse(code)).toBe(true);
    expect(inUse({ usedCount: 0, reservedCount: 0 })).toBe(false);
  });
});

describe("a free-delivery code", () => {
  const FREE: DiscountCode = {
    ...code,
    code: "FREESHIP",
    type: "free_delivery",
    value: 0,
  };

  it("has no value to check: whatever stands in the field does not count", () => {
    expect(issues({ type: "free_delivery", value: "" })).toEqual([]);
    expect(issues({ type: "free_delivery", value: "abc" })).toEqual([]);
    // The other rules of a code stay.
    expect(issues({ type: "free_delivery", value: "", maxUses: "0" })).toEqual([
      "maxUses: Between 1 and 1,000,000.",
    ]);
  });

  it("is created with the value 0, and without a word about products on sale", () => {
    expect(
      toDiscountInput(
        values({
          code: "freeship",
          type: "free_delivery",
          value: "10",
          appliesToSaleItems: false,
          minOrderValue: "25",
          maxUses: "500",
        }),
      ),
    ).toEqual({
      code: "FREESHIP",
      type: "free_delivery",
      value: 0,
      customerEligibility: "all",
      minOrderValue: 2500,
      maxUses: 500,
      oncePerCustomer: false,
      isActive: true,
    });
  });

  it("opens with an empty value field and changes nothing by itself", () => {
    const before = discountDefaults(FREE);
    expect(before.type).toBe("free_delivery");
    expect(before.value).toBe("");
    expect(toDiscountPatch(before, FREE)).toEqual({});
    expect(toDiscountPatch({ ...before, note: "Launch" }, FREE)).toEqual({
      note: "Launch",
    });
  });

  it("changes the kind together with its value, both ways", () => {
    // To free delivery: the value becomes 0.
    expect(
      toDiscountPatch(
        { ...discountDefaults(code), type: "free_delivery" },
        code,
      ),
    ).toEqual({ type: "free_delivery", value: 0 });
    // Back to a percentage: the value goes in the same request.
    expect(
      toDiscountPatch(
        { ...discountDefaults(FREE), type: "percent", value: "15" },
        FREE,
      ),
    ).toEqual({ type: "percent", value: 15 });
    // Without a value the way back is refused before the API is asked.
    expect(issues({ type: "percent", value: "" })).toEqual([
      "value: Enter the percentage.",
    ]);
  });

  it("is called what it is where the others show a percentage or an amount", () => {
    expect(valueText(FREE)).toBe("Free delivery");
    expect(valueText({ type: "free_delivery", value: 0 })).toBe(
      "Free delivery",
    );
  });
});

describe("a value the API refuses", () => {
  const refused = (message: string) =>
    new ApiError({
      status: 400,
      code: "DISCOUNT_VALUE_INVALID",
      message,
    });

  it("is said in the words of the API, which names the rule that was broken", () => {
    expect(
      errorMessage(refused("A percentage or an amount is at least 1.")),
    ).toBe("A percentage or an amount is at least 1.");
    expect(errorMessage(refused("A percentage is at most 100."))).toBe(
      "A percentage is at most 100.",
    );
    // Without a message there is still a sentence.
    expect(errorMessage(refused(""))).toBe(
      "This value is not possible: a percentage is 1 to 100, an amount at least €0.01.",
    );
  });
});

describe("a code for some categories and brands", () => {
  const scoped: DiscountCode = {
    ...code,
    scope: {
      kind: "categories_and_brands",
      categories: [
        { id: "c1", name: { en: "Rice", de: "Reis" } },
        { id: "c2", name: null },
      ],
      brands: ["Daawat"],
    },
  };

  it("needs a category or a brand once it is not for all products", () => {
    expect(issues({ scopeMode: "selected" })).toEqual([
      "categoryIds: Choose at least one category or brand, or let the code apply to all products.",
    ]);
    expect(issues({ scopeMode: "selected", brands: ["Daawat"] })).toEqual([]);
    expect(issues({ scopeMode: "selected", categoryIds: ["c1"] })).toEqual([]);
    // A free-delivery code has no scope to check.
    expect(issues({ type: "free_delivery", scopeMode: "selected" })).toEqual(
      [],
    );
  });

  it("is created with both lists, and without a word about them when it is for all products", () => {
    expect(
      toDiscountInput(values({ scopeMode: "selected", categoryIds: ["c1"] })),
    ).toMatchObject({ categoryIds: ["c1"], brands: [] });
    const all = toDiscountInput(
      // What was ticked before "All products" was chosen does not count.
      values({ scopeMode: "all", categoryIds: ["c1"], brands: ["Daawat"] }),
    );
    expect(all).not.toHaveProperty("categoryIds");
    expect(all).not.toHaveProperty("brands");
  });

  it("fills the form from the scope of the code and names it", () => {
    expect(discountDefaults(scoped)).toMatchObject({
      scopeMode: "selected",
      categoryIds: ["c1", "c2"],
      brands: ["Daawat"],
    });
    expect(discountDefaults(code)).toMatchObject({
      scopeMode: "all",
      categoryIds: [],
      brands: [],
    });
    expect(scopeText(scoped.scope)).toBe("Rice, Deleted category · Daawat");
    expect(scopeText(code.scope)).toBe("All products");
    expect(
      scopeText({ kind: "brands", categories: [], brands: ["Daawat", "TRS"] }),
    ).toBe("Daawat, TRS");
  });

  it("sends a changed list whole, and [] for a list that was emptied", () => {
    const form = discountDefaults(scoped);
    expect(toDiscountPatch(form, scoped)).toEqual({});
    expect(toDiscountPatch({ ...form, categoryIds: ["c1"] }, scoped)).toEqual({
      categoryIds: ["c1"],
    });
    expect(toDiscountPatch({ ...form, brands: [] }, scoped)).toEqual({
      brands: [],
    });
    // Back to all products: both lists are emptied.
    expect(toDiscountPatch({ ...form, scopeMode: "all" }, scoped)).toEqual({
      categoryIds: [],
      brands: [],
    });
    // A scoped code that becomes free delivery loses its scope in the same request.
    expect(
      toDiscountPatch({ ...form, type: "free_delivery" }, scoped),
    ).toMatchObject({ type: "free_delivery", categoryIds: [], brands: [] });
  });

  it("says which of the two rules the API named, on the scope", () => {
    const refused = (details?: unknown) =>
      new ApiError({
        status: 400,
        code: "DISCOUNT_SCOPE_INVALID",
        message: "",
        details,
      });
    expect(errorMessage(refused({ categoryIds: ["c2"] }))).toBe(
      "A selected category no longer exists.",
    );
    expect(errorMessage(refused())).toBe(
      "A free-delivery code cannot be limited to categories or brands.",
    );
    expect(discountErrorField(refused({ categoryIds: ["c2"] }))).toBe(
      "categoryIds",
    );
  });
});

describe("who a code is for", () => {
  const EMAILS = ["anna@example.com", "gita@example.com"];
  const forEmails: DiscountCode = {
    ...code,
    customerEligibility: "emails",
    eligibleEmails: EMAILS,
  };
  const registered: DiscountCode = {
    ...code,
    customerEligibility: "registered",
  };

  it("is all customers for a new code, and what the API answers for one that exists", () => {
    expect(discountDefaults()).toMatchObject({
      customerEligibility: "all",
      eligibleEmails: [],
      emailEntry: "",
    });
    // A code made before 2026-12-24 answers `all` and no address.
    expect(discountDefaults(code)).toMatchObject({
      customerEligibility: "all",
      eligibleEmails: [],
    });
    expect(discountDefaults(forEmails)).toMatchObject({
      customerEligibility: "emails",
      eligibleEmails: EMAILS,
    });
  });

  it("names who a code is for in the list and on its page", () => {
    expect(eligibilityText(code)).toBe("All customers");
    expect(eligibilityText(registered)).toBe("Registered customers");
    expect(eligibilityText(forEmails)).toBe("2 email addresses");
    expect(
      eligibilityText({ ...forEmails, eligibleEmails: ["anna@example.com"] }),
    ).toBe("1 email address");
  });

  it("splits what was pasted at commas, spaces and line breaks, trimmed and in lower case", () => {
    expect(
      splitEmails(" Anna@Example.com, gita@example.com\njonas@example.com  "),
    ).toEqual(["anna@example.com", "gita@example.com", "jonas@example.com"]);
    expect(splitEmails("  \n ")).toEqual([]);
  });

  it("says what is wrong with an address: no address, or one the list has already", () => {
    expect(
      emailProblems([
        "anna@example.com",
        "not an address",
        " ANNA@example.com ",
        "",
        `${"a".repeat(250)}@example.com`,
      ]),
    ).toEqual([
      null,
      "This is not an email address.",
      "This address is on the list already.",
      "Enter the address, or remove it from the list.",
      "An address has at most 254 characters.",
    ]);
  });

  it("needs 1 to 500 addresses for specific email addresses, each right, and nothing left in the field", () => {
    expect(issues({ customerEligibility: "emails" })).toEqual([
      "eligibleEmails: Add at least one email address.",
    ]);
    expect(
      issues({ customerEligibility: "emails", eligibleEmails: EMAILS }),
    ).toEqual([]);
    expect(
      issues({
        customerEligibility: "emails",
        eligibleEmails: ["anna@example.com", "Anna@Example.com", "gita@"],
      }),
    ).toEqual([
      "eligibleEmails.1: This address is on the list already.",
      "eligibleEmails.2: This is not an email address.",
    ]);
    const many = Array.from({ length: 501 }, (_, at) => `c${at}@example.com`);
    expect(
      issues({ customerEligibility: "emails", eligibleEmails: many }),
    ).toEqual(["eligibleEmails: At most 500 addresses: remove 1."]);
    expect(
      issues({
        customerEligibility: "emails",
        eligibleEmails: many.slice(0, 500),
      }),
    ).toEqual([]);
    // Typed but not added: a save would drop it without a word.
    expect(
      issues({
        customerEligibility: "emails",
        eligibleEmails: EMAILS,
        emailEntry: "jonas@example.com",
      }),
    ).toEqual([
      "emailEntry: Choose Add to put this on the list, or clear the field.",
    ]);
    // The other two choices have no list to check.
    expect(
      issues({
        customerEligibility: "registered",
        eligibleEmails: ["nothing"],
        emailEntry: "x",
      }),
    ).toEqual([]);
  });

  it("is created with the choice, and with the addresses for specific email addresses only", () => {
    const all = toDiscountInput(values());
    expect(all.customerEligibility).toBe("all");
    expect(all).not.toHaveProperty("eligibleEmails");
    const members = toDiscountInput(
      // What was added before another choice was made does not count.
      values({ customerEligibility: "registered", eligibleEmails: EMAILS }),
    );
    expect(members.customerEligibility).toBe("registered");
    expect(members).not.toHaveProperty("eligibleEmails");
    expect(
      toDiscountInput(
        values({
          customerEligibility: "emails",
          eligibleEmails: [" Anna@Example.com ", "gita@example.com"],
        }),
      ),
    ).toMatchObject({ customerEligibility: "emails", eligibleEmails: EMAILS });
  });

  it("sends a changed list whole, the choice alone when the list goes, and neither when nothing changed", () => {
    const form = discountDefaults(forEmails);
    expect(toDiscountPatch(form, forEmails)).toEqual({});
    // Another field changed: not a word about who the code is for.
    expect(toDiscountPatch({ ...form, isActive: false }, forEmails)).toEqual({
      isActive: false,
    });
    // Capitals and spaces are no change.
    expect(
      toDiscountPatch(
        { ...form, eligibleEmails: ["Anna@Example.com ", "gita@example.com"] },
        forEmails,
      ),
    ).toEqual({});
    // One more, one changed, one removed: the whole new list.
    expect(
      toDiscountPatch(
        { ...form, eligibleEmails: [...EMAILS, "jonas@example.com"] },
        forEmails,
      ),
    ).toEqual({ eligibleEmails: [...EMAILS, "jonas@example.com"] });
    expect(
      toDiscountPatch(
        { ...form, eligibleEmails: ["anna@example.org", "gita@example.com"] },
        forEmails,
      ),
    ).toEqual({ eligibleEmails: ["anna@example.org", "gita@example.com"] });
    expect(
      toDiscountPatch(
        { ...form, eligibleEmails: ["gita@example.com"] },
        forEmails,
      ),
    ).toEqual({ eligibleEmails: ["gita@example.com"] });
    // Away from the addresses: the choice alone, the API removes the list.
    expect(
      toDiscountPatch({ ...form, customerEligibility: "all" }, forEmails),
    ).toEqual({ customerEligibility: "all" });
    expect(
      toDiscountPatch(
        { ...form, customerEligibility: "registered" },
        forEmails,
      ),
    ).toEqual({ customerEligibility: "registered" });
    // To the addresses: the choice and the list together.
    expect(
      toDiscountPatch(
        {
          ...discountDefaults(code),
          customerEligibility: "emails",
          eligibleEmails: EMAILS,
        },
        code,
      ),
    ).toEqual({ customerEligibility: "emails", eligibleEmails: EMAILS });
    expect(
      toDiscountPatch(
        { ...discountDefaults(code), customerEligibility: "registered" },
        code,
      ),
    ).toEqual({ customerEligibility: "registered" });
  });

  it("knows when a save takes the addresses off a code", () => {
    expect(losesEmails({ customerEligibility: "all" }, forEmails)).toBe(true);
    expect(losesEmails({ customerEligibility: "registered" }, forEmails)).toBe(
      true,
    );
    expect(losesEmails({ eligibleEmails: ["a@example.com"] }, forEmails)).toBe(
      false,
    );
    expect(losesEmails({ isActive: false }, forEmails)).toBe(false);
    // A code without addresses has none to lose.
    expect(losesEmails({ customerEligibility: "all" }, registered)).toBe(false);
  });

  it("puts the refusal of a list without an address at the list, in the panel's words", () => {
    const refused = new ApiError({
      status: 400,
      code: "DISCOUNT_ELIGIBILITY_INVALID",
      message:
        "A code for specific email addresses needs at least one address.",
    });
    expect(discountErrorField(refused)).toBe("eligibleEmails");
    expect(errorMessage(refused)).toBe("Add at least one email address.");
  });
});
