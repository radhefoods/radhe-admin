import { describe, expect, it } from "vitest";
import { NAVIGATION, filterNavigation, visibleNavigation } from "./nav";
import { parseSidebarState } from "./sidebar-state";

const everything = visibleNavigation(() => true);
const labels = (groups: typeof NAVIGATION) =>
  groups.flatMap((group) => group.items.map((item) => item.label));

describe("the filter of the menu", () => {
  it("leaves the menu as it is while nothing is typed", () => {
    expect(filterNavigation(everything, "")).toBe(everything);
    expect(filterNavigation(everything, "   ")).toBe(everything);
  });

  it("finds a page by a part of its name, whatever the case", () => {
    expect(labels(filterNavigation(everything, "REFUND"))).toContain("Refunds");
    expect(labels(filterNavigation(everything, "legal"))).toContain(
      "Legal texts",
    );
  });

  it("finds a page by its search words", () => {
    // "permissions" is a search word of Roles, not a part of its name.
    expect(labels(filterNavigation(everything, "permissions"))).toContain(
      "Roles",
    );
  });

  it("shows every page of a group whose name matches", () => {
    const wholesale = everything.find((group) => group.label === "Wholesale");
    const found = filterNavigation(everything, "wholesale").find(
      (group) => group.label === "Wholesale",
    );
    expect(found?.items).toEqual(wholesale?.items);
  });

  it("drops the groups that hold no match", () => {
    const found = filterNavigation(everything, "zzzz-no-such-page");
    expect(found).toEqual([]);
  });

  it("only searches what the admin may see", () => {
    const ordersOnly = visibleNavigation(
      (permission) => permission === "orders.read",
    );
    expect(labels(filterNavigation(ordersOnly, "roles"))).toEqual([]);
  });
});

describe("how the sidebar was left", () => {
  it("is all open when nothing was stored", () => {
    expect(parseSidebarState(null)).toEqual({ collapsed: false, folded: [] });
  });

  it("reads the rail and the folded groups", () => {
    expect(
      parseSidebarState('{"collapsed":true,"folded":["Orders","Content"]}'),
    ).toEqual({ collapsed: true, folded: ["Orders", "Content"] });
  });

  it("counts anything else as all open", () => {
    expect(parseSidebarState("not json")).toEqual({
      collapsed: false,
      folded: [],
    });
    expect(parseSidebarState('"rail"')).toEqual({
      collapsed: false,
      folded: [],
    });
    expect(
      parseSidebarState('{"collapsed":"yes","folded":[1,"Orders"]}'),
    ).toEqual({ collapsed: false, folded: ["Orders"] });
  });
});
