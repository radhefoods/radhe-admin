"use client";

import { ExternalLink, RefreshCw } from "lucide-react";
import { useId, useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { Money } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/controls";
import { Alert, Card, EmptyState, Skeleton } from "@/components/ui/surface";
import { describeError } from "@/lib/api/error-text";
import {
  LOCALES,
  type Locale,
  type PreviewSection,
  type StoreBrandTile,
  type StoreCategoryCard,
  type StoreImage,
  type StoreProductCard,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { useHomepagePreview } from "./queries";
import { SOURCE_LABEL, TYPE_LABEL, seeAllText } from "./rules";

// The homepage as the shop would show it (`GET /homepage/preview`): the
// sections in their order, each with what it holds at this moment. Every
// name, price and picture is the API's answer; nothing is put together or
// counted here.

const ORDERING_NOTE = {
  sold_out: "Sold out",
  product_unavailable: "Not available",
} as const;

/** The picture of a card, square; the placeholder of the shop is a quiet box. */
function Picture({ image }: { image: StoreImage | null }) {
  return (
    <span className="block aspect-square w-full overflow-hidden rounded-md border border-line bg-sunken">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- the API serves ready-made sizes
        <img
          src={image.sizes.small.url}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      ) : null}
    </span>
  );
}

const cardClass = "glass-inset flex min-w-0 flex-col gap-2 rounded-lg p-2.5";

function ProductCard({ product }: { product: StoreProductCard }) {
  const { pricing, ordering } = product;
  const blocked =
    ordering && !ordering.canOrder && ordering.reason
      ? ORDERING_NOTE[ordering.reason]
      : null;
  return (
    <li className={cn(cardClass, blocked && "opacity-70")}>
      <Picture image={product.image} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-2 text-13 leading-snug font-semibold text-ink">
          {product.name}
        </span>
        <span className="truncate text-xs text-ink-subtle tabular">
          {product.packSize.label}
          {product.brand ? ` · ${product.brand}` : ""}
        </span>
      </div>
      <div className="mt-auto flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        <Money cents={pricing.price} className="text-sm font-semibold" />
        {pricing.onSale ? (
          <>
            <span className="text-xs text-ink-subtle line-through">
              <span className="sr-only">Regular price: </span>
              <Money cents={pricing.regularPrice} />
            </span>
            {pricing.discountPercent ? (
              <Badge tone="attention" dot={false} className="h-[18px] px-1.5">
                −{pricing.discountPercent} %
              </Badge>
            ) : null}
          </>
        ) : null}
      </div>
      {blocked ? (
        <Badge tone="neutral" dot={false} className="self-start">
          {blocked}
        </Badge>
      ) : null}
    </li>
  );
}

function CategoryCard({ category }: { category: StoreCategoryCard }) {
  return (
    <li className={cardClass}>
      <Picture image={category.image} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-13 font-semibold text-ink">
          {category.name}
        </span>
        <span className="text-xs text-ink-subtle tabular">
          {plural(category.productCount, "product")}
        </span>
      </div>
    </li>
  );
}

function BrandTile({ brand }: { brand: StoreBrandTile }) {
  return (
    <li className={cardClass}>
      <Picture image={brand.image} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-13 font-semibold text-ink">
          {brand.name}
        </span>
        <span className="text-xs text-ink-subtle tabular">
          {plural(brand.productCount, "product")}
        </span>
      </div>
    </li>
  );
}

const gridClass =
  "grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6";

function Items({ section }: { section: PreviewSection }) {
  if (section.items.length === 0) {
    return (
      <p className="glass-inset rounded-lg px-4 py-6 text-center text-13 text-ink-muted">
        Nothing to show. The shop leaves a section out while it is empty.
      </p>
    );
  }
  const label = `${section.title}: what it shows`;
  switch (section.type) {
    case "products":
      return (
        <ul aria-label={label} className={gridClass}>
          {section.items.map((product) => (
            <ProductCard key={product.variantId} product={product} />
          ))}
        </ul>
      );
    case "categories":
      return (
        <ul aria-label={label} className={gridClass}>
          {section.items.map((category) => (
            <CategoryCard key={category.id} category={category} />
          ))}
        </ul>
      );
    default:
      return (
        <ul aria-label={label} className={gridClass}>
          {section.items.map((brand) => (
            <BrandTile key={brand.name} brand={brand} />
          ))}
        </ul>
      );
  }
}

function SectionPreview({ section }: { section: PreviewSection }) {
  const headingId = useId();
  const source =
    section.source === "category" && section.category
      ? section.category.name
      : SOURCE_LABEL[section.source];
  return (
    <Card
      aria-labelledby={headingId}
      className={cn(
        "flex flex-col gap-3 px-4 py-3.5 sm:px-5",
        // A section customers would not get right now steps back.
        section.status !== "live" && "border-dashed",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 id={headingId} className="font-display text-base text-ink">
            {section.title}
          </h3>
          {section.status !== "live" ? (
            <StatusBadge kind="homepageSection" value={section.status} />
          ) : null}
          <span className="text-13 text-ink-subtle">
            {TYPE_LABEL[section.type]} · {source}
          </span>
        </div>
        {section.seeAll ? (
          <span className="inline-flex min-w-0 items-center gap-1 text-13 text-ink-muted">
            <span className="font-semibold text-link">See all</span>{" "}
            <span>leads to</span>{" "}
            {section.seeAll.isExternal ? (
              <ExternalLink
                aria-hidden="true"
                className="size-3.5 shrink-0 text-ink-subtle"
              />
            ) : null}
            <span
              className={cn(
                "truncate",
                section.seeAll.linkUrl && "font-mono text-xs",
              )}
            >
              {seeAllText(section.seeAll)}
            </span>
          </span>
        ) : null}
      </div>
      <Items section={section} />
    </Card>
  );
}

/**
 * The preview of the homepage: a language toggle (`locale`) and a toggle
 * for what customers would get right now (`scope=live`). A section that
 * is not live carries its status; an empty one says so.
 */
export function HomepagePreview() {
  const [locale, setLocale] = useState<Locale>("en");
  const [onlyLive, setOnlyLive] = useState(false);
  const switchId = useId();
  const preview = useHomepagePreview({
    locale,
    scope: onlyLive ? "live" : "all",
  });
  const data = preview.data;
  const notice = preview.error ? describeError(preview.error) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div
            role="group"
            aria-label="Language of the preview"
            className="flex items-center gap-1"
          >
            {LOCALES.map((entry) => (
              <Button
                key={entry}
                size="sm"
                variant={entry === locale ? "soft" : "ghost"}
                aria-pressed={entry === locale}
                onClick={() => setLocale(entry)}
              >
                {LOCALE_LABEL[entry]}
              </Button>
            ))}
          </div>
          <span className="flex items-center gap-2 text-13 text-ink">
            <Switch
              id={switchId}
              checked={onlyLive}
              onCheckedChange={setOnlyLive}
            />
            <label htmlFor={switchId}>Only what is live</label>
          </span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon={<RefreshCw />}
          loading={preview.isFetching}
          onClick={() => void preview.refetch()}
        >
          Read again
        </Button>
      </div>

      {data && !data.enabled ? (
        <Alert tone="info" title="Customers do not see this yet">
          The homepage is switched off: the shop shows its built-in homepage.
          This is what it shows once you switch the homepage on.
        </Alert>
      ) : null}

      {notice && !data ? (
        <Alert
          tone="danger"
          title="The preview could not be loaded"
          actions={
            <Button onClick={() => void preview.refetch()}>Try again</Button>
          }
        >
          {notice.message}
        </Alert>
      ) : !data ? (
        <div
          role="status"
          aria-label="Loading the preview"
          className="flex flex-col gap-3"
        >
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-44 w-full rounded-xl" />
          ))}
        </div>
      ) : data.sections.length === 0 ? (
        <div className="glass-inset rounded-lg">
          <EmptyState
            title={onlyLive ? "No section is live" : "No section yet"}
          >
            {onlyLive
              ? "While none is live, the shop shows its built-in homepage, also with the homepage switched on."
              : "Create a section to see it here as the shop would show it."}
          </EmptyState>
        </div>
      ) : (
        <div
          aria-label={`The homepage in ${LOCALE_LABEL[locale]}`}
          role="region"
          className={cn(
            "flex flex-col gap-3 transition-opacity",
            preview.isPlaceholderData && "opacity-60",
          )}
        >
          {data.sections.map((section) => (
            <SectionPreview key={section.id} section={section} />
          ))}
        </div>
      )}
    </div>
  );
}
