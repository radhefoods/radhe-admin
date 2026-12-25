// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanRichDescription } from "../../../mocks/rich-description.ts";
import {
  apiKeepsLink,
  htmlLength,
  isBlankHtml,
  linkProblem,
  storedHtml,
} from "./html";

describe("the HTML that is sent", () => {
  it("is empty for an editor without content", () => {
    expect(storedHtml("<p></p>")).toBe("");
    expect(storedHtml("")).toBe("");
    expect(storedHtml('<p style="text-align: center;"></p>')).toBe("");
  });

  it("drops the empty paragraphs an editor keeps at the end, and no other", () => {
    expect(
      storedHtml("<p>One</p><p></p><p>Two</p><table></table><p></p><p></p>"),
    ).toBe("<p>One</p><p></p><p>Two</p><table></table>");
  });

  it("keeps the attributes of section 3 and takes every other off", () => {
    expect(
      storedHtml(
        '<h2 class="x" id="y" style="color: red; text-align: center;">Title</h2>' +
          '<p style="font-size: 30px" data-x="1">Text</p>' +
          '<p style="text-align: start">Start</p>' +
          '<ol start="3" type="a"><li><p>three</p></li></ol>' +
          '<ol start="1"><li><p>one</p></li></ol>',
      ),
    ).toBe(
      '<h2 style="text-align:center">Title</h2>' +
        "<p>Text</p>" +
        "<p>Start</p>" +
        '<ol start="3"><li><p>three</p></li></ol>' +
        "<ol><li><p>one</p></li></ol>",
    );
  });

  it("writes a link with its address and the new tab, and nothing else", () => {
    expect(
      storedHtml(
        '<p><a target="_blank" rel="noopener noreferrer nofollow" class="c" title="t" href="https://example.com">a</a> ' +
          '<a href="/en/category/rice" target="_self">b</a></p>',
      ),
    ).toBe(
      '<p><a href="https://example.com" target="_blank">a</a> ' +
        '<a href="/en/category/rice">b</a></p>',
    );
  });

  it("writes a table without columns and widths, its header row in a thead", () => {
    expect(
      storedHtml(
        '<table style="min-width: 50px;"><colgroup><col style="min-width: 25px;"><col></colgroup><tbody>' +
          '<tr><th colspan="1" rowspan="1"><p>A</p></th><th><p>B</p></th></tr>' +
          '<tr><td colspan="2" style="text-align: right;"><p>x</p></td></tr>' +
          "</tbody></table>",
      ),
    ).toBe(
      "<table><thead><tr><th><p>A</p></th><th><p>B</p></th></tr></thead><tbody>" +
        '<tr><td colspan="2" style="text-align:right"><p>x</p></td></tr>' +
        "</tbody></table>",
    );
  });

  it("leaves the rows where they are when the first one is no header row for the whole table", () => {
    // Header cells only, and nothing else.
    const single = "<table><tbody><tr><th><p>A</p></th></tr></tbody></table>";
    expect(storedHtml(single)).toBe(single);
    // A header column: the first cell of every row.
    const column =
      "<table><tbody><tr><th><p>A</p></th><td><p>1</p></td></tr><tr><th><p>B</p></th><td><p>2</p></td></tr></tbody></table>";
    expect(storedHtml(column)).toBe(column);
    // A header cell that reaches into the next row cannot leave it.
    const tall =
      '<table><tbody><tr><th rowspan="2"><p>A</p></th><th><p>B</p></th></tr><tr><td><p>1</p></td></tr></tbody></table>';
    expect(storedHtml(tall)).toBe(tall);
  });

  it("changes nothing when it is applied again, and reads the answer of the API as its own", () => {
    const sent = storedHtml(
      '<h2 style="text-align: center;">Rice "and" grains</h2>' +
        '<p>Long&nbsp;grain &amp; <strong>aged</strong><br>two years, <a target="_blank" href="https://example.com/a?b=1&amp;c=2">read on</a></p>' +
        "<hr>" +
        '<table><tbody><tr><th><p>A</p></th></tr><tr><td rowspan="2"><p>1</p></td></tr></tbody></table>',
    );
    expect(storedHtml(sent)).toBe(sent);
    // The API writes `rel`, `<br />` and its own entities; the text is the same.
    const stored = cleanRichDescription(sent);
    expect(stored).not.toBe(sent);
    expect(stored).toContain('rel="noopener noreferrer"');
    expect(stored).toContain("&quot;and&quot;");
    expect(storedHtml(stored ?? "")).toBe(sent);
  });

  it("is kept as it is by the API: nothing of it is removed", () => {
    const sent =
      '<h2>Title</h2><h3 style="text-align:right">Three</h3><h4>Four</h4>' +
      "<p><strong>b</strong> <em>i</em> <u>u</u> <s>s</s> H<sub>2</sub>O x<sup>2</sup></p>" +
      '<ul><li><p>a</p></li></ul><ol start="4"><li><p>b</p></li></ol>' +
      "<blockquote><p>q</p></blockquote>" +
      '<table><thead><tr><th colspan="2"><p>H</p></th></tr></thead><tbody><tr><td><p>1</p></td><td style="text-align:justify"><p>2</p></td></tr></tbody></table>' +
      '<p><a href="mailto:shop@example.com">mail</a> <a href="#top">top</a></p>';
    expect(cleanRichDescription(sent)).toBe(sent);
  });
});

describe("a text without a visible character", () => {
  it("is blank, whatever elements it has", () => {
    expect(isBlankHtml("")).toBe(true);
    expect(isBlankHtml("<p></p>")).toBe(true);
    expect(isBlankHtml("<p>&nbsp; </p><hr>")).toBe(true);
    expect(
      isBlankHtml("<table><tbody><tr><td><p></p></td></tr></tbody></table>"),
    ).toBe(true);
    expect(isBlankHtml("<p>a</p>")).toBe(false);
  });
});

describe("the length the API counts", () => {
  it("counts characters, an emoji as one", () => {
    expect(htmlLength("")).toBe(0);
    expect(htmlLength("<p>abc</p>")).toBe(10);
    expect("🍚".length).toBe(2);
    expect(htmlLength("<p>🍚🍚</p>")).toBe(9);
    expect(htmlLength("ä€")).toBe(2);
  });
});

describe("the address of a link", () => {
  it("is taken by the dialog when the document lists it", () => {
    for (const address of [
      "https://radhefoods.de/en",
      "http://example.com",
      "mailto:shop@example.com",
      "tel:+4930123456",
      "/en/category/rice",
      "#delivery",
      "  https://example.com  ",
    ]) {
      expect(linkProblem(address), address).toBeNull();
    }
  });

  it("is refused by the dialog with a sentence that says what to type", () => {
    expect(linkProblem("")).toBe("Enter the address of the link.");
    expect(linkProblem("   ")).toBe("Enter the address of the link.");
    expect(linkProblem("https://exa mple.com")).toBe(
      "An address has no spaces.",
    );
    for (const address of [
      "www.example.com",
      "example.com/page",
      "javascript:alert(1)",
      "data:text/html,x",
      "//example.com/x",
      "ftp://example.com",
      "https://",
      "#",
    ]) {
      expect(linkProblem(address), address).toMatch(/^Start the address with/);
    }
  });

  it("is kept by the API with one of four schemes or without a scheme", () => {
    for (const address of [
      "https://example.com",
      "HTTP://example.com",
      "mailto:a@example.com",
      "tel:+49",
      "/en/x",
      "#x",
      "page.html",
    ]) {
      expect(apiKeepsLink(address), address).toBe(true);
    }
    for (const address of [
      "",
      "javascript:alert(1)",
      " java\nscript:alert(1)",
      "data:text/html,x",
      "vbscript:x",
      "//example.com/x",
      "ftp://example.com",
    ]) {
      expect(apiKeepsLink(address), address).toBe(false);
    }
  });
});

// The body of an email (docs/reference/backend/email-composer.md, "The text").
describe("the HTML of an email", () => {
  const picture = "http://localhost:3000/media/upload/0123456789abcdef01234567";

  it("has no justified text and no link target", () => {
    expect(
      storedHtml(
        '<p style="text-align: justify;">a</p><p style="text-align: center;">b</p>' +
          '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">l</a></p>',
        "email",
      ),
    ).toBe(
      '<p>a</p><p style="text-align:center">b</p><p><a href="https://example.com">l</a></p>',
    );
  });

  it("keeps the address, the description and the width of a picture", () => {
    expect(
      storedHtml(
        `<p><img src="${picture}" alt="A mango" width="320" height="200" class="x" draggable="true"></p>`,
        "email",
      ),
    ).toBe(`<p><img src="${picture}" alt="A mango" width="320"></p>`);
    // The long description of a category has no pictures: no address stays.
    expect(storedHtml(`<p>a<img src="${picture}"></p>`)).toBe("<p>a<img></p>");
  });

  it("is not blank while it shows a picture", () => {
    expect(isBlankHtml(`<p><img src="${picture}"></p>`, "email")).toBe(false);
    expect(isBlankHtml(`<p><img src="${picture}"></p>`)).toBe(true);
    expect(isBlankHtml("<p> </p>", "email")).toBe(true);
  });

  it("takes only an address that leads somewhere from a mailbox", () => {
    for (const address of [
      "https://example.com",
      "http://example.com/a",
      "mailto:a@example.com",
      "tel:+4930123",
    ]) {
      expect(linkProblem(address, "email"), address).toBeNull();
    }
    for (const address of ["/en/legal/terms", "#top", "example.com"]) {
      expect(linkProblem(address, "email"), address).toBe(
        "Start the address with https://, http://, mailto: or tel:.",
      );
    }
  });
});
