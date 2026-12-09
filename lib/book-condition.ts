import { z } from 'zod';

/** Condition of a copy, checked at the Circulation Desk on borrow and on return. */
export const BOOK_CONDITIONS = [
  { value: 'GOOD', label: 'Good condition' },
  { value: 'MISSING_PAGES', label: 'Missing pages' },
  { value: 'TORN', label: 'Torn' },
  { value: 'OTHER', label: 'Other' },
] as const;

export type BookConditionValue = (typeof BOOK_CONDITIONS)[number]['value'];

export const MIN_CONDITION_REMARKS = 3;
export const MAX_CONDITION_REMARKS = 300;

export const bookConditionSchema = z
  .object({
    condition: z.enum(['GOOD', 'MISSING_PAGES', 'TORN', 'OTHER']),
    remarks: z.string().trim().max(MAX_CONDITION_REMARKS, `Remarks must be ${MAX_CONDITION_REMARKS} characters or fewer.`).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.condition === 'OTHER' && (val.remarks ?? '').trim().length < MIN_CONDITION_REMARKS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['remarks'],
        message: 'Describe the condition when you choose Other.',
      });
    }
  });

export type BookConditionInput = z.infer<typeof bookConditionSchema>;

export function isBookConditionComplete(value: BookConditionInput | null | undefined): value is BookConditionInput {
  return !!value && bookConditionSchema.safeParse(value).success;
}

/** "Good condition", or "Other: water stain on cover". Null when nothing was recorded. */
export function describeBookCondition(condition: string | null | undefined, remarks?: string | null): string | null {
  const label = BOOK_CONDITIONS.find((c) => c.value === condition)?.label;
  if (!label) return null;
  const note = remarks?.trim();
  return note ? `${label}: ${note}` : label;
}
