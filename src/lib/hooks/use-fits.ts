"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Whether what a frame holds fits its width. A wide table is shown while it
 * fits; once it does not, the caller shows another layout, and the width the
 * table needed is kept until the frame is that wide again.
 *
 * Nothing is guessed from the window: the sidebar opens and closes, and a
 * section can sit in a column. What counts is the room the frame has.
 *
 * Without a layout (a test) everything fits.
 */
export function useFits<T extends HTMLElement>(): [
  RefObject<T | null>,
  boolean,
] {
  const ref = useRef<T>(null);
  /** The width the content needed when it last did not fit. */
  const [needed, setNeeded] = useState<number | null>(null);
  const fits = needed === null;

  useLayoutEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const measure = () =>
      setNeeded((current) => {
        const room = frame.clientWidth;
        if (current === null) {
          return frame.scrollWidth > room + 1 ? frame.scrollWidth : null;
        }
        return room >= current ? null : current;
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    // The content can grow while the frame stays as it is.
    if (fits && frame.firstElementChild) {
      observer.observe(frame.firstElementChild);
    }
    return () => observer.disconnect();
  }, [fits]);

  return [ref, fits];
}
