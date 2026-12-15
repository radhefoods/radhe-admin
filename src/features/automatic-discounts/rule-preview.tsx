"use client";

import Link from "next/link";
import { useState } from "react";
import { FilterBar, FilterSelect } from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { StatusBadge } from "@/components/domain/status-badge";
import { Money } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import {
  PREVIEW_OUTCOMES,
  type Id,
  type PreviewOutcome,
  type PreviewProduct,
  type PreviewVariant,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { plural, translated } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import type { Tone } from "@/lib/status";
import { useRulePreview, type PreviewSubject } from "./queries";
import {
  OUTCOME_FILTER_LABEL,
  OUTCOME_LABEL,
  percentText,
  summaryText,
} from "./rules";

/** How many products one page of the preview shows. */
export const PREVIEW_PAGE_SIZE = 10;

const OUTCOME_TONE: Record<PreviewOutcome, Tone> = {
  discounted: "success",
  excluded_product: "neutral",
  excluded_variant: "neutral",
  sale_price_lower: "planned",
  other_rule: "attention",
};

const OUTCOME_OPTIONS = PREVIEW_OUTCOMES.map((value) => ({
  value,
  label: OUTCOME_FILTER_LABEL[value],
}));

/** What the form leaves out at this moment, and how a row changes it. */
export interface PreviewExclusions {
  productIds: ReadonlySet<Id>;
  variantIds: ReadonlySet<Id>;
  toggleProduct: (product: PreviewProduct) => void;
  toggleVariant: (product: PreviewProduct, variant: PreviewVariant) => void;
}

function OutcomeBadge({ variant }: { variant: PreviewVariant }) {
  const badge = (
    <Badge tone={OUTCOME_TONE[variant.outcome]}>
      {OUTCOME_LABEL[variant.outcome]}
    </Badge>
  );
  // The rule that takes more off is one click away.
  return variant.outcome === "other_rule" && variant.otherRuleId ? (
    <Link
      href={routes.automaticDiscount(variant.otherRuleId)}
      aria-label={`${OUTCOME_LABEL.other_rule}: open that automatic discount`}
      className="rounded-ctl hover:underline"
    >
      {badge}
    </Link>
  ) : (
    badge
  );
}

const th = "px-3 py-2 font-semibold";
const td = "px-3 py-2 align-top";

function ProductRows({
  product,
  exclusions,
}: {
  product: PreviewProduct;
  exclusions?: PreviewExclusions;
}) {
  const name = translated(product.name);
  const productOut = exclusions?.productIds.has(product.id) ?? false;
  return (
    <>
      {product.variants.map((variant, index) => {
        const variantOut = exclusions?.variantIds.has(variant.id) ?? false;
        return (
          <tr
            key={variant.id}
            className={cn(
              "border-line",
              index === product.variants.length - 1 && "border-b",
            )}
          >
            {index === 0 ? (
              <th
                scope="rowgroup"
                rowSpan={product.variants.length}
                className={cn(td, "max-w-64 text-left font-normal")}
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium text-ink">{name}</span>
                  <span className="text-13 text-ink-subtle">
                    {[
                      product.brand,
                      product.category.name
                        ? translated(product.category.name)
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {product.status === "active" ? null : (
                    <StatusBadge kind="product" value={product.status} />
                  )}
                  {exclusions ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="-ml-3 self-start"
                      aria-label={
                        productOut
                          ? `Include the product ${name} again`
                          : `Exclude the product ${name}`
                      }
                      onClick={() => exclusions.toggleProduct(product)}
                    >
                      {productOut ? "Include again" : "Exclude product"}
                    </Button>
                  ) : null}
                </span>
              </th>
            ) : null}
            <td className={td}>
              <span className="flex flex-col">
                <span className="whitespace-nowrap text-ink">
                  {variant.packSize.label}
                </span>
                <span className="text-13 text-ink-subtle tabular">
                  {variant.sku}
                  {variant.isEnabled ? "" : " · not offered"}
                </span>
              </span>
            </td>
            <td className={cn(td, "text-right")}>
              <Money cents={variant.regularPrice} />
            </td>
            <td className={cn(td, "text-right")}>
              <Money cents={variant.currentPrice} />
            </td>
            <td className={cn(td, "text-right font-semibold text-ink")}>
              <Money cents={variant.price} />
            </td>
            <td className={cn(td, "text-right whitespace-nowrap tabular")}>
              {variant.discountPercent > 0 ? (
                percentText(variant.discountPercent)
              ) : (
                <span className="text-ink-subtle">—</span>
              )}
            </td>
            <td className={td}>
              <OutcomeBadge variant={variant} />
            </td>
            {exclusions ? (
              <td className={cn(td, "text-right")}>
                {productOut ? null : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={
                      variantOut
                        ? `Include the pack size ${variant.packSize.label} of ${name} again`
                        : `Exclude the pack size ${variant.packSize.label} of ${name}`
                    }
                    onClick={() => exclusions.toggleVariant(product, variant)}
                  >
                    {variantOut ? "Include again" : "Exclude this pack size"}
                  </Button>
                )}
              </td>
            ) : null}
          </tr>
        );
      })}
    </>
  );
}

/**
 * The preview of a rule (40): every product in its scope with its pack
 * sizes, what each costs now and would cost, and why a pack size does not
 * get the rule. Every figure is the API's; nothing is saved by looking.
 */
export function RulePreview({
  subject,
  placeholder,
  waiting = false,
  exclusions,
  description,
}: {
  /** `null`: there is nothing to preview yet. */
  subject: PreviewSubject;
  /** What stands in the card while there is nothing to preview. */
  placeholder: string;
  /** The form changed and the preview has not followed yet. */
  waiting?: boolean;
  /** With it, a row can exclude a product or a pack size, and take it in again. */
  exclusions?: PreviewExclusions;
  description: string;
}) {
  const [outcome, setOutcome] = useState<PreviewOutcome | undefined>();
  const [page, setPage] = useState(1);
  const preview = useRulePreview(subject, {
    page,
    limit: PREVIEW_PAGE_SIZE,
    outcome,
  });
  const data = subject ? preview.data : undefined;
  const stale = waiting || preview.isPlaceholderData || preview.isFetching;

  return (
    <Card id="preview" aria-label="Preview" className="scroll-mt-20">
      <CardHeader title="Preview" description={description} />
      <CardBody className="flex flex-col gap-3">
        {!subject ? (
          <p className="text-13 text-ink-muted">{placeholder}</p>
        ) : preview.isError && !data ? (
          <Alert
            tone="danger"
            title="The preview could not be loaded"
            actions={
              <Button size="sm" onClick={() => void preview.refetch()}>
                Try again
              </Button>
            }
          >
            {errorMessage(preview.error)}
          </Alert>
        ) : !data ? (
          <div
            className="flex flex-col gap-3"
            role="status"
            aria-label="Loading the preview"
          >
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <>
            <p
              className="text-sm text-ink"
              aria-live="polite"
              data-testid="preview-summary"
            >
              {summaryText(data.summary)}
              <span className="text-ink-muted">
                , of {plural(data.summary.products, "product")}.
              </span>
            </p>
            <FilterBar
              active={outcome !== undefined}
              onClear={() => {
                setOutcome(undefined);
                setPage(1);
              }}
              clearLabel="Show all"
            >
              <FilterSelect
                label="Outcome"
                value={outcome}
                options={OUTCOME_OPTIONS}
                onChange={(value) => {
                  setOutcome(value);
                  setPage(1);
                }}
              />
            </FilterBar>
            {preview.isError ? (
              <Alert tone="danger" title="The preview could not be refreshed">
                {errorMessage(preview.error)}
              </Alert>
            ) : null}
            {data.items.length === 0 && data.total > 0 ? (
              // The list got shorter (an exclusion, a changed scope) and
              // this page is past its end.
              <p className="text-13 text-ink-muted">
                This page is empty now.{" "}
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => setPage(data.totalPages)}
                >
                  Go to page {data.totalPages}
                </Button>
              </p>
            ) : data.items.length === 0 ? (
              <p className="text-13 text-ink-muted">
                {outcome
                  ? "No product has a pack size with this outcome."
                  : "No product is in these brands and categories yet. The rule waits for products of them."}
              </p>
            ) : (
              <ScrollX label="Products and prices of the rule">
                <table
                  aria-busy={stale}
                  className={cn(
                    "w-full text-sm transition-opacity",
                    stale && "opacity-60",
                  )}
                >
                  <caption className="sr-only">
                    Products and prices of the rule
                  </caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-ink-muted">
                      <th scope="col" className={th}>
                        Product
                      </th>
                      <th scope="col" className={th}>
                        Pack size
                      </th>
                      <th scope="col" className={cn(th, "text-right")}>
                        Regular price
                      </th>
                      <th scope="col" className={cn(th, "text-right")}>
                        Current price
                      </th>
                      <th scope="col" className={cn(th, "text-right")}>
                        Price with this rule
                      </th>
                      <th scope="col" className={cn(th, "text-right")}>
                        Percent
                      </th>
                      <th scope="col" className={th}>
                        Outcome
                      </th>
                      {exclusions ? (
                        <th scope="col" className={th}>
                          <span className="sr-only">Exclude</span>
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  {data.items.map((product) => (
                    <tbody key={product.id}>
                      <ProductRows product={product} exclusions={exclusions} />
                    </tbody>
                  ))}
                </table>
              </ScrollX>
            )}
            <Pagination {...data} noun="product" onPage={setPage} />
          </>
        )}
      </CardBody>
    </Card>
  );
}
