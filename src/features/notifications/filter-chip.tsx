"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { chipClass, chipRemoveClass } from "@/components/data/filter-bar";

/**
 * A filter that arrived through a link (the messages of one customer, of
 * one order, of one announcement): it cannot be chosen here, only seen and
 * removed. It looks like a set `FilterSelect`.
 */
export function FilterChip({
  label,
  value,
  onRemove,
}: {
  /** What is filtered: "Customer". */
  label: string;
  /** The record's name, or its id while the name is not known. */
  value: ReactNode;
  onRemove: () => void;
}) {
  return (
    <div className={chipClass(true)}>
      <span className="flex min-w-0 items-center gap-1.5 pr-1.5 pl-3">
        <span className="shrink-0 font-medium opacity-85">{label}</span>
        <span className="truncate">{value}</span>
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove the filter ${label}`}
        className={chipRemoveClass}
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}
