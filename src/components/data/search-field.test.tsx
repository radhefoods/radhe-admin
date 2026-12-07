// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchField } from "./filter-bar";

// The address of the live panel follows a write late. Here it follows
// when the test says so, which is how characters used to get lost: the
// field took the older text of the address over what had been typed since.

let land: (value: string) => void = () => undefined;
const written: string[] = [];

function Page({ start = "", minLength = 0 }) {
  const [address, setAddress] = useState(start);
  useEffect(() => {
    land = setAddress;
  }, []);
  return (
    <SearchField
      label="Search products"
      placeholder="Name"
      value={address}
      minLength={minLength}
      hint="At least two characters."
      onChange={(value) => written.push(value)}
    />
  );
}

const field = () =>
  screen.getByRole<HTMLInputElement>("searchbox", { name: "Search products" });
const type = (text: string) =>
  fireEvent.change(field(), { target: { value: text } });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** The address shows a text, as after a navigation that took its time. */
const arrive = (value: string) => act(() => land(value));

beforeEach(() => {
  vi.useFakeTimers();
  written.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SearchField", () => {
  it("writes the text once, a moment after the typing stops", () => {
    render(<Page />);
    for (const text of ["b", "ba", "bas", "basm", "basma", "basmat"]) {
      type(text);
      wait(60);
    }
    expect(written).toEqual([]);
    wait(300);
    expect(written).toEqual(["basmat"]);
    expect(field().value).toBe("basmat");
  });

  it("keeps what is typed while the address is still on its way", () => {
    render(<Page />);
    type("ric");
    wait(300);
    expect(written).toEqual(["ric"]);

    // The address has not followed yet, and the typing goes on.
    type("rice");
    type("rice f");
    arrive("ric");
    expect(field().value).toBe("rice f");

    wait(300);
    expect(written).toEqual(["ric", "rice f"]);
    arrive("rice f");
    expect(field().value).toBe("rice f");
  });

  it("is not moved by its own older text arriving after a newer one was sent", () => {
    render(<Page />);
    type("ric");
    wait(300);
    type("rice");
    wait(300);
    expect(written).toEqual(["ric", "rice"]);

    type("rice flour");
    arrive("ric");
    expect(field().value).toBe("rice flour");
    arrive("rice");
    expect(field().value).toBe("rice flour");

    wait(300);
    expect(written).toEqual(["ric", "rice", "rice flour"]);
  });

  it("keeps a deletion that was made before the address followed", () => {
    render(<Page />);
    type("rice");
    wait(300);
    type("ric");
    type("");
    arrive("rice");
    expect(field().value).toBe("");

    wait(300);
    expect(written).toEqual(["rice", ""]);
    arrive("");
    expect(field().value).toBe("");
  });

  it("takes a pasted text as it is", () => {
    render(<Page />);
    fireEvent.paste(field());
    type("  Aashirvaad whole wheat atta 10 kg ");
    expect(field().value).toBe("  Aashirvaad whole wheat atta 10 kg ");
    wait(300);
    // The spaces around it are not searched for, and stay in the field.
    expect(written).toEqual(["Aashirvaad whole wheat atta 10 kg"]);
    arrive("Aashirvaad whole wheat atta 10 kg");
    expect(field().value).toBe("  Aashirvaad whole wheat atta 10 kg ");
  });

  it("empties the field and the search at once with the button", () => {
    render(<Page start="rice" />);
    expect(field().value).toBe("rice");

    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(field().value).toBe("");
    expect(written).toEqual([""]);

    // Nothing is sent a second time when the delay is over.
    wait(1000);
    arrive("");
    expect(written).toEqual([""]);
    expect(
      screen.queryByRole("button", { name: "Clear the search" }),
    ).not.toBeInTheDocument();
  });

  it("clears a text that was never sent without writing anything", () => {
    render(<Page />);
    type("ri");
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    wait(1000);
    expect(field().value).toBe("");
    expect(written).toEqual([]);
  });

  it("sends nothing for a text that ends where it began", () => {
    render(<Page start="rice" />);
    type("rice ");
    wait(300);
    type("ric");
    wait(100);
    type("rice");
    wait(1000);
    expect(written).toEqual([]);
  });

  it("does not send a text shorter than the API accepts", () => {
    render(<Page minLength={2} />);
    type("r");
    wait(1000);
    expect(written).toEqual([]);
    expect(screen.getByText("At least two characters.")).toBeVisible();

    type("ri");
    wait(300);
    expect(written).toEqual(["ri"]);
    expect(screen.queryByText("At least two characters.")).toBeNull();

    // An emptied field is always sent: it ends the search.
    type("");
    wait(300);
    expect(written).toEqual(["ri", ""]);
  });

  it("follows the address when it changes from elsewhere", () => {
    render(<Page start="rice" />);
    // "Clear all", the back button or a link: not a write of this field.
    arrive("");
    expect(field().value).toBe("");
    arrive("dal");
    expect(field().value).toBe("dal");
    wait(1000);
    expect(written).toEqual([]);
  });

  it("follows the address from elsewhere over a text that waits", () => {
    render(<Page />);
    type("ric");
    wait(300);
    arrive("ric");

    type("rice");
    arrive("dal");
    expect(field().value).toBe("dal");
    wait(1000);
    expect(written).toEqual(["ric"]);
  });

  it("takes the text the address cut to what the API accepts", () => {
    render(<Page />);
    type("RF-1084 and far too much");
    wait(300);
    arrive("RF-1084 and far too ");
    expect(field().value).toBe("RF-1084 and far too ");
  });
});
