import type { ReactNode } from "react";
import type { ChatSupport } from "@/lib/api/types";
import { cn } from "@/lib/cn";

/**
 * One message of a chat: the customer's on the right, the assistant's on
 * the left, with who wrote it said in words above it.
 */
export function Bubble({
  role,
  who,
  when,
  lang,
  children,
  below,
}: {
  role: "customer" | "assistant";
  /** "Customer", "Assistant", "You". */
  who: string;
  when?: ReactNode;
  lang?: string;
  children: ReactNode;
  /** Under the message: product cards, contact details, small print. */
  below?: ReactNode;
}) {
  const own = role === "customer";
  return (
    <li
      className={cn(
        "flex max-w-[min(100%,40rem)] flex-col gap-1.5",
        own ? "items-end self-end" : "items-start self-start",
      )}
    >
      <p className="text-xs text-ink-subtle">
        <span className="font-semibold text-ink-muted">{who}</span>
        {when ? <> {when}</> : null}
      </p>
      <div
        lang={lang}
        className={cn(
          "rounded-xl border px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap",
          own
            ? "border-accent/30 bg-accent-soft text-ink"
            : "border-line bg-surface text-ink shadow-card",
        )}
      >
        {children}
      </div>
      {below}
    </li>
  );
}

/** The small print under an answer: what it took. A label with its value, in a row that wraps. */
export function SmallPrint({
  label,
  rows,
}: {
  /** What the rows are about, for screen readers. */
  label: string;
  rows: { label: string; value: ReactNode }[];
}) {
  return (
    <dl
      aria-label={label}
      className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-subtle"
    >
      {rows.map((row) => (
        <div key={row.label} className="flex gap-1">
          <dt>{row.label}:</dt>
          <dd className="text-ink-muted tabular">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The tools an answer used, as the API names them; "none" when it used none. */
export function toolNames(tools: readonly string[]): string {
  return tools.length > 0 ? tools.join(", ") : "none";
}

/** How to reach customer support, as the customer is shown it. What the shop does not state is left out. */
export function SupportCard({ support }: { support: ChatSupport }) {
  const rows = [
    { label: "Email", value: support.email },
    { label: "Phone", value: support.phone },
    { label: "Days", value: support.openingDays },
    { label: "Hours", value: support.openingHours },
  ].filter((row) => row.value);
  return (
    <section
      aria-label="Customer support"
      className="flex w-full max-w-sm flex-col gap-1 rounded-lg border border-line bg-sunken/60 px-3 py-2"
    >
      <h4 className="text-13 font-semibold text-ink">
        {support.name ?? "Customer support"}
      </h4>
      {rows.length > 0 ? (
        <dl className="flex flex-col gap-0.5 text-13">
          {rows.map((row) => (
            <div key={row.label} className="flex gap-2">
              <dt className="w-12 shrink-0 text-ink-subtle">{row.label}</dt>
              <dd className="min-w-0 break-words text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-13 text-ink-muted">
          The shop states no contact details.
        </p>
      )}
    </section>
  );
}
