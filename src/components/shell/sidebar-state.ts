"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

export const SIDEBAR_STORAGE_KEY = "rf.admin.sidebar";

export interface SidebarState {
  /** The sidebar is a rail of icons. */
  collapsed: boolean;
  /** The labels of the groups that are folded. */
  folded: string[];
}

const OPEN: SidebarState = { collapsed: false, folded: [] };
const OPEN_TEXT = JSON.stringify(OPEN);

const listeners = new Set<() => void>();
/** What applies when the browser keeps nothing: the choice lasts for the visit. */
let memory: string | null = null;

/** Reads what was stored; anything that is not this shape counts as "all open". */
export function parseSidebarState(text: string | null): SidebarState {
  if (!text) return OPEN;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return OPEN;
    const { collapsed, folded } = value as Record<string, unknown>;
    return {
      collapsed: collapsed === true,
      folded: Array.isArray(folded)
        ? folded.filter((label): label is string => typeof label === "string")
        : [],
    };
  } catch {
    return OPEN;
  }
}

function read(): string {
  if (memory !== null) return memory;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) ?? OPEN_TEXT;
  } catch {
    return OPEN_TEXT;
  }
}

function write(next: SidebarState): void {
  const text = JSON.stringify(next);
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, text);
    memory = null;
  } catch {
    // Storage is blocked: the choice lasts until the page is left.
    memory = text;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/**
 * How the admin left the sidebar: a rail or the full menu, and which groups
 * are folded. Kept in the browser, so it is the same on the next visit and
 * in every tab. The server draws the full menu.
 */
export function useSidebarState() {
  const text = useSyncExternalStore(subscribe, read, () => OPEN_TEXT);
  const state = useMemo(() => parseSidebarState(text), [text]);

  const setCollapsed = useCallback((collapsed: boolean) => {
    write({ ...parseSidebarState(read()), collapsed });
  }, []);

  const toggleGroup = useCallback((label: string) => {
    const current = parseSidebarState(read());
    const folded = current.folded.includes(label)
      ? current.folded.filter((other) => other !== label)
      : [...current.folded, label];
    write({ ...current, folded });
  }, []);

  return { ...state, setCollapsed, toggleGroup };
}
