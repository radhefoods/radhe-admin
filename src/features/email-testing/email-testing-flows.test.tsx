// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsFrame } from "@/features/settings/settings-frame";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import {
  EMAIL_TEST_REFUSED,
  EMAIL_TEST_TIMEOUT,
  emailTestingMock,
} from "../../../mocks/modules/email-testing.ts";
import {
  EmailTestingSection,
  designLabel,
  groupTypes,
} from "./email-testing-section";

// Shop settings → Email testing (37, temporary), against the mock API: who
// sees the section, what the form offers, the preview in its frame, and the
// answers of a send. Deleted together with the feature.

const PAGE = "/settings/email-testing";
const BASE = "/v1/admin/email-testing";

let api: TestApi;
const writes = () => api.calls.filter((call) => call.method !== "GET");
const paths = () => api.calls.map((call) => call.path);

function show(permissions?: string[]) {
  return renderPanel(
    <SettingsFrame>
      <EmailTestingSection />
    </SettingsFrame>,
    { path: PAGE, permissions },
  );
}

const select = (name: RegExp) =>
  screen.findByRole("combobox", { name }) as Promise<HTMLSelectElement>;

/** The next call to `path` is answered with this, in the API's error format. */
function answerOnce(path: string, status: number, error: object) {
  const real = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith(path)) return real(input, init);
      vi.stubGlobal("fetch", real);
      return new Response(JSON.stringify({ error, requestId: "test" }), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the section", () => {
  it("is listed and opened only with settings.manage", async () => {
    const first = show(["settings.read"]);
    const nav = await screen.findByRole("navigation", {
      name: "Sections of the shop settings",
    });
    expect(within(nav).getByRole("link", { name: /^Company/ })).toBeVisible();
    expect(
      within(nav).queryByRole("link", { name: "Email testing" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(paths()).not.toContain(`${BASE}/options`);
    first.unmount();

    show(["settings.read", "settings.manage"]);
    const link = await screen.findByRole("link", { name: "Email testing" });
    expect(link).toHaveAttribute("href", PAGE);
    expect(link).toHaveAttribute("aria-current", "page");
    // Marked as temporary in its heading.
    expect(
      await screen.findByText(
        /^Temporary: for choosing the design of the emails\./,
      ),
    ).toBeInTheDocument();
    expect(paths()).toContain(`${BASE}/options`);
  });

  it("offers the emails by group and the designs with what differs", async () => {
    const { user } = show();
    const type = await select(/^Email type/);
    // With the two emails of a decided withdrawal and the newsletter's
    // confirmation link (since 2026-12-26).
    expect(within(type).getAllByRole("option")).toHaveLength(33);
    // The notice of a newsletter subscription (2026-12-28) and the email of
    // the checkout on Stripe's page come with the API's list.
    expect(
      within(type).getByRole("option", {
        name: "Newsletter: you are subscribed",
      }),
    ).toBeInTheDocument();
    expect(
      within(type).getByRole("option", {
        name: "Order not accepted after the payment",
      }),
    ).toBeInTheDocument();
    for (const name of [
      "Withdrawal accepted",
      "Withdrawal not accepted",
      "Newsletter: confirm the address",
    ]) {
      expect(within(type).getByRole("option", { name })).toBeInTheDocument();
    }
    expect(
      within(type)
        .getAllByRole("group")
        .map((group) => group.getAttribute("label")),
    ).toEqual([
      "Account",
      "Orders",
      "Payments",
      "Returns",
      "Problem reports",
      // The API lists the group; the page shows it by itself (43).
      "Withdrawals",
      // The API names "News" before and after "Back in stock": one heading.
      "News",
      "Back in stock",
      "Wholesale",
    ]);
    expect(type).toHaveValue("order_confirmed");

    const design = await select(/^Design/);
    const designs = within(design).getAllByRole("option");
    expect(designs).toHaveLength(21);
    expect(designs[0]).toHaveTextContent("Current design");
    expect(designs[7]).toHaveTextContent("07 · Soft Pill");
    expect(design).toHaveValue("current");
    expect(design).toHaveAccessibleDescription(
      "The design in use for every email today.",
    );
    await user.selectOptions(design, "07");
    expect(design).toHaveAccessibleDescription(
      "Everything round and gentle: wide corners, wide buttons, a bar for the way of the order.",
    );
    // What a test email is and is not, said on the page.
    expect(
      screen.getByText(
        /Test emails use sample data of a customer who does not exist\./,
      ),
    ).toBeInTheDocument();
  });

  it("offers only the languages of the chosen email, and goes back to English", async () => {
    const { user } = show();
    const language = await select(/^Language/);
    expect(
      within(language)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["English", "German"]);
    await user.selectOptions(language, "de");
    expect(language).toHaveValue("de");

    await user.selectOptions(await select(/^Email type/), "quotation_sent");
    await waitFor(() => expect(language).toHaveValue("en"));
    expect(within(language).getAllByRole("option")).toHaveLength(1);
    expect(
      screen.getByText("This email exists in English only."),
    ).toBeInTheDocument();
  });
});

describe("the preview", () => {
  it("puts the email of the API into a sandboxed frame, in two widths", async () => {
    const { user } = show();
    await user.selectOptions(await select(/^Design/), "07");
    await user.selectOptions(await select(/^Language/), "de");
    // No recipient is needed for a preview.
    await user.click(screen.getByRole("button", { name: "Preview" }));

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/preview`,
          body: { type: "order_confirmed", design: "07", locale: "de" },
        },
      ]),
    );
    expect(
      await screen.findByText("Radhe Bestellung RF-TEST-1084 ist bestätigt"),
    ).toBeInTheDocument();
    const frame = screen.getByTitle("The test email") as HTMLIFrameElement;
    // No script, no same origin: nothing in the email reaches the panel.
    expect(frame.getAttribute("sandbox")).toBe("");
    const html = frame.getAttribute("srcdoc") ?? "";
    expect(html).toContain("Radhe Bestellung RF-TEST-1084 ist bestätigt");
    expect(html).toContain("07 · Soft Pill");
    // The pictures are inside the page; the links lead nowhere here.
    expect(html).toContain('src="data:image/');
    expect(html).not.toMatch(/<a\b[^>]*\shref=/i);

    expect(frame.style.width).toBe("640px");
    await user.click(screen.getByRole("button", { name: "Narrow, 390 px" }));
    expect(frame.style.width).toBe("390px");
    expect(
      screen.getByRole("button", { name: "Narrow, 390 px" }),
    ).toHaveAttribute("aria-pressed", "true");

    // Another choice: the preview says that it is no longer the one chosen.
    await user.selectOptions(await select(/^Design/), "current");
    expect(
      await screen.findByText(/The choices changed since this preview\./),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it("says so when too many previews were asked for", async () => {
    const { user } = show();
    await select(/^Email type/);
    answerOnce(`${BASE}/preview`, 429, {
      code: "RATE_LIMITED",
      message: "Too many requests.",
    });
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(
      await screen.findByText("Too many previews. Try again in a minute."),
    ).toBeInTheDocument();
  });
});

describe("a test email", () => {
  it("needs a recipient, for sending only", async () => {
    const { user } = show();
    await select(/^Email type/);
    await user.click(screen.getByRole("button", { name: "Send test email" }));
    expect(
      await screen.findByText("Enter the address the test email goes to."),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Recipient/), "not an address");
    await user.click(screen.getByRole("button", { name: "Send test email" }));
    expect(
      await screen.findByText("This is not an email address."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("is sent, and says what the email service answered", async () => {
    const { user } = show();
    await select(/^Email type/);
    await user.type(screen.getByLabelText(/^Recipient/), "owner@example.com");
    await user.click(screen.getByRole("button", { name: "Send test email" }));

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `${BASE}/send`,
          body: {
            type: "order_confirmed",
            design: "current",
            locale: "en",
            to: "owner@example.com",
          },
        },
      ]),
    );
    const notice = (
      await screen.findByText("Sent to owner@example.com.")
    ).closest('[role="status"]') as HTMLElement;
    expect(notice).toHaveTextContent(
      "[Test current] Radhe Order RF-TEST-1084 is confirmed",
    );
    expect(notice).toHaveTextContent("ses");
    expect(notice).toHaveTextContent("test-1");
    expect(notice).toHaveTextContent(
      "The email service has taken the email. Look into the mailbox, and into its spam folder.",
    );
    // Nothing of the shop is touched: no message to a customer was stored.
    expect(
      api.mock.db().notifications.some((entry) => entry.to.includes("owner@")),
    ).toBe(false);
  });

  it("shows a failure that came with a 200, and offers to try again when that can help", async () => {
    const { user } = show();
    await select(/^Email type/);
    const recipient = screen.getByLabelText(/^Recipient/);
    await user.type(recipient, EMAIL_TEST_TIMEOUT);
    await user.click(screen.getByRole("button", { name: "Send test email" }));
    const failed = (await screen.findByText("Not sent.")).closest(
      '[role="alert"]',
    ) as HTMLElement;
    expect(failed).toHaveTextContent(
      "Timeout: the email service did not answer.",
    );
    await user.click(within(failed).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]).toMatchObject({ path: `${BASE}/send` });

    // An address the email service refuses: trying again cannot help.
    await user.clear(recipient);
    await user.type(recipient, EMAIL_TEST_REFUSED);
    await user.click(screen.getByRole("button", { name: "Send test email" }));
    expect(
      await screen.findByText("Email address is not verified."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^Sent to/)).not.toBeInTheDocument();
  });

  it("says so after ten test emails in a minute", async () => {
    for (let sent = 0; sent < 10; sent += 1) {
      await api.request("POST", `${BASE}/send`, {
        type: "welcome",
        design: "current",
        locale: "en",
        to: "owner@example.com",
      });
    }
    const { user } = show();
    await select(/^Email type/);
    await user.type(screen.getByLabelText(/^Recipient/), "owner@example.com");
    await user.click(screen.getByRole("button", { name: "Send test email" }));
    expect(
      await screen.findByText("Too many test emails. Try again in a minute."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Sent to/)).not.toBeInTheDocument();
  });

  it("puts what the API refuses at its field", async () => {
    const { user } = show();
    await select(/^Email type/);
    await user.type(screen.getByLabelText(/^Recipient/), "owner@example.com");
    answerOnce(`${BASE}/send`, 400, {
      code: "VALIDATION_FAILED",
      message: "The request contains invalid data.",
      details: [{ field: "to", problems: ["to must be an email"] }],
    });
    await user.click(screen.getByRole("button", { name: "Send test email" }));
    expect(await screen.findByText("To must be an email")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Recipient/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("says that a server which prints emails to its log delivers none", async () => {
    emailTestingMock.provider = "console";
    show();
    expect(
      await screen.findByText(
        "This server prints emails to its log and delivers none.",
      ),
    ).toBeInTheDocument();
  });
});

describe("the mock API", () => {
  it("refuses an unknown email or design, and a role without settings.manage", async () => {
    await expect(
      api.request("POST", `${BASE}/preview`, {
        type: "no_such_email",
        design: "21",
        locale: "en",
      }),
    ).rejects.toThrow(/answered 400/);
    await api.signIn("viewer");
    await expect(api.request("GET", `${BASE}/options`)).rejects.toThrow(
      /answered 403/,
    );
  });

  it("answers an English-only email in English", async () => {
    const preview = await api.request<{ locale: string }>(
      "POST",
      `${BASE}/preview`,
      { type: "quotation_sent", design: "current", locale: "de" },
    );
    expect(preview.locale).toBe("en");
  });
});

describe("the words of the form", () => {
  it("names the design in use by its name and the others by their number", () => {
    expect(
      designLabel({ id: "current", name: "Current design", summary: "" }),
    ).toBe("Current design");
    expect(designLabel({ id: "07", name: "Soft Pill", summary: "" })).toBe(
      "07 · Soft Pill",
    );
  });

  it("keeps the emails under the headings of their groups, in the order given", () => {
    const type = (group: string, name: string) => ({
      type: name,
      group,
      label: name,
      locales: ["en" as const],
    });
    expect(
      groupTypes([
        type("A", "a1"),
        type("A", "a2"),
        type("B", "b1"),
        // Named again later: no second heading.
        type("A", "a3"),
      ]).map((entry) => [entry.group, entry.types.length]),
    ).toEqual([
      ["A", 3],
      ["B", 1],
    ]);
  });
});
