"use client";

import { useEffect, useEffectEvent, useState } from "react";

/**
 * How many of its own writes a field keeps in mind while the address
 * catches up. One is forgotten as soon as the address shows it.
 */
const REMEMBERED = 8;

export interface SearchTextOptions {
  /** What the address says: the text that is searched for now. */
  value: string;
  /** Writes a settled text to the address. */
  onChange: (value: string) => void;
  /** A text shorter than what the API accepts is not written. */
  minLength?: number;
  /** How long the typing has to rest before the text is written. */
  delay?: number;
}

export interface SearchText {
  /** What stands in the field. */
  text: string;
  setText: (text: string) => void;
  /** The text is too short to be searched for. */
  tooShort: boolean;
  /** Empties the field and the search at once. */
  clear: () => void;
}

/**
 * The text of a search field that lives in the address (0.8).
 *
 * The field owns what is typed. The text is written to the address a
 * moment after the typing stops, and the address is read back in one case
 * only: when it changes to something this field did not write (the back
 * button, "Clear all", a link). The address may follow a write late, and
 * what was typed in the meantime must not be replaced by the older text
 * that then arrives.
 */
export function useSearchText({
  value,
  onChange,
  minLength = 0,
  delay = 300,
}: SearchTextOptions): SearchText {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  // What this field wrote and the address has not shown yet, oldest first.
  const [written, setWritten] = useState<readonly string[]>([]);

  if (value !== seen) {
    setSeen(value);
    const own = written.lastIndexOf(value);
    if (own >= 0) {
      // The field's own write arrived; whatever was written before it is
      // outdated with it.
      setWritten(written.slice(own + 1));
    } else {
      setWritten([]);
      setText(value);
    }
  }

  /** What the address says, or will say once it has caught up. */
  const last = written.at(-1) ?? value;
  const wanted = text.trim();
  const tooShort = wanted !== "" && wanted.length < minLength;
  const unsent = wanted !== last && !tooShort;

  const write = (next: string) => {
    if (next === last) return;
    setWritten((current) => [...current, next].slice(-REMEMBERED));
    onChange(next);
  };
  const settle = useEffectEvent(() => write(wanted));

  useEffect(() => {
    if (!unsent) return;
    const timer = window.setTimeout(() => settle(), delay);
    return () => window.clearTimeout(timer);
    // Spaces around the text restart nothing: only `wanted` is searched.
  }, [wanted, unsent, delay]);

  return {
    text,
    setText,
    tooShort,
    clear: () => {
      setText("");
      write("");
    },
  };
}
