import { z } from "zod";

/** Same limit as the accession register import, so imported titles can be edited. */
export const MAX_BOOK_TITLE_LENGTH = 500;

export const BookSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(MAX_BOOK_TITLE_LENGTH, `Title must be ${MAX_BOOK_TITLE_LENGTH} characters or fewer`),
  author: z.string().trim().min(1, "Author is required").max(255),
  isbn: z.string()
    .optional()
    .nullable()
    .refine((val) => !val || /^[\d\s-]+X?$/i.test(val.trim()), {
      message: "ISBN must contain only numbers, spaces, hyphens, or a trailing X",
    }),
  category_id: z.string().uuid("Invalid category ID").optional().nullable(),
  description: z.string().max(4000).optional().nullable(),
  published_year: z.number().int().min(1000).max(new Date().getFullYear() + 1).optional().nullable(),
  is_active: z.boolean().default(true),
  cover_url: z.string().optional().nullable(),
  tags: z.array(z.string()).optional(),
  location: z.string().trim().max(80).optional().nullable(),
  section: z.string().trim().max(80).optional().nullable(),
  dewey_decimal: z.string().trim().max(40).optional().nullable(),
  edition: z.string().trim().max(120).optional().nullable(),
  publisher: z.string().trim().max(255).optional().nullable(),
  author_number: z.string().trim().max(40).optional().nullable(),
  copyright_text: z.string().trim().max(40).optional().nullable(),
  /** Fiction titles are borrowed for 5 days, non-fiction for 3. */
  is_fiction: z.boolean().default(false),
});

/**
 * For edits: every field optional and nothing filled in by default. A default here would
 * overwrite the saved value, e.g. is_active: true would restore an archived title.
 */
export const BookUpdateSchema = BookSchema.omit({ is_active: true, is_fiction: true }).partial().extend({
  is_active: z.boolean().optional(),
  is_fiction: z.boolean().optional(),
});

export const accessionNumberSchema = z.string().trim()
  .regex(/^[A-Za-z0-9-]{1,20}$/, "Use up to 20 letters, numbers or hyphens for the accession number.");

/** The database hands out ACC- numbers, so typing one could block a later automatic number. */
export const newAccessionNumberSchema = accessionNumberSchema
  .refine((value) => !/^acc-/i.test(value), "Numbers starting with ACC- are given automatically. Use the register number.");

const sameAsTitle = (max: number) => z.string().trim().max(max).nullable().transform((value) => value || null);

/** An empty value means the copy uses its title's value. */
export const copyDetailsSchema = z.object({
  id: z.string().min(1),
  accession_number: accessionNumberSchema,
  section: sameAsTitle(80),
  location: sameAsTitle(80),
  call_number: sameAsTitle(40),
  author_number: sameAsTitle(40),
});

/** Consecutive register numbers starting at `first`, keeping leading zeros. */
export function accessionRun(first: string, count: number): string[] {
  if (count === 1) return [first];
  if (!/^\d{1,12}$/.test(first)) throw new Error("Use digits only for the first accession number when adding several copies.");
  return Array.from({ length: count }, (_, index) => String(Number(first) + index).padStart(first.length, "0"));
}



