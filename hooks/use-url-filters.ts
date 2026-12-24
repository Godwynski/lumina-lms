"use client";

import { useMemo, useOptimistic, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/**
 * List filters kept in the page's URL. `filters` already holds the latest choice while the server loads
 * its results, so controls react at once and quick clicks add up instead of undoing each other.
 */
export function useUrlFilters() {
  const router = useRouter();
  const [query, setQuery] = useOptimistic(useSearchParams().toString());
  const [isPending, startTransition] = useTransition();
  const filters = useMemo(() => new URLSearchParams(query), [query]);

  /** Empty and "all" values leave the URL. Anything but a page change starts again from page 1. */
  const update = (changes: Record<string, string | number>) => {
    const next = new URLSearchParams(query);
    next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (!value || (value === "all" && key !== "q") || (key === "page" && value === 1)) next.delete(key);
      else next.set(key, String(value));
    }
    startTransition(() => {
      setQuery(next.toString());
      router.replace(`?${next}`, { scroll: false });
    });
  };

  return { filters, update, isPending };
}

export const splitIds = (list: string | null) => (list ?? "").split(",").filter(Boolean);
/** Adds an id to a comma-separated list, or takes it out. */
export const toggleId = (ids: string[], id: string) =>
  (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]).join(",");
