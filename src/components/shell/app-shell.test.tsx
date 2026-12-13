// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { api as client } from "@/lib/api/client";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { PanelGate, isAdviserAddress } from "./app-shell";

// Who sees what of the panel (38): the owner the whole panel with Tax &
// Accounting, a tax adviser that menu alone, everyone else no such menu.

const BASE = "/v1/admin/accounting";
const ADVISER = {
  role: "steuerberater",
  permissions: ["accounting.read", "accounting.export"],
};

let api: TestApi;

beforeEach(() => {
  api = installTestApi();
});

function open(path: string, options: object = {}) {
  return renderPanel(
    <PanelGate>
      <p>The page</p>
    </PanelGate>,
    { path, ...options },
  );
}

const link = (name: string) => screen.queryAllByRole("link", { name });

describe("what a tax adviser may open", () => {
  it("is the books and the own profile, nothing else", () => {
    expect(isAdviserAddress("/accounting")).toBe(true);
    expect(isAdviserAddress("/accounting/documents/abc")).toBe(true);
    expect(isAdviserAddress("/profile")).toBe(true);
    expect(isAdviserAddress("/")).toBe(false);
    expect(isAdviserAddress("/orders")).toBe(false);
    expect(isAdviserAddress("/accountingx")).toBe(false);
    expect(isAdviserAddress("/settings/team")).toBe(false);
  });
});

describe("the panel of a tax adviser", () => {
  beforeEach(async () => {
    await api.signIn("adviser");
  });

  it("leads any other address to the books", async () => {
    open("/orders", ADVISER);
    await waitFor(() => expect(testNavigation.location).toBe("/accounting"));
    expect(testNavigation.history).toEqual(["/accounting"]);
  });

  it("has Tax & Accounting as its only menu and asks for nothing else", async () => {
    open("/accounting", ADVISER);
    expect(await screen.findByText("The page")).toBeVisible();
    expect(link("Accounting Dashboard").length).toBeGreaterThan(0);
    expect(link("Reports & CA Export").length).toBeGreaterThan(0);
    for (const other of ["Today", "Orders", "Customers", "Shop settings"]) {
      expect(link(other), other).toEqual([]);
    }
    expect(testNavigation.history).toEqual([]);
    expect(
      api.calls
        .map((call) => call.path)
        .filter((path) => !path.startsWith(BASE)),
    ).toEqual([]);
  });

  it("keeps the profile reachable", async () => {
    open("/profile", ADVISER);
    expect(await screen.findByText("The page")).toBeVisible();
    expect(testNavigation.history).toEqual([]);
  });
});

describe("the panel of the owner", () => {
  it("has Tax & Accounting beside everything else", async () => {
    await api.signIn("owner");
    open("/orders");
    expect(await screen.findByText("The page")).toBeVisible();
    expect(link("Orders").length).toBeGreaterThan(0);
    expect(link("Accounting Dashboard").length).toBeGreaterThan(0);
    expect(link("Steuerberater Access").length).toBeGreaterThan(0);
    expect(testNavigation.history).toEqual([]);
  });
});

describe("the panel of any other employee", () => {
  it("has no such menu, also with a role that reads everything", async () => {
    await api.signIn("viewer");
    open("/orders");
    expect(await screen.findByText("The page")).toBeVisible();
    expect(
      screen.getAllByRole("link", { name: /^Orders/ }).length,
    ).toBeGreaterThan(0);
    expect(link("Accounting Dashboard")).toEqual([]);
    expect(screen.queryByText("Tax & Accounting")).not.toBeInTheDocument();
  });

  it("asks once who gets in, also when a request elsewhere is refused", async () => {
    // The order manager may not read the team: the API refuses that call.
    await api.signIn("orders");
    open("/orders");
    expect(await screen.findByText("The page")).toBeVisible();
    // A refusal the panel itself meets: the client tells its listeners.
    await expect(client.adminUsers.list()).rejects.toMatchObject({
      code: "ADMIN_PERMISSION_DENIED",
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByText("The page")).toBeVisible();
    expect(
      api.calls.filter((call) => call.path === `${BASE}/access/me`),
    ).toHaveLength(1);
  });
});
