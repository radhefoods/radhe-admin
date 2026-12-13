"use client";

import { ExternalLink, Menu, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/surface";
import { env } from "@/config/env";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { AccountMenu } from "./account-menu";

/**
 * The bar over every page: a pane of glass the page scrolls under. It
 * holds the search and the way to the shop; on small screens also the
 * button of the navigation and the account, which the sidebar carries on
 * wide ones.
 */
export function Topbar({
  onOpenMenu,
  onOpenSearch,
}: {
  onOpenMenu: () => void;
  onOpenSearch: () => void;
}) {
  // A tax adviser has the books and nothing else to search (38).
  const { adviser } = useAccountingAccess();
  return (
    <header className="topbar-veil sticky top-0 z-20 shrink-0 lg:pt-3 lg:pr-3">
      <div className="glass-panel flex h-14 items-center gap-2 px-3 max-lg:border-x-0 max-lg:border-t-0 max-lg:shadow-none sm:gap-3 sm:px-5 lg:rounded-2xl lg:pr-2.5 lg:pl-2.5">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open the navigation"
          className="flex size-9 shrink-0 items-center justify-center rounded-ctl text-ink-muted transition-colors hover:bg-nav-hover hover:text-ink lg:hidden"
        >
          <Menu className="size-5" />
        </button>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          aria-keyshortcuts="/ Control+K Meta+K"
          className="group flex h-9 min-w-0 items-center gap-2 rounded-ctl border border-line bg-nav-hover px-3.5 text-13 text-ink-subtle transition-[border-color,box-shadow,color] duration-150 hover:border-accent/40 hover:text-ink-muted hover:shadow-focus sm:w-80"
        >
          <Search
            aria-hidden="true"
            className="size-4 shrink-0 transition-colors group-hover:text-accent-text"
          />
          <span className="hidden truncate sm:inline">
            {adviser
              ? "Find a page of Tax & Accounting"
              : "Order number, customer email, product"}
          </span>
          <Kbd className="ml-auto hidden sm:inline-flex">/</Kbd>
        </button>

        <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
          <Button asChild variant="ghost" size="sm" className="hidden md:flex">
            <a href={env.shopUrl} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden="true" />
              View shop
            </a>
          </Button>
          <AccountMenu className="lg:hidden" />
        </div>
      </div>
    </header>
  );
}
