// What the rich text editor knows: the formatting of the stored HTML
// (`./html` names the two texts and their lists). Anything else that is
// pasted, a colour, a font size, a picture from elsewhere, has no place in
// the document and is dropped by the editor itself.

import { TableKit } from "@tiptap/extension-table";
import { TextAlign } from "@tiptap/extension-text-align";
import { Mark, Node, type Extensions } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { apiKeepsLink, type RichTextFormat } from "./html";

export const HEADING_LEVELS = [2, 3, 4] as const;
export type HeadingLevel = (typeof HEADING_LEVELS)[number];

export const ALIGNMENTS = ["left", "center", "right", "justify"] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

/** The alignments the API keeps: an email has no `justify`. */
export function alignmentsOf(format: RichTextFormat): readonly Alignment[] {
  return format === "email"
    ? ALIGNMENTS.filter((alignment) => alignment !== "justify")
    : ALIGNMENTS;
}

// The API keeps `sub` and `sup`. The toolbar has no button for them; a
// text that has them keeps them through an edit.
const Subscript = Mark.create({
  name: "subscript",
  excludes: "superscript",
  parseHTML: () => [{ tag: "sub" }],
  renderHTML: () => ["sub", 0],
});
const Superscript = Mark.create({
  name: "superscript",
  excludes: "subscript",
  parseHTML: () => [{ tag: "sup" }],
  renderHTML: () => ["sup", 0],
});

/**
 * A picture in the text of an email. Only a picture that was uploaded to
 * the email is one (`known`): the API removes every other address, so a
 * pasted picture, a `data:` one included, never enters the document.
 */
function pictureNode(known: (src: string) => boolean) {
  return Node.create({
    name: "picture",
    group: "inline",
    inline: true,
    atom: true,
    draggable: true,
    addAttributes() {
      return {
        src: { default: null },
        alt: { default: null },
        width: { default: null },
      };
    },
    parseHTML() {
      return [
        {
          tag: "img[src]",
          getAttrs: (element) =>
            known(element.getAttribute("src")?.trim() ?? "") ? null : false,
        },
      ];
    },
    renderHTML({ HTMLAttributes }) {
      return ["img", HTMLAttributes];
    },
  });
}

export interface RichTextExtensionOptions {
  /** Whether a picture address was uploaded to the text. Without it the text has no pictures. */
  knownPicture?: (src: string) => boolean;
}

/** The extensions of an editor that writes `format`. */
export function richTextExtensions(
  format: RichTextFormat = "page",
  { knownPicture }: RichTextExtensionOptions = {},
): Extensions {
  return [
    StarterKit.configure({
      // h1 is the name of the page, or the subject; `code` and `pre` are not stored.
      heading: { levels: [...HEADING_LEVELS] },
      code: false,
      codeBlock: false,
      link: {
        // A click in the editor places the cursor; it does not leave the page.
        openOnClick: false,
        autolink: false,
        defaultProtocol: "https",
        HTMLAttributes: { target: null, rel: null, class: null },
        isAllowedUri: (address) => apiKeepsLink(address),
      },
    }),
    TextAlign.configure({
      types: ["heading", "paragraph"],
      alignments: [...alignmentsOf(format)],
    }),
    TableKit.configure({ table: { resizable: false } }),
    Subscript,
    Superscript,
    ...(format === "email" && knownPicture ? [pictureNode(knownPicture)] : []),
  ];
}

/**
 * A pasted text starts below the name of the page as a stored one does:
 * the API turns `h1` into `h2` and `h5`, `h6` into `h4`.
 */
export function pastedHtml(html: string): string {
  return html
    .replace(/<(\/?)h1(?=[\s>])/gi, "<$1h2")
    .replace(/<(\/?)h[56](?=[\s>])/gi, "<$1h4");
}
