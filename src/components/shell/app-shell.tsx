"use client";

import { X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/dialog";
import { LoadingBlock, Spinner } from "@/components/ui/spinner";
import { Alert } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { SignInFlow } from "@/features/auth/sign-in-flow";
import { errorMessage } from "@/lib/api/error-text";
import type { SessionEndReason } from "@/lib/api/session";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { useAuth } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { useHotkey } from "@/lib/hooks/use-hotkey";
import { routes, withQuery } from "@/lib/routes";
import { CommandPalette } from "./command-palette";
import { FeatherMark, Logo } from "./logo";
import { Sidebar, SidebarNav } from "./sidebar";
import { useSidebarState } from "./sidebar-state";
import { Topbar } from "./topbar";

/**
 * The gate of the panel: nothing inside renders until the API has said who
 * is signed in. A visitor without a session goes to the sign-in and comes
 * back to the same address; an admin who must change the password goes to
 * that screen and nowhere else (documentation, 1.9).
 */
export function PanelGate({ children }: { children: ReactNode }) {
  const { state, reload } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const mustChangePassword =
    (state.status === "authenticated" || state.status === "expired") &&
    state.admin.mustChangePassword;

  // Tax & Accounting (38): the API says who gets in. A tax adviser reaches
  // nothing else of the panel, so every other address leads to the books.
  const accounting = useAccountingAccess();
  const signedIn =
    state.status === "authenticated" || state.status === "expired";
  // Only the first answer is waited for: asking again later (a grant
  // changed, "Try again") must not take the panel away.
  const askingAccess =
    signedIn &&
    !mustChangePassword &&
    accounting.first &&
    accounting.state.status === "loading";
  const outsideTheBooks =
    signedIn &&
    !mustChangePassword &&
    accounting.adviser &&
    !isAdviserAddress(pathname);

  useEffect(() => {
    if (state.status === "signedOut") {
      const here = `${pathname}${window.location.search}`;
      router.replace(
        withQuery(routes.signIn, { returnTo: here === "/" ? null : here }),
      );
    } else if (mustChangePassword) {
      router.replace(routes.changePassword);
    } else if (outsideTheBooks) {
      router.replace(routes.accounting);
    }
  }, [state.status, mustChangePassword, outsideTheBooks, pathname, router]);

  if (state.status === "unreachable") {
    return (
      <Splash>
        <Alert
          tone="danger"
          title="The API could not be reached"
          className="max-w-md text-left"
          actions={<Button onClick={() => void reload()}>Try again</Button>}
        >
          {errorMessage(state.error)}
        </Alert>
      </Splash>
    );
  }

  if (
    state.status === "loading" ||
    state.status === "signedOut" ||
    mustChangePassword ||
    askingAccess ||
    outsideTheBooks
  ) {
    return (
      <Splash>
        <div role="status" className="flex items-center gap-2 text-ink-muted">
          <Spinner />
          <span>Opening the panel…</span>
        </div>
      </Splash>
    );
  }

  return (
    <>
      <AppShell>{children}</AppShell>
      {state.status === "expired" ? (
        <ReauthDialog email={state.admin.email} reason={state.reason} />
      ) : null}
    </>
  );
}

/** What a tax adviser may open: the books, and their own profile. */
export function isAdviserAddress(pathname: string): boolean {
  return [routes.accounting, routes.profile].some(
    (root) => pathname === root || pathname.startsWith(`${root}/`),
  );
}

function Splash({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <FeatherMark
        size={56}
        className="animate-rise-in drop-shadow-[0_10px_24px_rgb(var(--glow-accent)/0.3)]"
      />
      {children}
    </div>
  );
}

const END_REASON: Record<SessionEndReason, string> = {
  expired:
    "Admin sessions end after 12 hours without use, and after 72 hours in any case.",
  revoked:
    "Your session was ended: you signed out everywhere, or your account or role changed.",
  disabled: "This account was disabled. Ask another admin.",
};

/**
 * The session ended while the admin was working. The sign-in opens over
 * the page, so a half-filled form is still there afterwards.
 */
function ReauthDialog({
  email,
  reason,
}: {
  email: string;
  reason: SessionEndReason;
}) {
  const { completeSignIn, signOut } = useAuth();
  return (
    <Dialog open>
      <DialogContent
        size="sm"
        hideClose
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader
          title="Sign in again"
          description={`${END_REASON[reason]} What you were working on is still here.`}
        />
        <DialogBody className="pb-6">
          {reason === "disabled" ? null : (
            <SignInFlow lockedEmail={email} onAuthenticated={completeSignIn} />
          )}
          <Button
            variant="link"
            className="self-center"
            onClick={() =>
              void signOut().catch((error: unknown) =>
                notify.error(error, "You are still signed in"),
              )
            }
          >
            {reason === "disabled"
              ? "Back to the sign-in"
              : "Sign in as someone else"}
          </Button>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function dialogOpen(): boolean {
  return (
    document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
  );
}

/**
 * The frame of every page of the panel: navigation, top bar, work area.
 * From `lg` on they are three panes of glass on the lit canvas, 0.75rem
 * apart, and the sidebar can be a rail of icons; on a phone the bar and
 * the work area fill the screen and the navigation is a drawer.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const pathname = usePathname();
  const { collapsed } = useSidebarState();

  // A dialog that is open must be answered first (a confirmation, the
  // sign-in over the page): the search does not open over it and lead away.
  useHotkey("/", () => {
    if (!dialogOpen()) setSearchOpen(true);
  });
  useHotkey(
    "k",
    () => {
      if (searchOpen) setSearchOpen(false);
      else if (!dialogOpen()) setSearchOpen(true);
    },
    { meta: true },
  );

  // A new page closes the drawer.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the address
    setMenuOpen(false);
  }, [pathname]);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-ctl focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-accent-fg"
      >
        Skip to the content
      </a>

      <Sidebar />

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-72 max-w-[calc(100%-1rem)]">
          <div className="flex h-16 shrink-0 items-center justify-between gap-2 pr-2.5 pl-4">
            <Logo height={30} />
            <SheetClose
              aria-label="Close the navigation"
              className="flex size-8 shrink-0 items-center justify-center rounded-ctl text-ink-subtle transition-colors hover:bg-nav-hover hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </SheetClose>
          </div>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">
            The pages of the panel
          </SheetDescription>
          <SidebarNav onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>

      <div
        className={cn(
          "flex min-h-dvh flex-col transition-[padding] duration-200",
          // The width of the sidebar and the 0.75rem on either side of it.
          collapsed ? "lg:pl-[5.75rem]" : "lg:pl-[16.5rem]",
        )}
      >
        <Topbar
          onOpenMenu={() => setMenuOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
        />
        <main
          id="main"
          tabIndex={-1}
          className="glass-sheet flex-1 outline-none lg:mt-3 lg:mr-3 lg:mb-3 lg:rounded-2xl lg:border lg:border-glass-line lg:shadow-glass"
        >
          {/* Lists read their filters from the address, which suspends. */}
          <Suspense fallback={<LoadingBlock className="min-h-80" />}>
            {children}
          </Suspense>
        </main>
      </div>

      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}
