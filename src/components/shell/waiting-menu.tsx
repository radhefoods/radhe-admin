"use client";

import { Inbox } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CountBadge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { routes } from "@/lib/routes";
import { visibleNavigation } from "./nav";
import { useAttention, waitingOf } from "./sidebar";

/** A quiet square button of the top bar. */
export const barButtonClass =
  "relative flex size-ctl shrink-0 items-center justify-center rounded-ctl text-ink-muted transition-colors duration-150 hover:bg-nav-hover hover:text-ink data-[state=open]:bg-nav-hover data-[state=open]:text-ink [&_svg]:size-[1.125rem]";

/**
 * What waits for a person, one click away from every page: the same counts
 * the menu shows next to its entries, gathered in one list. It matters most
 * where the menu is out of sight: on the rail of icons and on a phone.
 * Hidden from an admin who may not read the overview (15).
 */
export function WaitingMenu({ className }: { className?: string }) {
  const can = useCan();
  const attention = useAttention().data;
  const [open, setOpen] = useState(false);

  if (!can("orders.read")) return null;

  const entries = visibleNavigation(can)
    .flatMap((group) => group.items)
    .flatMap((item) => {
      const waiting = waitingOf(item, attention);
      return waiting ? [{ item, ...waiting }] : [];
    });
  const urgent = entries.some((entry) => entry.tone === "danger");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={
          entries.length > 0 ? "Waiting for you" : "Nothing waits for you"
        }
        className={cn(barButtonClass, className)}
      >
        <Inbox aria-hidden="true" />
        {entries.length > 0 ? (
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-canvas",
              urgent ? "bg-danger-dot" : "bg-attention-dot",
            )}
          />
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1">
        <p className="px-2.5 pt-2 pb-1 text-xs font-semibold text-ink-subtle">
          Waiting for you
        </p>
        {entries.length === 0 ? (
          <p className="px-2.5 pt-1 pb-2.5 text-13 text-ink-muted">
            Nothing waits on the pages of the menu.
          </p>
        ) : (
          <ul className="flex flex-col">
            {entries.map(({ item, count, tone }) => {
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="flex min-h-ctl items-center gap-2.5 rounded-sm px-2.5 py-1 text-13 font-medium text-ink transition-colors duration-100 hover:bg-ink/7"
                  >
                    <Icon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-ink-subtle"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {item.label}
                    </span>
                    <CountBadge count={count} tone={tone} />
                    <span className="sr-only">waiting</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <div className="-mx-1 mt-1 border-t border-line px-1 pt-1">
          <Link
            href={routes.today}
            onClick={() => setOpen(false)}
            className="flex min-h-ctl items-center rounded-sm px-2.5 py-1 text-13 font-medium text-ink-muted transition-colors duration-100 hover:bg-ink/7 hover:text-ink"
          >
            Open Today for the details
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
