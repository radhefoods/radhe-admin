// @vitest-environment jsdom
import { configure, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrderView } from "@/features/orders/order-view";
import type { LegalPage, LegalType } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { LEGAL_TYPE, legalTypeMeta } from "./legal";
import { LegalDocumentView } from "./legal-document-view";
import { LegalView } from "./legal-view";

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

// The API decides which legal pages there are. A panel that has no name for
// one of them (the build that knew eight pages, once the API answered
// `cookies` on 2026-12-31) failed as a whole: "This page ran into a problem".
// A name the panel has no label for goes by itself now, and everything else
// on the screen stays as it is.
//
// `shipping` is such a name since 2027-01-01: the shipping information and
// the refund policy were removed, the panel has no label for either, and an
// order of before that day may still name one.

let api: TestApi;

const PAGES = "/v1/admin/legal-documents/pages";
/** A name the panel has no label for: a page that was removed. */
const REMOVED = "shipping" as LegalType;
/** A page of a newer API, which no version of the panel knows. */
const NEWER = "returns" as LegalType;

const fact = (label: string) =>
  screen.getByText(label).nextElementSibling as HTMLElement;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

/** The API answers one page more than the panel knows, without a version yet. */
function answerOnePageMore(type: LegalType) {
  const answer = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const response = await answer(input, init);
    const url = String(input instanceof Request ? input.url : input);
    if (!url.endsWith(PAGES) || (init?.method ?? "GET") !== "GET") {
      return response;
    }
    const body = (await response.json()) as { items: LegalPage[] };
    // Like a page nobody has written yet.
    const like = body.items.find((page) => page.type === "guarantee")!;
    body.items.push({
      ...like,
      type,
      slug: { en: "delivery", de: "lieferung" },
      defaultSlug: { en: "delivery", de: "lieferung" },
    });
    return new Response(JSON.stringify(body), {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("a legal page the panel has no label for", () => {
  it("is shown by its key, next to the seven pages the panel knows", async () => {
    answerOnePageMore(REMOVED);
    renderPanel(<LegalView />);
    const page = await screen.findByRole("region", { name: "shipping" });
    expect(page).toHaveTextContent(
      "This version of the panel has no name for this page yet",
    );
    expect(page).toHaveTextContent("No shipping yet");
    expect(
      within(page).getByRole("button", { name: "New version" }),
    ).toBeEnabled();
    // No label of a page that was removed comes back.
    expect(screen.queryByText("Shipping information")).not.toBeInTheDocument();
    // The others are all there, each with its own name.
    for (const name of [
      "Imprint",
      "Terms and conditions",
      "Privacy policy",
      "Right of withdrawal",
      "Statutory liability for defects",
      "Accessibility statement",
      "Cookie policy",
    ]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
  });

  it("opens its dialogs under that key", async () => {
    answerOnePageMore(REMOVED);
    const { user } = renderPanel(<LegalView />);
    const page = await screen.findByRole("region", { name: "shipping" });
    await user.click(
      within(page).getByRole("button", { name: "Page settings" }),
    );
    const settings = await screen.findByRole("dialog");
    expect(
      within(settings).getByRole("heading", {
        name: "Page settings: shipping",
      }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(within(page).getByRole("button", { name: "New version" }));
    expect(
      await screen.findByRole("heading", {
        name: "New version of the shipping",
      }),
    ).toBeInTheDocument();
  });

  it("shows a version of a page of a newer API, in the history and on its own page", async () => {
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

  it("has the words of the seven pages unchanged, and none for another name", () => {
    expect(legalTypeMeta("cookies").label).toBe("Cookie policy");
    expect(legalTypeMeta("guarantee").short).toBe(
      "statutory liability for defects",
    );
    for (const type of [REMOVED, "refund" as LegalType, NEWER]) {
      expect(type in LEGAL_TYPE).toBe(false);
      expect(legalTypeMeta(type)).toMatchObject({
        label: type,
        short: type,
        defaultTitle: { en: type },
      });
    }
  });
});

describe("an order that names a page that was removed", () => {
  // No such order exists in the shop: neither page was ever published. The
  // order is a valid record all the same, and its page must not fail.
  const GONE = "cccccccccccccccccccccccc";
  const orderOfBefore = () => {
    const order = api.mock.db().orders[0]!;
    order.consent.applicable = [
      { type: REMOVED, version: 1, documentId: GONE },
      { type: "refund" as LegalType, version: 2, documentId: GONE },
    ];
    return order;
  };

  it("names the version by the key of its page, and does not fail", async () => {
    const order = orderOfBefore();
    renderPanel(<OrderView />, { params: { id: order.id } });
    await screen.findByText("Legal texts of this order");
    const inForce = fact("In force at that moment");
    expect(
      within(inForce)
        .getAllByRole("listitem")
        .map((entry) => entry.textContent),
    ).toEqual(["shipping, version 1", "refund, version 2"]);
    // What the customer accepted is named as always.
    expect(fact("Accepted at checkout")).toHaveTextContent(
      "Terms and conditions, version",
    );
  });

  it("names it without a link for a role that cannot read legal texts", async () => {
    const order = orderOfBefore();
    renderPanel(<OrderView />, {
      params: { id: order.id },
      permissions: ["orders.read"],
    });
    await screen.findByText("Legal texts of this order");
    const inForce = fact("In force at that moment");
    expect(inForce).toHaveTextContent("shipping, version 1");
    expect(within(inForce).queryByRole("link")).not.toBeInTheDocument();
  });

  it("says that the version does not exist when its link is followed: the API answers none", async () => {
    renderPanel(<LegalDocumentView />, {
      path: `/settings/legal/${GONE}`,
      params: { id: GONE },
    });
    expect(
      await screen.findByText("This legal text does not exist"),
    ).toBeInTheDocument();
  });
});
