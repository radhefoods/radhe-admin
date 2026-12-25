// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import type { UserEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { renderPanel } from "@/test/render";
import {
  cleanEmailBody,
  cleanRichDescription,
} from "../../../mocks/rich-description.ts";
import { storedHtml, type RichTextFormat } from "./html";
import {
  RichTextEditor,
  type RichText,
  type RichTextHandle,
  type RichTextPictures,
} from "./rich-text-editor";

/** The editor behind a text field: the library keeps it on the element. */
const editorOf = (box: HTMLElement): Editor =>
  (box as HTMLElement & { editor: Editor }).editor;

async function mount(
  initialHtml: string,
  props: {
    editable?: boolean;
    format?: RichTextFormat;
    pictures?: RichTextPictures;
  } = {},
): Promise<{
  user: UserEvent;
  box: HTMLElement;
  editor: Editor;
  /** The HTML of the last change the page heard of. */
  written: () => string | undefined;
  onChange: ReturnType<typeof vi.fn<(text: RichText) => void>>;
  onReady: ReturnType<typeof vi.fn<(text: RichText) => void>>;
  handle: { current: RichTextHandle | null };
}> {
  const onChange = vi.fn<(text: RichText) => void>();
  const onReady = vi.fn<(text: RichText) => void>();
  const handle: { current: RichTextHandle | null } = { current: null };
  const { user } = renderPanel(
    <RichTextEditor
      ref={handle}
      label="English"
      lang="en"
      initialHtml={initialHtml}
      onReady={onReady}
      onChange={onChange}
      {...props}
    />,
  );
  const box = await screen.findByRole("textbox", { name: "English" });
  await waitFor(() => expect(onReady).toHaveBeenCalled());
  return {
    user,
    box,
    editor: editorOf(box),
    written: () => onChange.mock.lastCall?.[0].html,
    onChange,
    onReady,
    handle,
  };
}

const tool = (name: string | RegExp) => screen.getByRole("button", { name });

const selectAll = (editor: Editor) =>
  act(() => {
    editor.commands.selectAll();
  });

/** Selects the five letters of "Hello" at the start of the text. */
const selectHello = (editor: Editor) =>
  act(() => {
    editor.commands.setTextSelection({ from: 1, to: 6 });
  });

/** Puts the cursor into the text, as a click does, and waits for the keyboard. */
async function caret(
  editor: Editor,
  place: "end" | number = "end",
): Promise<void> {
  act(() => {
    editor.commands.focus(place);
  });
  await waitFor(() => expect(editor.view.dom).toHaveFocus());
}

/** Pastes HTML as a browser does: the editor reads it from the clipboard. */
function paste(editor: Editor, html: string): void {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(event, {
    clipboardData: {
      getData: (type: string) => (type === "text/html" ? html : ""),
      types: ["text/html"],
      files: [],
      items: [],
    },
  });
  act(() => {
    editor.view.dom.dispatchEvent(event);
  });
}

/** Chooses an entry of the table menu. */
async function table(user: UserEvent, entry: string): Promise<void> {
  await user.click(screen.getByRole("button", { name: "Table" }));
  await user.click(await screen.findByRole("menuitem", { name: entry }));
}

/** The places of the cells of the document, in reading order. */
function cellsOf(editor: Editor): number[] {
  const places: number[] = [];
  editor.state.doc.descendants((node, place) => {
    if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
      places.push(place);
    }
  });
  return places;
}

describe("the rich text editor", () => {
  it("is a named text field with a toolbar, and tells the page what it holds", async () => {
    const { user, box, editor, written, onReady, onChange } = await mount("");
    expect(onReady).toHaveBeenLastCalledWith({ html: "", blank: true });
    expect(box).toHaveAttribute("aria-multiline", "true");
    expect(box).toHaveAttribute("lang", "en");
    expect(box).toHaveAttribute("contenteditable", "true");
    expect(
      screen.getByRole("toolbar", { name: "Formatting of the English text" }),
    ).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    await caret(editor);
    await user.keyboard("Long grain");
    expect(written()).toBe("<p>Long grain</p>");
    expect(onChange.mock.lastCall?.[0].blank).toBe(false);
  });

  it("reads a stored text and writes it back unchanged", async () => {
    // As the API stores it: `rel`, a closed line break, its own entities.
    const stored = cleanRichDescription(
      '<h2 style="text-align:center">Rice "and" grains</h2><p>Long grain<br>aged, <a href="https://example.com" target="_blank">read on</a></p><table><thead><tr><th><p>A</p></th></tr></thead><tbody><tr><td><p>1</p></td></tr></tbody></table>',
    );
    const { onReady } = await mount(stored ?? "");
    expect(onReady.mock.lastCall?.[0]).toEqual({
      html: storedHtml(stored ?? ""),
      blank: false,
    });
    expect(onReady.mock.lastCall?.[0].html).toBe(
      '<h2 style="text-align:center">Rice "and" grains</h2><p>Long grain<br>aged, <a href="https://example.com" target="_blank">read on</a></p><table><thead><tr><th><p>A</p></th></tr></thead><tbody><tr><td><p>1</p></td></tr></tbody></table>',
    );
  });

  it.each([
    ["Bold", "<p><strong>Hello</strong></p>"],
    ["Italic", "<p><em>Hello</em></p>"],
    ["Underline", "<p><u>Hello</u></p>"],
    ["Strikethrough", "<p><s>Hello</s></p>"],
    ["Heading 2", "<h2>Hello</h2>"],
    ["Heading 3", "<h3>Hello</h3>"],
    ["Heading 4", "<h4>Hello</h4>"],
    ["Bullet list", "<ul><li><p>Hello</p></li></ul>"],
    ["Numbered list", "<ol><li><p>Hello</p></li></ol>"],
    ["Quote", "<blockquote><p>Hello</p></blockquote>"],
    ["Align left", '<p style="text-align:left">Hello</p>'],
    ["Centre", '<p style="text-align:center">Hello</p>'],
    ["Align right", '<p style="text-align:right">Hello</p>'],
    ["Justify", '<p style="text-align:justify">Hello</p>'],
  ])("writes the HTML of section 3 for %s", async (name, html) => {
    const { user, editor, written } = await mount("<p>Hello</p>");
    selectHello(editor);
    expect(tool(name)).toHaveAttribute("aria-pressed", "false");
    await user.click(tool(name));
    expect(written()).toBe(html);
    expect(tool(name)).toHaveAttribute("aria-pressed", "true");
    // What is written is what the API keeps.
    expect(storedHtml(cleanRichDescription(html) ?? "")).toBe(html);
  });

  it("turns a heading back into a paragraph, and offers no heading 1", async () => {
    const { user, editor, written } = await mount("<h3>Hello</h3>");
    selectHello(editor);
    expect(tool("Heading 3")).toHaveAttribute("aria-pressed", "true");
    expect(tool("Paragraph")).toHaveAttribute("aria-pressed", "false");
    await user.click(tool("Paragraph"));
    expect(written()).toBe("<p>Hello</p>");
    expect(tool("Paragraph")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Heading 1" })).toBeNull();
  });

  it("adds a horizontal line, and clears every formatting", async () => {
    const { user, editor, written } = await mount(
      '<h2 style="text-align:center"><strong>Hello</strong> <a href="/en">there</a></h2>',
    );
    await caret(editor);
    await user.click(tool("Horizontal line"));
    expect(written()).toBe(
      '<h2 style="text-align:center"><strong>Hello</strong> <a href="/en">there</a></h2><hr>',
    );
    act(() => {
      editor.commands.setTextSelection({ from: 1, to: 12 });
    });
    await user.click(tool("Clear formatting"));
    expect(written()).toBe("<p>Hello there</p><hr>");
  });

  it("undoes and redoes, and offers neither when there is nothing to", async () => {
    const { user, editor, written } = await mount("<p>Hello</p>");
    expect(tool("Undo")).toHaveAttribute("aria-disabled", "true");
    expect(tool("Redo")).toHaveAttribute("aria-disabled", "true");
    selectAll(editor);
    await user.click(tool("Bold"));
    expect(tool("Undo")).not.toHaveAttribute("aria-disabled");
    await user.click(tool("Undo"));
    expect(written()).toBe("<p>Hello</p>");
    expect(tool("Redo")).not.toHaveAttribute("aria-disabled");
    await user.click(tool("Redo"));
    expect(written()).toBe("<p><strong>Hello</strong></p>");
  });

  it("adds a link to the selected text, checks its address, and opens it in a new tab when asked", async () => {
    const { user, editor, written, onChange } = await mount("<p>Hello</p>");
    selectAll(editor);
    expect(tool("Remove the link")).toHaveAttribute("aria-disabled", "true");
    await user.click(tool("Link"));
    const dialog = await screen.findByRole("dialog", { name: "Add a link" });
    // The text is selected: the dialog asks for the address only.
    expect(within(dialog).queryByLabelText(/^Text/)).toBeNull();
    const address = within(dialog).getByLabelText(/^Address/);

    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    expect(
      within(dialog).getByText("Enter the address of the link."),
    ).toBeInTheDocument();
    await user.type(address, "www.example.com");
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    expect(
      within(dialog).getByText(/^Start the address with https:\/\//),
    ).toBeInTheDocument();
    expect(address).toHaveAttribute("aria-invalid", "true");
    expect(onChange).not.toHaveBeenCalled();

    await user.clear(address);
    await user.type(address, "https://example.com/rice");
    await user.click(
      within(dialog).getByRole("checkbox", { name: "Open in a new tab" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(written()).toBe(
      '<p><a href="https://example.com/rice" target="_blank">Hello</a></p>',
    );
  });

  it("changes and removes a link the cursor is in", async () => {
    const { user, editor, written } = await mount(
      '<p>Read <a href="https://example.com/rice" target="_blank">about rice</a> here</p>',
    );
    act(() => {
      editor.commands.setTextSelection(9);
    });
    await user.click(tool("Change the link"));
    const dialog = await screen.findByRole("dialog", {
      name: "Change the link",
    });
    const address = within(dialog).getByLabelText(/^Address/);
    expect(address).toHaveValue("https://example.com/rice");
    const newTab = within(dialog).getByRole("checkbox", {
      name: "Open in a new tab",
    });
    expect(newTab).toBeChecked();

    // The whole link changes, not only the place of the cursor.
    await user.clear(address);
    await user.type(address, "/en/category/rice");
    await user.click(newTab);
    await user.click(
      within(dialog).getByRole("button", { name: "Change the link" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(written()).toBe(
      '<p>Read <a href="/en/category/rice">about rice</a> here</p>',
    );

    await user.click(tool("Change the link"));
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "Change the link" }),
      ).getByRole("button", { name: "Remove the link" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(written()).toBe("<p>Read about rice here</p>");
  });

  it("asks for the text of a link when nothing is selected, and removes a link from the toolbar", async () => {
    const { user, editor, written } = await mount("<p>Questions?</p>");
    await caret(editor);
    await user.click(tool("Link"));
    const dialog = await screen.findByRole("dialog", { name: "Add a link" });
    await user.type(
      within(dialog).getByLabelText(/^Address/),
      "mailto:shop@example.com",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    expect(
      within(dialog).getByText("Enter the text of the link."),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/^Text/), "write to us");
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(written()).toBe(
      '<p>Questions?<a href="mailto:shop@example.com">write to us</a></p>',
    );

    act(() => {
      editor.commands.setTextSelection(15);
    });
    expect(tool("Remove the link")).not.toHaveAttribute("aria-disabled");
    await user.click(tool("Remove the link"));
    expect(written()).toBe("<p>Questions?write to us</p>");
  });

  it("inserts a table with a header row and adds and removes rows and columns", async () => {
    const { user, editor, written } = await mount("");
    await table(user, "Insert a table");
    const row = (cell: string) => `<tr>${cell.repeat(3)}</tr>`;
    expect(written()).toBe(
      `<table><thead>${row("<th><p></p></th>")}</thead><tbody>${row("<td><p></p></td>").repeat(2)}</tbody></table>`,
    );
    // The cursor is in the first cell of the header row.
    expect(editor.isActive("tableHeader")).toBe(true);

    await table(user, "Add a row below");
    expect(written()?.match(/<tr>/g)).toHaveLength(4);
    await table(user, "Add a column right");
    expect(written()?.match(/<th>/g)).toHaveLength(4);
    expect(written()?.match(/<td>/g)).toHaveLength(12);
    await table(user, "Add a column left");
    expect(written()?.match(/<th>/g)).toHaveLength(5);
    await table(user, "Remove the column");
    expect(written()?.match(/<th>/g)).toHaveLength(4);

    act(() => {
      editor.commands.setTextSelection(cellsOf(editor).at(-1)! + 2);
    });
    await table(user, "Add a row above");
    expect(written()?.match(/<tr>/g)).toHaveLength(5);
    await table(user, "Remove the row");
    expect(written()?.match(/<tr>/g)).toHaveLength(4);
    // Nothing of it leaves the HTML of section 3.
    expect(storedHtml(cleanRichDescription(written()) ?? "")).toBe("");
  });

  it("turns the header row on and off, merges and splits cells, and removes the table", async () => {
    const { user, editor, written } = await mount(
      "<table><thead><tr><th><p>Rice</p></th><th><p>Time</p></th></tr></thead><tbody><tr><td><p>Basmati</p></td><td><p>12 min</p></td></tr></tbody></table><p>After</p>",
    );
    act(() => {
      editor.commands.setTextSelection(cellsOf(editor)[0]! + 2);
    });
    await table(user, "Make the header row a normal row");
    expect(written()).toBe(
      "<table><tbody><tr><td><p>Rice</p></td><td><p>Time</p></td></tr><tr><td><p>Basmati</p></td><td><p>12 min</p></td></tr></tbody></table><p>After</p>",
    );
    await table(user, "Make the first row a header row");
    expect(written()).toContain(
      "<thead><tr><th><p>Rice</p></th><th><p>Time</p></th></tr></thead>",
    );

    // Nothing to merge while the cursor is in one cell.
    await user.click(screen.getByRole("button", { name: "Table" }));
    expect(
      await screen.findByRole("menuitem", { name: "Merge the selected cells" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("menuitem", { name: "Split the cell" }),
    ).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");

    const cells = cellsOf(editor);
    act(() => {
      editor.commands.setCellSelection({
        anchorCell: cells[2]!,
        headCell: cells[3]!,
      });
    });
    await table(user, "Merge the selected cells");
    expect(written()).toContain(
      '<tbody><tr><td colspan="2"><p>Basmati</p><p>12 min</p></td></tr></tbody>',
    );
    const merged = written();
    expect(storedHtml(cleanRichDescription(merged) ?? "")).toBe(merged);

    await table(user, "Split the cell");
    expect(written()).toContain(
      "<tbody><tr><td><p>Basmati</p><p>12 min</p></td><td><p></p></td></tr></tbody>",
    );

    await table(user, "Remove the table");
    expect(written()).toBe("<p>After</p>");
  });

  it("drops colours, sizes and pictures of a pasted text and starts its headings at 2", async () => {
    const { editor, written } = await mount("");
    paste(
      editor,
      '<h1 style="color:red">Big</h1>' +
        '<p style="font-size:40px;text-align:center"><span style="color:#f00;font-size:30px">Red</span> <font color="blue" size="7">blue</font> <img src="https://example.com/x.png" alt="picture"> <b>bold</b> <i>it</i></p>' +
        "<h6>Six</h6><pre><code>code</code></pre>" +
        '<p><a href="javascript:alert(1)">bad</a> <a href="https://example.com" class="x" rel="nofollow">good</a></p>',
    );
    const html = written() ?? "";
    expect(html).toBe(
      "<h2>Big</h2>" +
        '<p style="text-align:center">Red blue <strong>bold</strong> <em>it</em></p>' +
        "<h4>Six</h4><p>code</p>" +
        '<p>bad <a href="https://example.com">good</a></p>',
    );
    expect(storedHtml(cleanRichDescription(html) ?? "")).toBe(html);
  });

  it("keeps sub and sup of a stored text, which the toolbar does not offer", async () => {
    const { editor, user, written } = await mount(
      "<p>H<sub>2</sub>O and x<sup>2</sup> more</p>",
    );
    await caret(editor);
    await user.keyboard("!");
    expect(written()).toBe("<p>H<sub>2</sub>O and x<sup>2</sup> more!</p>");
  });

  it("has one tab stop in the toolbar and moves inside it with the arrow keys", async () => {
    const { user } = await mount("<p>Hello</p>");
    const toolbar = screen.getByRole("toolbar");
    const stops = () =>
      within(toolbar)
        .getAllByRole("button")
        .filter((button) => button.tabIndex === 0);
    expect(stops()).toEqual([tool("Paragraph")]);

    act(() => tool("Paragraph").focus());
    await user.keyboard("{ArrowRight}");
    expect(tool("Heading 2")).toHaveFocus();
    expect(stops()).toEqual([tool("Heading 2")]);
    await user.keyboard("{End}");
    expect(tool("Clear formatting")).toHaveFocus();
    // A button that does nothing now keeps its place.
    await user.keyboard("{ArrowLeft}");
    expect(tool("Redo")).toHaveFocus();
    expect(tool("Redo")).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Home}{ArrowLeft}");
    expect(tool("Clear formatting")).toHaveFocus();
  });

  it("takes another text from the page without calling it a change", async () => {
    const { handle, onChange, box } = await mount("<p>Old</p>");
    let answer: RichText | undefined;
    act(() => {
      answer = handle.current?.load(
        '<p>New<br />text</p><p style="text-align:right">Right</p>',
      );
    });
    expect(answer).toEqual({
      html: '<p>New<br>text</p><p style="text-align:right">Right</p>',
      blank: false,
    });
    expect(box).toHaveTextContent("NewtextRight");
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      answer = handle.current?.load("");
    });
    expect(answer).toEqual({ html: "", blank: true });
  });

  it("says that a text of lines and empty cells has no visible character", async () => {
    const { user, onChange } = await mount("");
    await user.click(tool("Horizontal line"));
    expect(onChange.mock.lastCall?.[0]).toEqual({ html: "<hr>", blank: true });
  });

  it("shows the text without a toolbar to an admin who may only read", async () => {
    const { box } = await mount("<h2>Rice</h2><p>Long grain</p>", {
      editable: false,
    });
    expect(box).toHaveAttribute("contenteditable", "false");
    expect(box).toHaveAttribute("aria-readonly", "true");
    expect(box).toHaveTextContent("RiceLong grain");
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

// The body of an email of the composer (44): the same editor with another
// list of what the API keeps, and pictures that are uploaded first.
describe("the rich text editor for an email", () => {
  const stored = "http://localhost:3000/media/upload/0123456789abcdef01234567";
  const fresh = "http://localhost:3000/media/upload/89abcdef0123456789abcdef";
  const email = (
    pictures: RichTextPictures = { urls: [stored], upload: vi.fn() },
  ) => ({ format: "email" as const, pictures });

  it("has a Picture button and no justified text", async () => {
    await mount("<p>Hello</p>", email());
    expect(tool("Picture")).toBeInTheDocument();
    expect(tool("Align left")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Justify" })).toBeNull();
  });

  it("stays without the Picture button for the long description of a category", async () => {
    await mount("<p>Hello</p>");
    expect(screen.queryByRole("button", { name: "Picture" })).toBeNull();
    expect(tool("Justify")).toBeInTheDocument();
  });

  it("shows a picture of the email and drops every other one, also a pasted one", async () => {
    const { editor, written, onReady } = await mount(
      `<p>Hello<img src="${stored}" alt="A mango"><img src="https://example.com/x.png"></p>`,
      email(),
    );
    const start = `<p>Hello<img src="${stored}" alt="A mango"></p>`;
    expect(onReady).toHaveBeenLastCalledWith({ html: start, blank: false });

    await caret(editor);
    paste(
      editor,
      '<p>Pasted<img src="data:image/png;base64,AAAA"><img src="https://example.com/y.png"></p>',
    );
    expect(written()).toBe(`${start.replace("</p>", "")}Pasted</p>`);
    // What the editor writes is what the API stores.
    expect(storedHtml(cleanEmailBody(written(), [stored]), "email")).toBe(
      written(),
    );
  });

  it("is not blank while a picture is all it holds", async () => {
    const { onReady } = await mount(`<p><img src="${stored}"></p>`, email());
    expect(onReady).toHaveBeenLastCalledWith({
      html: `<p><img src="${stored}"></p>`,
      blank: false,
    });
  });

  it("uploads a picture first and inserts it by the address the API answers", async () => {
    const upload = vi.fn(async () => fresh);
    const { user, editor, written } = await mount(
      "<p>Hello</p>",
      email({ urls: [], upload }),
    );
    await caret(editor);
    await user.click(tool("Picture"));
    const dialog = await screen.findByRole("dialog", {
      name: "Insert a picture",
    });
    // Without a file nothing is asked of the API.
    await user.click(
      within(dialog).getByRole("button", { name: "Insert the picture" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Choose a picture.",
    );
    expect(upload).not.toHaveBeenCalled();

    const file = new File([new Uint8Array([1, 2, 3])], "mango.png", {
      type: "image/png",
    });
    await user.upload(
      within(dialog).getByLabelText("Choose a JPEG, PNG or WebP picture"),
      file,
    );
    expect(within(dialog).getByText("mango.png")).toBeInTheDocument();
    await user.type(
      within(dialog).getByRole("textbox", { name: /Description/ }),
      "A ripe mango",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Insert the picture" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(upload).toHaveBeenCalledExactlyOnceWith(file);
    expect(written()).toBe(
      `<p>Hello<img src="${fresh}" alt="A ripe mango"></p>`,
    );
  });

  it("says in the dialog why the API refused a picture, and inserts nothing", async () => {
    const upload = vi.fn(async () => {
      throw new ApiError({
        status: 400,
        code: "EMAIL_FILE_INVALID",
        message: "A picture must be a JPEG, PNG or WebP file.",
      });
    });
    const { user, editor, onChange } = await mount(
      "<p>Hello</p>",
      email({ urls: [], upload }),
    );
    await caret(editor);
    await user.click(tool("Picture"));
    const dialog = await screen.findByRole("dialog");
    await user.upload(
      within(dialog).getByLabelText("Choose a JPEG, PNG or WebP picture"),
      new File([new Uint8Array([1])], "doc.png", { type: "image/png" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Insert the picture" }),
    );
    expect(await within(dialog).findByRole("alert")).not.toBeEmptyDOMElement();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("takes the pictures the API names when a text is put in", async () => {
    const { handle } = await mount("<p>Hello</p>", email({ urls: [] }));
    let text: RichText | undefined;
    act(() => {
      text = handle.current!.load(`<p><img src="${fresh}"></p>`, [fresh]);
    });
    expect(text).toEqual({ html: `<p><img src="${fresh}"></p>`, blank: false });
    // Without the name of the API the picture has no place.
    act(() => {
      text = handle.current!.load(
        '<p>a<img src="https://example.com/z.png"></p>',
      );
    });
    expect(text).toEqual({ html: "<p>a</p>", blank: false });
  });

  it("writes a link without a target and takes no address of the shop", async () => {
    const { user, editor, written } = await mount("<p>Hello</p>", email());
    await caret(editor);
    await selectHello(editor);
    await user.click(tool("Link"));
    const dialog = await screen.findByRole("dialog", { name: "Add a link" });
    expect(
      within(dialog).queryByRole("checkbox", { name: "Open in a new tab" }),
    ).toBeNull();
    const address = within(dialog).getByRole("textbox", { name: /Address/ });
    await user.type(address, "/en/legal/terms");
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    expect(
      await within(dialog).findByText(
        "Start the address with https://, http://, mailto: or tel:.",
      ),
    ).toBeInTheDocument();
    await user.clear(address);
    await user.type(address, "https://www.radhefoods.de");
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    await waitFor(() =>
      expect(written()).toBe(
        '<p><a href="https://www.radhefoods.de">Hello</a></p>',
      ),
    );
  });
});
