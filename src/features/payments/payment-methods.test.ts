import { beforeEach, describe, expect, it } from "vitest";
import type { OrderDetail, PaymentMethods } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { cardBrandLabel, paymentMethodLabel } from "./payment-method";

describe("how an order was paid, in words", () => {
  it("names the wallet a card payment came from", () => {
    expect(paymentMethodLabel("card", "apple_pay")).toBe("Apple Pay");
    expect(paymentMethodLabel("card", "google_pay")).toBe("Google Pay");
  });

  it("names cards, PayPal and Klarna", () => {
    expect(paymentMethodLabel("card", null)).toBe("Card");
    expect(paymentMethodLabel("paypal", null)).toBe("PayPal");
    expect(paymentMethodLabel("klarna", null)).toBe("Klarna");
  });

  it("reads an answer without `wallet`, as an older API gives it", () => {
    expect(paymentMethodLabel("card")).toBe("Card");
    expect(paymentMethodLabel("card", undefined)).toBe("Card");
  });

  it("shows a way of paying it has no name for as Stripe names it", () => {
    expect(paymentMethodLabel("revolut_pay", null)).toBe("revolut_pay");
    // A wallet it does not know is no name: the way of paying stands.
    expect(paymentMethodLabel("card", "samsung_pay")).toBe("Card");
    // Names of every object are no names of a way of paying.
    expect(paymentMethodLabel("constructor", "toString")).toBe("constructor");
  });

  it("has no name while nothing was paid", () => {
    expect(paymentMethodLabel(null, null)).toBeNull();
    expect(paymentMethodLabel(undefined)).toBeNull();
  });

  it("names the card networks", () => {
    expect(["visa", "mastercard", "amex", "jcb"].map(cardBrandLabel)).toEqual([
      "Visa",
      "Mastercard",
      "American Express",
      "jcb",
    ]);
  });
});

describe("the ways of paying of the mock", () => {
  let api: TestApi;
  const PATH = "/v1/admin/payment-methods";
  const ids = (answer: PaymentMethods) =>
    answer.methods.map((method) => method.id);

  beforeEach(async () => {
    api = installTestApi({ stripe: true });
    await api.signIn();
  });

  it("answers what is switched on at Stripe, in the order of the shop", async () => {
    const answer = await api.request<PaymentMethods>("GET", PATH);
    expect(ids(answer)).toEqual([
      "card",
      "apple_pay",
      "klarna",
      "google_pay",
      "paypal",
      "link",
    ]);
    expect(answer.methods[0]).toEqual({
      id: "card",
      name: { en: "Credit or debit card", de: "Kredit- oder Debitkarte" },
      kind: "card",
      brands: ["visa", "mastercard", "amex"],
    });
    expect(answer.source).toBe("stripe");
    expect(answer.excluded).toEqual(["amazon_pay"]);
    expect(Number.isNaN(Date.parse(answer.checkedAt))).toBe(false);
  });

  it("follows the Stripe account: a way switched off is not named, a wallet needs cards", async () => {
    api.mock.db().stripePaymentMethods = ["card", "klarna", "link"];
    const some = await api.request<PaymentMethods>("GET", PATH);
    // Link is a way of paying of the shop since 2026-12-26: named when it is on.
    expect(ids(some)).toEqual(["card", "klarna", "link"]);
    expect(some.excluded).toEqual([]);

    // An answer without cards is taken for a mistake: cards and PayPal.
    api.mock.db().stripePaymentMethods = ["apple_pay", "paypal", "klarna"];
    const none = await api.request<PaymentMethods>("GET", PATH);
    expect(none.source).toBe("fallback");
    expect(ids(none)).toEqual(["card", "paypal"]);
  });

  it("names cards and PayPal while Stripe cannot be asked", async () => {
    api.mock.db().stripePaymentMethods = null;
    const restricted = await api.request<PaymentMethods>("GET", PATH);
    expect(restricted.source).toBe("fallback");
    expect(ids(restricted)).toEqual(["card", "paypal"]);
    expect(restricted.excluded).toEqual([]);

    api = installTestApi();
    await api.signIn();
    const noKeys = await api.request<PaymentMethods>("GET", PATH);
    expect(noKeys.source).toBe("fallback");
    expect(ids(noKeys)).toEqual(["card", "paypal"]);
  });

  it("needs settings.read and saves nothing", async () => {
    await expect(api.request("PUT", PATH, { methods: [] })).rejects.toThrow(
      /404/,
    );
    // The order manager of the demo may not read the settings.
    await api.signIn("orders");
    await expect(api.request("GET", PATH)).rejects.toThrow(
      /ADMIN_PERMISSION_DENIED/,
    );
    await api.signIn("viewer");
    await expect(api.request("GET", PATH)).resolves.toMatchObject({
      source: "stripe",
    });
  });

  it("answers the wallet beside the way an order was paid", async () => {
    const orders = api.mock.db().orders.filter((order) => order.payment.paidAt);
    const methods = new Set(
      orders.map(
        (order) => order.payment.wallet ?? order.payment.paymentType ?? "",
      ),
    );
    expect([...methods].sort()).toEqual([
      "apple_pay",
      "card",
      "google_pay",
      "klarna",
      "paypal",
    ]);
    // A wallet is a card payment at Stripe.
    const wallet = orders.find((order) => order.payment.wallet);
    expect(wallet?.payment.paymentType).toBe("card");
    const { order } = await api.request<{ order: OrderDetail }>(
      "GET",
      `/v1/admin/orders/${wallet?.id}`,
    );
    expect(order.payment.method).toBe("card");
    expect(order.payment.wallet).toBe(wallet?.payment.wallet);
    const plain = orders.find(
      (entry) => entry.payment.paymentType === "paypal",
    );
    const answer = await api.request<{ order: OrderDetail }>(
      "GET",
      `/v1/admin/orders/${plain?.id}`,
    );
    expect(answer.order.payment.wallet).toBeNull();
  });
});
