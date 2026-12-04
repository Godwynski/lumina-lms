import type { KeyboardEvent } from "react";

const BLOCKED_INTEGER_KEYS = new Set(["e", "E", "+", "-", ".", ","]);
const BLOCKED_DECIMAL_KEYS = new Set(["e", "E", "+", "-", ","]);

export const MAX_PHONE_DIGITS = 11;
/** Room for a pasted number with spaces, dashes or +63, which is cleaned to 11 digits. */
export const PHONE_INPUT_MAX_LENGTH = 20;
export const PHONE_NUMBER_MESSAGE = "Contact number must start with 09 and have 11 digits.";

/**
 * Blocks scientific notation, sign, and decimal characters on integer `<input type="number">` fields.
 */
export function blockNonIntegerKeys(event: KeyboardEvent<HTMLInputElement>): void {
  if (BLOCKED_INTEGER_KEYS.has(event.key)) {
    event.preventDefault();
  }
}

/**
 * Blocks scientific notation and sign characters on non-negative decimal `<input type="number">` fields.
 */
export function blockNonDecimalKeys(event: KeyboardEvent<HTMLInputElement>): void {
  if (BLOCKED_DECIMAL_KEYS.has(event.key)) {
    event.preventDefault();
  }
}

/**
 * Keeps ASCII digits only, optionally capping length (e.g. 4 digits for publication year).
 */
export function sanitizeIntegerInput(raw: string, maxDigits?: number): string {
  const digits = raw.replace(/\D/g, "");
  return maxDigits !== undefined ? digits.slice(0, maxDigits) : digits;
}

/**
 * Keeps a non-negative decimal number with at most one decimal point and bounded precision.
 */
export function sanitizeDecimalInput(
  raw: string,
  maxDecimals = 2,
  maxWholeDigits = 8
): string {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  const dotIndex = cleaned.indexOf(".");
  if (dotIndex === -1) {
    return cleaned.slice(0, maxWholeDigits);
  }
  // ".5" means "0.5".
  const whole = cleaned.slice(0, dotIndex).slice(0, maxWholeDigits) || "0";
  const frac = cleaned.slice(dotIndex + 1).replace(/\./g, "").slice(0, maxDecimals);
  return `${whole}.${frac}`;
}

/** "+63 917…" and "63917…" are the same number as "0917…". */
function localPhoneDigits(raw: string, digits: string): string {
  return digits.startsWith("63") && (raw.trim().startsWith("+") || digits.length === 12)
    ? `0${digits.slice(2)}`
    : digits;
}

/**
 * Keeps digits only for contact numbers, turns +63 into 0, and caps at 11 digits (09XXXXXXXXX).
 */
export function sanitizePhoneInput(raw: string): string {
  return localPhoneDigits(raw, raw.replace(/\D/g, "")).slice(0, MAX_PHONE_DIGITS);
}

/**
 * Server-side clean-up: drops spaces, dashes, dots and brackets and turns +63 into 0.
 * Anything else (letters, symbols) is left in place so validation rejects it.
 */
export function normalizePhoneNumber(raw: string): string {
  const trimmed = raw.trim();
  if (!/^\+?[\d\s().-]*$/.test(trimmed)) return trimmed;
  return localPhoneDigits(trimmed, trimmed.replace(/\D/g, ""));
}

/**
 * Returns true for Philippine mobile numbers: 11 digits starting with 09.
 */
export function isValidPhoneNumber(value: string): boolean {
  return /^09\d{9}$/.test(value.trim());
}

/**
 * Strips non-ISBN characters, keeping digits, optional hyphens, and an optional trailing X.
 * Capped at 17 characters (longest hyphenated ISBN-13) so users can paste formatted ISBNs.
 */
export function sanitizeIsbnInput(raw: string, allowHyphens = false): string {
  const upper = raw.toUpperCase();
  const pattern = allowHyphens ? /[^0-9X-]/g : /[^0-9X]/g;
  const filtered = upper.replace(pattern, "").slice(0, 17);

  // Strip any X that isn't the final character so X can only appear as a trailing check digit.
  const endsWithX = filtered.endsWith("X");
  const withoutX = filtered.replace(/X/g, "");
  return endsWithX ? `${withoutX}X`.slice(0, 17) : withoutX;
}

/**
 * Strips characters outside `[A-Za-z0-9-]` and caps at 20 chars to match `accessionNumberSchema`.
 */
export function sanitizeAccessionInput(raw: string): string {
  return raw.replace(/[^A-Za-z0-9-]/g, "").slice(0, 20);
}

/**
 * Basic email syntax check matching server validation before triggering network calls.
 */
export function isValidEmailAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}
