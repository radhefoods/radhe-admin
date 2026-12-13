// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  AccountingAccess,
  AccountingAccessOverview,
  AccountingAccessRequest,
  CursorResult,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { DocumentsView } from "../documents/documents-view";
import { PERMISSION_LABEL } from "../shared/access";
import { AccessView } from "./access-view";

const BASE = "/v1/admin/accounting";
const ADVISER = {
  role: "steuerberater",
  permissions: ["accounting.read", "accounting.export"],
};

let api: TestApi;

const sent = (method: string) =>
  api.calls.filter((call) => call.method === method);

async function overview() {
  return api.request<AccountingAccessOverview>("GET", `${BASE}/access`);
}

async function pendingRequest() {
  const list = await api.request<CursorResult<AccountingAccessRequest>>(
    "GET",
    `${BASE}/access/requests?status=pending`,
  );
  const found = list.items[0];
  if (!found) throw new Error("The mock has no request that waits");
  return found;
}

beforeEach(() => {
  api = installTestApi();
});

describe("the owner and the tax advisers", () => {
  beforeEach(async () => {
    await api.signIn("owner");
  });

  it("grants a tax adviser one more permission and keeps the others", async () => {
    const user = userEvent.setup();
    const before = await overview();
    const adviser = before.advisers.find((entry) => entry.grants.length === 0);
    if (!adviser) throw new Error("The mock has no tax adviser without grants");
    renderPanel(<AccessView />, { path: "/accounting/access" });

    await user.click(
      await screen.findByRole("button", {
        name: `Change the permissions of ${adviser.name}`,
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: `Permissions of ${adviser.name}`,
    });
    // Every permission the API says can be granted, and no other.
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(
      before.grantable.length,
    );
    await user.click(
      within(dialog).getByRole("checkbox", {
        name: new RegExp(`^${PERMISSION_LABEL["accounting.approve"].label}`),
      }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save permissions" }),
    );

    await waitFor(() => expect(sent("PUT")).toHaveLength(1));
    expect(sent("PUT")[0]).toMatchObject({
      path: `${BASE}/access/advisers/${adviser.id}/grants`,
      body: { grants: [{ permission: "accounting.approve" }] },
    });
    const after = await overview();
    expect(
      after.advisers
        .find((entry) => entry.id === adviser.id)
        ?.grants.map((grant) => grant.permission),
    ).toEqual(["accounting.approve"]);
  });

  it("approves a part of what a tax adviser asked for", async () => {
    const user = userEvent.setup();
    const request = await pendingRequest();
    const [keep, drop] = request.permissions;
    if (!keep || !drop) throw new Error("The request asks for one thing only");
    const who = request.adviser.name ?? "the tax adviser";
    renderPanel(<AccessView />, {
      path: "/accounting/access?tab=requests",
    });

    await user.click(
      await screen.findByRole("button", {
        name: `Approve the request of ${who}`,
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Approve the request",
    });
    await user.click(
      within(dialog).getByRole("checkbox", {
        name: new RegExp(`^${PERMISSION_LABEL[drop].label}`),
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));

    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({
      path: `${BASE}/access/requests/${request.id}/decide`,
      body: { decision: "approve", permissions: [keep] },
    });
    const after = await overview();
    const grants = after.advisers
      .find((entry) => entry.id === request.adviser.id)
      ?.grants.map((grant) => grant.permission);
    expect(grants).toContain(keep);
    expect(grants).not.toContain(drop);
  });

  it("declines a request with a note", async () => {
    const user = userEvent.setup();
    const request = await pendingRequest();
    const who = request.adviser.name ?? "the tax adviser";
    renderPanel(<AccessView />, {
      path: "/accounting/access?tab=requests",
    });

    await user.click(
      await screen.findByRole("button", {
        name: `Decline the request of ${who}`,
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Decline the request",
    });
    await user.type(
      within(dialog).getByRole("textbox"),
      "Please send the documents by email.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));

    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({
      path: `${BASE}/access/requests/${request.id}/decide`,
      body: {
        decision: "decline",
        note: "Please send the documents by email.",
      },
    });
    expect(sent("POST")[0]?.body).not.toHaveProperty("permissions");
  });
});

describe("a tax adviser without grants", () => {
  beforeEach(async () => {
    await api.signIn("adviser");
  });

  it("sees their own permissions and not the list of advisers", async () => {
    const mine = await api.request<AccountingAccess>(
      "GET",
      `${BASE}/access/me`,
    );
    renderPanel(<AccessView />, { path: "/accounting/access", ...ADVISER });

    expect(
      await screen.findByRole("heading", { name: "Steuerberater Access" }),
    ).toBeVisible();
    for (const permission of mine.permissions) {
      expect(
        (await screen.findAllByText(PERMISSION_LABEL[permission].label)).length,
      ).toBeGreaterThan(0);
    }
    // The list of every adviser needs `accounting.access`: it is not asked for.
    expect(api.calls.map((call) => call.path)).not.toContain(`${BASE}/access`);
    expect(
      screen.queryByRole("button", { name: /Change the permissions of/ }),
    ).not.toBeInTheDocument();
  });

  it("asks the owner for a permission where a button is missing", async () => {
    const user = userEvent.setup();
    renderPanel(<DocumentsView />, {
      path: "/accounting/documents",
      ...ADVISER,
    });

    const [ask] = await screen.findAllByRole("button", {
      name: /Request permission/,
    });
    if (!ask) throw new Error("No request is offered");
    await user.click(ask);
    const dialog = await screen.findByRole("dialog", {
      name: "Request permission",
    });
    const send = within(dialog).getByRole("button", { name: "Ask the owner" });
    // What is ticked is what the missing button needs; the reason is free.
    const ticked = within(dialog)
      .getAllByRole("checkbox")
      .filter((box) => box.getAttribute("aria-checked") === "true");
    expect(ticked.length).toBeGreaterThan(0);
    await user.type(
      within(dialog).getByRole("textbox"),
      "To add the invoices of November.",
    );
    await user.click(send);

    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    const call = sent("POST")[0];
    expect(call?.path).toBe(`${BASE}/access/requests`);
    const body = call?.body as { permissions: string[]; reason: string };
    expect(body.reason).toBe("To add the invoices of November.");
    expect(body.permissions.length).toBe(ticked.length);
    for (const permission of body.permissions) {
      expect(permission).toMatch(/^accounting\./);
      expect(["accounting.read", "accounting.export"]).not.toContain(
        permission,
      );
    }
  });
});
