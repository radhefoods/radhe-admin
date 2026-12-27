# Accessibility of the shop and the accessibility statement

What the law asks of the online shop for people with disabilities, what an audit of the live shop found on 26 December 2026, what the backend contributes, and what the website has to change. The statement itself (Erklärung zur Barrierefreiheit) is a legal page of the type `accessibility`, written and versioned like every legal text.

| | |
| --- | --- |
| **Status** | Backend: implemented (the legal page type, the text alternatives of pictures, accessible emails). The statement is saved in the shop as a draft (version 1, 27 December 2026) and waits for the owner's review and publication. The website has open points (section 3) |
| **Since** | The audit and the statement: 2026-12-26 |
| **Code** | `src/modules/legal` (the page), `src/modules/banners` (`image.alt`), `src/mail/templates/layout.ts` (the emails) |
| **Collection** | `legalDocuments` (type `accessibility`) |
| **Permissions** | `legal.read`, `legal.manage` |
| **Admin panel** | The page type `accessibility` and the descriptions of the banner pictures ([prompt](../integration/prompts/admin-panel-compliance-2026-12-26.md)) |
| **Retail website** | The fixes of section 3 ([prompt](../integration/prompts/retail-website-compliance-2026-12-26.md)) |
| **Tests** | `test/legal-pages.e2e-spec.ts`, `src/mail/templates/layout.spec.ts` |

The page and its versions are in [legal pages](legal-pages.md); the pictures of the homepage in [banners](banners.md).

## 1. The law

Read on 2026-12-26 at gesetze-im-internet.de (BFSG, BFSGV) and on the site of the market surveillance authority. Not legal advice.

| Rule | What it says | For Radhe Foods |
| --- | --- | --- |
| § 1 (3) Nr. 5 BFSG | Services in electronic commerce offered to consumers after 28 June 2025 must be accessible | The online shop is such a service: searching, ordering, paying, the account |
| § 2 Nr. 17, § 3 (3) BFSG | A micro-enterprise (fewer than 10 employees **and** at most 2 million euros of yearly turnover or balance sheet total) that offers services is exempt | **Radhe Foods is a micro-enterprise** (the owner, 27 December 2026). The law does not oblige it, and the statement is voluntary and says so. The work is still worth doing, and the duty begins as soon as one limit is passed: then the first paragraphs of the statement change with a new version |
| § 3 (1) BFSG, §§ 12, 13, 19 BFSGV | The service must be perceivable, operable, understandable and robust, including the functions for identification, signing and paying | The measure is EN 301 549, which refers to WCAG 2.1 level AA for websites |
| § 14 BFSG, Annex 3 | The provider states, in its terms or in another clearly noticeable way, a description of the service, how it is carried out, how it meets the requirements, and the market surveillance authority | The accessibility statement, reachable from the footer of every page |
| § 17 BFSG | No duty where it would be a disproportionate burden; this must be assessed, documented and told to the authority | Not relied on |
| § 21 BFSGV | Information about the service is available through more than one sense, findable and understandable | The statement is an ordinary HTML page in German and English |
| § 37 BFSG | Fines up to 100,000 euros for an infringement | |

The authority is the Marktüberwachungsstelle der Länder für die Barrierefreiheit von Produkten und Dienstleistungen (MLBF), Magdeburg; its address is in the statement.

## 2. The audit of 26 December 2026

**How.** The server-rendered HTML of 22 kinds of page of `www.radhefoods.de` was fetched in German and English (homepage, categories, a category, products, a product, cart, account, checkout, wishlist, FAQ, blog, reviews, about us, how it works, delivery and payment, withdraw from contract, the legal pages, forgot password) and checked by a script for: the language of the page, the title, a skip link, landmarks, the order of headings, labels of form fields, text alternatives, names of buttons and links, and the use of `aria` attributes. The colours of the style sheet were measured against each other for contrast. The emails of the API were checked the same way. Nothing was written to the shop.

**Not tested**, because it cannot be done from outside without a browser and assistive technology: a walk through the whole purchase with the keyboard alone, a screen reader (NVDA, VoiceOver, TalkBack), 200 % zoom and reflow at 320 px, where the focus goes after a dialog or an error, time limits, and the payment page of Stripe. These are open (section 5).

**What is in order** on every page checked: `lang`, a title, a skip link, the regions `header`, `nav`, `main`, `footer`; labels on every form field; a text alternative on every picture; names on icon buttons; a visible focus outline (3 px); less motion with `prefers-reduced-motion`; support for `forced-colors`; live regions for changes. Every pair of text colour and background reaches 4.5 : 1.

**What is not** (WCAG 2.1 success criterion in brackets):

| # | Finding | Where | Criterion |
| --- | --- | --- | --- |
| 1 | The pictures of the homepage carousel contain text ("Merry Christmas", "More than 2,500 products") but had an empty text alternative. **Closed on 27 December 2026**: the four live banners carry a description in English and German (`image.alt`), and the live homepage shows it as the `alt` of each picture in both languages | Homepage | 1.1.1 Non-text content (A) |
| 2 | The carousel changes by itself every 6 seconds and stops only under the pointer, with the focus inside, with reduced motion or in a hidden tab. There is no button to pause it | Homepage | 2.2.2 Pause, stop, hide (A) |
| 3 | The border of form fields (`#c6d4c5` on white) has a contrast of 1.54 : 1; a field must be told from its surroundings at 3 : 1 | Every form | 1.4.11 Non-text contrast (AA) |
| 4 | Two `<h1>`: the title of the page and the first heading of the legal text | Privacy policy, terms | 1.3.1 Info and relationships (A), 2.4.6 (AA) |
| 5 | No `<h1>` in the server-rendered HTML | Account | 1.3.1, 2.4.6 |
| 6 | A counter in a lighter tint of the secondary text colour falls below 4.5 : 1 | Text fields with a counter | 1.4.3 Contrast (AA) |
| 7 | Brand names and badges in 11 px | Product cards | Not a failure of a criterion; hard to read, and to be checked at 200 % zoom (1.4.4) |
| 8 | Text as part of a picture in the banners | Homepage | 1.4.5 Images of text (AA): allowed for a logo, otherwise real text is better |
| 9 | Invoices, credit notes and packing lists as PDF are not tagged | Emails, account | EN 301 549 chapter 10. The same facts are in the order email and in the account |

Two findings of the audit that are not about accessibility are in [withdrawals](withdrawals.md#6-going-live) (the form of the website opens the email program instead of calling the API) and in section 5 (the imprint).

## 3. What the website changes

The complete list with the calls is the [prompt for the retail website](../integration/prompts/retail-website-compliance-2026-12-26.md). In short:

1. Carousel: a visible, focusable button "Pause" / "Play" that stops the rotation for good. The `alt` of each picture already comes from `image.alt` of `GET /v1/store/banners` (seen on the live homepage on 27 December 2026); keep it so.
2. Form fields: a border colour of at least 3 : 1 against the page and the field (`#7f8b81` gives 3.55 on white and 3.25 on the page background).
3. One `<h1>` per page: on legal pages the Markdown of the text starts one level lower, or the page title is not repeated; the account page gets its `<h1>` on the server.
4. The counter in the full secondary text colour; 12 px as the smallest type.
5. Every new page of this release (newsletter confirmation, withdrawal status, the consent boxes) is built to the same rules: a real `<label>` on every box, errors as text tied to the field with `aria-describedby`, the result of a call announced in a live region, the focus moved to the result.
6. The manual tests of section 2, once, with the results noted in the statement.

## 4. What the backend does

- **The statement** is the legal page `accessibility`: draft, publish, version history, compare and download as for every legal text. The shop serves it at `/legal/accessibility` (German: `/legal/barrierefreiheit`); the footer links it already. Until it is published the website shows a built-in fallback text.
- **The text to publish** is in [`docs/integration/legal-texts/accessibility-statement.de.md`](../integration/legal-texts/accessibility-statement.de.md) and [`.en.md`](../integration/legal-texts/accessibility-statement.en.md). It names the open points of section 2 honestly as "partially compliant". On 27 December 2026, on the owner's request, both languages were saved in the shop as **a draft** of the page (version 1, titles "Accessibility Statement" / "Erklärung zur Barrierefreiheit", no admin named as its author because a script wrote it). **Nothing is published**: the owner reviews the draft in Admin → Legal Texts → Accessibility, changes what is needed and publishes. When a point of section 2 is fixed, its line leaves the statement with a new version. The two files stay the source to compare against.
- **Text alternatives**: banners carry `image.alt { en, de }`; product pictures get the product name as their alternative from the website; homepage sections, categories and brands carry their names.
- **Emails**: every email has `lang`, a title, one `<h1>`, layout tables marked `role="presentation"`, alternative texts on pictures, a contrast of at least 4.5 : 1 in light and dark, and a plain-text twin. The new emails of this release (newsletter confirmation, withdrawal accepted and rejected) use the same layout.
- **Words, not colour alone**: every status the API answers has a name, so the frontends never need colour alone to tell one from another.

## 5. Open for the owner

1. Done on 27 December 2026: the owner confirmed that Radhe Foods is a micro-enterprise (§ 2 Nr. 17 BFSG), and the statement says that it is given voluntarily. Watch the two limits (10 employees, 2 million euros).
2. Done on 27 December 2026 on the owner's request: the four live banners have a description in English and German, written straight to the shop. **A new banner needs one too** (Banners → edit → description in both languages): say what the picture shows and repeat the text in it. A banner without one is silent for a screen reader.
3. **Review and publish the draft of the statement** in the panel, after the website fixes are live or as it is (it lists the open points).
4. **The manual tests** with keyboard and screen reader, ideally with people who use them, and a yearly review.
5. **The imprint** of the live shop shows placeholders ("[[…]]", "This page is not complete yet"): no imprint is published in the panel yet. § 5 DDG requires one. The same is true of the withdrawal instruction and the shipping page: only the terms and the privacy policy are published.
6. **Tagged PDFs** for invoices would need another way of making PDFs; not built.

## 6. Where it is in the code

- `src/modules/legal`: the page type `accessibility` ([legal pages](legal-pages.md#code-map)).
- `src/modules/banners`: `image.alt` of a banner ([banners](banners.md)).
- `src/mail/templates/layout.ts`, `src/mail/templates/layout.spec.ts`: the frame of every email and the test that draws each one ([notifications](notifications.md)).
