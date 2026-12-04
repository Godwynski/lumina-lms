import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** @internal Development safety check — verifies required env vars are set. */
export const hasEnvVars =
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/**
 * Sanitize user input before interpolating into PostgREST filter strings
 * (`.or()`, `.ilike()`, etc.). Strips characters that could break out of the
 * value position and inject additional filter operators.
 *
 * Characters removed: ( ) , . : \ * "
 *
 * @example
 *   query.or(`name.ilike.%${sanitizeFilterInput(raw)}%`)
 */
export function sanitizeFilterInput(input: string): string {
  return input.replace(/[(),.:*\\"]/g, '').trim();
}

/**
 * Search text for a PostgREST `ilike` inside `.or()`. Instead of deleting punctuation
 * (which made "Ma. Cristina" or "Harry Potter: …" find nothing), each character that could
 * break the filter, and each LIKE wildcard, becomes "_" (any one character). The match
 * stays the same and nothing can be injected. The catalog search works the same way.
 */
export function ilikeFilterValue(input: string): string {
  return input.trim().replace(/[%_(),.:*\\"]/g, '_');
}

/** Search text for SQL `ILIKE '%' || value || '%'` in an RPC: only the LIKE wildcards are escaped. */
export function escapeLikePattern(input: string): string {
  return input.trim().replace(/[\\%_]/g, '\\$&');
}

/**
 * Transforms a string into a URL-friendly slug.
 */
export function toSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/**
 * Format a date string or Date object into a readable display date.
 * Defaults to "en-US" short month, numeric day, and numeric year (e.g., "Jan 1, 2026").
 */
export function formatDisplayDate(
  date: string | Date | null | undefined,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }
): string {
  if (!date) return "—";
  const parsed = typeof date === "string" ? new Date(date) : date;
  if (isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-US", options);
}

/**
 * Format a date into a localized time string.
 */
export function formatDisplayTime(
  date: string | Date | null | undefined,
  timeZone = "Asia/Manila"
): string {
  if (!date) return "—";
  const parsed = typeof date === "string" ? new Date(date) : date;
  if (isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone,
  });
}

/**
 * Safely extracts a display category name from Supabase relation shapes (array or single object).
 */
export function getCategoryName(categories: unknown): string {
  if (Array.isArray(categories)) {
    return categories[0]?.name || "Uncategorized";
  }
  if (categories && typeof categories === "object" && "name" in categories) {
    return (categories as { name?: string }).name || "Uncategorized";
  }
  return "Uncategorized";
}


// Only same-site paths. "//x", "/\x" and "/@x" can send the browser to another host, and so can
// "/<tab>/x": browsers drop tabs and line breaks from a URL, which turns it into "//x".
export function safeNextPath(next: string | null): string {
  return next && next.startsWith("/") && !/^\/[/\\@]/.test(next) && !/[\u0000-\u001f\u007f]/.test(next) ? next : "/dashboard";
}
