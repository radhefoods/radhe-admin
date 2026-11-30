"use client";

import { Plus, X } from "lucide-react";
import {
  useId,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode, isSessionError } from "@/lib/api/errors";
import {
  SHIPPING_LIMITS,
  type ShippingPreviewInput,
  type ShippingQuote,
  type ShippingSettings,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import { formatWeight } from "@/lib/format/weight";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { useShippingExamples, useShippingPreview } from "./queries";
import {
  EXAMPLE_ORDERS,
  TRIAL_DEFAULT,
  readTrial,
  type TrialOrder,
  type TrialPack,
} from "./rules";
import { boxName, boxSummary, deliveryFeeText } from "./words";

// The "Try it" area of the shipping rules (documentation, 34): an order
// made up and the owner's ten examples, both worked out by the API with
// the rules as they stand in the form. Nothing here calculates a fee.

/** What the admin reads when the API has had too many requests for the minute. */
const TOO_MANY =
  "Too many requests for the moment. Wait a minute, then change a value or try again.";

function failureText(error: unknown): string {
  return hasErrorCode(error, "RATE_LIMITED") ? TOO_MANY : errorMessage(error);
}

// --- The answer of the calculator ----------------------------------------------------

/** The boxes, which are free, the fee and what is missing for the next free box. */
export function QuoteResult({ quote }: { quote: ShippingQuote }) {
  const hidden = quote.requiredBoxes - quote.boxes.length;
  const nextBox = quote.missingForNextFreeBox;
  const allFree = quote.missingForFreeDelivery;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-semibold text-ink">{boxSummary(quote)}</p>
        <p className="text-sm text-ink-muted">
          Delivery{" "}
          <span className="font-display text-xl text-ink tabular">
            {deliveryFeeText(quote.fee)}
          </span>
        </p>
      </div>
      {quote.boxes.length > 0 ? (
        <ul
          aria-label="Boxes of this order"
          className="glass-inset divide-y divide-line overflow-hidden rounded-lg text-13"
        >
          {quote.boxes.map((box) => (
            <li
              key={box.number}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5"
            >
              <span className="font-medium text-ink">{boxName(box)}</span>
              <span className="text-ink-muted tabular">
                {formatWeight(box.weight)}
              </span>
              {box.separate ? (
                <span className="text-ink-subtle">travels alone</span>
              ) : (
                <span className="text-ink-subtle tabular">
                  {box.utilization} % full
                </span>
              )}
              {box.overweight ? (
                <Badge tone="attention">Heavier than a box</Badge>
              ) : null}
              <span className="ml-auto font-medium text-ink tabular">
                {box.free ? "Free" : formatMoney(box.fee)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {hidden > 0 ? (
        <p className="text-13 text-ink-subtle">
          And {plural(hidden, "more box", "more boxes")}: the first{" "}
          {quote.boxes.length} are listed, the counts and the fee cover all of
          them.
        </p>
      ) : null}
      <ul className="flex flex-col gap-1 text-13 text-ink-muted">
        {quote.freeByCode ? (
          <li>
            Free by the code. Without it the delivery would cost{" "}
            {formatMoney(quote.regularFee)}.
          </li>
        ) : null}
        {!quote.freeByCode && nextBox !== null && quote.paidBoxes > 0 ? (
          <li>
            {formatMoney(nextBox)} more of goods make one more box free
            {allFree !== null && allFree > nextBox
              ? `; ${formatMoney(allFree)} more make the whole delivery free`
              : ""}
            .
          </li>
        ) : null}
        {quote.freeThresholdPerBox === null && !quote.freeByCode ? (
          <li>No box is free by the value of the goods under these rules.</li>
        ) : null}
        {quote.currentBox && quote.currentBox.remaining > 0 ? (
          <li>
            Box {quote.currentBox.number} has room for{" "}
            {formatWeight(quote.currentBox.remaining)} more.
          </li>
        ) : null}
        {quote.box.tareWeight > 0 ? (
          <li>
            A box holds {formatWeight(quote.box.capacity)} of goods; the weights
            include the box itself ({formatWeight(quote.box.tareWeight)}).
          </li>
        ) : null}
      </ul>
    </div>
  );
}

// --- The order made up ------------------------------------------------------------------

function LabelledInput({
  label,
  unit,
  before,
  error,
  className,
  ...input
}: {
  label: string;
  unit?: string;
  before?: string;
  error: string | null;
  className?: string;
} & ComponentProps<"input">) {
  const id = useId();
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-13 font-medium text-ink">
        {label}
      </label>
      <div className="relative">
        {before ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-subtle"
          >
            {before}
          </span>
        ) : null}
        <Input
          id={id}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn("tabular", before && "pl-7", unit && "pr-12")}
          {...input}
        />
        {unit ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-13 text-ink-subtle"
          >
            {unit}
          </span>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-13 text-danger-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The calculator: the value of the goods and the packs of an order made
 * up, sent with the rules of the form to `POST /shipping/preview` a moment
 * after the typing stops. `rules` is `null` while the form is not complete.
 */
export function ShippingTrial({ rules }: { rules: ShippingSettings | null }) {
  const [order, setOrder] = useState<TrialOrder>(TRIAL_DEFAULT);
  const [touched, setTouched] = useState(false);
  const groupId = useId();
  const { input, problems } = useMemo(() => readTrial(order), [order]);
  // One request for what was typed last, not one per keystroke.
  const settled = useDebounced(input ? JSON.stringify(input) : null, 400);
  const request = useMemo<ShippingPreviewInput | null>(
    () =>
      settled && rules
        ? {
            ...(JSON.parse(settled) as Omit<ShippingPreviewInput, "rules">),
            rules,
          }
        : null,
    [settled, rules],
  );
  const preview = useShippingPreview(request);

  const change = (patch: Partial<TrialOrder>) => {
    setTouched(true);
    setOrder((current) => ({ ...current, ...patch }));
  };
  const changePack = (index: number, patch: Partial<TrialPack>) =>
    change({
      packs: order.packs.map((pack, at) =>
        at === index ? { ...pack, ...patch } : pack,
      ),
    });

  let result: ReactNode;
  if (!rules) {
    result = (
      <p className="text-13 text-ink-muted">
        The result follows once the rules in the form are complete.
      </p>
    );
  } else if (!input) {
    result = (
      <p className="text-13 text-ink-muted">
        Enter the value of the goods and the packs of the order.
      </p>
    );
  } else if (preview.data) {
    result = (
      <div
        className={cn(
          "transition-opacity",
          (preview.isPlaceholderData || preview.isFetching) && "opacity-60",
        )}
      >
        <QuoteResult quote={preview.data.shipping} />
      </div>
    );
  } else if (preview.isError && !isSessionError(preview.error)) {
    result = null;
  } else {
    result = <p className="text-13 text-ink-muted">Calculating…</p>;
  }

  return (
    <Card aria-label="Try the rules">
      <CardHeader
        title="Try it"
        description="An order made up, worked out by the API with the rules as they stand in the form, saved or not. Nothing is saved."
      />
      <CardBody className="flex flex-col gap-4">
        <LabelledInput
          label="Value of the goods"
          before="€"
          inputMode="decimal"
          placeholder="0.00"
          value={order.orderValue}
          error={touched ? problems.orderValue : null}
          onChange={(event) => change({ orderValue: event.target.value })}
          className="sm:max-w-48"
        />
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="text-13 font-medium text-ink">Packs</legend>
          <ol className="mt-1.5 flex flex-col gap-2">
            {order.packs.map((pack, index) => {
              const problem = touched ? problems.packs[index] : undefined;
              const separateId = `${groupId}-separate-${index}`;
              return (
                <li
                  key={index}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_34px] items-start gap-x-3 gap-y-1.5"
                >
                  <LabelledInput
                    label={`Packs, row ${index + 1}`}
                    unit="packs"
                    inputMode="numeric"
                    value={pack.quantity}
                    error={problem?.quantity ?? null}
                    onChange={(event) =>
                      changePack(index, { quantity: event.target.value })
                    }
                  />
                  <LabelledInput
                    label={`Weight of one pack, row ${index + 1}`}
                    unit="kg"
                    inputMode="decimal"
                    value={pack.weight}
                    error={problem?.weight ?? null}
                    onChange={(event) =>
                      changePack(index, { weight: event.target.value })
                    }
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove the packs of row ${index + 1}`}
                    disabled={order.packs.length <= 1}
                    className="mt-[26px]"
                    onClick={() =>
                      change({
                        packs: order.packs.filter((_, at) => at !== index),
                      })
                    }
                  >
                    <X />
                  </Button>
                  <div className="col-span-3 flex items-center gap-2">
                    <Checkbox
                      id={separateId}
                      checked={pack.separate}
                      onCheckedChange={(checked) =>
                        changePack(index, { separate: checked === true })
                      }
                    />
                    <label htmlFor={separateId} className="text-13 text-ink">
                      Each of these packs ships as a parcel of its own
                    </label>
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${groupId}-code`}
                checked={order.freeByCode}
                onCheckedChange={(checked) =>
                  change({ freeByCode: checked === true })
                }
              />
              <label htmlFor={`${groupId}-code`} className="text-13 text-ink">
                With a free-delivery code
              </label>
            </div>
            <Button
              variant="ghost"
              size="sm"
              icon={<Plus />}
              disabled={order.packs.length >= SHIPPING_LIMITS.previewPacksMax}
              onClick={() =>
                change({
                  packs: [
                    ...order.packs,
                    { quantity: "1", weight: "", separate: false },
                  ],
                })
              }
            >
              Add other packs
            </Button>
          </div>
        </fieldset>
        <div
          aria-live="polite"
          aria-busy={preview.isFetching}
          className="flex flex-col gap-3 border-t border-line pt-4"
        >
          {result}
          {preview.isError && !isSessionError(preview.error) ? (
            <Alert
              tone="danger"
              title="The order could not be worked out"
              actions={
                <Button size="sm" onClick={() => void preview.refetch()}>
                  Try again
                </Button>
              }
            >
              {failureText(preview.error)}
            </Alert>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}

// --- The owner's examples -----------------------------------------------------------------

/**
 * The ten example orders of the owner under the rules of the form: the
 * boxes each needs, how many are free and paid, and the delivery fee. One
 * request per row, a moment after the typing stops.
 */
export function ShippingExamples({
  rules,
}: {
  rules: ShippingSettings | null;
}) {
  const examples = useShippingExamples(rules);
  const failed = examples.find(
    (entry) => entry.isError && !isSessionError(entry.error),
  );
  const waiting = examples.some((entry) => entry.isFetching);
  const cell = "px-3 py-1.5 text-right tabular";

  return (
    <Card aria-label="Examples">
      <CardHeader
        title="Examples"
        description="Ten orders, as the rules in the form would charge them. A weight is so many packs of one kilogram."
      />
      {rules ? (
        <ScrollX label="Example orders under the rules in the form">
          <table aria-busy={waiting} className="w-full text-sm">
            <caption className="sr-only">
              Example orders under the rules in the form
            </caption>
            <thead>
              <tr className="border-b border-line text-xs text-ink-muted">
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Goods
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Weight
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Boxes
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Free
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Paid
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Delivery
                </th>
              </tr>
            </thead>
            <tbody>
              {EXAMPLE_ORDERS.map((example, index) => {
                const entry = examples[index];
                const quote = entry?.data?.shipping;
                const stale = Boolean(
                  entry?.isPlaceholderData || entry?.isFetching,
                );
                return (
                  <tr
                    key={index}
                    className={cn(
                      "border-b border-line transition-opacity last:border-b-0",
                      quote && stale && "opacity-60",
                    )}
                  >
                    <th
                      scope="row"
                      className={cn(cell, "font-normal text-ink")}
                    >
                      {formatMoney(example.goods)}
                    </th>
                    <td className={cn(cell, "text-ink-muted")}>
                      {formatWeight(example.kilograms * 1000)}
                    </td>
                    <td className={cell}>
                      {quote ? quote.requiredBoxes : "…"}
                    </td>
                    <td className={cell}>{quote ? quote.freeBoxes : "…"}</td>
                    <td className={cell}>{quote ? quote.paidBoxes : "…"}</td>
                    <td className={cn(cell, "font-semibold text-ink")}>
                      {quote ? deliveryFeeText(quote.fee) : "…"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollX>
      ) : (
        <CardBody>
          <p className="text-13 text-ink-muted">
            The examples follow once the rules in the form are complete.
          </p>
        </CardBody>
      )}
      {rules && failed ? (
        <CardBody className="border-t border-line">
          <Alert
            tone="danger"
            title="Not every example could be worked out"
            actions={
              <Button
                size="sm"
                onClick={() => {
                  for (const entry of examples) {
                    if (entry.isError) void entry.refetch();
                  }
                }}
              >
                Try again
              </Button>
            }
          >
            {failureText(failed.error)}
          </Alert>
        </CardBody>
      ) : null}
    </Card>
  );
}
