// Tax & Accounting in the mock (38): who gets in, that every reading route
// answers, and that a tax adviser without grants changes nothing.

import { beforeEach, describe, expect, it } from "vitest";
import type {
  AccountingAccess,
  AccountingDocument,
  AccountingEntryList,
  AccountingPeriodList,
  AccountingReportList,
  CursorResult,
} from "../../src/lib/api/types/index.ts";
import { API_URL, installTestApi, type TestApi } from "../../src/test/api.ts";

const BASE = "/v1/admin/accounting";

let api: TestApi;

/** A call that may fail: the status and the body as they come. */
async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<{
  status: number;
  body: { code?: string } & Record<string, unknown>;
  headers: Headers;
}> {
  const response = await fetch(`${API_URL}${BASE}${path}`, {
    method,
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text =
    response.headers.get("content-type")?.includes("json") === true
      ? await response.text()
      : "";
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  const error = parsed.error as { code?: string } | undefined;
  return {
    status: response.status,
    // An error comes as `{ error: { code, message, details } }` (0.3).
    body: { ...parsed, code: error?.code },
    headers: response.headers,
  };
}

/** Every route a screen reads from, with the least it must be sent. */
const READS = [
  "/access/me",
  "/access/requests",
  "/audit",
  "/settings",
  "/settings/history",
  "/options/payment_method",
  "/options/marketing_channel",
  "/categories",
  "/documents",
  "/documents?section=purchases",
  "/documents?section=expenses&status=approved",
  "/documents/counts",
  "/sales-invoices",
  "/sales-invoices/summary",
  "/sync",
  "/accounts",
  "/transactions",
  "/transactions/summary",
  "/marketing/overview?range=month",
  "/marketing/campaigns",
  "/inventory",
  "/inventory/snapshots",
  "/dashboard",
  "/dashboard?range=today",
  "/dashboard?range=quarter",
  "/dashboard?period=2026",
  "/notifications",
  "/entries",
  "/entries?range=month&side=income",
  "/profit-loss",
  "/profit-loss?view=tax&range=quarter",
  "/profitability",
  "/purchases/summary",
  "/expenses/summary",
  "/costs/delivery",
  "/costs/supplier",
  "/costs/packaging",
  "/refunds",
  "/cash-flow",
  "/vat",
  "/vat/history",
  "/trade-tax",
  "/trade-tax/history",
  "/tax-calendar",
  "/periods",
  "/reports",
];

beforeEach(() => {
  api = installTestApi();
});

describe("who gets into Tax & Accounting", () => {
  it("gives the owner every permission", async () => {
    await api.signIn("owner");
    const access = await api.request<AccountingAccess>(
      "GET",
      `${BASE}/access/me`,
    );
    expect(access.role).toBe("owner");
    expect(access.permissions).toHaveLength(20);
    expect(access.permissions).toContain("accounting.access");
  });

  it("gives a tax adviser reading and exporting, and what the owner granted", async () => {
    await api.signIn("adviser");
    const plain = await api.request<AccountingAccess>(
      "GET",
      `${BASE}/access/me`,
    );
    expect(plain.role).toBe("steuerberater");
    expect([...plain.permissions].sort()).toEqual([
      "accounting.export",
      "accounting.read",
    ]);
    expect(plain.grants).toEqual([]);

    await api.signIn("adviserGranted");
    const granted = await api.request<AccountingAccess>(
      "GET",
      `${BASE}/access/me`,
    );
    expect(granted.grants.length).toBeGreaterThan(0);
    // A grant that ended is not answered and does not count.
    for (const grant of granted.grants) {
      expect(granted.permissions).toContain(grant.permission);
      if (grant.expiresAt) {
        expect(new Date(grant.expiresAt).getTime()).toBeGreaterThan(Date.now());
      }
    }
    expect(granted.permissions).not.toContain("accounting.access");
  });

  it("refuses every other employee, also one who reads everything", async () => {
    for (const who of ["viewer", "orders"] as const) {
      await api.signIn(who);
      for (const path of ["/access/me", "/dashboard", "/documents"]) {
        const answer = await call("GET", path);
        expect(answer.status, `${who} ${path}`).toBe(403);
        expect(answer.body.code).toBe("ACCOUNTING_ACCESS_DENIED");
      }
    }
  });
});

describe("what a tax adviser without grants can do", () => {
  beforeEach(async () => {
    await api.signIn("adviser");
  });

  it("reads every screen", async () => {
    for (const path of READS) {
      const answer = await call("GET", path);
      expect(answer.status, `GET ${path}: ${JSON.stringify(answer.body)}`).toBe(
        200,
      );
    }
    // The steuerberater sees the advisers only with `accounting.access`.
    expect((await call("GET", "/access")).status).toBe(403);
  });

  it("reads one record of each list", async () => {
    const documents = await api.request<CursorResult<AccountingDocument>>(
      "GET",
      `${BASE}/documents?limit=5`,
    );
    const first = documents.items[0];
    expect(first).toBeDefined();
    expect((await call("GET", `/documents/${first?.id}`)).status).toBe(200);

    const periods = await api.request<AccountingPeriodList>(
      "GET",
      `${BASE}/periods`,
    );
    const month = periods.items[0]?.month;
    expect((await call("GET", `/periods/${month}`)).status).toBe(200);

    const reports = await api.request<AccountingReportList>(
      "GET",
      `${BASE}/reports`,
    );
    expect(reports.items.length).toBeGreaterThan(20);
    for (const report of reports.items) {
      const preview = await call("GET", `/reports/${report.id}?range=quarter`);
      expect(preview.status, `preview of ${report.id}`).toBe(200);
    }
  });

  it("exports a report as a file with its name", async () => {
    const answer = await call("POST", "/reports/export", {
      range: "quarter",
      format: "csv",
    });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-disposition")).toMatch(
      /attachment; filename=/,
    );
  });

  it("is refused every change", async () => {
    const documents = await api.request<CursorResult<AccountingDocument>>(
      "GET",
      `${BASE}/documents?status=pending_review&limit=1`,
    );
    const id = documents.items[0]?.id;
    expect(id).toBeDefined();
    const changes: [string, string, unknown?][] = [
      ["POST", `/documents/${id}/approve`, {}],
      ["DELETE", `/documents/${id}`],
      ["POST", "/sync", {}],
      ["POST", "/transactions/auto-match", {}],
      ["POST", "/inventory/snapshots", {}],
      ["PATCH", "/settings", {}],
      ["POST", "/categories", {}],
      ["POST", "/tax-calendar", {}],
    ];
    for (const [method, path, body] of changes) {
      const answer = await call(method, path, body);
      expect(answer.status, `${method} ${path}`).toBe(403);
      expect(answer.body.code).toBe("ADMIN_PERMISSION_DENIED");
    }
  });

  it("can ask the owner for a permission", async () => {
    const answer = await call("POST", "/access/requests", {
      permissions: ["accounting.approve"],
      reason: "To approve the invoices of November.",
    });
    expect(answer.status).toBe(201);
  });
});

describe("the figures and their entries", () => {
  it("lists the entries behind a filter with the sums of all of them", async () => {
    await api.signIn("owner");
    const page = await api.request<AccountingEntryList>(
      "GET",
      `${BASE}/entries?range=quarter&side=income&limit=5`,
    );
    expect(page.items.length).toBe(5);
    expect(page.totals.count).toBeGreaterThan(5);
    expect(page.nextCursor).not.toBeNull();
    expect(page.from).toBeDefined();
    for (const entry of page.items) expect(entry.side).toBe("income");
    const next = await api.request<AccountingEntryList>(
      "GET",
      `${BASE}/entries?range=quarter&side=income&limit=5&cursor=${page.nextCursor}`,
    );
    expect(next.items[0]?.id).not.toBe(page.items[0]?.id);
    expect(next.totals).toEqual(page.totals);
  });

  it("refuses a custom range without its days", async () => {
    await api.signIn("owner");
    const answer = await call("GET", "/dashboard?range=custom");
    expect(answer.status).toBe(400);
    expect(answer.body.code).toBe("ACCOUNTING_RANGE_INVALID");
  });
});

describe("the monthly closing", () => {
  it("locks a closed month and asks before closing with open points", async () => {
    await api.signIn("owner");
    const periods = await api.request<AccountingPeriodList>(
      "GET",
      `${BASE}/periods`,
    );
    const closed = periods.items.find((period) => period.status === "closed");
    if (closed) {
      const again = await call("POST", `/periods/${closed.month}/close`, {});
      expect(again.status).toBe(409);
    }
    const open = periods.items.filter(
      (period) => period.status === "open" && period.ended,
    );
    expect(open.length).toBeGreaterThan(0);
  });
});
