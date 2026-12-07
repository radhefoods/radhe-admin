// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { testNavigation } from "@/test/navigation";
import { param, useUrlState } from "./use-url-state";

const STATUSES = ["active", "draft"] as const;

type State = {
  q: string;
  status: "active" | "draft" | undefined;
  page: number;
};

let set: (changes: Partial<State>) => void = () => undefined;
let clear: () => void = () => undefined;
let renders = 0;

function List() {
  const [state, setState, clearState] = useUrlState({
    q: param.text(20),
    status: param.oneOf(STATUSES),
    page: param.page(),
  });
  // After every render: what the page holds now, and how often it drew.
  useEffect(() => {
    set = setState;
    clear = clearState;
    renders += 1;
  });
  return (
    <p>
      {state.q || "nothing"} / {state.status ?? "any"} / page {state.page}
    </p>
  );
}

function show(path: string) {
  testNavigation.go(path);
  renders = 0;
  return render(<List />);
}

describe("useUrlState", () => {
  it("reads the state of a list from the address", () => {
    show("/catalogue/products?q=rice&status=draft&page=3");
    expect(screen.getByText("rice / draft / page 3")).toBeVisible();
  });

  it("writes a change in place, without a navigation of the router", () => {
    show("/catalogue/products");
    const replace = vi.spyOn(window.history, "replaceState");
    act(() => set({ q: "rice" }));

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(
      null,
      "",
      "/catalogue/products?q=rice",
    );
    expect(window.location.search).toBe("?q=rice");
    expect(testNavigation.location).toBe("/catalogue/products?q=rice");
    expect(screen.getByText("rice / any / page 1")).toBeVisible();
  });

  it("keeps both of two changes made in a row", () => {
    show("/catalogue/products");
    // Before the page has rendered again: the second change still knows
    // the first.
    act(() => {
      set({ q: "rice" });
      set({ status: "active" });
    });
    expect(testNavigation.location).toBe(
      "/catalogue/products?q=rice&status=active",
    );
    expect(screen.getByText("rice / active / page 1")).toBeVisible();
  });

  it("goes back to page one when a filter changes, and not for the page itself", () => {
    show("/catalogue/products?q=rice&page=3");
    act(() => set({ page: 4 }));
    expect(testNavigation.location).toBe("/catalogue/products?q=rice&page=4");
    act(() => set({ status: "draft" }));
    expect(testNavigation.location).toBe(
      "/catalogue/products?q=rice&status=draft",
    );
  });

  it("writes nothing when nothing changes", () => {
    show("/catalogue/products?q=rice");
    const before = renders;
    act(() => {
      set({ q: " rice " });
      set({ status: undefined });
    });
    expect(testNavigation.history).toEqual([]);
    expect(renders).toBe(before);
  });

  it("cuts a text to what the API accepts", () => {
    show("/issues");
    act(() => set({ q: "RF-1084 and far too much text" }));
    expect(
      screen.getByText("RF-1084 and far too / any / page 1"),
    ).toBeVisible();
  });

  it("clears every filter, once", () => {
    show("/catalogue/products?q=rice&status=draft&page=2");
    act(() => clear());
    expect(testNavigation.location).toBe("/catalogue/products");
    expect(screen.getByText("nothing / any / page 1")).toBeVisible();

    act(() => clear());
    expect(testNavigation.history).toEqual(["/catalogue/products"]);
  });

  it("gives the same functions on every render", () => {
    show("/catalogue/products");
    const [first, firstClear] = [set, clear];
    act(() => set({ q: "rice" }));
    expect(set).toBe(first);
    expect(clear).toBe(firstClear);
  });
});
