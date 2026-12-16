"use client";

import { ExternalLink, Menu, Moon, Search, Sun } from "lucide-react";
import { Tooltip } from "@/components/ui/menu";
import { Kbd } from "@/components/ui/surface";
import { env } from "@/config/env";
import { cn } from "@/lib/cn";
import { AccountMenu } from "./account-menu";
import { useTheme } from "./theme";
import { WaitingMenu, barButtonClass } from "./waiting-menu";

/** Light or dark with one click; "like the device" stays in the account menu. */
function ThemeButton({ className }: { className?: string }) {
  const { resolved, setChoice } = useTheme();
  const next = resolved === "dark" ? "light" : "dark";
  const label = `Switch to the ${next} theme`;
  return (
    <Tooltip content={label}>
      <button
        type="button"
        onClick={() => setChoice(next)}
        aria-label={label}
        className={cn(barButtonClass, className)}
      >
        {resolved === "dark" ? (
          <Sun aria-hidden="true" />
        ) : (
          <Moon aria-hidden="true" />
        )}
      </button>
    </Tooltip>
  );
}

/**
 * The bar over every page: a strip of glass flush under the top edge of
 * the window, which the page scrolls under. It holds the search, what
 * waits for a person, the theme and the way to the shop; on small screens
 * also the button of the navigation and the account, which the sidebar
 * carries on wide ones.
 */
export function Topbar({
  onOpenMenu,
  onOpenSearch,
}: {
  onOpenMenu: () => void;
  onOpenSearch: () => void;
}) {
  return (
    <header className="glass-panel sticky top-0 z-20 flex h-(--bar-h) shrink-0 items-center gap-1.5 border-x-0 border-t-0 px-2.5 sm:gap-2 sm:px-5 lg:px-6">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open the navigation"
        className={cn(barButtonClass, "lg:hidden")}
      >
        <Menu aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search"
        aria-keyshortcuts="/ Control+K Meta+K"
        className="group flex h-ctl min-w-0 flex-1 items-center gap-2 rounded-ctl border border-line bg-field px-2.5 text-13 text-ink-subtle transition-[border-color,box-shadow,color] duration-150 hover:border-line-strong hover:text-ink-muted sm:max-w-md"
      >
        <Search
          aria-hidden="true"
          className="size-4 shrink-0 transition-colors group-hover:text-accent-text"
        />
        <span className="truncate">
          <span className="sm:hidden">Search</span>
          <span className="hidden sm:inline">
            Order number, customer email, product
          </span>
        </span>
        <Kbd className="ml-auto hidden sm:inline-flex">/</Kbd>
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
        <WaitingMenu />
        <ThemeButton className="max-xs:hidden" />
        <a
          href={env.shopUrl}
          target="_blank"
          rel="noreferrer"
          className="hidden h-ctl items-center gap-1.5 rounded-ctl px-2.5 text-13 font-semibold text-ink-muted transition-colors duration-150 hover:bg-nav-hover hover:text-ink md:flex [&_svg]:size-4"
        >
          <ExternalLink aria-hidden="true" />
          View shop
        </a>
        <AccountMenu className="ml-1 lg:hidden" />
      </div>
    </header>
  );
}
