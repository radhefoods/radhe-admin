// The long description of a category as the API cleans it before it stores
// it (section 7.1; `rich-description.ts` of radhe-api, which uses the
// package `sanitize-html`). The mock has no such package: this walks the
// tags and keeps what the allow-list of the API keeps. It does not repair
// HTML that is not well formed; the editor of the panel never writes any.

/** Characters of HTML per language, as sent. */
export const RICH_DESCRIPTION_MAX_LENGTH = 50_000;

const ALLOWED = new Set([
  "h2",
  "h3",
  "h4",
  "p",
  "br",
  "hr",
  "blockquote",
  "strong",
  "em",
  "u",
  "s",
  "sub",
  "sup",
  "ul",
  "ol",
  "li",
  "a",
  "table",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
]);

/** The page of a category has its own h1; the old inline tags have new names. */
const RENAMED: Record<string, string> = {
  h1: "h2",
  h5: "h4",
  h6: "h4",
  b: "strong",
  i: "em",
  strike: "s",
  del: "s",
};

const VOID = new Set(["br", "hr", "img"]);

/**
 * What differs between the two texts the API cleans: the long description
 * of a category, and the body of an email of the composer (44;
 * `src/mail/templates/rich-text.ts` of radhe-api).
 */
interface Rules {
  /** Elements the text may hold beside the shared ones. */
  extra: ReadonlySet<string>;
  /** Elements of the shared list the text may not hold. */
  without: ReadonlySet<string>;
  /** `text-align: justify` stays. */
  justify: boolean;
  /** `target="_blank"` of a link stays, with a `rel` written here. */
  targets: boolean;
  /** `scope` of a header cell stays. */
  scopes: boolean;
  /** The addresses of the pictures that stay; every other picture goes. */
  pictures: ReadonlySet<string>;
}

const DESCRIPTION: Rules = {
  extra: new Set(),
  without: new Set(),
  justify: true,
  targets: true,
  scopes: true,
  pictures: new Set(),
};

/** What these contain is never text of the page: it goes with them. */
const NON_TEXT = new Set([
  "script",
  "style",
  "textarea",
  "option",
  "noscript",
  "title",
  "template",
  "iframe",
  "object",
  "svg",
  "math",
]);

const ALIGNED = new Set(["p", "h2", "h3", "h4", "th", "td"]);
const SCOPES = new Set(["row", "col", "rowgroup", "colgroup"]);
const SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const SMALL_NUMBER = /^[1-9]\d{0,2}$/;

const TOKEN =
  /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ATTRIBUTE =
  /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": "\u00a0",
};

const decode = (text: string): string =>
  text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity]!);

const escape = (text: string): string =>
  decode(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function attributesOf(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of source.matchAll(ATTRIBUTE)) {
    const name = match[1]!.toLowerCase();
    if (!(name in found)) {
      found[name] = decode(match[2] ?? match[3] ?? match[4] ?? "");
    }
  }
  return found;
}

/** `http`, `https`, `mailto`, `tel`, or an address without a scheme and not `//host`. */
function linkAllowed(address: string): boolean {
  const href = address.replace(/[\u0000-\u0020]+/g, "");
  if (/^[/\\]{2}/.test(href)) return false;
  const scheme = /^([a-zA-Z][a-zA-Z0-9.\-+]*):/.exec(href)?.[1];
  return scheme === undefined || SCHEMES.has(scheme.toLowerCase());
}

function alignmentOf(
  style: string | undefined,
  justify: boolean,
): string | null {
  for (const declaration of (style ?? "").split(";")) {
    const [property, value] = declaration.split(":");
    if (property?.trim().toLowerCase() !== "text-align") continue;
    const alignment = value?.trim().toLowerCase() ?? "";
    if (/^(left|center|right)$/.test(alignment)) return alignment;
    if (justify && alignment === "justify") return alignment;
  }
  return null;
}

/** The attributes of an element that stay, or `null` for a link or a picture that goes. */
function kept(
  tag: string,
  attributes: Record<string, string>,
  rules: Rules,
): Record<string, string> | null {
  const result: Record<string, string> = {};
  const number = (name: string) => {
    const value = attributes[name];
    if (value !== undefined && SMALL_NUMBER.test(value)) result[name] = value;
  };
  if (tag === "a") {
    const href = attributes.href?.trim();
    // A link whose address was refused is no link: its text stays.
    if (!href || !linkAllowed(href)) return null;
    result.href = href;
    if (rules.targets && attributes.target === "_blank") {
      result.target = "_blank";
      // `rel` is written here and never taken from the request.
      result.rel = "noopener noreferrer";
    }
  }
  if (tag === "ol") number("start");
  if (tag === "th" || tag === "td") {
    number("colspan");
    number("rowspan");
  }
  if (ALIGNED.has(tag)) {
    const alignment = alignmentOf(attributes.style, rules.justify);
    if (alignment) result.style = `text-align:${alignment}`;
  }
  if (rules.scopes && tag === "th" && SCOPES.has(attributes.scope ?? "")) {
    result.scope = attributes.scope!;
  }
  if (tag === "img") {
    // Only a picture that was uploaded for this email stays.
    const src = attributes.src?.trim() ?? "";
    if (!rules.pictures.has(src)) return null;
    result.src = src;
    if (attributes.alt) result.alt = attributes.alt.slice(0, 300);
    if (/^[1-9]\d{0,3}$/.test(attributes.width ?? "")) {
      result.width = attributes.width!;
    }
  }
  return result;
}

/** What a reader sees of the HTML: its text without any element. */
function textOf(html: string): string {
  return decode(html.replace(/<[^>]*>/g, ""))
    .replace(/\u00a0/g, " ")
    .trim();
}

/** The HTML with everything but the formatting of `rules` removed. */
function cleaned(html: string, rules: Rules): string {
  let clean = "";
  let at = 0;
  /** The element whose content is being left out. */
  let skipping: string | null = null;
  /** The links that are open, and whether each one stayed. */
  const links: boolean[] = [];
  for (const match of html.matchAll(TOKEN)) {
    const [whole, closing, rawName, rawAttributes = ""] = match;
    if (!skipping) clean += escape(html.slice(at, match.index));
    at = match.index + whole.length;
    // A comment.
    if (!rawName) continue;
    const name = rawName.toLowerCase();
    if (skipping) {
      if (closing && name === skipping) skipping = null;
      continue;
    }
    if (NON_TEXT.has(name)) {
      if (!closing && !rawAttributes.trimEnd().endsWith("/")) skipping = name;
      continue;
    }
    const tag = RENAMED[name] ?? name;
    if (rules.without.has(tag)) continue;
    if (!ALLOWED.has(tag) && !rules.extra.has(tag)) continue;
    if (closing) {
      if (VOID.has(tag)) continue;
      if (tag === "a" && links.pop() !== true) continue;
      clean += `</${tag}>`;
      continue;
    }
    const attributes = kept(tag, attributesOf(rawAttributes), rules);
    if (tag === "a") links.push(attributes !== null);
    if (attributes === null) continue;
    const written = Object.entries(attributes)
      .map(([key, value]) => ` ${key}="${escape(value)}"`)
      .join("");
    clean += `<${tag}${written}${VOID.has(tag) ? " /" : ""}>`;
  }
  if (!skipping) clean += escape(html.slice(at));
  return clean.trim();
}

/**
 * The HTML with everything but the allowed formatting removed. Null when
 * no text is left: an empty editor sends `<p></p>`, and that is "no
 * description". Cleaning what is clean already changes nothing.
 */
export function cleanRichDescription(
  html: string | null | undefined,
): string | null {
  if (typeof html !== "string") return null;
  const clean = cleaned(html, DESCRIPTION);
  return textOf(clean) ? clean : null;
}

/** Characters of HTML the body of an email may have, as sent (44). */
export const EMAIL_BODY_MAX_LENGTH = 100_000;

/**
 * The body of an email of the composer as the API stores it (44): the
 * formatting of a long description without a table caption, without
 * `justify`, `target` and `scope`, and with the pictures that were
 * uploaded to this email (`pictures`: their addresses). The empty string
 * when neither a word nor a picture is left.
 */
export function cleanEmailBody(
  html: string | null | undefined,
  pictures: Iterable<string> = [],
): string {
  if (typeof html !== "string") return "";
  const clean = cleaned(html, {
    extra: new Set(["img"]),
    without: new Set(["caption"]),
    justify: false,
    targets: false,
    scopes: false,
    pictures: new Set(pictures),
  });
  return textOf(clean) || /<img\s/.test(clean) ? clean : "";
}

/** The `src` of every picture a cleaned body shows. */
export function picturesIn(html: string): Set<string> {
  const found = new Set<string>();
  for (const match of html.matchAll(/<img\s[^>]*?src="([^"]+)"/g)) {
    found.add(decode(match[1]!));
  }
  return found;
}
