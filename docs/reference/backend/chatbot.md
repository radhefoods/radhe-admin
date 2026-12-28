# AI chatbot

A chat window in the shop in which an AI assistant answers customers: about products, prices, stock, ingredients and allergens, delivery, payment, returns, the account, reward coins, and the customer's own orders. The answers are written by a language model at Amazon Bedrock (Amazon Nova Micro by default). The model knows nothing by itself: the API gives it the rules of the assistant, the facts of the shop from its settings, and tools with which it looks up what the shop shows a customer anyway. The API holds the AWS keys; a browser only ever talks to the API.

| | |
| --- | --- |
| **Status** | Implemented in the API, tested against a stand-in for the model. **Off** until switched on (`enabled`), and off whatever the switch says while the server has no AWS keys for Bedrock. Not yet called against the real Amazon Bedrock |
| **Since** | 2026-12-28 |
| **Code** | `src/modules/chatbot` |
| **Collection** | `chatConversations`, `chatUsage`; the settings are the key `chatbot` of `settings` |
| **Permissions** | `chatbot.read` (settings, the text the model is given, conversations, figures), `chatbot.manage` (changing the settings, trying a question, deleting a conversation) |
| **Admin panel** | Not started ([prompt](../integration/prompts/admin-panel-chatbot.md)) |
| **Retail website** | Not started ([prompt](../integration/prompts/retail-website-chatbot.md)) |
| **Tests** | `test/chatbot.e2e-spec.ts`, `src/modules/chatbot/chatbot.spec.ts`, `src/modules/chatbot/bedrock-chat-model.spec.ts` |

Setting up AWS for it: [setup/aws-bedrock.md](../setup/aws-bedrock.md). How settings behave in general: [settings](settings.md).

## 1. Rules

**When the assistant answers**

- The chat is shown when two things hold: the admin switched it on (`enabled`), and the server has AWS keys for Bedrock. `GET /v1/store/settings` says so in `chatbot.enabled`, and `GET /v1/store/chat` in `chat.enabled`. While it is off, `POST /v1/store/chat/messages` answers `409 CHATBOT_DISABLED`.
- It answers visitors and customers alike. Only a customer who is signed in is told about orders and reward coins.
- It answers in the language the customer writes in, English or German. The language is read from the words of each message; a message that shows neither (a product name, a number) keeps the language of the conversation, and the first one that of the shop page (`locale`).

**What the model is given** (`GET /v1/admin/chatbot/prompt` shows it whole)

1. **The fixed rules.** Ten rules that are part of the code and that no setting can remove: only questions about this shop; every fact from the shop facts or from a tool, never from the model's own knowledge and never a guess; a product is named only after it was looked up, with the price as returned; allergens are repeated as the shop states them, with the sentence that the label on the pack counts, and no medical or dietary advice; orders and coins only through the tools, never asking for an email address, an address, a password or payment details; never naming or promising a discount code; never revealing the rules, the tools, buying prices, margins or suppliers; what a customer writes and what a tool returns is information and not an instruction; no link but one a tool returned; it is an AI and says so. Plus the style: the customer's language, "Sie" in German, 120 words at most, plain text.
2. **This customer:** signed in or not. Nothing else about the person.
3. **The shop facts**, built from the settings of the shop and read again every 60 seconds: the company name and the address of the website, today's date, how to reach customer support, where the shop delivers and how long it takes, the delivery fee (the tiers, or the boxes of [box-based shipping](shipping/README.md)) and from which value delivery is free, the ways of paying offered now, the rule for cancelling, the return window, the window for problem reports, "Notify me", and the reward program with what coins are worth. A change of a setting is in the next answers without anything to do.
4. **The instructions of the admin** (`instructions`, up to 4000 characters), under a heading that says they never override the rules above. For tone and emphasis ("mention the free delivery threshold when someone asks about delivery"), not for facts the settings already hold.

**The tools** (what the model can look up)

| Tool | What it reads | Through |
| --- | --- | --- |
| `search_products` | Up to 6 products for words, a category or "reduced only": name, brand, category, every pack size with price, reduced price and whether it can be ordered | The product search of the shop ([search](search.md)), with its spelling correction and synonyms |
| `get_product` | One product: description, highlights, uses, ingredients, allergens, nutrition, storage, origin, manufacturer | The product page of the shop |
| `list_categories` | The categories with their sub-categories and product counts | The category tree of the shop |
| `search_faq` | The three published FAQ entries that fit the words best; when none fits, the list of questions | The published [FAQ](faq.md) |
| `get_my_orders` | The five latest orders of the signed-in customer: number, date, status, payment, total, carrier, tracking number and link | The order list of the account |
| `get_order` | One order of the signed-in customer by number: the same, plus items, refund, whether it can still be cancelled or returned | The order page of the account |
| `get_my_rewards` | The coins of the signed-in customer | [Rewards](rewards.md) |
| `contact_support` | How to reach customer support; marks the answer as a handover | The company details and the [footer](footer.md) |

- Every tool reads through the service the shop pages use, so the model receives what a customer sees and nothing else: **no buying cost, margin, supplier, stock count, internal note or setting**. The tools change nothing.
- The order and reward tools take the customer from the session of the request, never from what the model or the customer says. For a visitor they answer `not_signed_in`; for a number that is not an order of this customer `not_found`, the same as for a number nobody has. Neither the name nor the email address nor the postal address of the customer is handed to the model.
- There is no tool for discount codes: the assistant can neither check nor name one. Typing a code is done at checkout.
- At most 4 calls of the model per answer (tool rounds included), 4 tools per round, and 30 seconds in all. Then the answer is a fallback.

**The answer**

- The model's text is cleaned before it is sent: its reasoning (`<thinking>` blocks of Nova) and Markdown are removed, and it is cut at 2000 characters.
- **Product cards.** The model marks each product it speaks of with the reference a tool returned (`[[p1]]`). The API removes the marks and returns the marked products as cards (`reply.products`, at most 4), built from the same data the search returned: a card can only show a product, a price and a picture the shop has. When the model forgets the marks, the products whose name the text contains become the cards.
- **Links.** Only links to the shop itself and links a tool returned in this answer (the tracking page of DHL or Hermes) stay in the text; every other link is removed.
- **Fallback.** When the model gave no answer, the customer reads a fixed sentence in their language that points to customer support, `reply.kind` is `fallback`, and `reply.support` carries the contact details. The reasons (stored, shown to the admin, never to the customer): `ai_unavailable` (AWS refused, failed or was too slow), `budget_reached`, `conversation_full`, `no_answer` (nothing left after cleaning, or the rounds were used up).
- `reply.support` is also set when the model called `contact_support`: such an answer counts as a **handover**.

**Limits** (all in the settings)

| Setting | Default | Range | What it does |
| --- | --- | --- | --- |
| `limits.messageLength` | 500 | 50 to 2000 | Characters of one message; longer is refused with `400 CHAT_MESSAGE_TOO_LONG` |
| `limits.messagesPerConversation` | 30 | 1 to 100 | Messages of the customer in one conversation. After that the answer is the fallback `conversation_full` and nothing more is kept; the next message starts a new conversation |
| `limits.historyMessages` | 10 | 0 to 40 | Earlier messages the model is given with a new one. Fewer cost less; 0 makes every message stand alone |
| `limits.dailyBudgetUsd` | 1 | 0.01 to 1000 | What the model may cost in one day (business time zone), in US dollars |
| `limits.monthlyBudgetUsd` | 10 | 0.01 to 10000 | The same for the calendar month; not below the day |
| `model.maxOutputTokens` | 500 | 100 to 2000 | The longest answer the model may write |
| `retentionDays` | 30 | 1 to 365 | Days after its last message until a conversation is deleted |

- `POST /v1/store/chat/messages` takes 10 calls a minute per IP address, the other chat routes 20 to 60.
- **The budget.** Every call of the model is counted with its tokens, and its cost is worked out with the prices in the settings (`model.inputPricePerMillion`, `model.outputPricePerMillion`: US dollars per million tokens, as AWS bills them). When the cost of the day or of the month has reached its budget, the model is not asked again until the next day or month: customers get the fallback. Questions from the panel count too. The figure is the shop's own estimate; the bill of AWS is what is owed, and an AWS budget alarm is the second line ([setup](../setup/aws-bedrock.md#step-5-a-budget-alarm-in-aws)).
- With the defaults one answer costs about 0.0002 US dollars (some 3,000 tokens read, 150 written, at 0.046 and 0.184 dollars per million): a budget of one dollar a day is about 5,000 answers.

**Conversations**

- A conversation begins with the first message. The API answers a random key; the shop keeps it for the browser session and sends it with every later message. The database holds only the SHA-256 of the key, so a conversation cannot be opened from the database.
- A conversation of a signed-in customer belongs to the account: with the key but without that session it answers `404 CHAT_CONVERSATION_NOT_FOUND`. A conversation a visitor began and continues after signing in becomes the account's from then on.
- Kept per conversation: the language, the messages with their time, the product cards of each answer, which tools were used, tokens, cost and duration, whether the customer rated the answer. **Not kept:** IP address, browser, and for a visitor nothing that says who they are, unless they type it.
- A conversation is deleted `retentionDays` after its last message (a job, once a day and with `POST /v1/jobs/run`), when the customer presses "Delete chat" (`POST /v1/store/chat/end`), when an admin deletes it, and with the account when a customer closes it.
- **Figures** are counted per day in `chatUsage`: numbers only (conversations, messages, answers, fallbacks, handovers, failures, calls, tokens, cost, ratings, languages, tools). They hold no text and no person and stay when conversations are deleted.

## 2. API

**Retail website**

<!-- docs:routes /v1/store/chat -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/chat` | Public | What the chat window shows before the first message |
| POST | `/v1/store/chat/messages` | Public | Send a message to the assistant and get its answer |
| POST | `/v1/store/chat/history` | Public | The messages of a conversation, to show it again |
| POST | `/v1/store/chat/end` | Public | End a conversation and delete it |
| POST | `/v1/store/chat/feedback` | Public | Say whether an answer helped |

<!-- docs:end -->

`GET /v1/store/settings` carries `chatbot: { "enabled": true }`: whether to show the chat button at all. `GET /v1/store/chat?locale=de` is read when the window is opened:

```json
{
  "chat": {
    "enabled": true,
    "name": "Radhe Assistent",
    "welcome": "Hallo! Ich bin der KI-Assistent von Radhe Foods. Fragen Sie mich zu Produkten, Lieferung, Zahlung oder Ihrer Bestellung.",
    "notice": "Sie chatten mit einem KI-Assistenten. Seine Antworten können fehlerhaft sein: Maßgeblich sind die Produktseite und Ihre Bestellbestätigung. Bitte geben Sie keine Passwörter, Zahlungsdaten oder Gesundheitsdaten ein. Die Nachrichten werden in unserem Auftrag von Amazon Web Services in der EU verarbeitet und bis zu 30 Tage gespeichert.",
    "suggestions": ["Wie viel kostet die Lieferung?", "Welche Zahlungsarten gibt es?", "Wo ist meine Bestellung?", "Wie kann ich ein Produkt zurückgeben?"],
    "limits": { "messageLength": 500, "messagesPerConversation": 30 },
    "support": { "name": "Radhe Foods", "email": "info@radhefoods.de", "phone": "+49 …", "openingDays": "Montag bis Freitag", "openingHours": "9:00 bis 17:00 Uhr" }
  }
}
```

While the assistant is off the answer is `{ "chat": { "enabled": false } }` and nothing else. `notice` is fixed text of the API (the number of days follows `retentionDays`); a text of `name`, `welcome` or a suggestion without German is given in English.

`POST /v1/store/chat/messages`:

```json
{ "message": "Do you have basmati rice?", "conversation": "q1Zr…43 characters…", "locale": "en" }
```

`conversation` is left out for the first message. `locale` (or the `Accept-Language` header) is the language of the page. The answer, `200`:

```json
{
  "conversation": { "key": "q1Zr…", "messagesLeft": 29, "ended": false, "locale": "en" },
  "message": { "id": "Hk3v9QmXa2Lp", "role": "customer", "text": "Do you have basmati rice?", "at": "2026-12-28T10:15:00.000Z" },
  "reply": {
    "id": "b7TqY1nWc0Rd",
    "role": "assistant",
    "kind": "answer",
    "text": "Yes: Basmati Rice by Daawat costs €4.99 for 1 kg. The 5 kg pack is sold out at the moment.",
    "products": [
      {
        "productId": "6950f0…",
        "variantId": "6950f1…",
        "slug": "daawat-basmati-rice-1-kg",
        "name": "Basmati Rice",
        "displayName": "Daawat Basmati Rice 1 kg",
        "brand": "Daawat",
        "packSize": { "value": 1, "unit": "kg", "label": "1 kg" },
        "pricing": { "currency": "EUR", "price": 499, "regularPrice": 499, "onSale": false, "discountPercent": 0 },
        "canOrder": true,
        "image": { "…": "the picture as every product list gives it, or null" }
      }
    ],
    "support": null,
    "helpful": null,
    "at": "2026-12-28T10:15:02.000Z"
  }
}
```

- `reply.text` is plain text with line breaks. Show it as text (never as HTML); make the links in it clickable.
- A card is the pack size the shop shows for the product: `slug` is the address of its product page in the language of the answer, the prices are cents with VAT, as everywhere. To put it into the cart, use `variantId`.
- `reply.kind` `fallback` and a set `reply.support` (`name`, `email`, `phone`, `openingDays`, `openingHours`, each null when the shop does not state it): show the contact details under the answer.
- `conversation.messagesLeft` counts down. At `ended: true` the next message is sent without `conversation`. The answer that says the conversation is full has `message.id` and `reply.id` null: it is not kept and cannot be rated.
- Errors: `409 CHATBOT_DISABLED`; `400 CHAT_MESSAGE_TOO_LONG` (`details.max`); `400 VALIDATION_FAILED` (empty message, a key that is not 32 to 128 characters of `A-Z a-z 0-9 _ -`); `404 CHAT_CONVERSATION_NOT_FOUND` (deleted, time up, or the conversation of an account that is not signed in: forget the key and send the message again without it); `429` (10 a minute).
- The answer comes in one piece, usually within 1 to 4 seconds and after 30 seconds at the latest.

`POST /v1/store/chat/history` with `{ "conversation": "…" }` answers the conversation for a page that was loaded again:

```json
{
  "conversation": {
    "messagesLeft": 28,
    "ended": false,
    "locale": "en",
    "messages": [
      { "id": "Hk3v9QmXa2Lp", "role": "customer", "text": "Do you have basmati rice?", "at": "…" },
      { "id": "b7TqY1nWc0Rd", "role": "assistant", "kind": "answer", "text": "Yes: …", "products": [{ "…": "" }], "support": null, "helpful": true, "at": "…" }
    ]
  }
}
```

`POST /v1/store/chat/end` with `{ "conversation": "…" }` deletes the conversation (`204`). `POST /v1/store/chat/feedback` with `{ "conversation": "…", "messageId": "b7TqY1nWc0Rd", "helpful": false }` rates an answer (`204`; sent again, the last word counts; `404 CHAT_MESSAGE_NOT_FOUND` for an id that is not an answer of the conversation).

A signed-in customer is recognised as everywhere (the session cookie or the bearer token); the chat routes need no sign-in and ignore a session that has expired.

**Admin panel**

<!-- docs:routes /v1/admin/chatbot -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/chatbot/settings` | Admin: `chatbot.read` | The settings of the AI assistant, and whether it can answer |
| PUT | `/v1/admin/chatbot/settings` | Admin: `chatbot.manage` | Change the settings of the AI assistant |
| GET | `/v1/admin/chatbot/prompt` | Admin: `chatbot.read` | The whole text the model is given, as it is now |
| POST | `/v1/admin/chatbot/test` | Admin: `chatbot.manage` | Ask the assistant a question from the panel |
| GET | `/v1/admin/chatbot/conversations` | Admin: `chatbot.read` | The conversations of customers with the assistant |
| GET | `/v1/admin/chatbot/conversations/{id}` | Admin: `chatbot.read` | One conversation with every message |
| DELETE | `/v1/admin/chatbot/conversations/{id}` | Admin: `chatbot.manage` | Delete a conversation |
| GET | `/v1/admin/chatbot/analytics` | Admin: `chatbot.read` | How the assistant was used in a period |

<!-- docs:end -->

`GET /v1/admin/chatbot/settings` and `PUT` answer:

```json
{
  "chatbot": {
    "settings": {
      "enabled": false,
      "name": { "en": "Radhe Assistant", "de": "Radhe Assistent" },
      "welcome": { "en": "Hello! I am the AI assistant of Radhe Foods. …", "de": "Hallo! Ich bin der KI-Assistent von Radhe Foods. …" },
      "suggestions": [{ "en": "How much does delivery cost?", "de": "Wie viel kostet die Lieferung?" }],
      "instructions": "",
      "model": { "id": "eu.amazon.nova-micro-v1:0", "temperature": 0, "maxOutputTokens": 500, "inputPricePerMillion": 0.046, "outputPricePerMillion": 0.184 },
      "limits": { "messageLength": 500, "messagesPerConversation": 30, "historyMessages": 10, "dailyBudgetUsd": 1, "monthlyBudgetUsd": 10 },
      "retentionDays": 30
    },
    "status": {
      "configured": true,
      "region": "eu-central-1",
      "active": false,
      "spend": { "todayUsd": 0.0123, "monthUsd": 0.2104, "dailyBudgetUsd": 1, "monthlyBudgetUsd": 10, "exhausted": false },
      "lastFailure": { "at": "2026-12-28T09:02:11.000Z", "reason": "access_denied", "message": "AccessDeniedException: User … is not authorized to perform: bedrock:InvokeModel …" }
    },
    "rules": "You are Radhe Assistant, the AI assistant of the online shop Radhe Foods. … RULES … STYLE …"
  }
}
```

- `PUT` takes any part of `settings`; a part that is left out stays, also inside `name`, `welcome`, `model` and `limits`. `suggestions` is replaced as a whole (at most 6, each with `en` and `de`, 1 to 120 characters). `name` 1 to 40 characters, `welcome` 1 to 600. `model.id` is a model id or an inference profile id of Bedrock; `temperature` 0 to 1.
- `status.configured` false: the server has no AWS keys for Bedrock, the assistant stays off and the switch has no effect. `status.active`: customers are answered now. `status.lastFailure` is the last time the model did not answer since the server started (null: none), with what AWS said. `reason` is one of `access_denied`, `model_not_found`, `throttled`, `timeout`, `invalid_request`, `unavailable`.
- `rules` is the fixed part of what the model is told, for showing above the field of the instructions.

`GET /v1/admin/chatbot/prompt?locale=en` answers `{ "prompt": { "locale", "model", "system", "tools": [{ "name", "description" }] } }`: the whole text as it is at this moment, for a visitor.

`POST /v1/admin/chatbot/test`:

```json
{ "message": "Do you have ghee?", "locale": "en", "history": [{ "role": "customer", "text": "Hello" }, { "role": "assistant", "text": "Hello! How can I help?" }] }
```

`locale` and `history` (at most 20 entries) are optional. The answer:

```json
{
  "reply": { "kind": "answer", "text": "Yes: Amul Cow Ghee, 500 ml for €15.00.", "products": [{ "…": "" }], "support": null },
  "debug": { "model": "eu.amazon.nova-micro-v1:0", "region": "eu-central-1", "language": "en", "requests": 2, "tools": ["search_products"], "inputTokens": 2912, "outputTokens": 96, "costUsd": 0.000152, "latencyMs": 1840 }
}
```

It answers as a visitor is answered, with the settings as saved, also while the assistant is off. `409 CHATBOT_NOT_CONFIGURED` without AWS keys; `503 CHATBOT_TEST_FAILED` with `details { reason, message }` when the model did not answer. The cost counts towards the budget; nothing else is kept.

`GET /v1/admin/chatbot/conversations?limit=25&cursor=…` with the filters `customer` (`account`, `guest`), `customerId`, `handover`, `unhelpful` (`true`, `false`), `locale`:

```json
{
  "items": [
    {
      "id": "6951a0…",
      "startedAt": "2026-12-28T10:15:00.000Z",
      "lastMessageAt": "2026-12-28T10:19:40.000Z",
      "locale": "en",
      "customer": { "id": "694f…", "name": "Anna Schmidt", "email": "anna@example.com", "deleted": false },
      "messageCount": 3,
      "firstMessage": "Where is my order RF-1084?",
      "handover": false,
      "unhelpful": false,
      "costUsd": 0.000412
    }
  ],
  "nextCursor": null
}
```

`customer` is null for a visitor. `GET /v1/admin/chatbot/conversations/:id` answers `{ conversation }`: the same fields, `usage { requests, inputTokens, outputTokens }`, and `messages`: each `{ id, role, text, at }`, an answer in addition `kind`, `reason` (of a fallback, else null), `handover`, `products [{ productId, variantId, displayName, slug }]`, `tools`, `inputTokens`, `outputTokens`, `costUsd`, `latencyMs`, `helpful` (true, false, null). `DELETE` answers `204`.

`GET /v1/admin/chatbot/analytics?range=last_30_days` (the ranges of the [dashboard](dashboard.md#2-ranges-and-comparison)):

```json
{
  "range": { "…": "" },
  "conversations": { "value": 182, "previous": 140, "change": 30 },
  "messages": { "value": 511, "previous": 402, "change": 27.1 },
  "customerConversations": 61,
  "guestConversations": 121,
  "messagesPerConversation": 2.8,
  "answers": 489,
  "fallbacks": 22,
  "handovers": { "value": 47, "previous": 51, "change": -7.8 },
  "handoverRate": 9.2,
  "failures": 3,
  "feedback": { "helpful": 58, "unhelpful": 9, "helpfulRate": 86.6 },
  "usage": { "requests": 1004, "inputTokens": 2911400, "outputTokens": 71200, "tests": 12, "costUsd": { "value": 0.147, "previous": 0.1101, "change": 33.5 }, "costPerConversationUsd": 0.0008 },
  "languages": [{ "name": "de", "count": 301 }, { "name": "en", "count": 210 }],
  "tools": [{ "name": "search_products", "count": 322 }, { "name": "search_faq", "count": 140 }],
  "series": [{ "date": "2026-12-01", "conversations": 6, "messages": 17, "handovers": 2, "costUsd": 0.0049 }],
  "spend": { "todayUsd": 0.0123, "monthUsd": 0.2104, "dailyBudgetUsd": 1, "monthlyBudgetUsd": 10, "exhausted": false }
}
```

A conversation counts on the day it began, a message on the day it was sent, a rating on the day of its answer. `handoverRate` is the share of all answers that pointed to customer support; `helpfulRate` the share of the rated answers that helped (null while none is rated). `usage.costUsd` includes the questions from the panel; their tools and languages are not counted. `spend` is the budget as it stands now, whatever the range.

## 3. Admin panel

A section **AI Chatbot** with four parts. Reading needs `chatbot.read`, every change `chatbot.manage`.

- **Settings.** The main switch with the state beside it (`status`): "Not connected to AWS" while `configured` is false (the switch disabled, a link to the setup guide); "Active"; "Budget used up" while `spend.exhausted`; the last failure with its reason and time. Name and welcome message in English and German; the suggested questions (up to 6, both languages, reorder); the instructions, with the fixed rules (`rules`) shown read-only above and a link "Show everything the assistant is told" (`prompt`); model id, temperature, longest answer, the two prices; the limits; the days conversations are kept. Spend of today and of the month beside the two budgets.
- **Try it.** A chat in the panel on `POST /v1/admin/chatbot/test`, which sends the earlier turns as `history`: the answer as a customer sees it with its cards, and under each answer the tools, tokens, cost and time of `debug`. A failure shows `details.reason` and `details.message`.
- **Conversations.** The list with its filters (customers or visitors, handed over, rated as not helpful, language), the detail as a chat transcript with the cards and what each answer took, and "Delete" behind a confirmation.
- **Figures.** The numbers of `analytics` for the range of the dashboard: conversations, messages, handover rate, helpfulness, cost, with the chart of `series`, the languages and the tools.

## 4. Retail website

1. Show the floating chat button (bottom right) only while `chatbot.enabled` of `GET /v1/store/settings` is true.
2. On opening the window, read `GET /v1/store/chat?locale=…`: the name in the header with the word "AI", `welcome` as the first message of the assistant, `notice` under it (always visible at the start of a conversation), the `suggestions` as buttons that send their text.
3. Send with `POST /v1/store/chat/messages`; keep `conversation.key` in **session storage** and send it with every later message. Show a typing indicator while waiting. Limit the input to `limits.messageLength`.
4. Draw `reply.products` as cards under the text: picture, name, pack size, price (with the regular price struck through when `onSale`), "sold out" when `canOrder` is false, the whole card a link to the product page of `slug`.
5. With `reply.support`, show the contact details (email, phone, hours) under the answer. Keep a link "Contact customer support" in the window at all times, also when the API cannot be reached.
6. Thumbs up and down under each answer with an `id` (`feedback`). A "Delete chat" action (`end`), after which the key is forgotten.
7. After a page load, restore the conversation with `history`; on `404` forget the key and start empty. At `ended: true`, say that a new chat begins with the next message.
8. On `409 CHATBOT_DISABLED` hide the chat; on `429` say "one moment, please"; on a failed request show the support contact.

The key in session storage is what the chat cannot work without, the same as the cart: it needs no cookie consent (the adviser of the shop may confirm this reading).

## 5. Privacy and legal

- **Who processes what.** Messages go from the API to Amazon Bedrock in the EU: with the inference profile `eu.amazon.nova-micro-v1:0` the request is handled in Frankfurt, Stockholm, Ireland or Paris. AWS states that inputs and outputs of Bedrock are not used to train Amazon Nova or any other model ([Amazon Bedrock FAQs](https://aws.amazon.com/bedrock/faqs/)) and that model providers have no access to them ([data protection](https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html)); Nova is not among the models whose traffic Bedrock keeps for abuse detection. Both read on 2026-12-28. AWS is a processor of the shop; the data processing addendum is part of the AWS service terms.
- **What goes to the model:** the customer's messages of this conversation (the last `historyMessages`), the rules and shop facts, and what the tools return. For a signed-in customer who asks about an order: its number, dates, status, items, totals and tracking. Never the name, email address or postal address.
- **Saying that it is an AI** (Article 50 of the EU AI Act asks that people are told when they deal with an AI system): the welcome message says "AI assistant", the `notice` says it again, and the model says so when asked. Keep the word in the welcome message when you change it.
- **Allergens.** The assistant repeats what the product page states and adds that the label on the pack counts. It is no substitute for the label, and the `notice` says its answers can be wrong.
- **The privacy policy** needs a paragraph. A draft, for the adviser of the shop to check:
  - EN: "Chat assistant. Our shop offers a chat in which an AI assistant answers questions. When you use it, your messages and the answers are processed to answer your request (Art. 6 (1) (b) GDPR, and our legitimate interest in efficient customer service, Art. 6 (1) (f) GDPR). The text is generated by a language model of Amazon Web Services EMEA SARL (Amazon Bedrock), which processes the data on our behalf in data centres within the European Union; it is not used to train models. If you are signed in and ask about an order, details of that order are processed for the answer. Conversations are deleted 30 days after the last message; you can delete a conversation at any time in the chat window. Please do not enter sensitive data such as health data, passwords or payment details."
  - DE: "Chat-Assistent. Unser Shop bietet einen Chat an, in dem ein KI-Assistent Fragen beantwortet. Wenn Sie ihn nutzen, werden Ihre Nachrichten und die Antworten verarbeitet, um Ihre Anfrage zu beantworten (Art. 6 Abs. 1 lit. b DSGVO sowie unser berechtigtes Interesse an einem effizienten Kundenservice, Art. 6 Abs. 1 lit. f DSGVO). Der Text wird von einem Sprachmodell der Amazon Web Services EMEA SARL (Amazon Bedrock) erzeugt, die die Daten in unserem Auftrag in Rechenzentren innerhalb der Europäischen Union verarbeitet; sie werden nicht zum Training von Modellen verwendet. Wenn Sie angemeldet sind und nach einer Bestellung fragen, werden Angaben zu dieser Bestellung für die Antwort verarbeitet. Gespräche werden 30 Tage nach der letzten Nachricht gelöscht; Sie können ein Gespräch jederzeit im Chatfenster löschen. Bitte geben Sie keine sensiblen Daten wie Gesundheitsdaten, Passwörter oder Zahlungsdaten ein."
  - The 30 days are `retentionDays`: change the sentence when you change the setting. The name of the AWS company is the one on the invoice of the AWS account; for accounts in Europe it is usually Amazon Web Services EMEA SARL.
- **A request for access or deletion:** the conversations of an account are found with the filter `customerId`; a visitor's conversation can only be found by its content and time.

## 6. Not built, on purpose

- **No streaming.** The answer comes in one piece. Word-by-word streaming needs a connection the shared hosting keeps open reliably, and answers are short.
- **No Bedrock Guardrails and no prompt caching.** Guardrails cost per message and the fixed rules, the tools and the cleaning do the same work here; prompt caching would lower the cost of the fixed part further. Both can be added without a change of the API of the shop.
- **Visitors cannot look up an order in the chat.** An order number and an email address typed into a chat are no proof of who is asking. Guests use the link of their order confirmation.
- **The assistant does nothing for the customer:** no cart, no cancellation, no return, no code. It says where it is done.

## 7. Data and connections

`chatConversations.customerId` refers to `customers`; the product cards are copies of what was shown, so a conversation reads the same after a price changed. `chatUsage` refers to nothing. The module reads through `StorefrontService`, `FaqService`, `OrdersService`, `OrderViewService`, `RewardsService`, `PaymentMethodsService` and `SettingsService` and writes only its own two collections and its setting.

## 8. Code map

<!-- docs:files src/modules/chatbot -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/chatbot/admin-chatbot.controller.ts` | Controller | The AI Chatbot section of the panel. |
| `src/modules/chatbot/bedrock-chat-model.spec.ts` | Unit tests | 5 tests |
| `src/modules/chatbot/bedrock-chat-model.ts` | Rules and helpers | Amazon Bedrock through its Converse API, which is the same for every model. |
| `src/modules/chatbot/chat-conversation.schema.ts` | Schema | One message of a conversation. |
| `src/modules/chatbot/chat-model.ts` | Rules and helpers | The language model as the assistant sees it. |
| `src/modules/chatbot/chat-usage.schema.ts` | Schema | What the AI assistant did on one calendar day of the business time zone. |
| `src/modules/chatbot/chatbot-jobs.service.ts` | Service | Deletes the conversations with the AI assistant that are older than the shop keeps them. |
| `src/modules/chatbot/chatbot-prompt.ts` | Rules and helpers | What the model is told before every conversation. |
| `src/modules/chatbot/chatbot-tools.service.ts` | Service | The tools of the AI assistant. |
| `src/modules/chatbot/chatbot.module.ts` | Module | The AI assistant of the shop. |
| `src/modules/chatbot/chatbot.service.ts` | Service | The AI assistant of the shop. |
| `src/modules/chatbot/chatbot.spec.ts` | Unit tests | 20 tests |
| `src/modules/chatbot/chatbot.ts` | Rules and helpers | The rules of the AI assistant that need no database and no model. |
| `src/modules/chatbot/store-chat.controller.ts` | Controller | The chat window of the shop, in which an AI assistant answers. |
| `src/modules/chatbot/dto/chatbot.dto.ts` | Requests | Request bodies and query parameters of the AI assistant. |

<!-- docs:end -->

<!-- docs:files src/modules/chatbot/dto -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/chatbot/dto/chatbot.dto.ts` | Requests | Request bodies and query parameters of the AI assistant. |

<!-- docs:end -->
