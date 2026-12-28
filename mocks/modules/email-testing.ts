// Section 37: email testing. TEMPORARY: deleted together with
// src/features/email-testing once the design of the emails is chosen. The
// long version is docs/reference/backend/email-testing.md. The real API
// writes the email with its templates and hands it to the mail service; the
// mock answers a small fixed page and never sends anything.

import { z } from "zod";
import type {
  EmailTestDesign,
  EmailTestOptions,
  EmailTestPreview,
  EmailTestSendResult,
  EmailTestType,
} from "../../src/features/email-testing/types.ts";
import type { Locale } from "../../src/lib/api/types/index.ts";
import { fail, json, validationFailed } from "../http.ts";
import type { Router } from "../router.ts";

const BOTH: Locale[] = ["en", "de"];
const ENGLISH: Locale[] = ["en"];

const type = (
  group: string,
  name: string,
  label: string,
  locales: Locale[] = BOTH,
): EmailTestType => ({ type: name, group, label, locales });

/** Every email the shop sends, in the order of the groups (37). */
const TYPES: EmailTestType[] = [
  type("Account", "signup_code", "Sign-up code"),
  type("Account", "welcome", "Welcome"),
  type("Account", "password_reset", "Password reset"),
  type("Account", "account_deleted", "Account deleted"),
  type("Account", "admin_invitation", "Admin invitation", ENGLISH),
  type("Orders", "order_confirmed", "Order confirmed"),
  type("Orders", "order_dispatched", "Order dispatched"),
  type("Orders", "order_delivered", "Order delivered"),
  type("Orders", "order_cancelled", "Order cancelled by the customer"),
  type("Orders", "order_cancelled_by_shop", "Order cancelled by the shop"),
  type("Orders", "order_cancelled_sold_out", "Order cancelled, sold out"),
  type("Payments", "payment_failed", "Payment failed"),
  type(
    "Payments",
    "checkout_not_accepted",
    "Order not accepted after the payment",
  ),
  type("Payments", "refund_completed", "Refund completed"),
  type("Returns", "return_requested", "Return requested"),
  type("Returns", "return_approved", "Return approved"),
  type("Returns", "return_rejected", "Return rejected"),
  type("Returns", "return_completed", "Return completed"),
  type("Problem reports", "issue_received", "Problem report received"),
  type("Problem reports", "issue_resolved", "Problem report resolved"),
  type("Problem reports", "issue_rejected", "Problem report rejected"),
  type(
    "Withdrawals",
    "withdrawal_received",
    "Withdrawal: confirmation of receipt",
  ),
  type(
    "Withdrawals",
    "withdrawal_received_admin",
    "Withdrawal, to the company",
    ENGLISH,
  ),
  type("Withdrawals", "withdrawal_accepted", "Withdrawal accepted"),
  type("Withdrawals", "withdrawal_rejected", "Withdrawal not accepted"),
  type("News", "newsletter_subscribed", "Newsletter: you are subscribed"),
  type("News", "newsletter_confirm", "Newsletter: confirm the address"),
  type(
    "Back in stock",
    "back_in_stock_confirm",
    "Notify me: confirm the address",
  ),
  type("Back in stock", "back_in_stock", "Notify me: back in stock"),
  type("News", "announcement", "Announcement"),
  type(
    "Wholesale",
    "quotation_received",
    "Quotation request received",
    ENGLISH,
  ),
  type(
    "Wholesale",
    "quotation_request_admin",
    "Quotation request, to the company",
    ENGLISH,
  ),
  type("Wholesale", "quotation_sent", "Quotation sent", ENGLISH),
];

const design = (
  id: string,
  name: string,
  summary: string,
): EmailTestDesign => ({
  id,
  name,
  summary,
});

/** The design in use, then the twenty others by their number. */
const DESIGNS: EmailTestDesign[] = [
  design(
    "current",
    "Current design",
    "The design in use for every email today.",
  ),
  design(
    "01",
    "Aurora Glass",
    "The design of today, with the status on a pill and a tile for every product.",
  ),
  design(
    "02",
    "Forest Band",
    "A deep green band carries the logo and the company; the message reads from the left.",
  ),
  design(
    "03",
    "Glass Cards",
    "Every part of the message on a frosted card of its own.",
  ),
  design(
    "04",
    "Wheat Sunrise",
    "The warm side of the shop: cream, wheat and a little peach, with the green kept for the button.",
  ),
  design(
    "05",
    "Emerald Night",
    "A bright sheet on the deep green of the logo, like a card on a table at night.",
  ),
  design(
    "06",
    "Minimal Line",
    "No lights and no shadow: white paper, thin lines, the logo at the top of the page.",
  ),
  design(
    "07",
    "Soft Pill",
    "Everything round and gentle: wide corners, wide buttons, a bar for the way of the order.",
  ),
  design(
    "08",
    "Editorial",
    "A large, heavy headline in the green of the logo, set from the left like a magazine page.",
  ),
  design(
    "09",
    "Mint Frost",
    "A cool morning: mint that runs into cream behind a strongly frosted sheet.",
  ),
  design(
    "10",
    "Royal Leaf",
    "The deep green and the gold of the logo: a dark button, wheat labels, a band at the top and at the end.",
  ),
  design(
    "11",
    "Split Cards",
    "A green band, then one card after the other from the left, each tile with a bar of colour.",
  ),
  design(
    "12",
    "Peach Glow",
    "A friendly, warm canvas of peach and wheat with soft tiles for the products.",
  ),
  design(
    "13",
    "Compact Receipt",
    "Small and exact, like a receipt: a smaller headline, outlined boxes, buttons across the sheet.",
  ),
  design(
    "14",
    "Capital",
    "A calm headline in spaced capitals under the logo, with everything centred around it.",
  ),
  design(
    "15",
    "Deep Forest Glass",
    "Dark glass by day as by night: light text on the green of the logo, the button in wheat.",
  ),
  design(
    "16",
    "Wheat Cards",
    "Frosted cards on the green canvas, with the boxes inside them in warm wheat.",
  ),
  design(
    "17",
    "Sharp Glass",
    "Straight edges and a strong headline: glass cut square, on a light that runs across the page.",
  ),
  design(
    "18",
    "Halo",
    "One large green light behind the sheet, the logo inside it, and a glow under it.",
  ),
  design(
    "19",
    "Slate Sage",
    "Quiet and businesslike: a grey-green ground, outlined boxes and the dark green for every action.",
  ),
  design(
    "20",
    "Festive Gold",
    "For an occasion: a cream sheet with a golden edge on deep green, and a golden button.",
  ),
];

/** The subjects the documentation names; every other type reads as its label. */
const SUBJECTS: Record<string, Record<Locale, string>> = {
  order_confirmed: {
    en: "Radhe Order RF-TEST-1084 is confirmed",
    de: "Radhe Bestellung RF-TEST-1084 ist bestätigt",
  },
  welcome: {
    en: "Welcome to Radhe Foods",
    de: "Willkommen bei Radhe Foods",
  },
};

/**
 * Switches of the mock itself, for tests: the mail service the "server"
 * names. Back to `ses` whenever a mock API is created.
 */
export const emailTestingMock = { provider: "ses" };

/**
 * Two addresses the stand-in for the mail service does not take, so that
 * both failures can be seen: one it refuses for good, one it cannot be
 * reached for.
 */
export const EMAIL_TEST_REFUSED = "refused@example.com";
export const EMAIL_TEST_TIMEOUT = "timeout@example.com";

/** What the API allows per minute and caller (37). */
const LIMIT = { send: 10, preview: 60 } as const;

const choice = {
  type: z.string().min(1),
  design: z.string().min(1),
  locale: z.enum(["en", "de"]),
};
const previewBody = z.strictObject(choice);
const sendBody = z.strictObject({ ...choice, to: z.email().max(254) });

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A leaf on a white plate, written into the page as the real pictures are. */
const LOGO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" rx="12" fill="#fff"/><text x="60" y="37" font-family="Arial,sans-serif" font-size="16" font-weight="700" text-anchor="middle" fill="#1f7a4f">Radhe Foods</text></svg>',
)}`;

/** A small fixed page: the real email is drawn by the API, not here. */
function sampleHtml(
  subject: string,
  entry: EmailTestType,
  look: EmailTestDesign,
  locale: Locale,
): string {
  const german = locale === "de";
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;background:#e6f2ea;font-family:Inter,Segoe UI,Arial,sans-serif;color:#12281d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<img src="${LOGO}" width="120" height="60" alt="Radhe Foods" style="display:block;margin:0 auto 16px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:20px">
<tr><td style="padding:28px 28px 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#1f7a4f;text-align:center">${escapeHtml(entry.group)}</td></tr>
<tr><td style="padding:0 28px;font-size:24px;line-height:1.25;font-weight:700;text-align:center">${escapeHtml(subject)}</td></tr>
<tr><td style="padding:14px 28px 6px;font-size:15px;line-height:1.6">${german ? "Hallo Anna Beispiel, dies ist eine Beispiel-E-Mail des Mock-Servers." : "Hello Anna Beispiel, this is a sample email of the mock server."}</td></tr>
<tr><td style="padding:6px 28px 6px;font-size:13px;line-height:1.6;color:#4d6358">${escapeHtml(entry.label)} · ${escapeHtml(look.id === "current" ? look.name : `${look.id} · ${look.name}`)}</td></tr>
<tr><td align="center" style="padding:16px 28px 28px"><a href="https://www.radhefoods.de/" style="display:inline-block;background:#1f7a4f;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px">${german ? "Zum Shop" : "Visit the shop"}</a></td></tr>
</table>
<p style="margin:16px 0 0;font-size:12px;color:#4d6358">Radhe Foods · Musterstraße 12 · 80331 München</p>
</td></tr></table></body></html>`;
}

export function registerEmailTesting(router: Router): void {
  const base = "/v1/admin/email-testing";
  const manage = { permission: "settings.manage" };
  emailTestingMock.provider = "ses";
  const calls: Record<keyof typeof LIMIT, number[]> = { send: [], preview: [] };
  let sent = 0;

  /** `429 RATE_LIMITED` above what one minute allows. */
  const count = (kind: keyof typeof LIMIT, now: number) => {
    calls[kind] = calls[kind].filter((at) => now - at < 60_000);
    if (calls[kind].length >= LIMIT[kind]) {
      throw fail(
        429,
        "RATE_LIMITED",
        "Too many requests. Try again in a minute.",
      );
    }
    calls[kind].push(now);
  };

  /** The type and the design by their names, or `400` at their fields. */
  const resolve = (input: z.output<typeof previewBody>) => {
    const entry = TYPES.find((candidate) => candidate.type === input.type);
    const look = DESIGNS.find((candidate) => candidate.id === input.design);
    const problems = [
      ...(entry
        ? []
        : [
            {
              field: "type",
              problems: ["type must be one of the emails of the shop"],
            },
          ]),
      ...(look
        ? []
        : [
            {
              field: "design",
              problems: ["design must be current or 01 to 20"],
            },
          ]),
    ];
    if (!entry || !look) throw validationFailed(problems);
    // An email that does not exist in the language asked for is English.
    const locale: Locale = entry.locales.includes(input.locale)
      ? input.locale
      : "en";
    const subject =
      SUBJECTS[entry.type]?.[locale] ??
      (locale === "de" ? `Beispiel: ${entry.label}` : entry.label);
    return { entry, look, locale, subject };
  };

  router.get(`${base}/options`, manage, () => {
    const options: EmailTestOptions = {
      types: TYPES,
      designs: DESIGNS,
      locales: BOTH,
      provider: emailTestingMock.provider,
    };
    return json(options);
  });

  router.post(`${base}/preview`, manage, async (ctx) => {
    const input = await ctx.body(previewBody);
    const { entry, look, locale, subject } = resolve(input);
    count("preview", ctx.now);
    const preview: EmailTestPreview = {
      type: entry.type,
      design: look.id,
      locale,
      subject,
      html: sampleHtml(subject, entry, look, locale),
      text: `${subject}\n\n${entry.label}`,
    };
    return json(preview);
  });

  router.post(`${base}/send`, manage, async (ctx) => {
    const input = await ctx.body(sendBody);
    const { entry, look, locale, subject } = resolve(input);
    count("send", ctx.now);
    const common = {
      type: entry.type,
      design: look.id,
      locale,
      to: input.to,
      subject: `[Test ${look.id}] ${subject}`,
      provider: emailTestingMock.provider,
    };
    // `200` in both cases: `status` says how the mail service answered.
    const address = input.to.toLowerCase();
    let result: EmailTestSendResult;
    if (address === EMAIL_TEST_REFUSED) {
      result = {
        ...common,
        status: "failed",
        error: { message: "Email address is not verified.", retryable: false },
      };
    } else if (address === EMAIL_TEST_TIMEOUT) {
      result = {
        ...common,
        status: "failed",
        error: {
          message: "Timeout: the email service did not answer.",
          retryable: true,
        },
      };
    } else {
      sent += 1;
      result = {
        ...common,
        status: "sent",
        // A server that prints emails to its log gives them no id.
        messageId:
          emailTestingMock.provider === "console" ? null : `test-${sent}`,
        pictures: entry.group === "Orders" ? 4 : 1,
      };
    }
    return json(result);
  });
}
