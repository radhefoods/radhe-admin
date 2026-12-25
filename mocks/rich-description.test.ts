import { describe, expect, it } from "vitest";
import {
  cleanEmailBody,
  cleanRichDescription,
  picturesIn,
} from "./rich-description.ts";

// The mock cleans the long description of a category as the API does
// (docs/reference/backend/category-descriptions.md, section 3).

describe("the long description as the API stores it", () => {
  it("keeps the formatting of section 3", () => {
    const html =
      '<h2>Title</h2><h3 style="text-align:center">Three</h3><h4>Four</h4>' +
      "<p><strong>b</strong> <em>i</em> <u>u</u> <s>s</s> H<sub>2</sub>O x<sup>2</sup></p>" +
      '<ul><li>a</li></ul><ol start="3"><li>b</li></ol><blockquote><p>q</p></blockquote>' +
      '<table><caption>c</caption><thead><tr><th colspan="2" scope="col">H</th></tr></thead><tbody><tr><td rowspan="2">1</td><td style="text-align:right">2</td></tr></tbody><tfoot><tr><td>f</td></tr></tfoot></table>';
    expect(cleanRichDescription(html)).toBe(html);
  });

  it("writes a line and a line break closed", () => {
    expect(cleanRichDescription("<p>a<br>b</p><hr>")).toBe(
      "<p>a<br />b</p><hr />",
    );
  });

  it("turns h1 into h2, h5 and h6 into h4, and the old inline tags into the new", () => {
    expect(
      cleanRichDescription(
        "<h1>One</h1><h5>Five</h5><h6>Six</h6><p><b>b</b><i>i</i><strike>s</strike><del>d</del></p>",
      ),
    ).toBe(
      "<h2>One</h2><h4>Five</h4><h4>Six</h4><p><strong>b</strong><em>i</em><s>s</s><s>d</s></p>",
    );
  });

  it("removes every other element and keeps its text, except what is never text", () => {
    expect(
      cleanRichDescription(
        '<div class="x"><span style="color:red">Red</span> <font size="7">big</font></div>' +
          '<img src="x.png" alt="picture"><script>alert(1)</script><style>p{}</style>' +
          '<iframe src="https://example.com">frame</iframe><p>stays</p><!-- note -->',
      ),
    ).toBe("Red big<p>stays</p>");
  });

  it("removes every other attribute and every other style", () => {
    expect(
      cleanRichDescription(
        '<p class="a" id="b" onclick="x()" data-x="1" style="color:red; font-size:30px; text-align: CENTER ;">Text</p>' +
          '<h2 style="position:fixed">Title</h2>' +
          '<table><tbody><tr><td colspan="0" rowspan="1000" width="50">1</td><td colspan="2">2</td></tr></tbody></table>' +
          '<ol start="x"><li>a</li></ol>',
      ),
    ).toBe(
      '<p style="text-align:center">Text</p>' +
        "<h2>Title</h2>" +
        '<table><tbody><tr><td>1</td><td colspan="2">2</td></tr></tbody></table>' +
        "<ol><li>a</li></ol>",
    );
  });

  it("writes rel itself: for a new tab, and never the one that was sent", () => {
    expect(
      cleanRichDescription(
        '<p><a href="https://example.com" target="_blank" rel="nofollow">a</a> ' +
          '<a href="/en/category/rice" rel="nofollow" target="_self">b</a> ' +
          '<a href="mailto:shop@example.com">c</a> <a href="tel:+4930123">d</a> <a href="#top">e</a></p>',
      ),
    ).toBe(
      '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">a</a> ' +
        '<a href="/en/category/rice">b</a> ' +
        '<a href="mailto:shop@example.com">c</a> <a href="tel:+4930123">d</a> <a href="#top">e</a></p>',
    );
  });

  it("removes a link with another scheme or none before //, and keeps its text", () => {
    expect(
      cleanRichDescription(
        '<p><a href="javascript:alert(1)">one</a> <a href="data:text/html,x">two</a> ' +
          '<a href="//example.com/x">three</a> <a>four</a> <a href="vbscript:x"><strong>five</strong></a></p>',
      ),
    ).toBe("<p>one two three four <strong>five</strong></p>");
  });

  it("stores a text without a visible character as none", () => {
    expect(cleanRichDescription(null)).toBeNull();
    expect(cleanRichDescription(undefined)).toBeNull();
    expect(cleanRichDescription("")).toBeNull();
    expect(cleanRichDescription("<p></p>")).toBeNull();
    expect(cleanRichDescription("<p>&nbsp; </p><hr><p><br></p>")).toBeNull();
    expect(cleanRichDescription("<script>text</script>")).toBeNull();
  });

  it("changes nothing when it cleans what is clean already", () => {
    const once = cleanRichDescription(
      '<h1 class="x">Rice "and" grains</h1><p>Long&nbsp;grain &amp; <b>aged</b><br>two years, <a target="_blank" href="https://example.com/a?b=1&amp;c=2">read on</a></p><hr>',
    );
    expect(once).not.toBeNull();
    expect(cleanRichDescription(once)).toBe(once);
  });
});

// The body of an email of the composer is cleaned by its own list
// (docs/reference/backend/email-composer.md, "The text").

describe("the body of an email as the API stores it", () => {
  const picture = "http://localhost:3000/media/upload/0123456789abcdef01234567";

  it("keeps the formatting of an email", () => {
    const html =
      '<h2>Title</h2><h3 style="text-align:center">Three</h3><h4>Four</h4>' +
      "<p><strong>b</strong> <em>i</em> <u>u</u> <s>s</s> H<sub>2</sub>O x<sup>2</sup></p>" +
      '<ul><li>a</li></ul><ol start="3"><li>b</li></ol><blockquote><p>q</p></blockquote>' +
      '<p><a href="https://example.com/a">link</a> <a href="mailto:a@example.com">mail</a></p>' +
      '<table><thead><tr><th colspan="2">H</th></tr></thead><tbody><tr><td rowspan="2">1</td><td style="text-align:right">2</td></tr></tbody></table>';
    expect(cleanEmailBody(html)).toBe(html);
  });

  it("has no justified text, no link target and no caption", () => {
    expect(
      cleanEmailBody(
        '<p style="text-align:justify">a</p>' +
          '<p><a href="https://example.com" target="_blank" rel="noopener">l</a></p>' +
          "<table><caption>c</caption><tbody><tr><td>1</td></tr></tbody></table>",
      ),
    ).toBe(
      '<p>a</p><p><a href="https://example.com">l</a></p>' +
        "<table>c<tbody><tr><td>1</td></tr></tbody></table>",
    );
  });

  it("keeps a picture that was uploaded to the email, and no other", () => {
    expect(
      cleanEmailBody(
        `<p><img src="${picture}" alt="A mango" width="320" height="200" class="x"></p>` +
          '<p><img src="https://example.com/x.png"><img src="data:image/png;base64,AAAA"></p>',
        [picture],
      ),
    ).toBe(`<p><img src="${picture}" alt="A mango" width="320" /></p><p></p>`);
    // Without the list of the email no picture stays.
    expect(cleanEmailBody(`<p>a<img src="${picture}"></p>`)).toBe("<p>a</p>");
  });

  it("stores a text without a word and without a picture as empty", () => {
    expect(cleanEmailBody("<p> </p><p>&nbsp;</p><hr>")).toBe("");
    expect(cleanEmailBody(undefined)).toBe("");
    expect(cleanEmailBody(`<p><img src="${picture}"></p>`, [picture])).toBe(
      `<p><img src="${picture}" /></p>`,
    );
  });

  it("names the pictures of a text", () => {
    expect([
      ...picturesIn(
        `<p><img src="${picture}" /><img src="https://e.x/a.png"></p>`,
      ),
    ]).toEqual([picture, "https://e.x/a.png"]);
  });
});
