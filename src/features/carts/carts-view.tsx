"use client";

import { RefreshCw, ShoppingCart as CartIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Route } from "next";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
  SortSelect,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { RequirePermission } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime, Money, TwoLine } from "@/components/domain/values";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { tabClass, tabListClass } from "@/components/ui/controls";
import { Alert, EmptyState } from "@/components/ui/surface";
import { CategoryFilter } from "@/features/catalogue/products-view";
import { useCategories } from "@/features/catalogue/queries";
import { errorMessage } from "@/lib/api/error-text";
import {
  CART_BROWSERS,
  CART_CUSTOMER_TYPES,
  CART_DEVICES,
  CART_LANGUAGES,
  CART_OPERATING_SYSTEMS,
  CART_SOURCES,
  CART_STEPS,
  type CartStatusFilter,
  type ShoppingCart,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import {
  CartBrandFilter,
  CartProductFilter,
  CreatedFilter,
  MoreCartFilters,
  ValueFilter,
} from "./cart-filters";
import {
  CART_SORTS,
  CART_SORT_OPTIONS,
  CART_TABS,
  CUSTOMER_TYPE_OPTIONS,
  DEVICE_OPTIONS,
  LANGUAGE_OPTIONS,
  SOURCE_OPTIONS,
  STEP_OPTIONS,
  cartCustomerName,
  cartFilterProblem,
  cartFiltersOf,
  cartTab,
  consentLabel,
  customerTypeLabel,
  hasCartFilters,
} from "./carts";
import { useCarts } from "./queries";
import { ReminderMarks, SendReminderButton } from "./reminders";
import { StepBadge, VisitLine } from "./visit";

/** The status the API gave, with the mark of a cart that came back. */
export function CartStatusCell({
  cart,
}: {
  cart: Pick<ShoppingCart, "status" | "recovered">;
}) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <StatusBadge kind="cart" value={cart.status} />
      {cart.recovered ? (
        <Badge tone="planned" dot={false}>
          Recovered
        </Badge>
      ) : null}
    </span>
  );
}

/** "Registered" or "Guest": a guest is a visitor, or a customer without an account. */
export function CustomerTypeBadge({ type }: { type: string }) {
  return (
    <Badge tone={type === "registered" ? "success" : "neutral"} dot={false}>
      {customerTypeLabel(type)}
    </Badge>
  );
}

/**
 * Who the cart belongs to and, under it, the device the cart was begun on
 * and where the visit came from: two more columns would not fit the table.
 */
function CustomerCell({ cart }: { cart: ShoppingCart }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-2">
        <TwoLine
          primary={cartCustomerName(cart)}
          secondary={cart.customer?.name ? cart.customer.email : undefined}
        />
        <CustomerTypeBadge type={cart.customerType} />
      </span>
      <VisitLine cart={cart} className="text-xs text-ink-muted" />
    </span>
  );
}

/** The status with the marks of a reminder, and under it how far the cart came. */
function StatusAndStep({ cart }: { cart: ShoppingCart }) {
  return (
    <span className="flex flex-col items-start gap-1">
      <span className="flex flex-wrap items-center gap-1.5">
        <CartStatusCell cart={cart} />
        <ReminderMarks cart={cart} />
      </span>
      <span className="flex items-center gap-1.5 text-xs text-ink-subtle">
        Step
        <StepBadge step={cart.step} />
      </span>
    </span>
  );
}

function OrderCell({ cart }: { cart: ShoppingCart }) {
  const { orderId, orderNumber } = cart.checkout;
  if (!orderNumber) return <span className="text-ink-subtle">—</span>;
  return orderId ? (
    <Link
      href={routes.order(orderId)}
      className="font-medium text-link tabular hover:underline"
    >
      {orderNumber}
    </Link>
  ) : (
    <span className="tabular">{orderNumber}</span>
  );
}

function CartLink({ cart }: { cart: ShoppingCart }) {
  return (
    <Link
      href={routes.cart(cart.id)}
      className="font-semibold whitespace-nowrap text-link tabular hover:underline"
    >
      {cart.cartId}
    </Link>
  );
}

function CartCard({ cart }: { cart: ShoppingCart }) {
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <CartLink cart={cart} />
          <span className="truncate text-13 text-ink-subtle">
            {cartCustomerName(cart)} · {customerTypeLabel(cart.customerType)}
          </span>
        </span>
        <CartStatusCell cart={cart} />
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <span>{plural(cart.units, "pack")}</span>
        <Money cents={cart.totals.total} />
        <span>
          Last activity <DateTime value={cart.lastActivityAt} short />
        </span>
        {cart.checkout.orderNumber ? <OrderCell cart={cart} /> : null}
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <VisitLine cart={cart} />
        <span className="flex items-center gap-1.5">
          Step
          <StepBadge step={cart.step} />
        </span>
        <ReminderMarks cart={cart} />
      </span>
      <SendReminderButton cart={cart} className="self-start" />
    </div>
  );
}

const columns: Column<ShoppingCart>[] = [
  {
    id: "cartId",
    header: "Cart ID",
    cell: ({ row }) => <CartLink cart={row.original} />,
    meta: { skeleton: "w-28" },
  },
  {
    id: "customer",
    header: "Customer, device and source",
    cell: ({ row }) => <CustomerCell cart={row.original} />,
    meta: { skeleton: "w-40", className: "max-w-64" },
  },
  {
    id: "units",
    header: "Packs",
    cell: ({ row }) => (
      <span className="tabular">{row.original.units.toLocaleString("en")}</span>
    ),
    meta: { align: "right", skeleton: "w-8" },
  },
  {
    id: "total",
    header: "Total",
    cell: ({ row }) => <Money cents={row.original.totals.total} />,
    meta: { align: "right", skeleton: "w-16" },
  },
  {
    id: "status",
    header: "Status and step",
    cell: ({ row }) => <StatusAndStep cart={row.original} />,
    meta: { skeleton: "w-24" },
  },
  {
    id: "created",
    header: "Created",
    cell: ({ row }) => <DateTime value={row.original.createdAt} short />,
    meta: { from: "xl", skeleton: "w-24" },
  },
  {
    id: "lastActivity",
    header: "Last activity",
    cell: ({ row }) => <DateTime value={row.original.lastActivityAt} short />,
    meta: { skeleton: "w-24" },
  },
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => <OrderCell cart={row.original} />,
    meta: { from: "md", skeleton: "w-20" },
  },
  {
    id: "consent",
    header: "Marketing consent",
    cell: ({ row }) => {
      const consent = row.original.marketingConsent;
      return (
        <span className={consent === null ? "text-ink-subtle" : undefined}>
          {consentLabel(consent)}
        </span>
      );
    },
    meta: { from: "lg", skeleton: "w-12" },
  },
];

/**
 * "Send reminder" on the rows the API counts as abandoned. Only for a role
 * with `carts.manage`: without it the column is not there.
 */
const reminderColumn: Column<ShoppingCart> = {
  id: "reminder",
  header: "Reminder",
  cell: ({ row }) => <SendReminderButton cart={row.original} compact />,
  meta: { skeleton: "w-8" },
};

/**
 * One view of the recorded carts (`GET /shopping-carts`): all of them, or
 * those the API counts as active, inactive, abandoned, converted or
 * recovered. Each view is a page of its own with the same list; the tabs
 * carry the numbers the API counted under the same filters. The list is
 * asked again every 30 seconds, and with the button.
 */
export function CartsView({ status }: { status?: CartStatusFilter }) {
  const tab = cartTab(status);
  return (
    <RequirePermission permission="carts.read">
      <PageHeader title={tab.title} description={tab.description} />
      <CartsList status={status} />
    </RequirePermission>
  );
}

function CartsList({ status }: { status: CartStatusFilter | undefined }) {
  const can = useCan();
  const search = useSearchParams();
  const [state, setState] = useUrlState({
    search: param.text(120),
    customerType: param.oneOf(CART_CUSTOMER_TYPES),
    from: param.text(10),
    to: param.text(10),
    productId: param.id(),
    categoryId: param.id(),
    brand: param.text(120),
    min: param.text(12),
    max: param.text(12),
    // Only the values the API lists: another one would be answered with an error.
    device: param.oneOf(CART_DEVICES),
    os: param.oneOf(CART_OPERATING_SYSTEMS),
    browser: param.oneOf(CART_BROWSERS),
    source: param.oneOf(CART_SOURCES),
    language: param.oneOf(CART_LANGUAGES),
    step: param.oneOf(CART_STEPS),
    sort: param.oneOf(CART_SORTS),
  });
  const problem = cartFilterProblem(state);
  const understood = problem === null;
  const carts = useCarts(
    understood ? cartFiltersOf(state, status) : { status },
    state.sort,
    understood,
  );
  const sends = can("carts.manage");
  const shownColumns = useMemo(
    () => (sends ? [...columns, reminderColumn] : columns),
    [sends],
  );
  // The lookups of these two filters belong to the catalogue.
  const catalogue = can("catalog.read");
  const categories = useCategories().data?.items;

  const counts = carts.data?.pages[0]?.counts;
  const rows = carts.data?.pages.flatMap((page) => page.items);
  const filtered = hasCartFilters(state);
  const clear = () =>
    setState({
      search: "",
      customerType: undefined,
      from: "",
      to: "",
      productId: undefined,
      categoryId: undefined,
      brand: "",
      min: "",
      max: "",
      device: undefined,
      os: undefined,
      browser: undefined,
      source: undefined,
      language: undefined,
      step: undefined,
    });
  // The filters stay when the view changes.
  const query = search.toString();
  const hrefOf = (path: Route) => (query ? `${path}?${query}` : path) as Route;
  const tab = cartTab(status);

  return (
    <>
      <div className={gutter}>
        <nav aria-label="Views of the carts" className={tabListClass}>
          {CART_TABS.map((entry) => (
            <Link
              key={entry.href}
              href={hrefOf(entry.href)}
              aria-current={entry.status === status ? "page" : undefined}
              className={tabClass}
            >
              {entry.label}
              {counts ? (
                <span className="text-ink-subtle tabular">
                  {counts[entry.count].toLocaleString("en")}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>
      </div>
      <PageBody className="gap-3">
        <FilterBar
          active={filtered}
          onClear={clear}
          clearLabel="Clear the filters"
        >
          <SearchField
            label="Search the carts"
            placeholder="Cart ID, order number, name or email"
            value={state.search}
            onChange={(text) => setState({ search: text })}
          />
          <FilterSelect
            label="Customer"
            value={state.customerType}
            options={CUSTOMER_TYPE_OPTIONS}
            onChange={(customerType) => setState({ customerType })}
          />
          <CreatedFilter
            from={state.from}
            to={state.to}
            onChange={(days) => setState(days)}
          />
          <ValueFilter
            min={state.min}
            max={state.max}
            onChange={(value) => setState(value)}
          />
          {catalogue ? (
            <CartProductFilter
              value={state.productId}
              onChange={(productId) => setState({ productId })}
            />
          ) : null}
          {catalogue && categories ? (
            <CategoryFilter
              categories={categories}
              value={state.categoryId}
              onChange={(categoryId) => setState({ categoryId })}
            />
          ) : null}
          <CartBrandFilter
            value={state.brand}
            onChange={(brand) => setState({ brand })}
          />
          <FilterSelect
            label="Device"
            value={state.device}
            options={DEVICE_OPTIONS}
            onChange={(device) => setState({ device })}
          />
          <FilterSelect
            label="Source"
            value={state.source}
            options={SOURCE_OPTIONS}
            onChange={(source) => setState({ source })}
          />
          <FilterSelect
            label="Language"
            value={state.language}
            options={LANGUAGE_OPTIONS}
            onChange={(language) => setState({ language })}
          />
          <FilterSelect
            label="Step"
            value={state.step}
            options={STEP_OPTIONS}
            onChange={(step) => setState({ step })}
          />
          <MoreCartFilters
            os={state.os}
            browser={state.browser}
            onChange={(value) => setState(value)}
          />
          <SortSelect
            value={state.sort}
            options={CART_SORT_OPTIONS}
            onChange={(sort) => setState({ sort })}
          />
          <Button
            icon={<RefreshCw />}
            loading={carts.isRefetching && !carts.isFetchingNextPage}
            onClick={() => void carts.refetch()}
            className="ml-auto"
          >
            Refresh
          </Button>
        </FilterBar>

        {problem ? (
          <Alert tone="warning" title="The filters are not complete">
            {problem}
          </Alert>
        ) : null}

        <DataTable
          caption={`${tab.title}, ${
            state.sort ? "sorted as chosen" : "the last changed first"
          }`}
          columns={shownColumns}
          data={understood ? rows : []}
          getRowId={(cart) => cart.id}
          refreshing={carts.isPlaceholderData}
          error={carts.error}
          onRetry={() => void carts.refetch()}
          card={(cart) => <CartCard cart={cart} />}
          empty={
            <EmptyState
              icon={<CartIcon />}
              title={
                !understood
                  ? "The filters are not complete"
                  : filtered
                    ? "No cart matches"
                    : status
                      ? `No ${tab.label.toLowerCase()} cart right now`
                      : "No cart is recorded yet"
              }
              action={
                filtered ? (
                  <Button onClick={clear}>Clear the filters</Button>
                ) : null
              }
            >
              {!understood
                ? problem
                : filtered
                  ? "Change the filters or clear them."
                  : status
                    ? "The list is asked again every 30 seconds."
                    : "A cart appears here with its first product: of signed-in customers always, of visitors when they allow analytics."}
            </EmptyState>
          }
          footer={
            <>
              {carts.isFetchNextPageError ? (
                <Alert
                  tone="danger"
                  title="More carts could not be loaded"
                  actions={
                    <Button onClick={() => void carts.fetchNextPage()}>
                      Try again
                    </Button>
                  }
                >
                  {errorMessage(carts.error)}
                </Alert>
              ) : null}
              <LoadMore
                shown={understood ? (rows?.length ?? 0) : 0}
                total={understood ? counts?.[tab.count] : 0}
                noun="cart"
                hasMore={understood && carts.hasNextPage}
                loading={carts.isFetchingNextPage}
                onLoadMore={() => void carts.fetchNextPage()}
              />
            </>
          }
        />
      </PageBody>
    </>
  );
}
