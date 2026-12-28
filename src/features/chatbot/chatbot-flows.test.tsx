// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { visibleNavigation } from "@/components/shell/nav";
import type {
  Chatbot,
  ChatbotAnalytics,
  ChatbotPrompt,
  ChatbotSettings,
  ChatbotTestResult,
  ChatConversationDetail,
  ChatConversationList,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { installTestApi, type TestApi } from "@/test/api";
import { testNavigation } from "@/test/navigation";
import { renderPanel } from "@/test/render";
import {
  chatbotState,
  failureText,
  fallbackText,
  formatUsd,
  formatUsdExact,
} from "./chatbot";
import { ChatbotView } from "./chatbot-view";
import { ConversationView } from "./conversation-view";
import {
  chatbotDefaults,
  chatbotPatch,
  chatbotSettingsSchema,
} from "./settings-schema";

// The section "AI Chatbot" (48) against the mock API: the settings with
// the state and the main switch, the tab "Try it", the conversations with
// their page, and the figures. The mock asks no model: it answers a test
// question from its own products and settings.

const BASE = "/v1/admin/chatbot";
const SETTINGS = `${BASE}/settings`;
const PAGE = "/communication/chatbot";
const READ_ONLY = ["chatbot.read"];

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const chatbot = async () =>
  (await api.request<{ chatbot: Chatbot }>("GET", SETTINGS)).chatbot;
const put = async (body: unknown) =>
  (await api.request<{ chatbot: Chatbot }>("PUT", SETTINGS, body)).chatbot;
const ask = (body: unknown) =>
  api.request<ChatbotTestResult>("POST", `${BASE}/test`, body);
const list = (query = "") =>
  api.request<ChatConversationList>("GET", `${BASE}/conversations${query}`);
const detail = async (id: string) =>
  (
    await api.request<{ conversation: ChatConversationDetail }>(
      "GET",
      `${BASE}/conversations/${id}`,
    )
  ).conversation;
const figures = (query = "") =>
  api.request<ChatbotAnalytics>("GET", `${BASE}/analytics${query}`);
/** A word of the name of a product of the mock, long enough to be searched. */
const productWord = () =>
  db()
    .products.find((product) => product.status === "active")!
    .name.en.split(" ")
    .find((word) => word.length >= 4)!;
const tab = (name: string) => `${PAGE}?tab=${name}`;
const stateCard = () =>
  screen.findByRole("region", { name: "State of the assistant" });

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the words of the section", () => {
  it("shows US dollars with a dollar sign and up to four decimals, six for a test", () => {
    expect(formatUsd(1)).toBe("$1.00");
    expect(formatUsd(0.0123)).toBe("$0.0123");
    expect(formatUsd(0.000152)).toBe("$0.0002");
    expect(formatUsd(1234.5)).toBe("$1,234.50");
    expect(formatUsdExact(0.000152)).toBe("$0.000152");
    expect(formatUsdExact(0)).toBe("$0.000000");
  });

  it("names a reason it knows and shows another one as its plain name", () => {
    expect(failureText("throttled")).toBe("AWS limited the number of requests");
    expect(failureText("quota_gone")).toBe("quota_gone");
    expect(fallbackText("budget_reached")).toBe("Budget used up");
    expect(fallbackText("conversation_full")).toBe("conversation_full");
    expect(fallbackText(null)).toBeNull();
  });

  it("reads the state from the status, never from the switch alone", async () => {
    const saved = await chatbot();
    const state = (changes: {
      enabled?: boolean;
      configured?: boolean;
      exhausted?: boolean;
    }) =>
      chatbotState({
        settings: { ...saved.settings, enabled: changes.enabled ?? false },
        status: {
          ...saved.status,
          configured: changes.configured ?? true,
          spend: {
            ...saved.status.spend,
            exhausted: changes.exhausted ?? false,
          },
        },
      }).key;
    expect(state({ configured: false, enabled: true })).toBe("not_connected");
    expect(state({})).toBe("off");
    expect(state({ enabled: true, exhausted: true })).toBe("exhausted");
    expect(state({ enabled: true })).toBe("active");
  });
});

describe("the form of the settings", () => {
  it("sends only what was changed, and the questions as a whole", async () => {
    const { settings } = await chatbot();
    const values = chatbotSettingsSchema.parse(chatbotDefaults(settings));
    expect(chatbotPatch(values, settings)).toEqual({});

    const changed = chatbotSettingsSchema.parse({
      ...chatbotDefaults(settings),
      name: { en: " Radhe Helper ", de: settings.name.de },
      instructions: "Be brief.",
      model: { ...chatbotDefaults(settings).model, temperature: "0,25" },
      limits: { ...chatbotDefaults(settings).limits, dailyBudgetUsd: "2.5" },
      suggestions: chatbotDefaults(settings).suggestions.slice(1),
      retentionDays: "60",
    });
    expect(chatbotPatch(changed, settings)).toEqual({
      name: { en: "Radhe Helper" },
      instructions: "Be brief.",
      model: { temperature: 0.25 },
      limits: { dailyBudgetUsd: 2.5 },
      suggestions: settings.suggestions.slice(1),
      retentionDays: 60,
    });
  });

  it("says what is wrong before the request", async () => {
    const defaults = chatbotDefaults((await chatbot()).settings);
    const problems = (changes: Partial<typeof defaults>) => {
      const result = chatbotSettingsSchema.safeParse({
        ...defaults,
        ...changes,
      });
      return result.success
        ? []
        : result.error.issues.map(
            (issue) => `${issue.path.join(".")}: ${issue.message}`,
          );
    };
    expect(problems({})).toEqual([]);
    expect(
      problems({
        limits: {
          ...defaults.limits,
          dailyBudgetUsd: "5",
          monthlyBudgetUsd: "2",
        },
      }),
    ).toEqual([
      "limits.monthlyBudgetUsd: The budget of a month cannot be smaller than the budget of a day.",
    ]);
    expect(
      problems({ model: { ...defaults.model, temperature: "1.5" } }),
    ).toEqual(["model.temperature: Between 0 and 1."]);
    expect(
      problems({
        model: { ...defaults.model, inputPricePerMillion: "0.04567" },
      }),
    ).toEqual(["model.inputPricePerMillion: At most 4 decimals."]);
    expect(
      problems({ model: { ...defaults.model, id: "no spaces here" } }),
    ).toEqual(["model.id: This is not a model id of Amazon Bedrock."]);
    expect(problems({ name: { en: "Radhe", de: " " } })).toEqual([
      "name.de: Write the name in German.",
    ]);
    expect(
      problems({
        suggestions: Array.from({ length: 7 }, () => ({ en: "a", de: "b" })),
      }),
    ).toEqual(["suggestions: At most 6 questions."]);
  });
});

describe("the chatbot of the mock", () => {
  it("answers the settings with the status and the rules, and saves any part", async () => {
    const saved = await chatbot();
    expect(saved.settings).toMatchObject({
      enabled: false,
      name: { en: "Radhe Assistant", de: "Radhe Assistent" },
      instructions: "",
      model: { id: "eu.amazon.nova-micro-v1:0", temperature: 0 },
      limits: { dailyBudgetUsd: 1, monthlyBudgetUsd: 10 },
      retentionDays: 30,
    });
    expect(saved.settings.suggestions).toHaveLength(4);
    expect(saved.status).toMatchObject({
      configured: true,
      region: "eu-central-1",
      active: false,
      lastFailure: null,
    });
    expect(saved.rules).toMatch(/RULES/);

    // A part inside a part: the rest stays.
    const next = await put({
      name: { de: "Radhe Helfer" },
      limits: { dailyBudgetUsd: 2 },
      instructions: "Be brief.",
    });
    expect(next.settings.name).toEqual({
      en: "Radhe Assistant",
      de: "Radhe Helfer",
    });
    expect(next.settings.limits).toEqual({
      ...saved.settings.limits,
      dailyBudgetUsd: 2,
    });
    expect(next.status.spend.dailyBudgetUsd).toBe(2);
    // The questions are replaced as a whole; an empty text clears the instructions.
    const one = [{ en: "Do you deliver?", de: "Liefern Sie?" }];
    const cleared = await put({ suggestions: one, instructions: "" });
    expect(cleared.settings.suggestions).toEqual(one);
    expect(cleared.settings.instructions).toBe("");
    expect((await put({ enabled: true })).status.active).toBe(true);
  });

  it("refuses what the ranges do not allow, and a month below a day", async () => {
    await expect(put({ limits: { messageLength: 10 } })).rejects.toThrow(
      /400.*VALIDATION_FAILED.*limits\.messageLength/,
    );
    await expect(put({ model: { temperature: 0.123 } })).rejects.toThrow(
      /VALIDATION_FAILED/,
    );
    await expect(put({ unknown: true })).rejects.toThrow(/VALIDATION_FAILED/);
    await expect(
      put({ limits: { dailyBudgetUsd: 20, monthlyBudgetUsd: 5 } }),
    ).rejects.toThrow(
      /the budget of a month cannot be smaller than the budget of a day/,
    );
    expect((await chatbot()).settings.limits.dailyBudgetUsd).toBe(1);
  });

  it("lets a role that only reads change nothing", async () => {
    const first = (await list()).items[0]!;
    await api.signIn("viewer");
    expect((await chatbot()).settings.enabled).toBe(false);
    await expect(put({ enabled: true })).rejects.toThrow(/403/);
    await expect(ask({ message: "Hello" })).rejects.toThrow(/403/);
    await expect(
      api.request("DELETE", `${BASE}/conversations/${first.id}`),
    ).rejects.toThrow(/403/);
  });

  it("gives the whole text for the model in both languages", async () => {
    await put({ instructions: "Recommend the bestsellers." });
    const prompt = async (locale: string) =>
      (
        await api.request<{ prompt: ChatbotPrompt }>(
          "GET",
          `${BASE}/prompt?locale=${locale}`,
        )
      ).prompt;
    const english = await prompt("en");
    expect(english.locale).toBe("en");
    expect(english.model).toBe("eu.amazon.nova-micro-v1:0");
    expect(english.system).toContain("THIS CUSTOMER");
    expect(english.system).toContain("Recommend the bestsellers.");
    expect(english.tools.map((tool) => tool.name)).toContain("search_products");
    expect((await prompt("de")).system).toContain("Radhe Assistent");
    await expect(prompt("fr")).rejects.toThrow(/VALIDATION_FAILED/);
  });

  it("answers a test question while switched off and counts its cost", async () => {
    const before = (await chatbot()).status.spend;
    const { reply, debug } = await ask({
      message: `Do you have ${productWord()}?`,
      locale: "en",
    });
    expect(reply.kind).toBe("answer");
    expect(reply.products.length).toBeGreaterThan(0);
    expect(reply.products[0]).toMatchObject({
      pricing: { currency: "EUR" },
    });
    expect(debug).toMatchObject({
      language: "en",
      tools: ["search_products"],
      requests: 2,
    });
    expect(debug.costUsd).toBeGreaterThan(0);
    const after = (await chatbot()).status.spend;
    expect(after.todayUsd).toBeCloseTo(before.todayUsd + debug.costUsd, 6);
    expect((await figures("?range=today")).usage.tests).toBeGreaterThan(0);
    // Nothing of it is a conversation.
    expect((await list()).items.every((row) => row.firstMessage)).toBe(true);

    const support = await ask({
      message: "Ich möchte mit einem Mitarbeiter sprechen",
      locale: "de",
    });
    expect(support.reply.support).not.toBeNull();
    expect(support.debug.tools).toEqual(["contact_support"]);

    await expect(ask({ message: "" })).rejects.toThrow(/VALIDATION_FAILED/);
    await expect(
      ask({
        message: "Hello",
        history: Array.from({ length: 21 }, () => ({
          role: "customer",
          text: "Hi",
        })),
      }),
    ).rejects.toThrow(/VALIDATION_FAILED/);
  });

  it("says when the server has no keys, and why the model did not answer", async () => {
    db().chatbot.failNext = "access_denied";
    await expect(ask({ message: "Hello" })).rejects.toThrow(
      /503.*CHATBOT_TEST_FAILED.*"reason":"access_denied"/,
    );
    const failed = (await chatbot()).status.lastFailure;
    expect(failed).toMatchObject({ reason: "access_denied" });
    expect(failed!.message).toMatch(/bedrock:InvokeModel/);
    // Once: the next question is answered.
    expect((await ask({ message: "Hello" })).reply.text).toBeTruthy();

    db().chatbot.configured = false;
    await expect(ask({ message: "Hello" })).rejects.toThrow(
      /409.*CHATBOT_NOT_CONFIGURED/,
    );
    await put({ enabled: true });
    expect((await chatbot()).status).toMatchObject({
      configured: false,
      region: null,
      active: false,
    });
  });

  it("lists the conversations newest first, by cursor and by filter", async () => {
    const first = await list();
    expect(first.items).toHaveLength(25);
    expect(first.nextCursor).toBeTruthy();
    const times = first.items.map((row) => row.lastMessageAt);
    expect(times).toEqual([...times].sort().reverse());
    const second = await list(
      `?cursor=${encodeURIComponent(first.nextCursor!)}`,
    );
    expect(second.items).toHaveLength(3);
    expect(second.nextCursor).toBeNull();

    const guests = (await list("?customer=guest&limit=100")).items;
    expect(guests.length).toBeGreaterThan(0);
    expect(guests.every((row) => row.customer === null)).toBe(true);
    const accounts = (await list("?customer=account&limit=100")).items;
    expect(accounts.every((row) => row.customer !== null)).toBe(true);
    expect(guests.length + accounts.length).toBe(28);
    const handed = (await list("?handover=true")).items;
    expect(handed.length).toBeGreaterThan(0);
    expect(handed.every((row) => row.handover)).toBe(true);
    expect((await list("?unhelpful=true")).items).toHaveLength(1);
    expect(
      (await list("?locale=de&limit=100")).items.every(
        (row) => row.locale === "de",
      ),
    ).toBe(true);
    const customerId = accounts[0]!.customer!.id;
    const theirs = (await list(`?customerId=${customerId}`)).items;
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.every((row) => row.customer?.id === customerId)).toBe(true);
    await expect(list("?customer=everyone")).rejects.toThrow(
      /VALIDATION_FAILED/,
    );
  });

  it("gives one conversation in full, deletes it, and keeps the figures", async () => {
    const row = (await list("?handover=true")).items[0]!;
    const conversation = await detail(row.id);
    expect(conversation.messages.length).toBeGreaterThanOrEqual(2);
    expect(conversation.messages[0]).toMatchObject({ role: "customer" });
    expect(conversation.messages[1]).toMatchObject({
      role: "assistant",
      handover: true,
    });
    expect(conversation.usage).toEqual(
      expect.objectContaining({ requests: expect.any(Number) }),
    );

    const before = await figures();
    await api.request("DELETE", `${BASE}/conversations/${row.id}`);
    await expect(detail(row.id)).rejects.toThrow(
      /404.*CHAT_CONVERSATION_NOT_FOUND/,
    );
    expect((await list("?limit=100")).items).toHaveLength(27);
    expect((await figures()).conversations).toEqual(before.conversations);
    // A conversation whose time is up is gone as well.
    await put({ retentionDays: 1 });
    expect((await list("?limit=100")).items.length).toBeLessThan(10);
  });

  it("gives the figures of a period, and null where nothing can be said", async () => {
    const month = await figures("?range=last_7_days");
    expect(month.range.preset).toBe("last_7_days");
    expect(month.series).toHaveLength(7);
    expect(month.conversations.value).toBeGreaterThan(0);
    expect(month.conversations.previous).toBeGreaterThan(0);
    expect(month.customerConversations + month.guestConversations).toBe(
      month.conversations.value,
    );
    expect(month.handoverRate).toEqual(expect.any(Number));
    expect(month.feedback.helpfulRate).toEqual(expect.any(Number));
    expect(month.usage.costPerConversationUsd).toEqual(expect.any(Number));
    expect(month.languages.map((row) => row.name)).toEqual(["en", "de"]);
    expect(month.tools[0]!.count).toBeGreaterThanOrEqual(month.tools[1]!.count);
    expect(month.spend.dailyBudgetUsd).toBe(1);

    const empty = await figures("?range=custom&from=2025-01-01&to=2025-01-07");
    expect(empty.conversations).toEqual({
      value: 0,
      previous: 0,
      change: null,
    });
    expect(empty).toMatchObject({
      messagesPerConversation: null,
      handoverRate: null,
      feedback: { helpful: 0, unhelpful: 0, helpfulRate: null },
      languages: [],
      tools: [],
    });
    expect(empty.usage.costPerConversationUsd).toBeNull();
    await expect(figures("?range=custom")).rejects.toThrow(
      /ANALYTICS_RANGE_INVALID/,
    );
  });
});

describe("the menu and the page", () => {
  it("shows the entry only to a role that reads the chatbot", () => {
    const labels = (permissions: string[]) =>
      visibleNavigation((permission) => permissions.includes(permission))
        .flatMap((group) => group.items)
        .map((item) => item.label);
    expect(labels(["chatbot.read"])).toContain("AI Chatbot");
    expect(labels(["notifications.read"])).not.toContain("AI Chatbot");
    const group = visibleNavigation(() => true).find((entry) =>
      entry.items.some((item) => item.label === "AI Chatbot"),
    );
    expect(group?.label).toBe("Communication");
    expect(group?.items.at(-1)?.href).toBe(routes.chatbot);
  });

  it("keeps the tab in the address, and asks nothing without the permission", async () => {
    const { user } = renderPanel(<ChatbotView />, { path: PAGE });
    expect(
      await screen.findByRole("heading", { name: "AI Chatbot", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Settings" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(screen.getByRole("tab", { name: "Figures" }));
    expect(testNavigation.location).toBe(tab("figures"));
    expect(await screen.findByText("Handover rate")).toBeInTheDocument();
  });

  it("is closed to a role without the permission", async () => {
    renderPanel(<ChatbotView />, { path: PAGE, permissions: ["orders.read"] });
    await waitFor(() =>
      expect(
        screen.queryByRole("tab", { name: "Settings" }),
      ).not.toBeInTheDocument(),
    );
    expect(api.calls.filter((call) => call.path.startsWith(BASE))).toEqual([]);
  });
});

describe("the tab Settings", () => {
  it("says that the assistant is off and switches it on behind a confirmation", async () => {
    const { user } = renderPanel(<ChatbotView />, { path: PAGE });
    const card = await stateCard();
    expect(within(card).getByText("Switched off")).toBeInTheDocument();
    const main = within(card).getByRole("switch", { name: "Assistant on" });
    expect(main).not.toBeChecked();

    await user.click(main);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "Customers will see the chat in the shop.",
    );
    expect(writes()).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Switch on" }));

    expect(await within(card).findByText("Active")).toBeInTheDocument();
    expect(card).toHaveTextContent("eu-central-1");
    expect(writes()).toEqual([
      { method: "PUT", path: SETTINGS, body: { enabled: true } },
    ]);
    await waitFor(() => expect(main).toBeChecked());

    // Switching off asks nothing.
    await user.click(main);
    expect(await within(card).findByText("Switched off")).toBeInTheDocument();
    expect(writes().at(-1)).toMatchObject({ body: { enabled: false } });
  });

  it("says that the server is not connected and locks the main switch", async () => {
    db().chatbot.configured = false;
    renderPanel(<ChatbotView />, { path: PAGE });
    const card = await stateCard();
    expect(within(card).getByText("Not connected")).toBeInTheDocument();
    expect(card).toHaveTextContent(
      "Not connected to AWS. The assistant cannot answer until the server has access to Amazon Bedrock.",
    );
    expect(card).toHaveTextContent(
      "docs/reference/backend/aws-bedrock-setup.md",
    );
    expect(
      within(card).getByRole("switch", { name: "Assistant on" }),
    ).toBeDisabled();
  });

  it("says that the budget is used up, and shows the last failure", async () => {
    await put({ enabled: true, limits: { dailyBudgetUsd: 0.01 } });
    // The day has cost more than its budget allows.
    db().chatDays.at(-1)!.costUsd = 0.02;
    expect((await chatbot()).status.spend.exhausted).toBe(true);
    db().chatbot.failNext = "model_not_found";
    await ask({ message: "Hello" }).catch(() => undefined);
    renderPanel(<ChatbotView />, { path: PAGE });
    const card = await stateCard();
    expect(within(card).getByText("Budget used up")).toBeInTheDocument();
    expect(card).toHaveTextContent(
      "Budget used up: customers are pointed to customer support until the next day or month.",
    );
    expect(card).toHaveTextContent("The model id is not known in this region.");
    expect(card).toHaveTextContent("The provided model identifier is invalid.");
  });

  it("saves only what was changed, with the questions as a whole", async () => {
    const before = (await chatbot()).settings;
    const { user } = renderPanel(<ChatbotView />, { path: PAGE });
    const save = await screen.findByRole("button", {
      name: "Save the settings",
    });
    expect(save).toBeDisabled();
    expect(screen.getByText("No unsaved changes.")).toBeInTheDocument();

    const names = within(
      screen.getByRole("region", { name: "Name and welcome" }),
    ).getAllByRole("textbox", { name: /German/ });
    await user.clear(names[0]!);
    await user.type(names[0]!, "Radhe Helfer");

    const questions = screen.getByRole("region", {
      name: "Suggested questions",
    });
    expect(within(questions).getAllByRole("listitem")).toHaveLength(4);
    await user.click(
      within(questions).getByRole("button", { name: "Remove question 1" }),
    );
    await user.click(
      within(questions).getByRole("button", { name: "Move question 3 up" }),
    );
    await user.click(
      within(questions).getByRole("button", { name: "Add a question" }),
    );
    await user.type(
      within(questions).getByRole("textbox", { name: "Question 4 in English" }),
      "Do you deliver on Saturday?",
    );
    await user.type(
      within(questions).getByRole("textbox", { name: "Question 4 in German" }),
      "Liefern Sie am Samstag?",
    );

    const instructions = screen.getByRole("textbox", { name: /^Instructions/ });
    await user.type(instructions, "Be brief.");
    expect(screen.getByText("9 of 4,000 characters")).toBeInTheDocument();

    const day = screen.getByRole("textbox", { name: "Budget per day" });
    await user.clear(day);
    await user.type(day, "2.5");

    expect(screen.getByText("Changes are not saved yet.")).toBeInTheDocument();
    await user.click(save);
    expect(
      await screen.findByText("Settings of the assistant saved"),
    ).toBeInTheDocument();
    const [second, third, fourth] = before.suggestions.slice(1);
    expect(writes()).toEqual([
      {
        method: "PUT",
        path: SETTINGS,
        body: {
          name: { de: "Radhe Helfer" },
          limits: { dailyBudgetUsd: 2.5 },
          suggestions: [
            second,
            fourth,
            third,
            {
              en: "Do you deliver on Saturday?",
              de: "Liefern Sie am Samstag?",
            },
          ],
          instructions: "Be brief.",
        },
      },
    ]);
    await waitFor(() => expect(save).toBeDisabled());
    expect((await chatbot()).settings.name.de).toBe("Radhe Helfer");
  });

  it("shows the budgets beside what was spent, and the problem of a field", async () => {
    await ask({ message: "Hello" });
    const { spend } = (await chatbot()).status;
    const { user } = renderPanel(<ChatbotView />, { path: PAGE });
    const limits = await screen.findByRole("region", { name: "Limits" });
    expect(limits).toHaveTextContent(
      `Spent today: ${formatUsd(spend.todayUsd)} of $1.00.`,
    );
    expect(limits).toHaveTextContent(
      `Spent this month: ${formatUsd(spend.monthUsd)} of $10.00.`,
    );

    const month = within(limits).getByRole("textbox", {
      name: "Budget per month",
    });
    await user.clear(month);
    await user.type(month, "0.5");
    await user.click(screen.getByRole("button", { name: "Save the settings" }));
    expect(
      await within(limits).findByText(
        "The budget of a month cannot be smaller than the budget of a day.",
      ),
    ).toBeInTheDocument();
    expect(writes().filter((call) => call.method === "PUT")).toEqual([]);
  });

  it("shows the sentence of the API when it refuses the settings", async () => {
    const { user } = renderPanel(<ChatbotView />, { path: PAGE });
    const day = await screen.findByRole("textbox", { name: "Budget per day" });
    // Another admin lowered the month meanwhile: the form does not know.
    db().chatbot.settings.limits.monthlyBudgetUsd = 1.5;
    await user.clear(day);
    await user.type(day, "2");
    await user.click(screen.getByRole("button", { name: "Save the settings" }));
    expect(
      await screen.findByText(
        /the budget of a month cannot be smaller than the budget of a day/,
      ),
    ).toBeInTheDocument();
    expect(db().chatbot.settings.limits.dailyBudgetUsd).toBe(1);
  });

  it("is read-only without the permission to manage, the rules stay readable", async () => {
    const { user } = renderPanel(<ChatbotView />, {
      path: PAGE,
      permissions: READ_ONLY,
    });
    const card = await stateCard();
    expect(
      within(card).getByRole("switch", { name: "Assistant on" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Save the settings" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add a question" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove question 1" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Model id" })).toBeDisabled();
    expect(
      screen.getAllByText("Your role can read the settings, not change them.")
        .length,
    ).toBeGreaterThan(0);

    // The fixed rules are folded away, and open for everybody who reads.
    expect(
      screen.getByText(
        "These rules always apply. Your instructions are added to them.",
      ),
    ).toBeInTheDocument();
    const rules = screen.getByRole("button", { name: "Fixed rules" });
    expect(rules).toHaveAttribute("aria-expanded", "false");
    await user.click(rules);
    expect(rules).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByLabelText("Fixed rules of the assistant"),
    ).toHaveTextContent("RULES (they always apply");
    expect(writes()).toEqual([]);
  });

  it("shows everything the assistant is told, in English and in German", async () => {
    const { user } = renderPanel(<ChatbotView />, {
      path: PAGE,
      permissions: READ_ONLY,
    });
    await user.click(
      await screen.findByRole("button", {
        name: "Show everything the assistant is told",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Everything the assistant is told",
    });
    const system = await within(dialog).findByRole("region", {
      name: "Text for the model",
    });
    expect(system).toHaveTextContent("You are Radhe Assistant");
    expect(system).toHaveTextContent("THIS CUSTOMER");
    expect(
      within(dialog).getByRole("region", {
        name: "What the assistant can look up",
      }),
    ).toHaveTextContent("search_products");
    expect(dialog).toHaveTextContent("eu.amazon.nova-micro-v1:0");

    await user.click(within(dialog).getByRole("button", { name: "German" }));
    await waitFor(() =>
      expect(
        within(dialog).getByRole("region", { name: "Text for the model" }),
      ).toHaveTextContent("You are Radhe Assistent"),
    );
    expect(api.calls.map((call) => call.path)).toEqual(
      expect.arrayContaining([
        `${BASE}/prompt?locale=en`,
        `${BASE}/prompt?locale=de`,
      ]),
    );
  });
});

describe("the tab Try it", () => {
  const question = () =>
    screen.findByRole("textbox", { name: "Your question" });
  const send = () => screen.getByRole("button", { name: "Send" });

  it("asks, shows the answer as a customer sees it, and what it took", async () => {
    const word = productWord();
    const { user } = renderPanel(<ChatbotView />, { path: tab("try") });
    expect(
      await screen.findByText(
        "Test questions are answered as for a visitor who is not signed in, and their cost counts towards the budget.",
      ),
    ).toBeInTheDocument();
    expect(send()).toBeDisabled();
    await user.type(await question(), `Do you have ${word}?`);
    await user.click(send());

    const products = await screen.findByRole("list", {
      name: "Products of the answer",
    });
    const cards = within(products).getAllByRole("listitem");
    expect(cards[0]).toHaveTextContent(new RegExp(word, "i"));
    expect(cards[0]).toHaveTextContent(/€\d+\.\d{2}/);
    const small = screen.getByLabelText("What the answer took");
    expect(small).toHaveTextContent("Tools:search_products");
    expect(small).toHaveTextContent("Calls of the model:2");
    expect(small).toHaveTextContent(/Tokens read:[\d,]+/);
    expect(small).toHaveTextContent(/Tokens written:\d+/);
    expect(small).toHaveTextContent(/Cost:\$0\.\d{6}(?!\d)/);
    expect(small).toHaveTextContent(/Time:[\d,]+ ms/);
    expect(small).toHaveTextContent("Language:English");
    expect(writes()).toEqual([
      {
        method: "POST",
        path: `${BASE}/test`,
        body: { message: `Do you have ${word}?`, locale: "en" },
      },
    ]);
  });

  it("sends what was said before, in the chosen language, and starts again", async () => {
    const { user } = renderPanel(<ChatbotView />, { path: tab("try") });
    await user.type(await question(), "Hello{Enter}");
    await screen.findByLabelText("What the answer took");
    const first = (writes()[0]!.body as { message: string }).message;
    expect(first).toBe("Hello");

    await user.click(screen.getByRole("button", { name: "German" }));
    await user.type(await question(), "Ich möchte einen Mitarbeiter sprechen");
    await user.click(send());
    const support = await screen.findByRole("region", {
      name: "Customer support",
    });
    expect(support).toHaveTextContent("Montag bis Freitag");
    const second = writes()[1]!.body as {
      locale: string;
      history: { role: string; text: string }[];
    };
    expect(second.locale).toBe("de");
    expect(second.history).toHaveLength(2);
    expect(second.history[0]).toEqual({ role: "customer", text: "Hello" });
    expect(second.history[1]!.role).toBe("assistant");

    await user.click(screen.getByRole("button", { name: "Start again" }));
    expect(
      screen.queryByLabelText("What the answer took"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Hello")).not.toBeInTheDocument();
    await user.type(await question(), "Again{Enter}");
    await screen.findByLabelText("What the answer took");
    expect(writes()[2]!.body).toEqual({ message: "Again", locale: "de" });
  });

  it("never sends more than the last twenty entries", async () => {
    const { user } = renderPanel(<ChatbotView />, { path: tab("try") });
    for (let turn = 1; turn <= 12; turn += 1) {
      await user.type(await question(), `Question ${turn}{Enter}`);
      await waitFor(() =>
        expect(screen.getAllByLabelText("What the answer took")).toHaveLength(
          turn,
        ),
      );
    }
    const last = writes().at(-1)!.body as {
      history: { role: string; text: string }[];
    };
    expect(last.history).toHaveLength(20);
    expect(last.history[0]).toEqual({ role: "customer", text: "Question 2" });
  });

  it("shows the reason AWS gave, and that the server is not connected", async () => {
    db().chatbot.failNext = "throttled";
    const { user } = renderPanel(<ChatbotView />, { path: tab("try") });
    await user.type(await question(), "Hello{Enter}");
    const failed = await screen.findByText("The model did not answer");
    const alert = failed.closest("[role='alert']")!;
    expect(alert).toHaveTextContent("AWS limited the number of requests.");
    expect(alert).toHaveTextContent(
      "Too many requests, please wait before trying again.",
    );

    db().chatbot.configured = false;
    await user.type(await question(), "Once more{Enter}");
    expect(
      await screen.findByText(
        "Not connected to AWS. The assistant cannot answer until the server has access to Amazon Bedrock.",
      ),
    ).toBeInTheDocument();
    // A question that was not answered is not part of what was said before.
    db().chatbot.configured = true;
    await user.type(await question(), "Third{Enter}");
    await screen.findByLabelText("What the answer took");
    expect(writes().at(-1)!.body).toEqual({ message: "Third", locale: "en" });
  });

  it("offers no question to a role that only reads", async () => {
    renderPanel(<ChatbotView />, {
      path: tab("try"),
      permissions: READ_ONLY,
    });
    expect(
      await screen.findByText("Trying the assistant needs another role"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: "Your question" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send" }),
    ).not.toBeInTheDocument();
  });
});

describe("the tab Conversations", () => {
  const TABLE = "Conversations with the assistant, the newest first";
  const table = () => screen.findByRole("table", { name: TABLE });
  const rows = (element: HTMLElement) =>
    within(element).getAllByRole("row").slice(1);

  it("lists them with who asked, the marks and the cost, and loads more", async () => {
    const all = (await list("?limit=100")).items;
    const { user } = renderPanel(<ChatbotView />, {
      path: tab("conversations"),
    });
    const found = await table();
    await waitFor(() => expect(rows(found)).toHaveLength(25));
    const first = rows(found)[0]!;
    expect(first).toHaveTextContent(all[0]!.firstMessage!);
    expect(first).toHaveTextContent(all[0]!.customer!.name!);
    expect(first).toHaveTextContent("English");
    expect(first).toHaveTextContent(formatUsd(all[0]!.costUsd));
    expect(within(found).getAllByText("Visitor").length).toBeGreaterThan(0);
    expect(within(found).getAllByText("Handed over").length).toBeGreaterThan(0);
    expect(within(found).getByText("Not helpful")).toBeInTheDocument();
    expect(
      within(first).getByRole("link", { name: /^Open the conversation of/ }),
    ).toHaveAttribute("href", routes.chatConversation(all[0]!.id));
    expect(
      screen.getByText(
        "Conversations are deleted 30 days after their last message.",
      ),
    ).toBeInTheDocument();

    expect(screen.getByText("Showing 25 conversations")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(rows(found)).toHaveLength(28));
    expect(
      screen.getByText("28 conversations, that is all"),
    ).toBeInTheDocument();
  });

  it("filters by what the API offers and keeps the filters in the address", async () => {
    const { user } = renderPanel(<ChatbotView />, {
      path: tab("conversations"),
    });
    const found = await table();
    await waitFor(() => expect(rows(found)).toHaveLength(25));

    await user.click(screen.getByRole("button", { name: "Handed over" }));
    await waitFor(() =>
      expect(testNavigation.location).toBe(
        `${tab("conversations")}&handover=true`,
      ),
    );
    await waitFor(() =>
      expect(
        rows(found).every((row) => row.textContent?.includes("Handed over")),
      ).toBe(true),
    );
    expect(api.calls.at(-1)!.path).toBe(
      `${BASE}/conversations?handover=true&limit=25`,
    );

    await user.click(screen.getByRole("button", { name: "Not helpful" }));
    await waitFor(() =>
      expect(api.calls.at(-1)!.path).toBe(
        `${BASE}/conversations?handover=true&unhelpful=true&limit=25`,
      ),
    );
    await user.click(
      screen.getAllByRole("button", { name: "Clear the filters" })[0]!,
    );
    await waitFor(() =>
      expect(testNavigation.location).toBe(tab("conversations")),
    );

    await user.click(screen.getByRole("button", { name: /^Who/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Visitors" }));
    await waitFor(() =>
      expect(api.calls.at(-1)!.path).toBe(
        `${BASE}/conversations?customer=guest&limit=25`,
      ),
    );
    await user.click(screen.getByRole("button", { name: /^Language/ }));
    await user.click(await screen.findByRole("menuitem", { name: "German" }));
    await waitFor(() =>
      expect(api.calls.at(-1)!.path).toBe(
        `${BASE}/conversations?customer=guest&locale=de&limit=25`,
      ),
    );
    // The table came back after the empty state: look it up again.
    await waitFor(() => {
      const shown = rows(screen.getByRole("table", { name: TABLE }));
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.every((row) => row.textContent?.includes("Visitor"))).toBe(
        true,
      );
      expect(shown.every((row) => row.textContent?.includes("German"))).toBe(
        true,
      );
    });
  });

  it("shows the conversations of one customer when it comes from their page", async () => {
    const customer = (await list("?customer=account")).items[0]!.customer!;
    const { user } = renderPanel(<ChatbotView />, {
      path: routes.chatConversationsOf(customer.id),
    });
    const found = await table();
    await waitFor(() =>
      expect(
        rows(found).every((row) => row.textContent?.includes(customer.name!)),
      ).toBe(true),
    );
    expect(api.calls.map((call) => call.path)).toContain(
      `${BASE}/conversations?customerId=${customer.id}&limit=25`,
    );
    // Its own chip says whose they are; "customers or visitors" is not asked.
    expect(
      screen.queryByRole("button", { name: /^Who/ }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", {
        name: "Show the conversations of everyone",
      }),
    );
    await waitFor(() => expect(rows(found)).toHaveLength(25));
  });

  it("says so when there is no conversation", async () => {
    db().chatConversations = [];
    renderPanel(<ChatbotView />, { path: tab("conversations") });
    expect(await screen.findByText("No conversation yet")).toBeInTheDocument();
  });
});

describe("the page of a conversation", () => {
  const open = (id: string, permissions?: string[]) =>
    renderPanel(<ConversationView />, {
      path: routes.chatConversation(id),
      params: { id },
      permissions,
    });
  const messages = () =>
    screen.findByRole("list", { name: "Messages of the conversation" });

  it("shows the transcript with what each answer took", async () => {
    const all = (await list("?limit=100")).items;
    // The newest: a customer, two questions, products under the first answer.
    const row = all[0]!;
    const conversation = await detail(row.id);
    open(row.id);
    const transcript = await messages();
    expect(transcript).toHaveTextContent(conversation.messages[0]!.text);
    expect(transcript).toHaveTextContent(conversation.messages[1]!.text);
    const products = within(transcript).getByRole("list", {
      name: "Products of the answer",
    });
    const links = within(products).getAllByRole("link");
    expect(links).toHaveLength(2);
    const answer = conversation.messages[1]!;
    if (answer.role !== "assistant") throw new Error("an answer was expected");
    expect(links[0]).toHaveAttribute(
      "href",
      routes.product(answer.products[0]!.productId),
    );
    expect(links[0]).toHaveTextContent(answer.products[0]!.displayName);
    const small = within(transcript).getAllByLabelText("What the answer took");
    expect(small).toHaveLength(2);
    expect(small[0]).toHaveTextContent("Tools:search_products");
    expect(small[0]).toHaveTextContent(`Cost:${formatUsd(answer.costUsd)}`);
    expect(small[0]).toHaveTextContent(/Time:[\d,]+ ms/);
    expect(small[0]).toHaveTextContent("Kind:Answer");
    expect(small[0]).toHaveTextContent("Rating:Helpful");
    // Not rated is not "not helpful".
    expect(small[1]).toHaveTextContent("Rating:Not rated");

    const facts = screen
      .getByText("About this conversation")
      .closest("section")!;
    expect(facts).toHaveTextContent(row.customer!.name!);
    expect(facts).toHaveTextContent(row.customer!.email!);
    expect(facts).toHaveTextContent(formatUsd(row.costUsd));
  });

  it("names why an answer is a fallback, and a visitor", async () => {
    const all = (await list("?limit=100")).items;
    const details = await Promise.all(
      all.slice(0, 6).map((row) => detail(row.id)),
    );
    const reasonOf = (conversation: ChatConversationDetail) =>
      conversation.messages.find(
        (message) => message.role === "assistant" && message.reason,
      );
    const unavailable = details.find((conversation) => {
      const message = reasonOf(conversation);
      return (
        message?.role === "assistant" && message.reason === "ai_unavailable"
      );
    })!;
    const view = open(unavailable.id);
    let transcript = await messages();
    expect(transcript).toHaveTextContent("Visitor");
    expect(transcript).toHaveTextContent("Fallback: The model did not answer");
    expect(transcript).toHaveTextContent("Pointed to customer support");
    expect(
      within(transcript).getByLabelText("What the answer took"),
    ).toHaveTextContent("Reason:The model did not answer");
    expect(screen.getByText("Handed over")).toBeInTheDocument();
    view.unmount();

    // A reason the panel does not know is shown as the API names it.
    const record = db().chatConversations.find(
      (entry) => entry.id === unavailable.id,
    )!;
    const answer = record.messages[1]!;
    if (answer.role === "assistant") answer.reason = "conversation_full";
    open(unavailable.id);
    transcript = await messages();
    expect(transcript).toHaveTextContent("Fallback: conversation_full");
  });

  it("deletes behind a confirmation and goes back to the list", async () => {
    const row = (await list()).items[3]!;
    const { user } = open(row.id);
    await messages();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete this conversation?");
    expect(writes()).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: "Delete the conversation" }),
    );
    expect(await screen.findByText("Conversation deleted")).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: "DELETE",
        path: `${BASE}/conversations/${row.id}`,
        body: undefined,
      },
    ]);
    expect(testNavigation.history.at(-1)).toBe(routes.chatConversations);
  });

  it("offers no Delete to a role that only reads, and says when it is gone", async () => {
    const row = (await list()).items[0]!;
    const view = open(row.id, READ_ONLY);
    await messages();
    expect(
      screen.queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
    view.unmount();

    await api.request("DELETE", `${BASE}/conversations/${row.id}`);
    open(row.id);
    expect(
      await screen.findByText("This conversation does not exist any more"),
    ).toBeInTheDocument();
  });
});

describe("the tab Figures", () => {
  const tile = (label: string) =>
    screen.getByText(label, { selector: "p" }).parentElement!;

  it("shows the tiles, the tables and the budget of the API", async () => {
    await put({ limits: { dailyBudgetUsd: 2 } });
    const data = await figures();
    renderPanel(<ChatbotView />, { path: tab("figures") });
    await screen.findByText("Handover rate");
    expect(tile("Conversations")).toHaveTextContent(
      data.conversations.value.toLocaleString("en"),
    );
    expect(tile("Conversations")).toHaveTextContent(
      `before: ${data.conversations.previous.toLocaleString("en")}`,
    );
    expect(tile("Messages")).toHaveTextContent(
      data.messages.value.toLocaleString("en"),
    );
    expect(tile("Handover rate")).toHaveTextContent(
      `${data.handoverRate!.toLocaleString("en")} %`,
    );
    expect(tile("Handover rate")).toHaveTextContent(
      `${data.handovers.value} handovers`,
    );
    expect(tile("Helpful answers")).toHaveTextContent(
      `${data.feedback.helpfulRate!.toLocaleString("en")} %`,
    );
    expect(tile("Cost")).toHaveTextContent(formatUsd(data.usage.costUsd.value));
    expect(tile("Cost per conversation")).toHaveTextContent(
      formatUsd(data.usage.costPerConversationUsd!),
    );

    const who = screen.getByRole("region", { name: "Customers and visitors" });
    expect(
      within(who).getByRole("row", { name: /Customers/ }),
    ).toHaveTextContent(data.customerConversations.toLocaleString("en"));
    expect(
      within(who).getByRole("row", { name: /Visitors/ }),
    ).toHaveTextContent(data.guestConversations.toLocaleString("en"));
    const answers = screen.getByRole("region", {
      name: "Answers and fallbacks",
    });
    expect(
      within(answers).getByRole("row", { name: /Failures of the model/ }),
    ).toHaveTextContent(String(data.failures));
    expect(
      within(screen.getByRole("region", { name: "Languages" })).getByRole(
        "row",
        { name: /English/ },
      ),
    ).toHaveTextContent(String(data.languages[0]!.count));
    expect(
      within(screen.getByRole("region", { name: "Tools" })).getByRole("row", {
        name: /search_products/,
      }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Usage" })).getByRole("row", {
        name: /Test questions/,
      }),
    ).toHaveTextContent(String(data.usage.tests));

    const budget = screen.getByRole("region", { name: "Budget" });
    const bars = within(budget).getAllByRole("progressbar");
    expect(bars).toHaveLength(2);
    expect(bars[0]).toHaveAccessibleName(
      `Today: ${formatUsd(data.spend.todayUsd)} of $2.00`,
    );
    expect(bars[1]).toHaveAccessibleName(
      `This month: ${formatUsd(data.spend.monthUsd)} of $10.00`,
    );
  });

  it("shows a dash and 'No ratings yet' where the API says null", async () => {
    renderPanel(<ChatbotView />, {
      path: `${tab("figures")}&range=custom&from=2025-01-01&to=2025-01-07`,
    });
    await screen.findByText("Handover rate");
    expect(tile("Handover rate")).toHaveTextContent("—");
    expect(tile("Handover rate")).not.toHaveTextContent("%");
    expect(tile("Helpful answers")).toHaveTextContent("No ratings yet");
    expect(tile("Cost per conversation")).toHaveTextContent("—");
    expect(tile("Conversations")).toHaveTextContent("nothing before");
    expect(screen.getByRole("region", { name: "Tools" })).toHaveTextContent(
      "No tool was used in this period.",
    );
    expect(api.calls.map((call) => call.path)).toContain(
      `${BASE}/analytics?range=custom&from=2025-01-01&to=2025-01-07`,
    );
  });

  it("asks for a period first when the days are missing", async () => {
    renderPanel(<ChatbotView />, {
      path: `${tab("figures")}&range=custom`,
    });
    expect(await screen.findByText("Choose the period")).toBeInTheDocument();
    expect(
      api.calls.filter((call) => call.path.startsWith(`${BASE}/analytics`)),
    ).toEqual([]);
  });
});

// The settings as the mock starts with them stay what the API documents.
describe("the defaults", () => {
  it("are those of section 48", async () => {
    const settings: ChatbotSettings = (await chatbot()).settings;
    expect(settings.model).toEqual({
      id: "eu.amazon.nova-micro-v1:0",
      temperature: 0,
      maxOutputTokens: 500,
      inputPricePerMillion: 0.046,
      outputPricePerMillion: 0.184,
    });
    expect(settings.limits).toEqual({
      messageLength: 500,
      messagesPerConversation: 30,
      historyMessages: 10,
      dailyBudgetUsd: 1,
      monthlyBudgetUsd: 10,
    });
  });
});
