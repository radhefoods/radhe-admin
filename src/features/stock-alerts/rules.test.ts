import { describe, expect, it } from "vitest";
import {
  DEMAND_STATE,
  RUN_SKIPPED,
  canCancel,
  closedByText,
  demandMeaning,
  demandState,
  emailFailed,
  notifiedText,
  notifyBlocked,
  notifySentSomething,
  runSkipped,
  RUN_FIGURES,
  cancelText,
  runDeleted,
  runText,
  triggerText,
} from "./rules";

describe("the badge of a pack size somebody waits for", () => {
  it("is 'Back in stock' when the emails would go out now", () => {
    expect(demandState({ isBack: true, canOrder: true })).toBe("back");
    expect(DEMAND_STATE.back.label).toBe("Back in stock");
  });

  it("is 'Can be ordered' when it can be ordered but lacks the units of the rules", () => {
    expect(demandState({ isBack: false, canOrder: true })).toBe("orderable");
    expect(DEMAND_STATE.orderable.label).toBe("Can be ordered");
  });

  it("is 'Not available' otherwise", () => {
    expect(demandState({ isBack: false, canOrder: false })).toBe("unavailable");
    expect(DEMAND_STATE.unavailable.label).toBe("Not available");
  });
});

describe("telling the customers of a pack size by hand", () => {
  it("is possible while it can be ordered and somebody waits", () => {
    expect(notifyBlocked({ canOrder: true, waiting: 3 })).toBeNull();
  });

  it("is not offered for a pack size that cannot be ordered", () => {
    expect(notifyBlocked({ canOrder: false, waiting: 3 })).toBe(
      "This pack size cannot be ordered, so nobody is told about it.",
    );
  });

  it("is not offered when nobody waits", () => {
    expect(notifyBlocked({ canOrder: true, waiting: 0 })).toBe(
      "Nobody waits for this pack size.",
    );
  });

  it("says how many of those who waited are being told", () => {
    expect(
      notifiedText({ waiting: 6, queued: 3, retried: 1, pending: 2 }),
    ).toBe(
      "3 emails are being sent, 1 failed email is being sent again, 2 are still on their way from before.",
    );
    expect(
      notifiedText({ waiting: 1, queued: 1, retried: 0, pending: 0 }),
    ).toBe("1 email is being sent.");
    expect(
      notifiedText({ waiting: 3, queued: 0, retried: 2, pending: 1 }),
    ).toBe(
      "2 failed emails are being sent again, 1 is still on its way from before.",
    );
    // An answer of before the two new numbers reads as before.
    expect(notifiedText({ waiting: 5, queued: 3 })).toBe(
      "3 emails are being sent.",
    );
    expect(
      notifiedText({ waiting: 0, queued: 0, retried: 0, pending: 0 }),
    ).toBe("Nobody was waiting for this pack size.");
  });

  it("does not call it a success when nothing new was sent", () => {
    // Pressed twice: the emails of the first press are still on their way.
    const again = { waiting: 4, queued: 0, retried: 0, pending: 4 };
    expect(notifiedText(again)).toBe("4 are still on their way from before.");
    expect(notifySentSomething(again)).toBe(false);
    expect(notifySentSomething({ queued: 0, retried: 1 })).toBe(true);
    expect(notifySentSomething({ queued: 2 })).toBe(true);
  });

  it("says what 'Back in stock' means while the emails do not go out by themselves", () => {
    expect(demandMeaning("back", true)).toBe(DEMAND_STATE.back.meaning);
    expect(demandMeaning("back", undefined)).toBe(DEMAND_STATE.back.meaning);
    expect(demandMeaning("back", false)).toMatch(/“Notify now”/);
    expect(demandMeaning("orderable", false)).toBe(
      DEMAND_STATE.orderable.meaning,
    );
  });
});

describe("a request", () => {
  it("can be taken back only while it waits", () => {
    expect(canCancel("unconfirmed")).toBe(true);
    expect(canCancel("active")).toBe(true);
    expect(canCancel("notified")).toBe(false);
    expect(canCancel("cancelled")).toBe(false);
    expect(canCancel("expired")).toBe(false);
  });

  it("names who closed it", () => {
    expect(closedByText({ closedBy: null, closedByAdmin: null })).toBeNull();
    expect(closedByText({ closedBy: "customer", closedByAdmin: null })).toBe(
      "The customer",
    );
    expect(
      closedByText({
        closedBy: "admin",
        closedByAdmin: { id: "a", name: "Nisha Patel" },
      }),
    ).toBe("Nisha Patel");
    expect(closedByText({ closedBy: "system", closedByAdmin: null })).toBe(
      "The shop, by itself",
    );
  });

  it("names how the customer was told", () => {
    expect(triggerText({ trigger: null, notifiedBy: null })).toBeNull();
    expect(triggerText({ trigger: "automatic", notifiedBy: null })).toBe(
      "By itself, when it came back",
    );
    expect(
      triggerText({
        trigger: "manual",
        notifiedBy: { id: "a", name: "Nisha Patel" },
      }),
    ).toBe("By hand, Nisha Patel");
  });
});

describe("a run", () => {
  it("reads as what it checked, queued and deleted", () => {
    expect(
      runText({
        checked: 4,
        back: 1,
        queued: 12,
        expired: 2,
        removed: 0,
        purged: 3,
      }),
    ).toBe("4 checked, 1 back, 12 queued, 5 requests deleted");
    // An answer without `purged` (an older API) deleted none of those.
    expect(
      runText({ checked: 0, back: 0, queued: 0, expired: 1, removed: 0 }),
    ).toBe("0 checked, 0 back, 0 queued, 1 request deleted");
    expect(
      runDeleted({ checked: 0, back: 0, queued: 0, expired: 1, removed: 2 }),
    ).toBe(3);
  });

  it("names the three kinds of deleted requests", () => {
    expect(RUN_FIGURES.map((figure) => figure.key)).toEqual([
      "checked",
      "back",
      "queued",
      "expired",
      "removed",
      "purged",
    ]);
    expect(RUN_FIGURES.find((figure) => figure.key === "purged")?.label).toBe(
      "Old finished requests deleted",
    );
  });

  it("says what cancelling deletes, for a visitor and for a customer", () => {
    expect(cancelText({ source: "guest" })).toMatch(
      /^The request is deleted, and the email address with it/,
    );
    expect(cancelText({ source: "account" })).toMatch(
      /^The request is deleted\. The account and its email address stay/,
    );
  });

  it("says why it looked at nothing, in the words of the run", () => {
    const nothing = { checked: 0, back: 0, queued: 0, expired: 0, removed: 0 };
    const on = { enabled: true, automatic: true };
    expect(runSkipped(nothing, on)).toBeNull();
    expect(runSkipped({ ...nothing, skipped: "disabled" }, on)).toBe(
      "disabled",
    );
    expect(runSkipped({ ...nothing, skipped: "automatic_off" }, on)).toBe(
      "automatic_off",
    );
    expect(RUN_SKIPPED.disabled).toBe("Back-in-stock emails are switched off.");
    expect(RUN_SKIPPED.automatic_off).toMatch(
      /^The emails are not sent automatically, so nothing was checked\./,
    );
  });

  it("falls back on the rules for an answer without `skipped`", () => {
    const nothing = { checked: 0, back: 0, queued: 0, expired: 0, removed: 0 };
    expect(runSkipped(nothing, undefined)).toBeNull();
    expect(runSkipped(nothing, { enabled: false, automatic: true })).toBe(
      "disabled",
    );
    expect(runSkipped(nothing, { enabled: true, automatic: false })).toBe(
      "automatic_off",
    );
    // A run that did look at pack sizes was not skipped, whatever the rules say now.
    expect(
      runSkipped(
        { ...nothing, checked: 3 },
        { enabled: true, automatic: false },
      ),
    ).toBeNull();
  });
});

describe("a request whose email failed", () => {
  it("keeps waiting, and is the one the hint is shown for", () => {
    expect(
      emailFailed({ status: "active", notification: { status: "failed" } }),
    ).toBe(true);
    // On its way, sent, or no email yet: no hint.
    expect(
      emailFailed({ status: "active", notification: { status: "queued" } }),
    ).toBe(false);
    expect(emailFailed({ status: "active", notification: null })).toBe(false);
    expect(
      emailFailed({ status: "notified", notification: { status: "sent" } }),
    ).toBe(false);
    // Taken back after the email failed: nothing is sent again.
    expect(
      emailFailed({ status: "cancelled", notification: { status: "failed" } }),
    ).toBe(false);
  });
});
