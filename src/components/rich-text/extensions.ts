// What the rich text editor knows: the formatting of the stored HTML
// (docs/reference/backend/category-descriptions.md, section 3). Anything
// else that is pasted, a colour, a font size, a picture, has no place in
// the document and is dropped by the editor itself.

import { TableKit } from "@tiptap/extension-table";
import { TextAlign } from "@tiptap/extension-text-align";
import { Mark, type Extensions } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { apiKeepsLink } from "./html";

export const HEADING_LEVELS = [2, 3, 4] as const;
export type HeadingLevel = (typeof HEADING_LEVELS)[number];

export const ALIGNMENTS = ["left", "center", "right", "justify"] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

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

export const richTextExtensions: Extensions = [
  StarterKit.configure({
    // h1 is the name of the page; `code` and `pre` are not stored.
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
    alignments: [...ALIGNMENTS],
  }),
  TableKit.configure({ table: { resizable: false } }),
  Subscript,
  Superscript,
];

/**
 * A pasted text starts below the name of the page as a stored one does:
 * the API turns `h1` into `h2` and `h5`, `h6` into `h4`.
 */
export function pastedHtml(html: string): string {
  return html
    .replace(/<(\/?)h1(?=[\s>])/gi, "<$1h2")
    .replace(/<(\/?)h[56](?=[\s>])/gi, "<$1h4");
}
