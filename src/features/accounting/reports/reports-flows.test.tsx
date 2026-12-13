// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AccountingReportList,
  AccountingReportPreview,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { ReportsView } from "./reports-view";

const BASE = "/v1/admin/accounting";

let api: TestApi;

/** The names the browser was asked to save files under. */
function watchSaves(): string[] {
  const names: string[] = [];
  Object.assign(URL, {
    createObjectURL: () => "blob:test",
    revokeObjectURL: () => undefined,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  return names;
}

const exports_ = () =>
  api.calls.filter(
    (call) => call.method === "POST" && call.path === `${BASE}/reports/export`,
  );

async function reports() {
  return api.request<AccountingReportList>("GET", `${BASE}/reports`);
}

function open(who: "owner" | "adviser" = "owner") {
  return renderPanel(<ReportsView />, {
    path: "/accounting/reports?range=quarter",
    ...(who === "adviser"
      ? {
          role: "steuerberater",
          permissions: ["accounting.read", "accounting.export"],
        }
      : {}),
  });
}

beforeEach(() => {
  api = installTestApi();
});

describe("exporting reports", () => {
  it("lists the reports the API names, each with a checkbox", async () => {
    await api.signIn("owner");
    const list = await reports();
    open();
    for (const report of list.items) {
      expect(
        await screen.findByRole("checkbox", { name: new RegExp(report.title) }),
      ).toBeInTheDocument();
    }
  });

  it("exports the ticked reports for the chosen days and saves the file under the API's name", async () => {
    await api.signIn("owner");
    const user = userEvent.setup();
    const saved = watchSaves();
    const list = await reports();
    const [first, second] = list.items;
    if (!first || !second) throw new Error("The mock lists too few reports");
    open();

    await user.click(
      await screen.findByRole("button", { name: "Deselect all" }),
    );
    await user.click(
      screen.getByRole("checkbox", { name: new RegExp(first.title) }),
    );
    await user.click(
      screen.getByRole("checkbox", { name: new RegExp(second.title) }),
    );
    await user.selectOptions(screen.getByLabelText("Format"), "pdf");
    await user.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(exports_()).toHaveLength(1);
    expect(exports_()[0]?.body).toEqual({
      range: "quarter",
      format: "pdf",
      reports: [first.id, second.id],
    });
    // The name comes from Content-Disposition, not from the panel.
    expect(saved[0]).toMatch(/_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(saved[0]).not.toBe("reports.pdf");
  });

  it("exports nothing while no report is ticked", async () => {
    await api.signIn("owner");
    const user = userEvent.setup();
    watchSaves();
    open();

    // Nothing is ticked at the start.
    const button = await screen.findByRole("button", { name: "Export" });
    expect(button).toBeDisabled();
    expect(
      screen.getByRole("group", { name: "Tick at least one report." }),
    ).toBeInTheDocument();
    await user.click(button);
    expect(exports_()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Export" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Deselect all" }));
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
  });

  it("asks for the Steuerberater package as one ZIP of every report", async () => {
    await api.signIn("owner");
    const user = userEvent.setup();
    const saved = watchSaves();
    open();

    await user.click(
      await screen.findByRole("button", { name: "Steuerberater package" }),
    );
    await waitFor(() => expect(saved).toHaveLength(1));
    const body = exports_()[0]?.body as Record<string, unknown>;
    expect(body.format).toBe("zip");
    expect(body.range).toBe("quarter");
    expect(body).not.toHaveProperty("reports");
    expect(typeof body.documents).toBe("boolean");
    expect(saved[0]).toMatch(/^Steuerberater_.*\.zip$/);
  });

  it("lets a tax adviser without grants export", async () => {
    await api.signIn("adviser");
    const user = userEvent.setup();
    const saved = watchSaves();
    open("adviser");

    await user.click(await screen.findByRole("button", { name: "Select all" }));
    await user.selectOptions(screen.getByLabelText("Format"), "csv");
    await user.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(exports_()).toHaveLength(1);
  });
});

describe("the preview of a report", () => {
  it("shows the rows the API answers under the columns it names", async () => {
    await api.signIn("owner");
    const user = userEvent.setup();
    const list = await reports();
    const report = list.items[0];
    if (!report) throw new Error("The mock lists no report");
    open();

    await user.click(
      await screen.findByRole("button", { name: `Preview: ${report.title}` }),
    );
    await waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.method === "GET" &&
            call.path.startsWith(`${BASE}/reports/${report.id}?`),
        ),
      ).toBe(true),
    );
    const answer = await api.request<AccountingReportPreview>(
      "GET",
      `${BASE}/reports/${report.id}?range=quarter`,
    );
    expect(answer.tables.length).toBeGreaterThan(0);
    for (const part of answer.tables) {
      const table = await screen.findByRole("table", { name: part.title });
      for (const column of part.columns) {
        expect(
          within(table).getByRole("columnheader", { name: column.label }),
        ).toBeInTheDocument();
      }
    }
    // "Preliminary" or "Final" is the API's word.
    expect(
      screen.getAllByText(answer.preliminary ? "Preliminary" : "Final").length,
    ).toBeGreaterThan(0);
  });
});
