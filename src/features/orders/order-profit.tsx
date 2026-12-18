"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import {
  chargedNote,
  differs,
  formatCost,
  formatExact,
  formatFine,
  formatPercent,
  formatTenth,
  packOf,
  quantityText,
  ruleLabels,
} from "@/features/finance/profit-format";
import { useOrderProfit } from "@/features/finance/queries";
import { errorMessage } from "@/lib/api/error-text";
import type { FineCents, Id, OrderProfit, ProfitLine } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format/money";
import { plural, translated } from "@/lib/format/names";
import { useFits } from "@/lib/hooks/use-fits";

// The "Cost & profit" section of the order page (documentation, 32;
// docs/reference/backend/order-profit.md). Everything is without VAT
// unless a row or a column says otherwise, and every figure is the API's:
// the panel prints them and adds nothing up, because adding rounded
// figures gives other totals. The VAT of the supplier is the example: a
// line shows its share to a tenth of a cent, the order is rounded once,
// and the two can be less than a cent apart.

/** A figure as the order ended, with the ordered one crossed out when it differs. */
function Figure({
  final,
  ordered,
  cost = false,
  tenth = false,
  className,
}: {
  final: FineCents | null;
  ordered: FineCents | null;
  /** Printed as a negative amount. */
  cost?: boolean;
  /** Carries a tenth of a cent: printed, and compared, with three decimals. */
  tenth?: boolean;
  className?: string;
}) {
  const print = tenth ? formatTenth : cost ? formatCost : formatFine;
  return (
    <>
      <span className={className}>{print(final)}</span>
      {final !== null && ordered !== null && differs(ordered, final, print) ? (
        <span className="block text-13 text-ink-subtle">
          <span className="sr-only">As ordered: </span>
          <s>{print(ordered)}</s>
        </span>
      ) : null}
    </>
  );
}

/** Green for a gain, red for a loss, plain for nothing. */
function gainClass(value: FineCents | null): string {
  if (value === null) return "";
  const cents = Math.round(value);
  return cents > 0 ? "text-success-fg" : cents < 0 ? "text-danger-fg" : "";
}

interface Step {
  label: string;
  value: string;
  strong?: boolean;
}

function Steps({ steps }: { steps: Step[] }) {
  return (
    <dl className="glass-inset divide-y divide-line overflow-hidden rounded-lg text-13">
      {steps.map((step) => (
        <div
          key={step.label}
          className="flex items-baseline justify-between gap-4 px-3 py-1"
        >
          <dt className="text-ink-muted">{step.label}</dt>
          <dd
            className={cn(
              "text-right text-ink tabular",
              step.strong && "font-semibold",
            )}
          >
            {step.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * From the buying price of one pack to its price, step by step (Model A),
 * by the rule the pack was priced by: an order from before the margin
 * formula keeps its markup, and nothing of it is converted.
 *
 * Two lists side by side where there is room: what the pack costs the
 * shop, then what it is sold for.
 */
function Calculation({ line }: { line: ProfitLine }) {
  const { unit } = line;
  const steps = unit.calculation;
  if (!steps) return null;
  const note = chargedNote(unit);
  const labels = ruleLabels(unit);
  const buying: Step[] = [
    { label: "Supplier buying price", value: formatExact(steps.cost) },
    { label: labels.fulfilment, value: formatExact(steps.fulfilment) },
    {
      label: "Buying cost without VAT",
      value: formatExact(steps.buyingTotal),
    },
    {
      label: `VAT of the supplier (${formatPercent(unit.supplierVatPercent)})`,
      value: formatExact(steps.supplierVat),
    },
    {
      label: "Paid to the supplier",
      value: formatExact(steps.supplierPayment),
    },
  ];
  const selling: Step[] = [
    { label: labels.margin, value: formatExact(steps.margin) },
    { label: "Selling price before VAT", value: formatExact(steps.net) },
    {
      label: `VAT (${formatPercent(line.vatPercent)})`,
      value: formatExact(steps.vat),
    },
    {
      label: "Final customer selling price",
      value: formatMoney(steps.price),
      strong: true,
    },
    ...(note !== null
      ? [
          {
            label: `Charged${note ? ` (${note})` : ""}`,
            value: formatMoney(unit.price),
            strong: true,
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-2">
      <p className="text-13 font-semibold text-ink">
        How the price of one pack comes about
      </p>
      {unit.basis === "markup" ? (
        <p className="text-13 text-ink-muted">
          Ordered before the margin formula: priced by percentages on top of the
          buying price, and shown as it was worked out then.
        </p>
      ) : null}
      <div className="grid max-w-3xl items-start gap-2 sm:grid-cols-2 sm:gap-3">
        <Steps steps={buying} />
        <Steps steps={selling} />
      </div>
    </div>
  );
}

/**
 * The figures of a line: quantity and discount, then the figures in the
 * owner's order (32). One list for both layouts of the lines, so a figure
 * cannot be in one and missing in the other.
 */
interface FigureColumn {
  label: string;
  /**
   * The narrowest the column gets in the table. A long heading then takes
   * two lines instead of one word a line.
   */
  min?: string;
  value: (line: ProfitLine) => ReactNode;
}

const FIGURES: readonly FigureColumn[] = [
  { label: "Quantity", value: (line) => quantityText(line.quantity) },
  {
    label: "Discount",
    value: ({ ordered, final }) => (
      <Figure final={final.discount} ordered={ordered.discount} cost />
    ),
  },
  {
    label: "Buying price",
    min: "min-w-12",
    value: ({ ordered, final }) => (
      <Figure final={final.buyingCost} ordered={ordered.buyingCost} />
    ),
  },
  {
    label: "Fulfilment cost",
    value: ({ ordered, final }) => (
      <Figure final={final.fulfilmentCost} ordered={ordered.fulfilmentCost} />
    ),
  },
  {
    label: "Total buying cost excl. VAT",
    min: "min-w-19",
    value: ({ ordered, final }) => (
      <Figure final={final.buyingTotal} ordered={ordered.buyingTotal} />
    ),
  },
  {
    label: "Supplier VAT (Vorsteuer)",
    min: "min-w-19",
    value: ({ ordered, final }) => (
      <Figure final={final.supplierVat} ordered={ordered.supplierVat} tenth />
    ),
  },
  {
    label: "Total supplier payment",
    min: "min-w-20",
    value: ({ ordered, final }) => (
      <Figure
        final={final.supplierPayment}
        ordered={ordered.supplierPayment}
        tenth
      />
    ),
  },
  {
    label: "Selling price excl. VAT",
    min: "min-w-18",
    value: ({ ordered, final }) => (
      <Figure final={final.netRevenue} ordered={ordered.netRevenue} />
    ),
  },
  {
    label: "Customer VAT (Umsatzsteuer)",
    min: "min-w-20",
    value: ({ ordered, final }) => (
      <Figure final={final.vat} ordered={ordered.vat} />
    ),
  },
  {
    label: "Final price incl. VAT",
    min: "min-w-16",
    value: ({ ordered, final }) => (
      <Figure final={final.gross} ordered={ordered.gross} />
    ),
  },
  {
    label: "Gross profit",
    min: "min-w-12",
    value: ({ ordered, final }) => (
      <Figure
        final={final.profit}
        ordered={ordered.profit}
        className={cn("font-medium", gainClass(final.profit))}
      />
    ),
  },
  {
    label: "Actual margin %",
    value: ({ final }) => formatPercent(final.marginPercent),
  },
  {
    label: "Net VAT (Zahllast)",
    value: ({ ordered, final }) => (
      <Figure final={final.netVat} ordered={ordered.netVat} tenth />
    ),
  },
];

/** The side padding of the card, for the first and the last cell of a row. */
function edge(index: number): string {
  return cn(
    index === 0 && "pl-4 sm:pl-5",
    index === FIGURES.length - 1 && "pr-4 sm:pr-5",
  );
}

interface LineProps {
  line: ProfitLine;
  open: boolean;
  onToggle: () => void;
}

/** What a line is: the product, its pack and its SKU, on one line where there is room. */
function LineHead({
  line,
  open,
  onToggle,
  panelId,
}: LineProps & { panelId: string }) {
  const name = translated(line.name);
  return (
    <span className="flex items-start gap-1">
      {line.unit.calculation ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`${open ? "Hide" : "Show"} the calculation of one pack of ${name} ${packOf(line)}`}
          onClick={onToggle}
          className="-my-1 -ml-1.5 shrink-0"
        >
          <ChevronDown
            className={cn(
              "transition-transform duration-150",
              open && "rotate-180",
            )}
          />
        </Button>
      ) : (
        <span aria-hidden="true" className="-ml-1.5 h-5 w-7 shrink-0" />
      )}
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
        <span className="font-medium text-ink">
          {name}{" "}
          <span className="font-normal text-ink-muted">{packOf(line)}</span>
        </span>
        <span className="text-13 font-normal text-ink-subtle">{line.sku}</span>
        {line.unit.cost !== null ? null : (
          <span className="text-13 font-normal text-attention-fg">
            buying price not known
          </span>
        )}
      </span>
    </span>
  );
}

/**
 * A line of the table: the product on a line of its own, its figures
 * under it. The product then never squeezes the thirteen figures, and the
 * figures of all lines stand in the same columns.
 */
function LineGroup({ line, open, onToggle }: LineProps) {
  const panelId = useId();
  const split = line.quantity.kept !== line.quantity.ordered;
  return (
    <tbody className="border-b border-line last:border-b-0">
      <tr>
        <th
          scope="rowgroup"
          colSpan={FIGURES.length}
          className="px-4 pt-2.5 text-left text-sm font-normal sm:px-5"
        >
          <LineHead
            line={line}
            open={open}
            onToggle={onToggle}
            panelId={panelId}
          />
        </th>
      </tr>
      <tr>
        {FIGURES.map((figure, index) => (
          <td
            key={figure.label}
            className={cn(
              "px-1.5 pt-1 pb-2.5 text-right align-top whitespace-nowrap tabular",
              // "3 ordered, 2 kept" takes two lines, not the width of two columns.
              index === 0 && split && "min-w-20 text-balance whitespace-normal",
              edge(index),
            )}
          >
            {figure.value(line)}
          </td>
        ))}
      </tr>
      {open ? (
        <tr id={panelId}>
          <td colSpan={FIGURES.length} className="px-4 pb-3.5 sm:px-5">
            <Calculation line={line} />
          </td>
        </tr>
      ) : null}
    </tbody>
  );
}

/** A line where the table has no room: every figure under its own label. */
function LineBlock({ line, open, onToggle }: LineProps) {
  const panelId = useId();
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:px-5">
      <LineHead line={line} open={open} onToggle={onToggle} panelId={panelId} />
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-x-3 gap-y-2">
        {FIGURES.map((figure) => (
          <div key={figure.label} className="flex min-w-0 flex-col">
            <dt className="text-2xs font-medium text-ink-subtle">
              {figure.label}
            </dt>
            <dd className="text-13 text-ink tabular">{figure.value(line)}</dd>
          </div>
        ))}
      </dl>
      {open ? (
        <div id={panelId} className="pt-1">
          <Calculation line={line} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * The products of the order with their figures. As a table while its
 * thirteen columns fit the card; where they do not (a tablet, a phone, a
 * narrow window), as a list in which every figure carries its label.
 * Nothing scrolls sideways in either, and both show the same figures.
 */
function Lines({ profit }: { profit: OrderProfit }) {
  const label = `Cost and profit of the products of ${profit.orderNumber}`;
  const [frame, fits] = useFits<HTMLDivElement>();
  const [opened, setOpened] = useState<ReadonlySet<Id>>(new Set());
  const row = (line: ProfitLine): LineProps & { key: Id } => ({
    key: line.variantId,
    line,
    open: opened.has(line.variantId),
    onToggle: () =>
      setOpened((current) => {
        const next = new Set(current);
        if (!next.delete(line.variantId)) next.add(line.variantId);
        return next;
      }),
  });
  return (
    <div ref={frame} className="overflow-x-auto">
      {fits ? (
        <table className="w-full text-13">
          <caption className="sr-only">{label}</caption>
          <thead className="text-2xs text-ink-muted">
            <tr>
              <th
                scope="colgroup"
                colSpan={FIGURES.length}
                className="px-4 pt-2.5 text-left font-semibold sm:px-5"
              >
                Product
              </th>
            </tr>
            <tr className="border-b border-line">
              {FIGURES.map((figure, index) => (
                <th
                  key={figure.label}
                  scope="col"
                  className={cn(
                    "px-1.5 pt-1 pb-2 text-right align-bottom font-semibold text-balance",
                    figure.min,
                    edge(index),
                  )}
                >
                  {figure.label}
                </th>
              ))}
            </tr>
          </thead>
          {profit.lines.map((line) => {
            const { key, ...props } = row(line);
            return <LineGroup key={key} {...props} />;
          })}
        </table>
      ) : (
        <ul aria-label={label} className="divide-y divide-line">
          {profit.lines.map((line) => {
            const { key, ...props } = row(line);
            return <LineBlock key={key} {...props} />;
          })}
        </ul>
      )}
    </div>
  );
}

interface Row {
  label: ReactNode;
  value: ReactNode;
  /** A result, not a part: set off from the rows before it. */
  result?: boolean;
  strong?: boolean;
  className?: string;
}

function Rows({ label, rows }: { label: string; rows: Row[] }) {
  return (
    <dl aria-label={label} className="flex flex-col text-sm">
      {rows.map((row, index) => (
        <div
          key={index}
          className={cn(
            "flex items-baseline justify-between gap-6 py-0.5",
            row.result && "mt-1 border-t border-line pt-1.5",
            row.strong && "font-semibold text-ink",
          )}
        >
          <dt className={cn(!row.strong && "text-ink-muted")}>{row.label}</dt>
          <dd
            className={cn(
              "text-right whitespace-nowrap tabular",
              !row.strong && "text-ink",
              row.className,
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One of the lists under the products: a frame of its own, so that three
 * of them stand next to each other and are told apart at a glance.
 */
function Panel({
  title,
  note,
  rows,
  children,
}: {
  title: string;
  note: ReactNode;
  rows: Row[];
  /** More lists of the same frame, under the rows and above the note. */
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="glass-inset flex flex-col gap-1.5 rounded-lg px-3.5 py-3"
    >
      <h3 className="text-xs font-semibold text-ink-muted">{title}</h3>
      <Rows label={title} rows={rows} />
      {children}
      <p className="text-13 text-ink-subtle">{note}</p>
    </section>
  );
}

/** A group of rows inside a frame, under a small heading of its own. */
function RowGroup({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-line pt-1.5">
      <h4 className="text-2xs font-semibold text-ink-muted">{title}</h4>
      <Rows label={title} rows={rows} />
    </div>
  );
}

const FEE_SOURCE = {
  actual: { label: "actual", tone: "success" },
  estimate: { label: "estimate", tone: "attention" },
} as const;

function Summary({ profit }: { profit: OrderProfit }) {
  const { summary, paymentFee } = profit;
  const source = paymentFee.source === "none" ? null : paymentFee.source;
  const rows: Row[] = [
    {
      label: "Total product revenue",
      value: formatFine(summary.productRevenue),
    },
    { label: "Total buying costs", value: formatCost(summary.buyingCosts) },
    {
      label: "Total fulfilment costs",
      value: formatCost(summary.fulfilmentCosts),
    },
    {
      // What the customer was charged, VAT included.
      label: (
        <>
          Delivery fees
          {summary.deliveryFeesVat > 0 ? (
            <span className="block text-13 text-ink-subtle">
              of which VAT {formatFine(summary.deliveryFeesVat)}
            </span>
          ) : null}
        </>
      ),
      value: formatFine(summary.deliveryFees),
    },
    {
      // What the delivery service is paid, VAT included. The VAT in it is
      // named only where the API sent one: `null` is "not on record".
      label: (
        <>
          Delivery cost
          {summary.deliveryCostVat !== null && summary.deliveryCostVat > 0 ? (
            <span className="block text-13 text-ink-subtle">
              of which VAT {formatFine(summary.deliveryCostVat)}
            </span>
          ) : null}
        </>
      ),
      value: formatCost(summary.deliveryCost),
    },
    { label: "Packaging cost", value: formatCost(summary.packagingCost) },
    {
      label: (
        <span className="flex flex-wrap items-center gap-2">
          Stripe processing fee
          {source ? (
            <Badge tone={FEE_SOURCE[source].tone}>
              {FEE_SOURCE[source].label}
            </Badge>
          ) : null}
        </span>
      ),
      value: formatCost(summary.paymentFee),
    },
    { label: "Other operational costs", value: formatCost(summary.otherCosts) },
    {
      label: "Profit as ordered",
      value: formatFine(summary.profitAsOrdered),
      result: true,
    },
    ...(summary.refundAdjustment !== 0
      ? [
          {
            label: "Refund adjustments",
            value: formatFine(summary.refundAdjustment),
          },
        ]
      : []),
    {
      label: "Final net profit",
      value: formatFine(summary.netProfit),
      result: true,
      strong: true,
      className: cn("text-base", gainClass(summary.netProfit)),
    },
    {
      label: "Actual profit margin",
      value: formatPercent(summary.marginPercent),
      strong: true,
    },
  ];
  return (
    <Panel
      title="Order summary"
      note="All amounts without VAT, except the delivery fees and the delivery cost. The profit counts both without their VAT."
      rows={rows}
    />
  );
}

/**
 * The goods alone, and the VAT of both sides, as the order ended. The VAT
 * stands in two parts that share nothing, the goods and the delivery, and
 * then as the total of the order (32). Each of the seven figures is one
 * the API sent: none is added to or taken from another here.
 */
function GoodsAndVat({ profit }: { profit: OrderProfit }) {
  const { goods, vat } = profit.final;
  const rows: Row[] = [
    { label: "Total buying cost", value: formatFine(goods.buyingTotal) },
    {
      label: "Total supplier payment",
      value: formatFine(goods.supplierPayment),
    },
    {
      label: "Gross profit of the goods",
      value: formatFine(goods.grossProfit),
      className: gainClass(goods.grossProfit),
    },
    {
      label: "Margin of the goods",
      value: formatPercent(goods.marginPercent),
    },
  ];
  const goodsVat: Row[] = [
    {
      label: "Customer VAT (Umsatzsteuer)",
      value: formatFine(vat.goods.customer),
    },
    {
      label: "Supplier VAT (Vorsteuer)",
      value: formatFine(vat.goods.supplier),
    },
    {
      label: "Net VAT – Goods (Zahllast)",
      value: formatFine(vat.goods.net),
    },
  ];
  // The VAT of the delivery service is known only where the order kept a
  // rate for it. `null` is "not on record", never 0, and the rate is named
  // only when the API sent one.
  const { supplier, supplierVatPercent } = vat.delivery;
  const deliveryVat: Row[] = [
    {
      label: "Customer VAT (Umsatzsteuer)",
      value: formatFine(vat.delivery.customer),
    },
    {
      label:
        supplierVatPercent === null
          ? "Supplier VAT (Vorsteuer)"
          : `Supplier VAT (Vorsteuer, ${formatPercent(supplierVatPercent)})`,
      value: supplier === null ? "not on record" : formatFine(supplier),
      className: supplier === null ? "text-ink-muted" : undefined,
    },
    {
      label: "Net VAT – Delivery (Zahllast)",
      value: formatFine(vat.delivery.net),
    },
  ];
  const total: Row[] = [
    {
      label: "Total Net VAT (Zahllast)",
      value: formatFine(vat.net),
      strong: true,
    },
  ];
  return (
    <Panel
      title="Goods and VAT"
      note='As the order ended. The goods without VAT, before the costs of the order itself. The VAT in the delivery fees is counted with the delivery only. Supplier VAT of the delivery is the VAT included in the delivery cost, at the VAT rate that was set when the order was placed; orders placed without a rate show "not on record".'
      rows={rows}
    >
      <RowGroup title="Goods VAT" rows={goodsVat} />
      <RowGroup title="Delivery VAT" rows={deliveryVat} />
      <RowGroup title="Total" rows={total} />
    </Panel>
  );
}

function Refunds({ profit }: { profit: OrderProfit }) {
  const { refunds } = profit;
  if (refunds.profit === 0) return null;
  const rows: Row[] = [
    { label: "Revenue given back", value: formatFine(refunds.revenue) },
    { label: "Costs recovered", value: formatFine(refunds.costsRecovered) },
    ...(refunds.goodwill !== 0
      ? [{ label: "Goodwill", value: formatCost(refunds.goodwill) }]
      : []),
  ];
  return (
    <Panel
      title="Refunds"
      note="What corrections, returns and a cancellation changed. Without VAT."
      rows={rows}
    />
  );
}

function CustomerPaid({ profit }: { profit: OrderProfit }) {
  const { customer } = profit;
  const rows: Row[] = [
    { label: "Agreed", value: formatMoney(customer.agreed) },
    { label: "Paid", value: formatMoney(customer.paid) },
    { label: "Refunded", value: formatMoney(customer.refunded) },
    { label: "Kept", value: formatMoney(customer.kept), strong: true },
    { label: "of which VAT", value: formatMoney(customer.vat) },
    ...(customer.pendingRefund > 0
      ? [
          {
            label: "Still to refund",
            value: formatMoney(customer.pendingRefund),
            className: "text-attention-fg",
          },
        ]
      : []),
  ];
  return (
    <Panel title="What the customer paid" note="VAT included." rows={rows} />
  );
}

/** What the reader has to know before the figures. */
function Notes({ profit }: { profit: OrderProfit }) {
  const notes = [
    ...(profit.state === "not_paid"
      ? ["Not paid yet: these figures are what is expected."]
      : []),
    ...(profit.state === "cancelled"
      ? ["Cancelled: only what the order still cost is shown."]
      : []),
    ...(profit.costs === null
      ? ["Placed before order costs were recorded."]
      : []),
    ...(profit.paymentFee.source === "estimate"
      ? ["The payment fee is an estimate until Stripe reports it."]
      : []),
  ];
  if (profit.complete && notes.length === 0) return null;
  return (
    <CardBody className="flex flex-col gap-3 border-b border-line">
      {profit.complete ? null : (
        <Alert tone="warning">
          The buying price of {plural(profit.linesWithoutCost, "product")} is
          not known: the profit shown is too high.
        </Alert>
      )}
      {notes.length > 0 ? (
        <ul
          aria-label="Notes on the figures"
          className="flex list-disc flex-col gap-1 pl-4 text-13 text-ink-muted"
        >
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </CardBody>
  );
}

function Breakdown({ orderId }: { orderId: Id }) {
  const profit = useOrderProfit(orderId);
  const data = profit.data;
  return (
    <Card aria-label="Cost & profit" id="cost-and-profit">
      <CardHeader
        title="Cost & profit"
        description="What this order cost and what it earned, worked out from the buying prices and the order costs as they were when it was placed. Internal: no customer sees this."
      />
      {data ? (
        <>
          <Notes profit={data} />
          <Lines profit={data} />
          {/* As many lists next to each other as the card has room for. */}
          <CardBody className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] items-start gap-3 border-t border-line">
            <Summary profit={data} />
            <GoodsAndVat profit={data} />
            <div className="flex flex-col gap-3">
              <Refunds profit={data} />
              <CustomerPaid profit={data} />
            </div>
          </CardBody>
        </>
      ) : profit.isError ? (
        <CardBody>
          <Alert
            tone="danger"
            title="Cost and profit could not be loaded"
            actions={
              <Button onClick={() => void profit.refetch()}>Try again</Button>
            }
          >
            {errorMessage(profit.error)}
          </Alert>
        </CardBody>
      ) : (
        <CardBody aria-busy="true">
          <span className="sr-only" role="status">
            Loading cost and profit
          </span>
          <Skeleton className="h-40 rounded-lg" />
        </CardBody>
      )}
    </Card>
  );
}

/**
 * "Cost & profit" of an order: the products with what each cost and
 * earned, the summary of the order, its goods and the VAT of both sides,
 * what refunds changed and what the customer paid. Buying prices and profit are not for everyone who works
 * on orders: without `finance.read` there is no section, and the API is
 * not asked. The breakdown is loaded again with the order, after anything
 * that changes it.
 */
export function OrderProfitCard({ orderId }: { orderId: Id }) {
  const can = useCan();
  if (!can("finance.read")) return null;
  return <Breakdown orderId={orderId} />;
}
