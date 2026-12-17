"use client";

import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { controlClass } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";

/**
 * A text field that offers rows while the admin types (a customer, a
 * product). The text is the admin's own: a row can be picked with the
 * arrow keys and Enter or with a click, and nothing has to be picked. The
 * rows come from the API; this field only shows them.
 */
export function SuggestInput<T>({
  id,
  value,
  onChange,
  rows,
  rowKey,
  renderRow,
  onPick,
  loading = false,
  failed = null,
  emptyText,
  listLabel,
  placeholder,
  inputRef,
  minLength = 1,
  className,
  footer,
  autoFocus,
  disabled,
  ...aria
}: {
  id?: string;
  value: string;
  onChange: (text: string) => void;
  /** `undefined`: nothing was asked yet. */
  rows: readonly T[] | undefined;
  rowKey: (row: T) => string;
  renderRow: (row: T) => ReactNode;
  onPick: (row: T) => void;
  loading?: boolean;
  /** Said in the list when the search failed. */
  failed?: string | null;
  /** Said in the list when the search found nothing. */
  emptyText?: string;
  /** What the list offers, for a screen reader. */
  listLabel: string;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** The list opens once this many characters are typed. */
  minLength?: number;
  className?: string;
  /** Under the rows: a way out of the search ("New customer"). */
  footer?: (close: () => void) => ReactNode;
  autoFocus?: boolean;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}) {
  const generated = useId();
  const listId = `${generated}-list`;
  const [open, setOpen] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const items = rows ?? [];
  const [active, setActive] = useState(items.length > 0 ? 0 : -1);
  const typedEnough = value.trim().length >= minLength;
  const shown = open && typedEnough;

  // Other rows arrived: the first one is the one Enter would take. The
  // rows themselves decide, not the array that holds them.
  const signature = items.map(rowKey).join("|");
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {
    setSeen(signature);
    setActive(items.length > 0 ? 0 : -1);
  }

  const pick = (row: T) => {
    setOpen(false);
    onPick(row);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (shown) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!typedEnough) return;
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (items.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + items.length) % items.length);
      return;
    }
    if (event.key === "Enter" && shown && active >= 0) {
      const row = items[active];
      if (row !== undefined) {
        event.preventDefault();
        pick(row);
      }
    }
  };

  return (
    <div
      ref={frame}
      className={cn("relative min-w-0", className)}
      onBlur={(event) => {
        // The focus left the field and its list: the list closes.
        if (!frame.current?.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <input
        {...aria}
        id={id}
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          shown && active >= 0 ? `${generated}-row-${active}` : undefined
        }
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          if (typedEnough && rows !== undefined) setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={cn(controlClass, "h-ctl w-full px-2.5", loading && "pr-8")}
      />
      {loading && shown ? (
        <Spinner className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-ink-subtle" />
      ) : null}
      <div
        hidden={!shown}
        className="glass-float absolute top-full right-0 left-0 z-30 mt-1 max-h-72 min-w-64 overflow-y-auto rounded-lg p-1"
      >
        <ul id={listId} role="listbox" aria-label={listLabel}>
          {items.map((row, index) => (
            <li
              key={rowKey(row)}
              id={`${generated}-row-${index}`}
              role="option"
              aria-selected={index === active}
              // The field keeps the focus: a click must not take it away first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(row)}
              onMouseEnter={() => setActive(index)}
              className={cn(
                "cursor-pointer rounded-sm px-2.5 py-1.5 text-13",
                index === active && "bg-ink/7",
              )}
            >
              {renderRow(row)}
            </li>
          ))}
        </ul>
        {failed ? (
          <p role="alert" className="px-2.5 py-2 text-13 text-danger-fg">
            {failed}
          </p>
        ) : null}
        {!failed && !loading && rows !== undefined && items.length === 0 ? (
          <p role="status" className="px-2.5 py-2 text-13 text-ink-muted">
            {emptyText}
          </p>
        ) : null}
        {footer ? (
          <div className="mt-1 border-t border-line pt-1">
            {footer(() => setOpen(false))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
