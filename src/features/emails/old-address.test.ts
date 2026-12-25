import { expect, it, vi } from "vitest";
import { routes } from "@/lib/routes";

// The senders and the signature stood under the shop settings until
// 2026-12-25. Their old address leads to the tab "Email Settings".

const redirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (path: string) => redirect(path),
}));

it("leads /settings/email-senders to the tab “Email Settings” of the emails", async () => {
  const { default: Page } =
    await import("@/app/(panel)/settings/email-senders/page");
  Page();
  expect(redirect).toHaveBeenCalledWith("/communication/emails?tab=settings");
  expect(routes.emailSettings).toBe("/communication/emails?tab=settings");
});
