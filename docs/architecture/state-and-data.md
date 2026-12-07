# State and data fetching

How the panel reads and writes the data of the shop. The transport underneath is described in [API integration](../api/README.md).

## The query client

`src/lib/query/client.ts` creates one TanStack Query client per browser tab (`src/components/providers.tsx`).

| Setting                 | Value                                         | Why                                                        |
| ----------------------- | --------------------------------------------- | ---------------------------------------------------------- |
| `staleTime`             | 20 seconds                                    | Moving between pages does not ask again at once.           |
| `gcTime`                | 5 minutes                                     | Unused data is dropped.                                    |
| `refetchOnWindowFocus`  | on                                            | Other admins and customers change things.                  |
| Query `retry`           | up to 2 more attempts, only when `isRetryable` (network failure, 429, 502 to 504), with 1 s, 2 s, 4 s back-off capped at 8 s | Asking again can help and is safe for a read. |
| Mutation `retry`        | never                                         | A second attempt could do the thing twice.                 |

There is no caching by Next.js: every request is sent with `cache: "no-store"` from the browser, and nothing is fetched on the server.

## Reads

A feature keeps its hooks in `src/features/<area>/queries.ts`. A hook calls one function of `api` and uses a key from `src/lib/api/query-keys.ts`:

```ts
useQuery({
  queryKey: queryKeys.orders.detail(id),
  queryFn: ({ signal }) => api.orders.get(id, signal),
});
```

- Keys are built only in `query-keys.ts`, one group per resource (`orders`, `products`, `shipping`, …), so that an invalidation finds every list and record of a resource.
- The `signal` is passed on: a filter that changes cancels the request before it.
- Lists come in the two forms the API has: pages with a number (`PageResult`, shown with `Pagination`) and cursors (`CursorResult`, shown with `LoadMore` through `useInfiniteQuery`). Several lists ask a `count` endpoint beside the list.
- `pageFailed` in `src/lib/query/page-state.ts` decides when a record page has nothing to show: the request failed and there is no answer from before, or the API says the record is gone (404). A refetch that fails while the page is open keeps the answer it had, so a half-filled form is not replaced by an error.

## Writes

A mutation names what it makes stale in `meta.invalidates`; the mutation cache invalidates those keys after success:

```ts
useMutation({
  mutationFn: (input) => api.orders.setStatus(id, input),
  meta: { invalidates: invalidation.order },
});
```

- `invalidation` in `query-keys.ts` holds the lists of keys a kind of write touches (an order change also touches refunds, returns, the attention counts and so on). A new write uses or extends an entry there instead of listing keys in the feature.
- A failed mutation is shown as a toast by default (`onUnhandledMutationError` in `providers.tsx`). A form or a confirmation dialog that shows the error itself sets `meta.silent`.
- Where a write answers with the changed record, several features put that answer straight into the cache (`setQueryData`) and move a dragged row at once (`onMutate`); see the `queries.ts` of the feature. Everything else waits for the refetch.
- A save that needs several requests (the pack-size table of a product) runs them in a sequence that stops at the first refusal and reports what was saved ([products](../features/products.md)).

## Filters and lists in the address

`useUrlState` (`src/lib/hooks/use-url-state.ts`) keeps filters, search text, sort, page and the open tab in the query string. A list can be linked, survives a reload, and the back button returns to it as it was.

The address is written in place with `window.history.replaceState`, which the Next.js router follows (`useSearchParams` shows the new address). It is not a navigation of the router: that would ask the server for the same page again on every change, and the address would only change when the server has answered. `set` reads the address the browser has at that moment, so two changes in a row both stay, and it writes nothing when nothing changes.

A search field owns what is typed (`useSearchText`, `src/lib/hooks/use-search-text.ts`, used by `SearchField`). It writes the text 300 ms after the typing stops and takes the address back only when the address changes to something the field did not write itself: the back button, "Clear all", a link. Until 7 December 2026 the field copied every change of the address into itself, so a text that arrived late replaced what had been typed since, and the last characters were lost. The other search fields of the panel (the global search, the menu filter, the pickers in dialogs) keep their text in the component and never read it back; they use `useDebounced` for what they ask the API.

## Who is signed in

`AuthProvider` (`src/lib/auth/auth-provider.tsx`) asks `GET /v1/admin/auth/me` once and holds one of five states: `loading`, `unreachable`, `signedOut`, `authenticated`, `expired`. When another admin signs in, the query cache is cleared; when the same admin signs in again over an expired session, everything is invalidated instead and the open form stays. See [authentication](../security/authentication.md).

## Forms

`useZodForm` binds a zod schema to react-hook-form; `useSubmit` runs the mutation, puts the API's field problems (`VALIDATION_FAILED` details) on the fields and everything else into `FormError`. `UnsavedGuard` and `src/lib/unsaved.ts` ask before an edited form is left. See [patterns](../design-system/patterns.md).

## Time

`useNow` gives a clock that ticks for countdowns (a reservation, a lock). All formatting goes through `src/lib/format/dates.ts`, which shows German time (Europe/Berlin) whatever the admin's computer is set to.
