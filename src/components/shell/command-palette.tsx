"use client";

import { useQuery } from "@tanstack/react-query";
import { Command } from "cmdk";
import {
  Search,
  ShoppingBag,
  Tags,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Kbd } from "@/components/ui/surface";
import { planSearch, hasRemoteSearch } from "@/features/search/classify";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-text";
import { queryKeys } from "@/lib/api/query-keys";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { useCan } from "@/lib/auth/auth-provider";
import { formatMoney } from "@/lib/format/money";
import { personEmail, personName, translated } from "@/lib/format/names";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { routes } from "@/lib/routes";
import { heldByUnsavedChanges } from "@/lib/unsaved";
import { visibleNavigation } from "./nav";

interface Result {
  key: string;
  href: Route;
  icon: LucideIcon;
  title: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
}

/**
 * The global search: orders and customers by words of the number, the
 * name, the email or the phone, a product by words, and every page of the
 * panel. Opens with `/` or Ctrl/⌘ K.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const can = useCan();
  // A tax adviser finds the pages of the books here, and nothing of the shop (38).
  const { menu: accountingMenu, adviser } = useAccountingAccess();
  const [text, setText] = useState("");
  const debounced = useDebounced(text.trim(), 220);
  const plan = planSearch(debounced);
  const searching = hasRemoteSearch(plan);

  // A closed search starts empty the next time.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on close
    if (!open) setText("");
  }, [open]);

  const search = useQuery({
    queryKey: queryKeys.search(debounced),
    enabled: open && searching && !adviser,
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      // Each lookup stands for itself: one that fails (a role edited a
      // moment ago, a busy API) does not take the results of the others.
      const ask = {
        orders: Boolean(plan.query) && can("orders.read"),
        customers: Boolean(plan.query) && can("customers.read"),
        products: Boolean(plan.productQuery) && can("catalog.read"),
      };
      const [orders, customers, products] = await Promise.allSettled([
        ask.orders
          ? api.orders.list({ q: plan.query ?? undefined, limit: 5 }, signal)
          : null,
        ask.customers
          ? api.customers.list({ q: plan.query ?? undefined, limit: 5 }, signal)
          : null,
        ask.products
          ? api.products.list(
              { q: plan.productQuery ?? undefined, limit: 6 },
              signal,
            )
          : null,
      ]);
      const asked = Object.values(ask).filter(Boolean).length;
      const failed = [orders, customers, products].filter(
        (entry) => entry.status === "rejected",
      );
      // Nothing that was asked came back: that is the error of the search.
      if (asked > 0 && failed.length === asked && failed[0]) {
        throw failed[0].reason;
      }
      const itemsOf = <T,>(
        entry: PromiseSettledResult<{ items: T[] } | null>,
      ): T[] =>
        entry.status === "fulfilled" ? (entry.value?.items ?? []) : [];
      return {
        orders: itemsOf(orders),
        customers: itemsOf(customers),
        products: itemsOf(products),
        incomplete: failed.length > 0,
      };
    },
  });

  const needle = text.trim().toLowerCase();
  const pages: Result[] = visibleNavigation(can, accountingMenu)
    .flatMap((group) => group.items)
    .filter(
      (item) =>
        needle === "" ||
        item.label.toLowerCase().includes(needle) ||
        (item.keywords ?? "").includes(needle),
    )
    .map((item) => ({
      key: `page:${item.href}`,
      href: item.href,
      icon: item.icon,
      title: item.label,
    }));

  const found = search.data;
  const orders: Result[] = (found?.orders ?? []).map((order) => ({
    key: `order:${order.id}`,
    href: routes.order(order.id),
    icon: ShoppingBag,
    title: order.orderNumber,
    detail: `${personName(order.customer)} · ${order.postalCode} ${order.city}`,
    trailing: (
      <>
        <StatusBadge kind="order" value={order.status} />
        <span className="text-ink-muted tabular">
          {formatMoney(order.finalTotal)}
        </span>
      </>
    ),
  }));
  const customers: Result[] = (found?.customers ?? []).map((customer) => ({
    key: `customer:${customer.id}`,
    href: routes.customer(customer.id),
    icon: Users,
    title: personName(customer),
    detail: personEmail(customer) ?? "The account was closed",
    trailing:
      customer.status === "blocked" ? (
        <StatusBadge kind="customer" value={customer.status} />
      ) : null,
  }));
  const products: Result[] = (found?.products ?? []).map((product) => ({
    key: `product:${product.id}`,
    href: routes.product(product.id),
    icon: Tags,
    title: translated(product.name),
    detail:
      product.variantCount > 1
        ? product.variants
            .map((entry) => `${entry.packSize.label} ${entry.sku}`)
            .join(" · ")
        : `${product.defaultVariant.packSize.label} · ${product.defaultVariant.sku}`,
    trailing: (
      <span className="text-ink-muted tabular">
        {product.variantCount > 1 ? "from " : ""}
        {formatMoney(product.priceFrom)}
      </span>
    ),
  }));
  const groups = [
    { heading: "Orders", results: orders },
    { heading: "Customers", results: customers },
    { heading: "Products", results: products },
    { heading: needle === "" ? "Go to" : "Pages", results: pages },
  ].filter((group) => group.results.length > 0);

  const waiting =
    searching && !adviser && (search.isFetching || debounced !== text.trim());
  const nothing = groups.length === 0 && !waiting && needle !== "";

  function go(href: Route) {
    onOpenChange(false);
    // A form with unsaved changes asks first, as it does for a link.
    if (!heldByUnsavedChanges(href)) router.push(href);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        hideClose
        className="top-0 max-h-[min(34rem,calc(100dvh-2rem))] overflow-hidden p-0 sm:top-[12vh] sm:translate-y-0"
      >
        <DialogHeader title="Search" className="sr-only" />
        <Command
          shouldFilter={false}
          label="Search"
          loop
          className="flex min-h-0 flex-col"
        >
          <div className="flex h-13 shrink-0 items-center gap-2.5 border-b border-line px-4">
            {waiting ? (
              <Spinner className="size-4 text-ink-subtle" />
            ) : (
              <Search aria-hidden="true" className="size-4 text-ink-subtle" />
            )}
            <Command.Input
              value={text}
              onValueChange={setText}
              placeholder={
                adviser
                  ? "A page of Tax & Accounting…"
                  : "Order number, customer email, product…"
              }
              className="h-13 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-subtle"
            />
            <Kbd>Esc</Kbd>
          </div>
          <Command.List className="min-h-0 flex-1 overflow-y-auto p-2">
            {nothing ? (
              <p className="px-3 py-8 text-center text-13 text-ink-muted">
                {adviser
                  ? `No page of Tax & Accounting matches “${text.trim()}”.`
                  : `Nothing found for “${text.trim()}”. Orders and customers are found by words of the order number, the name, the email or the phone; products by name or article number.`}
              </p>
            ) : null}
            {search.isError ? (
              <p className="px-3 py-4 text-13 text-danger-fg">
                {errorMessage(search.error)}
              </p>
            ) : found?.incomplete ? (
              <p className="px-3 py-2 text-13 text-ink-muted">
                A part of the search did not answer; what was found is shown.
              </p>
            ) : null}
            {groups.map((group) => (
              <Command.Group
                key={group.heading}
                heading={group.heading}
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-ink-subtle"
              >
                {group.results.map((result) => {
                  const Icon = result.icon;
                  return (
                    <Command.Item
                      key={result.key}
                      value={result.key}
                      onSelect={() => go(result.href)}
                      className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-100 data-[selected=true]:bg-ink/6"
                    >
                      <Icon
                        aria-hidden="true"
                        className="size-4 shrink-0 text-ink-subtle"
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-ink">
                          {result.title}
                        </span>
                        {result.detail ? (
                          <span className="truncate text-13 text-ink-muted">
                            {result.detail}
                          </span>
                        ) : null}
                      </span>
                      {result.trailing ? (
                        <span className="flex shrink-0 items-center gap-2.5 text-13">
                          {result.trailing}
                        </span>
                      ) : null}
                    </Command.Item>
                  );
                })}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
