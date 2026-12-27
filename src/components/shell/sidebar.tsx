"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { CountBadge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/menu";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { Attention } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { routes } from "@/lib/routes";
import { AccountMenu } from "./account-menu";
import { FeatherMark, Logo } from "./logo";
import {
  filterNavigation,
  isActive,
  visibleNavigation,
  type NavGroup,
  type NavItem,
  type OwnCount,
} from "./nav";
import { useSidebarState } from "./sidebar-state";

/** What waits for a person, for the counts next to the entries. */
export function useAttention() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.attention,
    queryFn: ({ signal }) => api.attention.get(signal),
    enabled: can("orders.read"),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

/**
 * How many declarations of withdrawal wait for a decision (43.1,
 * `GET /withdrawals/count?status=received`): the number at the menu entry.
 * The attention overview does not carry them, so the menu asks by itself.
 */
export function useWithdrawalsWaiting() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.withdrawals.count({ status: "received" }),
    queryFn: ({ signal }) =>
      api.withdrawals.count({ status: "received" }, signal),
    enabled: can("orders.read"),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

/** Everything the menu counts: the attention overview, and the counts of an entry's own. */
export interface Waiting {
  attention: Attention | undefined;
  own: Partial<Record<OwnCount, number>>;
}

export function useWaiting(): Waiting {
  const attention = useAttention().data;
  const withdrawalsToDecide = useWithdrawalsWaiting().data?.total;
  return { attention, own: { withdrawalsToDecide } };
}

/** What waits behind an entry, when something does. */
export function waitingOf(item: NavItem, { attention, own }: Waiting) {
  const waiting = item.ownCount
    ? { count: own[item.ownCount] ?? 0, tone: "attention" as const }
    : attention
      ? item.count?.(attention)
      : undefined;
  return waiting && waiting.count > 0 ? waiting : undefined;
}

/** How much waits behind the entries of a group, for a group that is folded. */
function groupWaiting(group: NavGroup, waiting: Waiting) {
  return group.items.reduce(
    (sum, item) => sum + (waitingOf(item, waiting)?.count ?? 0),
    0,
  );
}

/** A quiet button of the sidebar's own: collapse, expand, filter. */
const railButtonClass =
  "flex shrink-0 items-center justify-center rounded-md text-ink-subtle transition-colors duration-150 hover:bg-nav-hover hover:text-ink";

/** The field that narrows the menu to the pages whose name matches. */
function MenuFilter({
  value,
  onChange,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const id = useId();
  return (
    <div className="flex h-ctl min-w-0 items-center gap-2 rounded-ctl border border-line bg-field px-2.5 transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-focus">
      <label htmlFor={id} className="sr-only">
        Filter the menu
      </label>
      <Search aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
      <input
        id={id}
        ref={inputRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.stopPropagation();
            onChange("");
          }
        }}
        placeholder="Filter the menu"
        autoComplete="off"
        spellCheck={false}
        className="h-full min-w-0 flex-1 bg-transparent text-13 text-ink outline-none placeholder:text-ink-subtle focus-visible:outline-none pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear the filter"
          className="flex size-5 shrink-0 items-center justify-center rounded-sm text-ink-subtle hover:text-ink"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * The navigation with its filter, used by the fixed sidebar and by the
 * drawer on small screens. A group folds away under its name; a folded
 * group still says how much waits inside it.
 */
export function SidebarNav({
  onNavigate,
  filterRef,
}: {
  onNavigate?: () => void;
  filterRef?: RefObject<HTMLInputElement | null>;
}) {
  const can = useCan();
  const pathname = usePathname();
  const counts = useWaiting();
  const { folded, toggleGroup } = useSidebarState();
  const [text, setText] = useState("");
  const listId = useId();
  const filtering = text.trim() !== "";
  const groups = filterNavigation(visibleNavigation(can), text);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-2.5 pb-1.5">
        <MenuFilter value={text} onChange={setText} inputRef={filterRef} />
      </div>
      <nav
        aria-label="Main"
        className="min-h-0 flex-1 scroll-thin overflow-y-auto px-2.5 pb-3"
      >
        {groups.length === 0 ? (
          <p className="px-2 py-6 text-center text-13 text-ink-subtle">
            No page is called “{text.trim()}”.
          </p>
        ) : null}
        {groups.map((group, index) => {
          const label = group.label;
          // The group of the page in use stays open, and so does every
          // group while the filter narrows the menu.
          const holdsCurrent = group.items.some((item) =>
            isActive(item, pathname),
          );
          const open =
            label === null ||
            filtering ||
            holdsCurrent ||
            !folded.includes(label);
          const waiting = groupWaiting(group, counts);
          const id = `${listId}-${index}`;
          return (
            <div key={label ?? "start"}>
              {label ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={id}
                  onClick={() => toggleGroup(label)}
                  className="mt-2.5 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs font-semibold text-ink-subtle transition-colors hover:text-ink pointer-coarse:h-9"
                >
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {!open && waiting > 0 ? (
                    <>
                      <CountBadge count={waiting} tone="attention" />
                      <span className="sr-only">waiting</span>
                    </>
                  ) : null}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 shrink-0 transition-transform duration-200",
                      !open && "-rotate-90",
                    )}
                  />
                </button>
              ) : null}
              {open ? (
                <ul id={id} className="flex flex-col gap-px">
                  {group.items.map((item) => {
                    const active = isActive(item, pathname);
                    const itemWaiting = waitingOf(item, counts);
                    const Icon = item.icon;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={onNavigate}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "relative flex h-8 items-center gap-2.5 rounded-md px-2 text-13 transition-colors duration-150 pointer-coarse:h-10",
                            active
                              ? // The leaf at the edge of the window marks the page in use.
                                "bg-nav-active font-semibold text-nav-active-fg before:absolute before:inset-y-1.5 before:-left-2.5 before:w-[3px] before:rounded-r-full before:bg-accent"
                              : "font-medium text-ink-muted hover:bg-nav-hover hover:text-ink",
                          )}
                        >
                          <Icon
                            aria-hidden="true"
                            className="size-4 shrink-0"
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {item.label}
                          </span>
                          {itemWaiting ? (
                            <>
                              <CountBadge
                                count={itemWaiting.count}
                                tone={itemWaiting.tone}
                              />
                              <span className="sr-only">waiting</span>
                            </>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          );
        })}
      </nav>
    </div>
  );
}

/** The navigation as a rail of icons; the name of a page is its tooltip. */
function SidebarRail() {
  const can = useCan();
  const pathname = usePathname();
  const counts = useWaiting();
  const groups = visibleNavigation(can);

  return (
    <nav
      aria-label="Main"
      className="no-scrollbar flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto py-2"
    >
      {groups.map((group, index) => (
        <div
          key={group.label ?? "start"}
          className="flex flex-col items-center gap-0.5"
        >
          {index > 0 ? (
            <span aria-hidden="true" className="my-1 h-px w-5 bg-line" />
          ) : null}
          {group.items.map((item) => {
            const active = isActive(item, pathname);
            const waiting = waitingOf(item, counts);
            const Icon = item.icon;
            return (
              <Tooltip
                key={item.href}
                side="right"
                content={
                  waiting ? `${item.label} · ${waiting.count}` : item.label
                }
              >
                <Link
                  href={item.href}
                  aria-label={
                    waiting
                      ? `${item.label}, ${waiting.count} waiting`
                      : item.label
                  }
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex size-9 items-center justify-center rounded-md transition-colors duration-150",
                    active
                      ? "bg-nav-active text-nav-active-fg"
                      : "text-ink-muted hover:bg-nav-hover hover:text-ink",
                  )}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {waiting ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute top-1 right-1 size-2 rounded-full ring-2 ring-canvas",
                        waiting.tone === "danger"
                          ? "bg-danger-dot"
                          : "bg-attention-dot",
                      )}
                    />
                  ) : null}
                </Link>
              </Tooltip>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/**
 * The sidebar of wide screens: a pane of glass flush against the left edge
 * of the window, as tall as the window. It collapses to a rail of icons,
 * and remembers that.
 */
export function Sidebar() {
  const { collapsed, setCollapsed } = useSidebarState();
  const filterRef = useRef<HTMLInputElement | null>(null);
  const wantsFilter = useRef(false);

  // "Filter the menu" on the rail opens the menu with the caret in the field.
  useEffect(() => {
    if (collapsed || !wantsFilter.current) return;
    wantsFilter.current = false;
    filterRef.current?.focus();
  }, [collapsed]);

  return (
    <aside
      className={cn(
        "glass-panel fixed inset-y-0 left-0 z-30 hidden flex-col border-y-0 border-l-0 transition-[width] duration-200 lg:flex",
        collapsed ? "w-14" : "w-58",
      )}
    >
      {collapsed ? (
        <>
          <div className="flex h-(--bar-h) shrink-0 items-center justify-center">
            <Link
              href={routes.today}
              aria-label="Radhe Foods Admin, start page"
              className="rounded-full"
            >
              <FeatherMark size={26} />
            </Link>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-0.5 border-b border-line pb-2">
            <Tooltip side="right" content="Expand the menu">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="Expand the menu"
                aria-expanded={false}
                className={cn(railButtonClass, "size-9")}
              >
                <PanelLeftOpen aria-hidden="true" className="size-4" />
              </button>
            </Tooltip>
            <Tooltip side="right" content="Filter the menu">
              <button
                type="button"
                onClick={() => {
                  wantsFilter.current = true;
                  setCollapsed(false);
                }}
                aria-label="Filter the menu"
                className={cn(railButtonClass, "size-9")}
              >
                <Search aria-hidden="true" className="size-4" />
              </button>
            </Tooltip>
          </div>
          <SidebarRail />
          <div className="flex shrink-0 justify-center border-t border-line py-2.5">
            <AccountMenu side="right" align="end" />
          </div>
        </>
      ) : (
        <>
          <div className="flex h-(--bar-h) shrink-0 items-center justify-between gap-2 pr-2 pl-3.5">
            <Link
              href={routes.today}
              aria-label="Radhe Foods Admin, start page"
              className="rounded-md"
            >
              <Logo height={26} />
            </Link>
            <Tooltip side="right" content="Collapse to icons">
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Collapse the menu to icons"
                aria-expanded
                className={cn(railButtonClass, "size-7")}
              >
                <PanelLeftClose aria-hidden="true" className="size-4" />
              </button>
            </Tooltip>
          </div>
          <SidebarNav filterRef={filterRef} />
          <div className="shrink-0 border-t border-line p-1.5">
            <AccountMenu look="card" side="top" align="start" />
          </div>
        </>
      )}
    </aside>
  );
}
