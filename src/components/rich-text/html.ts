// The HTML a rich text editor of the panel writes: the formatting the API
// keeps and nothing else. The API cleans the text once more; this is what
// keeps the request equal to what is stored. Two texts are written this
// way, and the API cleans each by its own list:
//
//   page   the long description of a category
//          (docs/reference/backend/category-descriptions.md, section 3)
//   email  the body of an email of the composer
//          (docs/reference/backend/email-composer.md, "The text"): no
//          `justify`, no `target` on a link, and pictures that were
//          uploaded to the email

/** Which text an editor writes. */
export type RichTextFormat = "page" | "email";

/** Characters of HTML the API takes per language (7). */
export const RICH_TEXT_MAX_LENGTH = 50_000;

/** From this length on the editor shows the count. */
export const RICH_TEXT_COUNT_FROM = 45_000;

/** The elements that may carry `style="text-align:…"`. */
const ALIGNED = new Set(["p", "h2", "h3", "h4", "th", "td"]);
const ALIGNMENT: Record<RichTextFormat, RegExp> = {
  page: /^(left|center|right|justify)$/,
  email: /^(left|center|right)$/,
};

/** The `width` of a picture: a whole number of pixels, up to four digits. */
const PIXELS = /^[1-9]\d{0,3}$/;

/** The longest description of a picture the API keeps (`alt`). */
export const PICTURE_ALT_MAX_LENGTH = 300;

/** `colspan`, `rowspan`, `start`: a whole number from 1 to 999. */
const SMALL_NUMBER = /^[1-9]\d{0,2}$/;

/** What a link may point to: these schemes, a path of the shop, or `#…`. */
const LINK_SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

/**
 * Whether the API keeps a link with this address: one of the four schemes,
 * or an address without a scheme that does not start with `//`. With any
 * other address the API removes the link and keeps its text.
 */
export function apiKeepsLink(address: string): boolean {
  const href = address.replace(/[\u0000-\u0020]+/g, "");
  if (href === "" || href.startsWith("//")) return false;
  const scheme = SCHEME.exec(href)?.[1];
  return scheme === undefined || LINK_SCHEMES.has(scheme.toLowerCase());
}

/**
 * What is wrong with an address typed into the link dialog, or `null`. The
 * dialog takes what the document lists: a web address, an email address, a
 * telephone number, a path of the shop or a place on the page.
 */
export function linkProblem(
  address: string,
  format: RichTextFormat = "page",
): string | null {
  const href = address.trim();
  if (href === "") return "Enter the address of the link.";
  if (/\s/.test(href)) return "An address has no spaces.";
  const absolute =
    /^https?:\/\/\S/i.test(href) ||
    /^mailto:\S/i.test(href) ||
    /^tel:\S/i.test(href);
  // An email is read outside the shop: a path or a place on a page leads nowhere.
  if (format === "email") {
    return absolute
      ? null
      : "Start the address with https://, http://, mailto: or tel:.";
  }
  const known = absolute || /^\/(?!\/)/.test(href) || /^#\S/.test(href);
  return known
    ? null
    : "Start the address with https://, http://, mailto:, tel:, / for a page of the shop, or # for a place on the page.";
}

/** The attributes of an element that are part of the stored HTML, in order. */
function keptAttributes(
  element: Element,
  format: RichTextFormat,
): [string, string][] {
  const tag = element.tagName.toLowerCase();
  const kept: [string, string][] = [];
  const number = (name: string) => {
    const value = element.getAttribute(name)?.trim();
    // 1 is what the element means without the attribute.
    if (value && value !== "1" && SMALL_NUMBER.test(value)) {
      kept.push([name, value]);
    }
  };
  if (tag === "a") {
    const href = element.getAttribute("href")?.trim();
    if (href) kept.push(["href", href]);
    if (format === "page" && element.getAttribute("target") === "_blank") {
      kept.push(["target", "_blank"]);
    }
  }
  if (tag === "ol") number("start");
  if (tag === "th" || tag === "td") {
    number("colspan");
    number("rowspan");
  }
  if (ALIGNED.has(tag)) {
    const alignment = (element as HTMLElement).style.textAlign;
    if (ALIGNMENT[format].test(alignment)) {
      kept.push(["style", `text-align:${alignment}`]);
    }
  }
  if (tag === "img" && format === "email") {
    const src = element.getAttribute("src")?.trim();
    if (src) kept.push(["src", src]);
    const alt = element.getAttribute("alt");
    if (alt) kept.push(["alt", alt.slice(0, PICTURE_ALT_MAX_LENGTH)]);
    const width = element.getAttribute("width")?.trim();
    if (width && PIXELS.test(width)) kept.push(["width", width]);
  }
  return kept;
}

/** A first row of header cells only is the head of its table. */
function headOf(table: HTMLTableElement): void {
  if (table.tHead) return;
  const body = table.tBodies[0];
  const first = body?.rows[0];
  if (!body || !first || body.rows.length < 2) return;
  const cells = [...first.cells];
  const isHead =
    cells.length > 0 &&
    cells.every(
      (cell) => cell.tagName === "TH" && !cell.hasAttribute("rowspan"),
    );
  if (!isHead) return;
  const head = table.ownerDocument.createElement("thead");
  head.append(first);
  table.insertBefore(head, body);
}

const isEmptyParagraph = (node: ChildNode | null): node is HTMLElement =>
  node instanceof HTMLElement &&
  node.tagName === "P" &&
  node.childNodes.length === 0;

/**
 * The HTML as it is sent: what the editor wrote, with every attribute the
 * API would remove taken off, the header row of a table in a `thead`, and
 * without the empty paragraphs an editor keeps at the end. `""` for an
 * editor without content. Applied twice it changes nothing.
 */
export function storedHtml(
  html: string,
  format: RichTextFormat = "page",
): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  for (const column of root.querySelectorAll("colgroup, col")) column.remove();
  for (const element of root.querySelectorAll("*")) {
    const kept = keptAttributes(element, format);
    for (const name of element.getAttributeNames()) {
      element.removeAttribute(name);
    }
    for (const [name, value] of kept) element.setAttribute(name, value);
  }
  for (const table of root.querySelectorAll("table")) headOf(table);
  while (isEmptyParagraph(root.lastChild)) root.lastChild.remove();
  return template.innerHTML;
}

/**
 * Whether the HTML has no visible character. The API stores such a text
 * as "no description" (section 2, "Empty is none"). The body of an email
 * is not blank while it shows a picture.
 */
export function isBlankHtml(
  html: string,
  format: RichTextFormat = "page",
): boolean {
  if (html === "") return true;
  const template = document.createElement("template");
  template.innerHTML = html;
  if (format === "email" && template.content.querySelector("img[src]")) {
    return false;
  }
  return (
    (template.content.textContent ?? "").replace(/\u00a0/g, " ").trim() === ""
  );
}

/**
 * The length the API counts: characters, an emoji of two code units as one.
 */
export function htmlLength(html: string): number {
  let length = html.length;
  for (let index = 0; index < html.length - 1; index += 1) {
    const unit = html.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = html.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        length -= 1;
        index += 1;
      }
    }
  }
  return length;
}
