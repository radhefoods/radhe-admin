# AI Chatbot

**Status:** Implemented (met only the mock API so far; not seen in a browser, no browser spec, never asked a real model)
**API reference:** section 48 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/chatbot.md`](../reference/backend/chatbot.md) · AWS setup: [`reference/backend/aws-bedrock-setup.md`](../reference/backend/aws-bedrock-setup.md) · brief: `docs/integration/prompts/admin-panel-chatbot.md` in `radhe-api`

The shop gets a chat window in which an AI assistant answers customers. The API asks the language model (Amazon Nova Micro at Amazon Bedrock) and holds the AWS keys. The panel configures the assistant, tries it, reads the conversations and shows the figures. **The panel has no key and calls AWS nowhere.** Built on 2026-12-28.

Amounts whose name ends in `Usd` are US dollars with up to six decimals: not cents and not euros. They are shown with a dollar sign and up to four decimals (`formatUsd`: `$0.0123`, `$1.00`); the cost of a test answer always with six (`formatUsdExact`: `$0.000152`). The prices of product cards in a test answer are euro cents like everywhere else.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/communication/chatbot` | `src/app/(panel)/communication/chatbot/page.tsx` | `ChatbotView` | Four tabs, the open one in the address: Settings (no parameter), `?tab=try`, `?tab=conversations`, `?tab=figures` |
| `/communication/chatbot/conversations/[id]` | `…/chatbot/conversations/[id]/page.tsx` | `ConversationView` | One conversation |

The addresses are `routes.chatbot`, `chatConversations`, `chatConversationsOf(customerId)` and `chatConversation(id)`. The menu entry **AI Chatbot** is the last one of the group Communication (`src/components/shell/nav.ts`). The page of a customer links to that customer's conversations ("Chatbot conversations" among "Everything of this customer", with `chatbot.read`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `chatbot.read` | The menu entry, every tab but the test, the fixed rules, "Show everything the assistant is told", the conversations and one conversation, the figures |
| `chatbot.manage` | The main switch, saving the settings, the tab "Try it", "Delete" on a conversation |
| `customers.read` | The name of the customer as a link |
| `catalog.read` | The products under an answer of a conversation as links to the product |

Both permissions are new. The role editor lists them as the row "AI chatbot" after "Communication" (`RESOURCES` in `src/lib/auth/permissions.ts`); the panel now knows 39 permissions. Without `chatbot.manage` the fields are locked, the switch is disabled, and the buttons Save, Add, Move, Remove and Delete are not there; the tab "Try it" says that it needs another role. Without `chatbot.read` the page is closed and nothing is asked of the API.

## What an admin can do

### Settings

`GET /chatbot/settings` answers `{ chatbot: { settings, status, rules } }`.

**The state** stands at the top, read from `status` (`chatbotState` in `chatbot.ts`):

| `status` and the switch | Badge | Sentence |
| ----------------------- | ----- | -------- |
| `configured: false` | Not connected (danger) | "Not connected to AWS. The assistant cannot answer until the server has access to Amazon Bedrock." With a hint that names the setup guide; the main switch is disabled |
| `configured: true`, `settings.enabled: false` | Switched off (neutral) | The shop shows no chat |
| `enabled: true`, `spend.exhausted: true` | Budget used up (attention) | "Budget used up: customers are pointed to customer support until the next day or month." |
| `enabled: true`, not exhausted | Active (success) | With `region` |

`lastFailure` (not null) is a warning line under it: the time, the reason in words, and `message` in small print. The reasons (`failureText`): `access_denied`, `model_not_found`, `throttled`, `timeout`, `invalid_request`, `unavailable`; another one is shown as its plain name.

**Assistant on** (`enabled`) is a switch of its own that saves at once (`PUT { enabled }`). Switching on asks first: "Customers will see the chat in the shop." Switching off asks nothing.

**The form** is one card with five groups and one save. It sends only what was changed (`chatbotPatch`): the API merges inside `name`, `welcome`, `model` and `limits`; the list of questions goes as a whole.

| Group | Fields |
| ----- | ------ |
| Name and welcome | Name (1 to 40) and welcome message (1 to 600, counter) in English and German, both required. Hint: "Keep the words AI assistant / KI-Assistent: customers must be told that an AI answers." |
| Suggested questions | Up to 6 rows, each with an English and a German text (1 to 120): add, remove, move up and down |
| Instructions | Up to 4000 characters with a counter. Above it the fixed rules (`rules`), folded away, with "These rules always apply. Your instructions are added to them." and the link "Show everything the assistant is told" |
| Model | Model id, temperature (0 to 1), longest answer (100 to 2000 tokens), price per million tokens read and written (US dollars, 0 to 1000). Hint: "Change these only with the AWS setup guide." |
| Limits | Characters per message (50 to 2000), messages per conversation (1 to 100), earlier messages for the model (0 to 40), budget per day (0.01 to 1000) and per month (0.01 to 10000) with "Spent today / this month" beside them (`spend.todayUsd`, `spend.monthUsd`), days conversations are kept (1 to 365) |

The ranges are checked in the form before the request (`settings-schema.ts`), also "a month not below a day". `400 VALIDATION_FAILED` with field problems lands on the fields; a refusal that comes as a sentence (a month below a day, when another admin changed the other budget meanwhile) is shown as the API's sentence.

**"Show everything the assistant is told"** opens a dialog on `GET /chatbot/prompt?locale=en|de`: `prompt.system` as preformatted text, `prompt.tools` as a list of name and description, the model id, and a switch English / German. It is the text for a visitor who is not signed in.

### Try it

A chat on `POST /chatbot/test` (`chatbot.manage`). It works while the assistant is switched off.

- The request is `{ message, locale, history }`. `history` is what was said before in this tab, at most the last 20 entries, and only of questions that were answered. The API stores nothing: "Start again" empties the tab, and so does leaving the tab or reloading.
- The answer is shown as a customer sees it: `reply.text` as plain text, `reply.products` as small cards (name with pack size, price), `reply.support` as contact details (what the shop does not state is left out). A `reply.kind` other than `answer` gets a mark.
- Under each answer, in small print, from `debug`: the tools, the calls of the model, tokens read and written, the cost with six decimals, the time in milliseconds, the language.
- `409 CHATBOT_NOT_CONFIGURED` shows the "Not connected to AWS" sentence; `503 CHATBOT_TEST_FAILED` shows the reason in words and `details.message`.
- Note of the tab: "Test questions are answered as for a visitor who is not signed in, and their cost counts towards the budget." After every question the settings and the figures are read again, so the spend and the last failure are current.
- Enter sends, Shift and Enter makes a new line. The language of the questions is a switch English / German.

### Conversations

A list on `GET /chatbot/conversations`, newest first, 25 per request with "Load more" (cursor).

- Columns: started (the link to the conversation), last message, customer (name and email, linked with `customers.read`, or "Visitor"), language, messages of the customer, the beginning of the first question, the marks "Handed over" and "Not helpful", cost.
- Filters, kept in the address: Who (Customers `customer=account`, Visitors `customer=guest`), Handed over (`handover=true`), Not helpful (`unhelpful=true`), Language (`locale`). `customerId` comes from a customer's page: then a chip names the customer and "Who" is not offered.
- Under the list: "Conversations are deleted `retentionDays` days after their last message." (from the settings).

The page of a conversation (`GET …/conversations/{id}`) shows the transcript and, beside it, who asked, the language, the times, the messages, the calls of the model, the tokens and the cost. Under an answer: its products (name, link to the product page of the panel with `catalog.read`), the marks "Fallback: reason" and "Pointed to customer support", and in small print the tools, tokens, cost, time, `kind`, the reason of a fallback (`ai_unavailable` The model did not answer, `budget_reached` Budget used up, `no_answer` No answer found; another one as its plain name) and the rating: Helpful, Not helpful, or **Not rated** for `null`.

**Delete** (`chatbot.manage`) asks first, sends `DELETE …/conversations/{id}` and goes back to the list. A conversation that is gone (`404 CHAT_CONVERSATION_NOT_FOUND`) says so.

### Figures

`GET /chatbot/analytics` with the range picker of the dashboard (the period is kept in the address: `range`, `from`, `to`, `granularity`).

- Six tiles: Conversations and Messages (with their change), Handover rate (`handoverRate` percent, with `handovers` and its change), Helpful answers (`feedback.helpfulRate` percent, or "No ratings yet"), Cost (`usage.costUsd` with its change), Cost per conversation.
- "Over time": a line chart of conversations and messages per bucket of `series`, and a small bar chart of the cost under it.
- Budget: two bars, today and this month, from `spend`, as it stands now whatever the period.
- Five small tables: customers and visitors; answers, fallbacks and failures of the model; languages; the tools by how often they were used (as the API names them); tokens read and written, calls of the model and test questions.

## Rules and calculations

- Every figure is the API's. The panel works out nothing but the length of a budget bar (spent of budget, at most full).
- A figure the API cannot give (`null`: `handoverRate`, `messagesPerConversation`, `costPerConversationUsd`, `helpfulRate`) is a dash or "No ratings yet", never zero. A rating of `null` is "Not rated", never "Not helpful".
- Whether the assistant can answer is `status` of the API. The panel never decides it from the switch alone.
- A reason, a tool or a language the panel does not know is shown as the API names it.
- The texts of the panel are English. What a customer and the assistant wrote is shown as written.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/chatbot/settings` | The settings, the state, the fixed rules, the retention line | `api.chatbot.settings` |
| `PUT /v1/admin/chatbot/settings` | The main switch; saving what changed | `api.chatbot.putSettings` |
| `GET /v1/admin/chatbot/prompt?locale=` | "Show everything the assistant is told" | `api.chatbot.prompt` |
| `POST /v1/admin/chatbot/test` | A test question | `api.chatbot.test` |
| `GET /v1/admin/chatbot/conversations` | The list | `api.chatbot.conversations` |
| `GET /v1/admin/chatbot/conversations/{id}` | One conversation | `api.chatbot.conversation` |
| `DELETE /v1/admin/chatbot/conversations/{id}` | "Delete" | `api.chatbot.removeConversation` |
| `GET /v1/admin/chatbot/analytics` | The figures | `api.chatbot.analytics` |

Query keys: `queryKeys.chatbot.settings`, `.prompt(locale)`, `.conversationList(query)`, `.conversation(id)`, `.analytics(query)`. Saving puts the answer into the cache and reads the figures and the prompt again; a test question reads the settings and the figures again; deleting reads the lists again. Error codes added to the panel: `CHATBOT_NOT_CONFIGURED`, `CHATBOT_TEST_FAILED` (with `details { reason, message }`), `CHAT_CONVERSATION_NOT_FOUND`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/chatbot/chatbot-view.tsx` | The page with the four tabs |
| `src/features/chatbot/settings-tab.tsx` | The state with the main switch, and the form |
| `src/features/chatbot/settings-schema.ts` | The ranges of the form, `chatbotDefaults`, `chatbotPatch` |
| `src/features/chatbot/prompt-dialog.tsx` | "Everything the assistant is told" |
| `src/features/chatbot/try-tab.tsx` | The test chat |
| `src/features/chatbot/conversations-tab.tsx` | The list with its filters; `ConversationMarks` |
| `src/features/chatbot/conversation-view.tsx` | The page of a conversation |
| `src/features/chatbot/figures-tab.tsx` | The tiles, the charts, the tables and the budget bars |
| `src/features/chatbot/transcript.tsx` | `Bubble`, `SmallPrint`, `SupportCard` |
| `src/features/chatbot/chatbot.ts` | The tabs, the words (`failureText`, `fallbackText`, `chatLanguage`), `formatUsd`, `formatUsdExact`, `chatbotState` |
| `src/features/chatbot/queries.ts` | The reads and the writes |
| `src/lib/api/endpoints/chatbot.ts`, `src/lib/api/types/chatbot.ts` | Endpoint functions and types (`CHATBOT_RULES` holds the ranges) |
| `src/features/chatbot/chatbot-flows.test.tsx` | The words, the form rules, the mock API and every tab and page above (42 tests) |
| `mocks/modules/chatbot.ts` | The mock API: the eight routes, 28 demo conversations and the figures of 60 days |

## Not built, limits and known gaps

- **Never run against the real API, a real model or in a browser.** No browser spec opens the pages. The backend's own guide says the setup was not yet tested against Amazon Bedrock.
- The setup guide is named by its path in the repository; the panel has no page for it and links nowhere outside.
- The confirmation of the main switch comes every time the assistant is switched on, not only the first time: the API has no field that says whether it was ever on.
- The test chat is emptied when the tab is left: its state lives in the tab.
- The list has no total: the API answers a cursor and no count.
- The products of a conversation link to the product page of the panel, not of the shop; the `slug` of the answer is not used.
- The cost of the chart has no line of its own for the previous period; `series` gives none.
- The tools and an unknown language are shown as the API names them (`search_products`, …).
- The mock asks no model: a test question gets a canned answer from the mock's own products and settings, with made-up tokens. `db.chatbot.configured = false` and `db.chatbot.failNext = "<reason>"` play the two failures.
