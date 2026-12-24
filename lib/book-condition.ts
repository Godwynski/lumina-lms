/** Condition of a copy, checked at the Circulation Desk on borrow and on return. */
export const BOOK_CONDITIONS = [
  { value: 'GOOD', label: 'Good condition' },
  { value: 'MISSING_PAGES', label: 'Missing pages' },
  { value: 'TORN', label: 'Torn' },
  { value: 'OTHER', label: 'Other' },
] as const;

export type BookConditionValue = (typeof BOOK_CONDITIONS)[number]['value'];
export type BookConditionInput = { condition: BookConditionValue; remarks?: string | null };

export const MIN_CONDITION_REMARKS = 3;
export const MAX_CONDITION_REMARKS = 300;

/** "Other" says nothing by itself, so it needs a description. */
export function needsConditionRemarks({ condition, remarks }: BookConditionInput) {
  return condition === 'OTHER' && (remarks ?? '').trim().length < MIN_CONDITION_REMARKS;
}

export function isBookConditionComplete(value: BookConditionInput | null | undefined): value is BookConditionInput {
  return !!value
    && BOOK_CONDITIONS.some((option) => option.value === value.condition)
    && !needsConditionRemarks(value)
    && (value.remarks ?? '').trim().length <= MAX_CONDITION_REMARKS;
}

/** "Good condition", or "Other: water stain on cover". Null when nothing was recorded. */
export function describeBookCondition(condition: string | null | undefined, remarks?: string | null): string | null {
  const label = BOOK_CONDITIONS.find((c) => c.value === condition)?.label;
  if (!label) return null;
  const note = remarks?.trim();
  return note ? `${label}: ${note}` : label;
}
