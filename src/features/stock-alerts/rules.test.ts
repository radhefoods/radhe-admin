import { describe, expect, it } from "vitest";
import {
  DEMAND_STATE,
  canCancel,
  closedByText,
  demandState,
  notifiedText,
  notifyBlocked,
  runSendsNothing,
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
    expect(notifiedText({ waiting: 5, queued: 3 })).toBe(
      "3 of 5 customers are being told.",
    );
    expect(notifiedText({ waiting: 1, queued: 1 })).toBe(
      "1 of 1 customer is being told.",
    );
    // Asked twice: the second call queues nothing.
    expect(notifiedText({ waiting: 0, queued: 0 })).toBe(
      "Nobody was waiting for this pack size.",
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
  it("reads as its five numbers", () => {
    expect(
      runText({ checked: 4, back: 1, queued: 12, expired: 2, removed: 0 }),
    ).toBe("4 checked, 1 back, 12 queued, 2 lapsed, 0 closed");
  });

  it("says why it queues nothing while the emails do not go out by themselves", () => {
    expect(runSendsNothing(undefined)).toBeNull();
    expect(runSendsNothing({ enabled: true, automatic: true })).toBeNull();
    expect(runSendsNothing({ enabled: false, automatic: true })).toMatch(
      /switched off/,
    );
    expect(runSendsNothing({ enabled: true, automatic: false })).toMatch(
      /do not go out by themselves/,
    );
  });
});
