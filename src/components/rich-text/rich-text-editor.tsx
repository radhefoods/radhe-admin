"use client";

import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import {
  Bold,
  ChevronDown,
  Heading2,
  Heading3,
  Heading4,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Table as TableIcon,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  TextQuote,
  Underline,
  Undo2,
  Unlink,
} from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Field, useControlProps } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from "@/components/ui/menu";
import { errorMessage } from "@/lib/api/error-text";
import { isSessionError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import {
  HEADING_LEVELS,
  alignmentsOf,
  pastedHtml,
  richTextExtensions,
  type Alignment,
  type HeadingLevel,
} from "./extensions";
import {
  PICTURE_ALT_MAX_LENGTH,
  linkProblem,
  storedHtml,
  type RichTextFormat,
} from "./html";

/** What an editor holds, as it would be sent. */
export interface RichText {
  /** The HTML of `storedHtml`; `""` for an editor without content. */
  html: string;
  /** No visible character: the API stores such a text as none. */
  blank: boolean;
}

export interface RichTextHandle {
  /**
   * Replaces the content, without reporting a change, and answers what the
   * editor holds then. `pictures`: the addresses the text may show now.
   */
  load: (html: string, pictures?: readonly string[]) => RichText;
  focus: () => void;
}

/** The pictures of a text that may show some (the body of an email). */
export interface RichTextPictures {
  /** The addresses of the pictures uploaded to the text so far. */
  urls: readonly string[];
  /**
   * Stores a picture and answers its address: the `src` the editor writes.
   * It rejects with the error of the API, which the dialog shows. Without
   * it the toolbar has no "Picture".
   */
  upload?: (file: File) => Promise<string>;
}

export interface RichTextEditorProps {
  /** The name of the text field, read out by a screen reader. */
  label: string;
  /** The language of the text (`en`, `de`): spell check and pronunciation. */
  lang?: string;
  /** The HTML the editor starts with. Later texts are put in with `load`. */
  initialHtml: string;
  /** Which text is written, and so what the API keeps of it. Default `page`. */
  format?: RichTextFormat;
  /** With it the toolbar has "Picture" (format `email` only). */
  pictures?: RichTextPictures;
  /** `false`: the text is shown and cannot be changed; the toolbar is gone. */
  editable?: boolean;
  /** The editor exists and holds `initialHtml`. */
  onReady?: (text: RichText) => void;
  /** The admin changed the text. */
  onChange?: (text: RichText) => void;
  /** Ids of the hint and the error that belong to the text. */
  describedBy?: string;
  invalid?: boolean;
  ref?: Ref<RichTextHandle>;
  className?: string;
}

function textOf(editor: Editor, format: RichTextFormat): RichText {
  let pictures = false;
  if (format === "email") {
    editor.state.doc.descendants((node) => {
      if (node.type.name === "picture") pictures = true;
      return !pictures;
    });
  }
  return {
    html: storedHtml(editor.getHTML(), format),
    blank:
      !pictures &&
      editor.state.doc.textContent.replace(/\u00a0/g, " ").trim() === "",
  };
}

// --- Toolbar ----------------------------------------------------------------

/** One tab stop for the whole toolbar; the arrow keys move inside it. */
const ToolbarContext = createContext<{
  current: string;
  setCurrent: (name: string) => void;
}>({ current: "", setCurrent: () => undefined });

const toolClass =
  "aria-pressed:bg-accent-soft aria-pressed:text-accent-text aria-disabled:pointer-events-none";

function ToolButton({
  name,
  label,
  pressed,
  disabled = false,
  onRun,
  children,
}: {
  name: string;
  label: string;
  /** Left out for a button that does something once (a line, undo). */
  pressed?: boolean;
  disabled?: boolean;
  onRun: () => void;
  children: ReactNode;
}) {
  const { current, setCurrent } = useContext(ToolbarContext);
  return (
    <Tooltip content={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        data-tool={name}
        aria-label={label}
        aria-pressed={pressed}
        // Not `disabled`: the button keeps its place in the arrow-key order.
        aria-disabled={disabled || undefined}
        tabIndex={current === name ? 0 : -1}
        onFocus={() => setCurrent(name)}
        // The selection of the text stays while the button is pressed.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!disabled) onRun();
        }}
        className={toolClass}
      >
        {children}
      </Button>
    </Tooltip>
  );
}

const Divider = () => (
  <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line" />
);

const HEADING_ICON: Record<HeadingLevel, ReactNode> = {
  2: <Heading2 />,
  3: <Heading3 />,
  4: <Heading4 />,
};

const ALIGNMENT_TOOL: Record<Alignment, { label: string; icon: ReactNode }> = {
  left: { label: "Align left", icon: <TextAlignStart /> },
  center: { label: "Centre", icon: <TextAlignCenter /> },
  right: { label: "Align right", icon: <TextAlignEnd /> },
  justify: { label: "Justify", icon: <TextAlignJustify /> },
};

/** Whether the table the cursor is in starts with a row of header cells. */
function hasHeaderRow(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === "table") {
      return node.firstChild?.firstChild?.type.name === "tableHeader";
    }
  }
  return false;
}

/**
 * The entries of the table menu. Drawn when the menu opens, so what is
 * possible is asked of the editor for the place the cursor is at then.
 */
function TableItems({
  editor,
  onAct,
}: {
  editor: Editor;
  /** An entry was chosen. */
  onAct: () => void;
}) {
  const can = editor.can();
  const chain = () => editor.chain().focus();
  const item = (
    label: string,
    enabled: boolean,
    run: () => void,
    danger = false,
  ) => (
    <DropdownMenuItem
      disabled={!enabled}
      danger={danger}
      onSelect={() => {
        onAct();
        run();
      }}
    >
      {label}
    </DropdownMenuItem>
  );
  return (
    <>
      {item("Insert a table", can.insertTable(), () =>
        chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      )}
      <DropdownMenuSeparator />
      {item("Add a row above", can.addRowBefore(), () =>
        chain().addRowBefore().run(),
      )}
      {item("Add a row below", can.addRowAfter(), () =>
        chain().addRowAfter().run(),
      )}
      {item("Remove the row", can.deleteRow(), () => chain().deleteRow().run())}
      <DropdownMenuSeparator />
      {item("Add a column left", can.addColumnBefore(), () =>
        chain().addColumnBefore().run(),
      )}
      {item("Add a column right", can.addColumnAfter(), () =>
        chain().addColumnAfter().run(),
      )}
      {item("Remove the column", can.deleteColumn(), () =>
        chain().deleteColumn().run(),
      )}
      <DropdownMenuSeparator />
      {item(
        hasHeaderRow(editor)
          ? "Make the header row a normal row"
          : "Make the first row a header row",
        can.toggleHeaderRow(),
        () => chain().toggleHeaderRow().run(),
      )}
      {item("Merge the selected cells", can.mergeCells(), () =>
        chain().mergeCells().run(),
      )}
      {item("Split the cell", can.splitCell(), () => chain().splitCell().run())}
      <DropdownMenuSeparator />
      {item(
        "Remove the table",
        can.deleteTable(),
        () => chain().deleteTable().run(),
        true,
      )}
    </>
  );
}

function TableMenu({ editor }: { editor: Editor }) {
  const { current, setCurrent } = useContext(ToolbarContext);
  // A chosen entry gives the keyboard back to the text, not to the button.
  const acted = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-tool="table"
          tabIndex={current === "table" ? 0 : -1}
          onFocus={() => setCurrent("table")}
          className="gap-1 px-1.5"
        >
          <TableIcon />
          Table
          <ChevronDown className="text-ink-subtle" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          if (!acted.current) return;
          acted.current = false;
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <TableItems
          editor={editor}
          onAct={() => {
            acted.current = true;
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// --- Link -------------------------------------------------------------------

interface LinkDraft {
  /** The cursor is in a link: it is changed or removed. */
  existing: boolean;
  /** Nothing is selected and there is no link: the dialog asks for the text. */
  needsText: boolean;
  text: string;
  href: string;
  newTab: boolean;
}

function linkDraft(editor: Editor): LinkDraft {
  const existing = editor.isActive("link");
  const attributes = editor.getAttributes("link") as {
    href?: string | null;
    target?: string | null;
  };
  return {
    existing,
    needsText: !existing && editor.state.selection.empty,
    text: "",
    href: existing ? (attributes.href ?? "") : "",
    newTab: existing ? attributes.target === "_blank" : false,
  };
}

function AddressInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      {...useControlProps()}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      inputMode="url"
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      placeholder="https://"
      autoFocus
    />
  );
}

function TextInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      {...useControlProps()}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      autoComplete="off"
    />
  );
}

function LinkDialog({
  editor,
  format,
  draft,
  onClose,
}: {
  editor: Editor;
  format: RichTextFormat;
  /** `null` closes the dialog. */
  draft: LinkDraft | null;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(draft);
  const [values, setValues] = useState(draft);
  const [errors, setErrors] = useState<{ href?: string; text?: string }>({});
  if (draft && draft !== shown) {
    setShown(draft);
    setValues(draft);
    setErrors({});
  }
  const newTabId = useId();
  // After an answer the keyboard goes back to the text.
  const acted = useRef(false);
  const form = values ?? shown;

  function close(done: boolean): void {
    acted.current = done;
    onClose();
  }

  function save(): void {
    if (!form) return;
    const href = form.href.trim();
    const text = form.text.trim();
    const problems = {
      href: linkProblem(href, format) ?? undefined,
      text:
        form.needsText && text === ""
          ? "Enter the text of the link."
          : undefined,
    };
    setErrors(problems);
    if (problems.href || problems.text) return;
    // An email has no `target`: the mail program decides where a link opens.
    const attributes = {
      href,
      target: format === "page" && form.newTab ? "_blank" : null,
    };
    const chain = editor.chain().focus();
    if (form.needsText) {
      chain.insertContent({
        type: "text",
        text,
        marks: [{ type: "link", attrs: attributes }],
      });
    } else {
      if (form.existing) chain.extendMarkRange("link");
      chain.setLink(attributes);
    }
    chain.run();
    close(true);
  }

  function remove(): void {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    close(true);
  }

  return (
    <Dialog
      open={draft !== null}
      onOpenChange={(open) => {
        if (!open) close(false);
      }}
    >
      <DialogContent
        size="sm"
        onCloseAutoFocus={(event) => {
          if (!acted.current) return;
          acted.current = false;
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        {form ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              save();
            }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <DialogHeader
              title={form.existing ? "Change the link" : "Add a link"}
            />
            <DialogBody>
              {form.needsText ? (
                <Field label="Text" required error={errors.text}>
                  <TextInput
                    value={form.text}
                    onChange={(text) => setValues({ ...form, text })}
                  />
                </Field>
              ) : null}
              <Field
                label="Address"
                required
                error={errors.href}
                hint={
                  format === "email"
                    ? "A web address (https://…), an email address (mailto:…) or a telephone number (tel:…)."
                    : "A web address (https://…), an email address (mailto:…), a telephone number (tel:…), a page of the shop (/en/…) or a place on the page (#…)."
                }
              >
                <AddressInput
                  value={form.href}
                  onChange={(href) => setValues({ ...form, href })}
                />
              </Field>
              {format === "page" ? (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={newTabId}
                    checked={form.newTab}
                    onCheckedChange={(checked) =>
                      setValues({ ...form, newTab: checked === true })
                    }
                  />
                  <label htmlFor={newTabId} className="text-13 text-ink">
                    Open in a new tab
                  </label>
                </div>
              ) : null}
            </DialogBody>
            <DialogFooter>
              {form.existing ? (
                <Button
                  variant="danger-outline"
                  size="lg"
                  onClick={remove}
                  className="sm:mr-auto"
                >
                  Remove the link
                </Button>
              ) : null}
              <Button variant="ghost" size="lg" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="lg">
                {form.existing ? "Change the link" : "Add the link"}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// --- Picture ----------------------------------------------------------------

const PICTURE_TYPES = "image/jpeg,image/png,image/webp";

/**
 * Asks for a picture and its description, stores the picture, and puts it
 * into the text. The picture is uploaded first: the text names it by the
 * address the API answers, and by no other.
 */
function PictureDialog({
  editor,
  open,
  onClose,
  onInsert,
}: {
  editor: Editor;
  open: boolean;
  onClose: () => void;
  /** Stores the picture and inserts it. Rejects with the error of the API. */
  onInsert: (file: File, alt: string) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // After the picture is in the text the keyboard goes back to the text.
  const acted = useRef(false);

  function close(done: boolean): void {
    acted.current = done;
    setFile(null);
    setAlt("");
    setProblem(null);
    onClose();
  }

  async function insert(): Promise<void> {
    if (!file) {
      setProblem("Choose a picture.");
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      await onInsert(file, alt.trim());
      close(true);
    } catch (error) {
      if (!isSessionError(error)) setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) close(false);
      }}
    >
      <DialogContent
        size="sm"
        onCloseAutoFocus={(event) => {
          if (!acted.current) return;
          acted.current = false;
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void insert();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader
            title="Insert a picture"
            description="A JPEG, PNG or WebP file. It is stored with the email and shown at most 512 pixels wide."
          />
          <DialogBody>
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => input.current?.click()} disabled={busy}>
                  {file ? "Choose another picture" : "Choose a picture"}
                </Button>
                {file ? (
                  <span className="min-w-0 text-13 [overflow-wrap:anywhere] text-ink">
                    {file.name}
                  </span>
                ) : null}
              </div>
              <input
                ref={input}
                type="file"
                accept={PICTURE_TYPES}
                aria-label="Choose a JPEG, PNG or WebP picture"
                tabIndex={-1}
                className="sr-only"
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = "";
                  if (!picked) return;
                  setFile(picked);
                  setProblem(null);
                }}
              />
              {problem ? (
                <p role="alert" className="text-13 text-danger-fg">
                  {problem}
                </p>
              ) : null}
            </div>
            <Field
              label="Description"
              optional
              hint="What the picture shows, for a reader who cannot see it."
            >
              <PictureAltInput value={alt} onChange={setAlt} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="lg"
              disabled={busy}
              onClick={() => close(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="lg" loading={busy}>
              Insert the picture
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PictureAltInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      {...useControlProps()}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      maxLength={PICTURE_ALT_MAX_LENGTH}
      autoComplete="off"
    />
  );
}

function Toolbar({
  editor,
  label,
  format,
  onInsertPicture,
}: {
  editor: Editor;
  label: string;
  format: RichTextFormat;
  /** With it the toolbar has "Picture". */
  onInsertPicture?: (file: File, alt: string) => Promise<void>;
}) {
  const alignments = alignmentsOf(format);
  const [current, setCurrent] = useState("paragraph");
  const [link, setLink] = useState<LinkDraft | null>(null);
  const [picture, setPicture] = useState(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: at }) => ({
      heading:
        HEADING_LEVELS.find((level) => at.isActive("heading", { level })) ??
        null,
      paragraph: at.isActive("paragraph"),
      bold: at.isActive("bold"),
      italic: at.isActive("italic"),
      underline: at.isActive("underline"),
      strike: at.isActive("strike"),
      bulletList: at.isActive("bulletList"),
      orderedList: at.isActive("orderedList"),
      blockquote: at.isActive("blockquote"),
      align:
        alignments.find((alignment) => at.isActive({ textAlign: alignment })) ??
        null,
      link: at.isActive("link"),
      canUndo: at.can().undo(),
      canRedo: at.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    const tools = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[data-tool]"),
    ];
    const at = tools.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tools.length - 1
          : (at + (event.key === "ArrowRight" ? 1 : -1) + tools.length) %
            tools.length;
    tools[next]?.focus();
  }

  return (
    <ToolbarContext.Provider value={{ current, setCurrent }}>
      <div
        role="toolbar"
        aria-label={`Formatting of the ${label} text`}
        onKeyDown={onKeyDown}
        className="flex flex-wrap items-center gap-0.5 rounded-t-[inherit] border-b border-line bg-sunken px-1.5 py-1"
      >
        <ToolButton
          name="paragraph"
          label="Paragraph"
          pressed={state.paragraph && state.heading === null}
          onRun={() => chain().setParagraph().run()}
        >
          <Pilcrow />
        </ToolButton>
        {HEADING_LEVELS.map((level) => (
          <ToolButton
            key={level}
            name={`heading-${level}`}
            label={`Heading ${level}`}
            pressed={state.heading === level}
            onRun={() => chain().toggleHeading({ level }).run()}
          >
            {HEADING_ICON[level]}
          </ToolButton>
        ))}
        <Divider />
        <ToolButton
          name="bold"
          label="Bold"
          pressed={state.bold}
          onRun={() => chain().toggleBold().run()}
        >
          <Bold />
        </ToolButton>
        <ToolButton
          name="italic"
          label="Italic"
          pressed={state.italic}
          onRun={() => chain().toggleItalic().run()}
        >
          <Italic />
        </ToolButton>
        <ToolButton
          name="underline"
          label="Underline"
          pressed={state.underline}
          onRun={() => chain().toggleUnderline().run()}
        >
          <Underline />
        </ToolButton>
        <ToolButton
          name="strike"
          label="Strikethrough"
          pressed={state.strike}
          onRun={() => chain().toggleStrike().run()}
        >
          <Strikethrough />
        </ToolButton>
        <Divider />
        <ToolButton
          name="bullet-list"
          label="Bullet list"
          pressed={state.bulletList}
          onRun={() => chain().toggleBulletList().run()}
        >
          <List />
        </ToolButton>
        <ToolButton
          name="ordered-list"
          label="Numbered list"
          pressed={state.orderedList}
          onRun={() => chain().toggleOrderedList().run()}
        >
          <ListOrdered />
        </ToolButton>
        <Divider />
        {alignments.map((alignment) => (
          <ToolButton
            key={alignment}
            name={`align-${alignment}`}
            label={ALIGNMENT_TOOL[alignment].label}
            pressed={state.align === alignment}
            onRun={() => chain().setTextAlign(alignment).run()}
          >
            {ALIGNMENT_TOOL[alignment].icon}
          </ToolButton>
        ))}
        <Divider />
        <ToolButton
          name="link"
          label={state.link ? "Change the link" : "Link"}
          pressed={state.link}
          onRun={() => setLink(linkDraft(editor))}
        >
          <Link2 />
        </ToolButton>
        <ToolButton
          name="unlink"
          label="Remove the link"
          disabled={!state.link}
          onRun={() => chain().extendMarkRange("link").unsetLink().run()}
        >
          <Unlink />
        </ToolButton>
        {onInsertPicture ? (
          <ToolButton
            name="picture"
            label="Picture"
            onRun={() => setPicture(true)}
          >
            <ImagePlus />
          </ToolButton>
        ) : null}
        <TableMenu editor={editor} />
        <Divider />
        <ToolButton
          name="blockquote"
          label="Quote"
          pressed={state.blockquote}
          onRun={() => chain().toggleBlockquote().run()}
        >
          <TextQuote />
        </ToolButton>
        <ToolButton
          name="line"
          label="Horizontal line"
          onRun={() => chain().setHorizontalRule().run()}
        >
          <Minus />
        </ToolButton>
        <Divider />
        <ToolButton
          name="undo"
          label="Undo"
          disabled={!state.canUndo}
          onRun={() => chain().undo().run()}
        >
          <Undo2 />
        </ToolButton>
        <ToolButton
          name="redo"
          label="Redo"
          disabled={!state.canRedo}
          onRun={() => chain().redo().run()}
        >
          <Redo2 />
        </ToolButton>
        <ToolButton
          name="clear"
          label="Clear formatting"
          onRun={() =>
            chain().unsetAllMarks().clearNodes().unsetTextAlign().run()
          }
        >
          <RemoveFormatting />
        </ToolButton>
      </div>
      <LinkDialog
        editor={editor}
        format={format}
        draft={link}
        onClose={() => setLink(null)}
      />
      {onInsertPicture ? (
        <PictureDialog
          editor={editor}
          open={picture}
          onClose={() => setPicture(false)}
          onInsert={onInsertPicture}
        />
      ) : null}
    </ToolbarContext.Provider>
  );
}

// --- Editor -----------------------------------------------------------------

/**
 * A rich text editor that writes HTML: the formatting the API keeps for a
 * long text and nothing else (`./extensions`, `./html`). It holds its text
 * itself; the page hears of every change and puts another text in with
 * `load`.
 */
export function RichTextEditor({
  label,
  lang,
  initialHtml,
  format = "page",
  pictures,
  editable = true,
  onReady,
  onChange,
  describedBy,
  invalid = false,
  ref,
  className,
}: RichTextEditorProps) {
  const attributes = useMemo(
    () => ({
      class: "rich-text min-h-40 px-3.5 py-3 outline-none",
      role: "textbox",
      "aria-multiline": "true",
      "aria-label": label,
      ...(lang ? { lang } : {}),
      ...(editable ? {} : { "aria-readonly": "true" }),
      ...(describedBy ? { "aria-describedby": describedBy } : {}),
      ...(invalid ? { "aria-invalid": "true" } : {}),
    }),
    [label, lang, editable, describedBy, invalid],
  );
  // The addresses the text may show a picture by. The editor reads the set
  // whenever it reads HTML: at its start, on a paste and on `load`.
  const [known] = useState(() => new Set(pictures?.urls ?? []));
  const [extensions] = useState(() =>
    richTextExtensions(format, {
      knownPicture: pictures ? (src) => known.has(src) : undefined,
    }),
  );
  const urls = pictures?.urls;
  useEffect(() => {
    for (const url of urls ?? []) known.add(url);
  }, [known, urls]);
  const upload = pictures?.upload;

  const editor = useEditor({
    extensions,
    content: initialHtml,
    editable,
    // The page is rendered on the server first; the editor starts in the browser.
    immediatelyRender: false,
    editorProps: { transformPastedHTML: pastedHtml, attributes },
    onCreate: ({ editor: created }) => onReady?.(textOf(created, format)),
    onUpdate: ({ editor: changed }) => onChange?.(textOf(changed, format)),
  });

  // The name, the error and the hint of the text follow the page.
  useEffect(() => {
    editor?.setOptions({
      editable,
      editorProps: { transformPastedHTML: pastedHtml, attributes },
    });
  }, [editor, editable, attributes]);

  useImperativeHandle(
    ref,
    () => ({
      load: (html, allowed = []) => {
        for (const url of allowed) known.add(url);
        if (!editor) {
          return { html: storedHtml(html, format), blank: html === "" };
        }
        editor.commands.setContent(html, { emitUpdate: false });
        return textOf(editor, format);
      },
      focus: () => {
        editor?.commands.focus();
      },
    }),
    [editor, format, known],
  );

  const insertPicture =
    editor && upload
      ? async (file: File, alt: string) => {
          const src = await upload(file);
          known.add(src);
          editor
            .chain()
            .focus()
            .insertContent({
              type: "picture",
              attrs: { src, alt: alt === "" ? null : alt },
            })
            .run();
        }
      : undefined;

  return (
    <div
      className={cn(
        "rounded-ctl border border-line-strong bg-field shadow-card transition-[border-color,box-shadow] duration-150",
        "focus-within:border-accent focus-within:shadow-focus",
        invalid && "border-danger-dot",
        !editable && "bg-sunken",
        className,
      )}
    >
      {editor && editable ? (
        <Toolbar
          editor={editor}
          label={label}
          format={format}
          onInsertPicture={format === "email" ? insertPicture : undefined}
        />
      ) : null}
      <EditorContent
        editor={editor}
        className="max-h-[34rem] scroll-thin overflow-y-auto"
      />
    </div>
  );
}
