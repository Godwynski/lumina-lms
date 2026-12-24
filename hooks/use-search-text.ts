"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The text in a list's search box. What is typed is applied after a short pause. `applied` is the
 * search the list uses now, for example the one in the URL. The box takes that over only when it
 * changed from outside (back button, a link), so a search that lands late never overwrites newer typing.
 */
export function useSearchText(applied: string, apply: (search: string) => void, waitMs = 300) {
  const [text, setText] = useState(applied);
  // Searches sent from this box that `applied` has not caught up with yet.
  const sent = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ applied, apply, text });
  useEffect(() => { latest.current = { applied, apply, text }; });
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    const own = sent.current.lastIndexOf(applied);
    sent.current = own === -1 ? [] : sent.current.slice(own + 1);
    if (own !== -1) return;
    clearTimeout(timer.current);
    setText(applied);
  }, [applied]);

  const take = (value: string) => {
    clearTimeout(timer.current);
    const search = value.trim();
    if (search !== latest.current.applied) sent.current.push(search);
    return search;
  };

  return {
    text,
    /** True once the list shows results for what is in the box. */
    isApplied: text.trim() === applied.trim(),
    type: (value: string) => {
      setText(value);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (value.trim() !== (sent.current.at(-1) ?? latest.current.applied)) latest.current.apply(take(value));
      }, waitMs);
    },
    /** The search as typed so far, for a caller that applies it right away with its own change. */
    flush: () => take(latest.current.text),
    /** Empties the box; the caller applies the empty search. */
    clear: () => {
      setText('');
      return take('');
    },
  };
}
