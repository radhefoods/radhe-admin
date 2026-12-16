"use client";

import {
  Check,
  ChevronsUpDown,
  LogOut,
  Monitor,
  Moon,
  Sun,
  User,
} from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { notify } from "@/components/ui/toast";
import { useAdmin, useAuth } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { useTheme, type ThemeChoice } from "./theme";

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Like the device", icon: Monitor },
];

/** The initials of the admin on the leaf gradient. */
function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full bg-accent bg-grad-accent text-2xs font-bold text-accent-fg shadow-glow",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

/**
 * Who is signed in, with the profile, the theme and the sign-out behind it.
 * As a round avatar (the top bar, the rail) or as a card with the name and
 * the role (the foot of the sidebar).
 */
export function AccountMenu({
  look = "avatar",
  side = "bottom",
  align = "end",
  className,
}: {
  look?: "avatar" | "card";
  side?: ComponentProps<typeof DropdownMenuContent>["side"];
  align?: ComponentProps<typeof DropdownMenuContent>["align"];
  className?: string;
}) {
  const admin = useAdmin();
  const { signOut } = useAuth();
  const { choice, setChoice } = useTheme();

  return (
    <DropdownMenu>
      {look === "card" ? (
        <DropdownMenuTrigger
          aria-label={`Account of ${admin.name}`}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-nav-hover data-[state=open]:bg-nav-hover",
            className,
          )}
        >
          <Avatar name={admin.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-13 leading-tight font-semibold text-ink">
              {admin.name}
            </span>
            <span className="block truncate text-xs leading-tight text-ink-subtle">
              {admin.role.name}
            </span>
          </span>
          <ChevronsUpDown
            aria-hidden="true"
            className="size-4 shrink-0 text-ink-subtle"
          />
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger
          aria-label={`Account of ${admin.name}`}
          className={cn(
            "shrink-0 rounded-full transition-[filter] duration-150 hover:brightness-[1.06]",
            className,
          )}
        >
          <Avatar name={admin.name} />
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent side={side} align={align} className="w-60">
        <div className="px-2.5 py-2">
          <p className="truncate text-sm font-semibold text-ink">
            {admin.name}
          </p>
          <p className="truncate text-13 text-ink-muted">{admin.email}</p>
          <p className="mt-1 text-xs text-ink-subtle">{admin.role.name}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={routes.profile}>
            <User />
            Profile and security
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        {THEMES.map(({ value, label, icon: Icon }) => (
          <DropdownMenuItem
            key={value}
            onSelect={(event) => {
              event.preventDefault();
              setChoice(value);
            }}
          >
            <Icon />
            {label}
            {choice === value ? (
              <Check className="ml-auto text-accent-text" />
            ) : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() =>
            void signOut().catch((error: unknown) =>
              notify.error(error, "You are still signed in"),
            )
          }
        >
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
