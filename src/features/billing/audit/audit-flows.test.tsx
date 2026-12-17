// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillingAuditEntry,
  BillingSettingsResult,
  PageResult,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { billingDateTime } from "../format";
import { BillingAuditView } from "./audit-view";
import { auditHref, auditRecordHref } from "./links";

// The page shows what the API answers: every expectation is read through
// the API in the test, not taken from the demo data.

let api: TestApi;

vi.setConfig({ testTimeout: 30_000 });

const BASE = "/v1/admin/billing";

const writes = () => api.calls.filter((call) => call.method !== "GET");

const auditOf = (query = "") =>
  api.request<PageResult<BillingAuditEntry>>("GET", `${BASE}/audit${query}`);

const queryOf = (path: string) => new URL(path, "http://x").searchParams;

/** The table once the answer is in it: while it loads it stands as a skeleton. */
const table = async () => {
  const found = await screen.findByRole("table", {
    name: "Audit log of billing and accounting",
  });
  await waitFor(() => expect(found).toHaveAttribute("aria-busy", "false"));
  return within(found);
};

/**
 * Writes one entry the test knows: saving the settings as they are is
 * recorded as `settings.update` by the signed-in admin.
 */
async function recordSettingsUpdate() {
  const { settings } = await api.request<BillingSettingsResult>(
    "GET",
    `${BASE}/settings`,
  );
  await api.request("PUT", `${BASE}/settings`, settings);
  api.calls.length = 0;
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("where the audit log is found", () => {
  it("links to the history of one record", () => {
    expect(auditHref("document", "abc123")).toBe(
      "/billing/audit?entityType=document&entityId=abc123",
    );
    expect(auditHref("period", "2026-Q4")).toBe(
      "/billing/audit?entityType=period&entityId=2026-Q4",
    );
  });

  it("knows the page of a record, where the panel has one", () => {
    expect(auditRecordHref("document", "abc123")).toBe(
      "/billing/documents/abc123",
    );
    expect(auditRecordHref("entry", "abc123")).toBe("/billing/entries/abc123");
    expect(auditRecordHref("contact", "abc123")).toBe(
      "/billing/contacts/abc123",
    );
    expect(auditRecordHref("period", "2026-Q4")).toBe(
      "/billing/vat-returns/2026-Q4",
    );
    expect(auditRecordHref("settings", "billing")).toBe("/billing/settings");
    expect(auditRecordHref("shop_order", "abc123")).toBe("/orders/abc123");
    expect(auditRecordHref("payment", "abc123")).toBeNull();
    expect(auditRecordHref("file", "abc123")).toBeNull();
  });
});

describe("the audit log", () => {
  it("lists the entries the API answers, newest first", async () => {
    await recordSettingsUpdate();
    const answered = await auditOf();
    api.calls.length = 0;
    renderPanel(<BillingAuditView />, { path: "/billing/audit" });

    const log = await table();
    const rows = log.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(answered.items.length);
    answered.items.forEach((entry, index) => {
      const row = within(rows[index] as HTMLElement);
      expect(
        row.getByText(billingDateTime(entry.at, "en")),
      ).toBeInTheDocument();
      // Who did it: the address of the admin, or the system for a job.
      expect(
        row.getAllByText(
          entry.adminEmail ?? (entry.adminId === null ? "System" : "Unknown"),
        ).length,
      ).toBeGreaterThan(0);
    });
    // The save of the settings is on record, in words.
    expect(log.getAllByText("Settings changed").length).toBeGreaterThan(0);
    expect(writes()).toEqual([]);
  });

  it("reads its filters from the address", async () => {
    await recordSettingsUpdate();
    const answered = await auditOf("?entityType=settings&entityId=billing");
    api.calls.length = 0;
    renderPanel(<BillingAuditView />, {
      path: "/billing/audit?entityType=settings&entityId=billing",
    });

    const log = await table();
    expect(log.getAllByRole("row").slice(1)).toHaveLength(
      answered.items.length,
    );
    const asked = api.calls.find((call) =>
      call.path.startsWith(`${BASE}/audit`),
    );
    expect(queryOf(asked?.path ?? "").get("entityType")).toBe("settings");
    expect(queryOf(asked?.path ?? "").get("entityId")).toBe("billing");
    // The page says that it shows one record only, and offers the whole log.
    expect(
      screen.getByRole("button", { name: "Show the whole log" }),
    ).toBeInTheDocument();
  });

  it("asks again when an action is chosen", async () => {
    await recordSettingsUpdate();
    const { user } = renderPanel(<BillingAuditView />, {
      path: "/billing/audit",
    });
    await table();
    api.calls.length = 0;

    await user.click(screen.getByRole("button", { name: "What was done" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Settings changed" }),
    );

    await waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.path.startsWith(`${BASE}/audit`) &&
            queryOf(call.path).get("action") === "settings.update",
        ),
      ).toBe(true),
    );
    const answered = await auditOf("?action=settings.update");
    await waitFor(async () =>
      expect((await table()).getAllByRole("row").slice(1)).toHaveLength(
        answered.items.length,
      ),
    );
  });

  it("shows the log with billing.read only: nothing here changes anything", async () => {
    await recordSettingsUpdate();
    renderPanel(<BillingAuditView />, {
      path: "/billing/audit",
      permissions: ["billing.read"],
    });

    const log = await table();
    expect(log.getAllByText("Settings changed").length).toBeGreaterThan(0);
    expect(writes()).toEqual([]);
  });
});
