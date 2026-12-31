// @vitest-environment jsdom
import { configure, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LegalPage, LegalType } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { legalTypeMeta } from "./legal";
import { LegalDocumentView } from "./legal-document-view";
import { LegalView } from "./legal-view";

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

// The API decides which legal pages there are. A panel that has no name for
// one of them (the build that knew eight pages, once the API answered
// `cookies` on 2026-12-31) failed as a whole: "This page ran into a problem".
// A page of a newer API goes by its key now, and everything else on the
// screen stays as it is.

let api: TestApi;

const PAGES = "/v1/admin/legal-documents/pages";
/** A page that no version of the panel knows. */
const NEWER = "returns" as LegalType;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

/** The API answers one page more than the panel knows, without a version yet. */
function answerOnePageMore() {
  const answer = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const response = await answer(input, init);
    const url = String(input instanceof Request ? input.url : input);
    if (!url.endsWith(PAGES) || (init?.method ?? "GET") !== "GET") {
      return response;
    }
    const body = (await response.json()) as { items: LegalPage[] };
    const like = body.items.find((page) => page.type === "shipping")!;
    body.items.push({
      ...like,
      type: NEWER,
      slug: { en: "returns", de: "ruecksendung" },
      defaultSlug: { en: "returns", de: "ruecksendung" },
    });
    return new Response(JSON.stringify(body), {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("a legal page of a newer API", () => {
  it("is shown by its key, next to the nine pages the panel knows", async () => {
    answerOnePageMore();
    renderPanel(<LegalView />);
    const page = await screen.findByRole("region", { name: "returns" });
    expect(page).toHaveTextContent(
      "This version of the panel has no name for this page yet",
    );
    expect(page).toHaveTextContent("No returns yet");
    expect(
      within(page).getByRole("button", { name: "New version" }),
    ).toBeEnabled();
    // The others are all there, each with its own name.
    for (const name of [
      "Imprint",
      "Terms and conditions",
      "Statutory liability for defects",
      "Cookie policy",
    ]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
  });

  it("opens its dialogs under that key", async () => {
    answerOnePageMore();
    const { user } = renderPanel(<LegalView />);
    const page = await screen.findByRole("region", { name: "returns" });
    await user.click(
      within(page).getByRole("button", { name: "Page settings" }),
    );
    const settings = await screen.findByRole("dialog");
    expect(
      within(settings).getByRole("heading", { name: "Page settings: returns" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(within(page).getByRole("button", { name: "New version" }));
    expect(
      await screen.findByRole("heading", {
        name: "New version of the returns",
      }),
    ).toBeInTheDocument();
  });

  it("shows a version of it, in the history and on its own page", async () => {
    // A version the API holds under a type the panel has no name for.
    const record = api.mock
      .db()
      .legal.find((entry) => entry.type === "terms" && entry.version === 2)!;
    record.type = NEWER;
    const list = renderPanel(<LegalView />);
    await screen.findByRole("region", { name: "Imprint" });
    list.unmount();

    renderPanel(<LegalDocumentView />, {
      path: `/settings/legal/${record.id}`,
      params: { id: record.id },
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: /returns/ }),
    ).toBeInTheDocument();
  });

  it("has the words of the nine pages unchanged", () => {
    expect(legalTypeMeta("cookies").label).toBe("Cookie policy");
    expect(legalTypeMeta("guarantee").short).toBe(
      "statutory liability for defects",
    );
    expect(legalTypeMeta(NEWER)).toMatchObject({
      label: "returns",
      short: "returns",
      defaultTitle: { en: "returns" },
    });
  });
});
