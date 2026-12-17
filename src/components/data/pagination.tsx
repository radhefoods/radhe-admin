"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { useUiText } from "@/components/ui/text";
import { errorMessage } from "@/lib/api/error-text";
import { isSessionError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";

/** A run of pages that is not shown: the first and the last page of it. */
export interface PageGap {
  from: number;
  to: number;
}

/**
 * The pages a pager shows as buttons: the first, the last, the current one
 * and its neighbours. Everything between is a gap. Up to seven pages are
 * all shown; a gap of one page is shown as that page.
 */
export function pageWindow(
  page: number,
  totalPages: number,
): (number | PageGap)[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const shown = new Set([1, totalPages, page - 1, page, page + 1]);
  // At either end the window keeps its width, so the bar does not jump.
  if (page <= 3) for (const n of [2, 3, 4]) shown.add(n);
  if (page >= totalPages - 2) {
    for (const n of [totalPages - 1, totalPages - 2, totalPages - 3]) {
      shown.add(n);
    }
  }
  const pages = [...shown]
    .filter((n) => n >= 1 && n <= totalPages)
    .sort((x, y) => x - y);
  const entries: (number | PageGap)[] = [];
  pages.forEach((n, index) => {
    const before = pages[index - 1];
    if (before !== undefined && n - before === 2) entries.push(before + 1);
    else if (before !== undefined && n - before > 2) {
      entries.push({ from: before + 1, to: n - 1 });
    }
    entries.push(n);
  });
  return entries;
}

const pillClass =
  "flex h-ctl-sm min-w-7 items-center justify-center rounded-sm px-1.5 text-13 font-semibold tabular transition-[background-color,color,box-shadow] duration-150 pointer-coarse:min-w-9";

const quietPillClass =
  "text-ink-muted hover:bg-ink/7 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-muted";

/**
 * Pages of a list the API counts (products): "25 to 48 of 57 products" and
 * a bar of numbered buttons, with the pages between behind "…".
 */
export function Pagination({
  page,
  limit,
  total,
  totalPages,
  onPage,
  noun,
  className,
}: {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  onPage: (page: number) => void;
  /** What is counted: "product". */
  noun: string;
  className?: string;
}) {
  const ui = useUiText();
  if (total === 0) return null;
  const first = (page - 1) * limit + 1;
  const last = Math.min(total, page * limit);
  return (
    <nav
      aria-label={ui.pages}
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 text-13 text-ink-muted",
        className,
      )}
    >
      <p className="tabular" aria-live="polite">
        {total <= limit
          ? ui.count(total, noun)
          : ui.range(first, last, ui.count(total, noun))}
      </p>
      {totalPages > 1 ? (
        <div className="glass-card flex items-center gap-0.5 rounded-lg p-0.5">
          <button
            type="button"
            aria-label={ui.previous}
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
            className={cn(pillClass, quietPillClass)}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
          {pageWindow(page, totalPages).map((entry) =>
            typeof entry === "number" ? (
              <button
                key={entry}
                type="button"
                aria-label={ui.page(entry)}
                aria-current={entry === page ? "page" : undefined}
                onClick={() => onPage(entry)}
                className={cn(
                  pillClass,
                  entry === page
                    ? "bg-accent bg-grad-accent text-accent-fg shadow-glow"
                    : quietPillClass,
                )}
              >
                {entry}
              </button>
            ) : (
              <GapPages key={entry.from} gap={entry} onPage={onPage} />
            ),
          )}
          <button
            type="button"
            aria-label={ui.next}
            disabled={page >= totalPages}
            onClick={() => onPage(page + 1)}
            className={cn(pillClass, quietPillClass)}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      ) : null}
    </nav>
  );
}

/** The pages between, behind "…": a few as a grid, many as a number to type. */
function GapPages({
  gap,
  onPage,
}: {
  gap: PageGap;
  onPage: (page: number) => void;
}) {
  const id = useId();
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const count = gap.to - gap.from + 1;
  const go = (page: number) => {
    setOpen(false);
    setText("");
    onPage(page);
  };
  const typed = Number(text);
  const valid =
    text !== "" &&
    Number.isInteger(typed) &&
    typed >= gap.from &&
    typed <= gap.to;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) go(typed);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={ui.pagesBetween(gap.from, gap.to)}
        className={cn(pillClass, quietPillClass, "px-0")}
      >
        …
      </PopoverTrigger>
      <PopoverContent align="center" side="top" className="w-60 p-2.5">
        <p className="px-1 pb-1.5 text-xs font-semibold text-ink-subtle">
          {ui.jumpToPage}
        </p>
        {count <= 50 ? (
          <div className="grid max-h-56 scroll-thin grid-cols-5 gap-1 overflow-y-auto">
            {Array.from({ length: count }, (_, index) => gap.from + index).map(
              (n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => go(n)}
                  className="h-8 rounded-md text-13 font-semibold text-ink-muted tabular transition-colors hover:bg-accent-soft hover:text-accent-text"
                >
                  {n}
                </button>
              ),
            )}
          </div>
        ) : (
          <form onSubmit={submit} className="flex items-center gap-2">
            <label htmlFor={id} className="sr-only">
              {ui.pageFromTo(gap.from, gap.to)}
            </label>
            <Input
              id={id}
              inputMode="numeric"
              value={text}
              onChange={(event) => setText(event.target.value.trim())}
              placeholder={`${gap.from} to ${gap.to}`}
              className="tabular"
            />
            <Button type="submit" size="sm" variant="primary" disabled={!valid}>
              {ui.go}
            </Button>
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The end of a list the API pages by cursor (0.8): the page carries no
 * total, so the panel says how many rows it shows, how many there are
 * (`GET …/count`, when known) and offers the next page.
 */
export function LoadMore({
  shown,
  total,
  noun,
  hasMore,
  loading,
  onLoadMore,
  error,
  className,
}: {
  shown: number;
  /** How many rows match the filters in all; unknown while it loads. */
  total?: number;
  noun: string;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  /**
   * Why the next page did not come (`isFetchNextPageError`): the rows that
   * are shown stay, and the list says that it is not complete.
   */
  error?: unknown;
  className?: string;
}) {
  if (shown === 0) return null;
  const counted = typeof total === "number" && total >= shown;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 text-13 text-ink-muted",
        className,
      )}
    >
      {error && !isSessionError(error) ? (
        <p role="alert" className="w-full text-danger-fg">
          The next rows could not be loaded: {errorMessage(error)}
        </p>
      ) : null}
      <p className="tabular" aria-live="polite">
        {hasMore
          ? counted
            ? `Showing ${shown.toLocaleString("en")} of ${plural(total, noun)}`
            : `Showing ${plural(shown, noun)}`
          : `${plural(shown, noun)}, that is all`}
      </p>
      {hasMore ? (
        <Button size="sm" loading={loading} onClick={onLoadMore}>
          {error ? "Try again" : "Load more"}
        </Button>
      ) : null}
    </div>
  );
}
