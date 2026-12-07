// A stand-in for `next/navigation` in component tests: the address is a
// value the test can read and set, and the hooks follow it.
//
// The panel also writes the address with the browser's History API, which
// the Next.js router follows (the filters of a list, `useUrlState`). The
// stand-in follows it the same way, and keeps the address of the test
// page (`window.location`) in step with its own.

import { useSyncExternalStore } from "react";

let url = new URL("http://localhost:3002/");
let params: Record<string, string> = {};
const listeners = new Set<() => void>();
const history: string[] = [];

/** The browser's own methods, before the stand-in listens to them. */
const browser =
  typeof window === "undefined"
    ? null
    : {
        push: window.history.pushState.bind(window.history),
        replace: window.history.replaceState.bind(window.history),
      };

/** Makes an address the one of the stand-in and of the test page. */
function show(path: string, state: unknown = null) {
  url = new URL(path, url);
  browser?.replace(state, "", `${url.pathname}${url.search}${url.hash}`);
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const testNavigation = {
  /** Sets the address before a component renders: `"/orders?status=delivered"`. */
  go(path: string, routeParams: Record<string, string> = {}) {
    url = new URL("http://localhost:3002/");
    show(path);
    params = routeParams;
    history.length = 0;
    emit();
  },
  /** The current address with its query. */
  get location() {
    return `${url.pathname}${url.search}`;
  },
  /** Where the component navigated to, in order. */
  get history(): readonly string[] {
    return history;
  },
};

function navigate(path: string, state: unknown = null) {
  show(path, state);
  history.push(`${url.pathname}${url.search}`);
  emit();
}

if (browser) {
  const follow =
    (write: History["replaceState"]): History["replaceState"] =>
    (state, unused, address) => {
      if (address == null) write(state, unused);
      else navigate(String(address), state);
    };
  window.history.pushState = follow(browser.push);
  window.history.replaceState = follow(browser.replace);
}

const router = {
  // The options of the router (`scroll`) are not a state of the entry.
  push: (path: string) => navigate(path),
  replace: (path: string) => navigate(path),
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  prefetch: () => undefined,
};

export const navigationMock = {
  useRouter: () => router,
  usePathname: () =>
    useSyncExternalStore(
      subscribe,
      () => url.pathname,
      () => url.pathname,
    ),
  useSearchParams: () => {
    const search = useSyncExternalStore(
      subscribe,
      () => url.search,
      () => url.search,
    );
    return new URLSearchParams(search);
  },
  useParams: () => params,
  redirect: (path: string) => navigate(path),
  notFound: () => {
    throw new Error("notFound() was called");
  },
};
