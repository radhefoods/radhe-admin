import { redirect } from "next/navigation";
import { routes } from "@/lib/routes";

/**
 * The senders and the signature of the email composer stood here, as a
 * section of the shop settings, until 2026-12-25. They are the tab
 * "Email Settings" of the emails now: an old link or bookmark leads there.
 */
export default function Page(): never {
  redirect(routes.emailSettings);
}
