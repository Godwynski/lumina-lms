/** ISBN without spaces or hyphens. */
export const cleanIsbn = (value: string) => value.replace(/[\s-]/g, '').toUpperCase();

export const isIsbnShaped = (value: string) => /^(?:\d{9}[\dX]|\d{13})$/.test(cleanIsbn(value));

/** The check digit catches one mistyped digit and most swapped digits. */
export function isValidIsbn(value: string): boolean {
  const isbn = cleanIsbn(value);
  if (!isIsbnShaped(isbn)) return false;
  const digits = [...isbn].map((digit) => (digit === 'X' ? 10 : Number(digit)));
  const sum = digits.reduce((total, digit, index) => total + digit * (isbn.length === 10 ? 10 - index : index % 2 ? 3 : 1), 0);
  return sum % (isbn.length === 10 ? 11 : 10) === 0;
}

/** The ISBN-13 form, so the two ways of writing the same ISBN compare equal. */
export function toIsbn13(value: string): string {
  const isbn = cleanIsbn(value);
  if (!/^\d{9}[\dX]$/.test(isbn)) return isbn;
  const prefix = `978${isbn.slice(0, 9)}`;
  const sum = [...prefix].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return `${prefix}${(10 - (sum % 10)) % 10}`;
}

export const MAX_ISBNS = 500;
export const MAX_COPIES_PER_ISBN = 50;

/** Reads a pasted or scanned list. A repeated ISBN means one more copy. */
export function readIsbnList(text: string) {
  const entries = text.split(/[\n,;\t]/).map((entry) => entry.trim()).filter(Boolean);
  const counts = new Map<string, { isbn: string; copies: number }>();
  const invalid: string[] = [];
  const tooMany: string[] = [];
  for (const entry of entries) {
    if (!isValidIsbn(entry)) {
      invalid.push(entry);
      continue;
    }
    const found = counts.get(toIsbn13(entry));
    if (!found) counts.set(toIsbn13(entry), { isbn: cleanIsbn(entry), copies: 1 });
    else if (found.copies < MAX_COPIES_PER_ISBN) found.copies++;
    else tooMany.push(entry);
  }
  return { titles: [...counts.values()], invalid, tooMany, isbns: [...counts.values()].flatMap(({ isbn, copies }) => Array<string>(copies).fill(isbn)) };
}
