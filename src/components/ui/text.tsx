"use client";

import { createContext, useContext, type ReactNode } from "react";
import { describeError, type ErrorNotice } from "@/lib/api/error-text";
import {
  describePermission,
  missingPermissionHint,
} from "@/lib/auth/permissions";
import { plural } from "@/lib/format/names";

/**
 * The words the shared parts say by themselves: "Previous", "Try again",
 * "Clear all". The panel is English, so English is what they say. One area
 * (Billing & Accounting, section 40) also speaks German: it puts its own
 * words here for everything inside it, and the lists, dialogs and forms it
 * uses follow without a prop each.
 */
export interface UiText {
  loading: string;
  close: string;
  tryAgain: string;
  /** Above a list that did not load. */
  listFailed: string;
  selectAllRows: string;
  clearAll: string;
  removeFilter: (label: string) => string;
  clearSearch: string;
  pages: string;
  previous: string;
  next: string;
  page: (page: number) => string;
  /** "3 products": a number with what is counted. */
  count: (total: number, noun: string) => string;
  /** "25 to 48 of 57 products". */
  range: (first: number, last: number, count: string) => string;
  pagesBetween: (from: number, to: number) => string;
  jumpToPage: string;
  pageFromTo: (from: number, to: number) => string;
  go: string;
  /** The button that closes a confirmation without doing anything. */
  notNow: string;
  checkFirst: string;
  optional: string;
  /** Instead of a page the role does not open. */
  pageClosed: string;
  pageClosedWhy: (permission: string, role: string) => string;
  /** The hint of a button the role does not allow (`billing.manage`). */
  missingPermission: (permission: string) => string;
  request: (id: string) => string;
  /** The sentence for an error, with what the API said when nobody expected it. */
  describeError: (error: unknown) => ErrorNotice;
}

export const UI_TEXT_EN: UiText = {
  loading: "Loading",
  close: "Close",
  tryAgain: "Try again",
  listFailed: "This list could not be loaded",
  selectAllRows: "Select all rows",
  clearAll: "Clear all",
  removeFilter: (label) => `Remove the filter ${label}`,
  clearSearch: "Clear the search",
  pages: "Pages",
  previous: "Previous",
  next: "Next",
  page: (page) => `Page ${page}`,
  count: (total, noun) => plural(total, noun),
  range: (first, last, count) =>
    `${first.toLocaleString("en")} to ${last.toLocaleString("en")} of ${count}`,
  pagesBetween: (from, to) => `Pages ${from} to ${to}`,
  jumpToPage: "Jump to page",
  pageFromTo: (from, to) => `A page from ${from} to ${to}`,
  go: "Go",
  notNow: "Not now",
  checkFirst: "Check before you go on.",
  optional: "optional",
  pageClosed: "Your role does not open this page",
  pageClosedWhy: (permission, role) =>
    `It needs “${describePermission(permission)}”. Your role is “${role}”. An admin who manages roles can change that.`,
  missingPermission: missingPermissionHint,
  request: (id) => `Request ${id}`,
  describeError,
};

const UiTextContext = createContext<UiText>(UI_TEXT_EN);

/** Gives everything inside other words for the shared parts. */
export function UiTextProvider({
  text,
  children,
}: {
  text: UiText;
  children: ReactNode;
}) {
  return (
    <UiTextContext.Provider value={text}>{children}</UiTextContext.Provider>
  );
}

export function useUiText(): UiText {
  return useContext(UiTextContext);
}
