import { DEFAULT_POLICIES } from "@/lib/actions/policy-constants";

/** Fixed by the school: fiction titles are borrowed for 5 days, non-fiction for 3. */
export const FICTION_BORROW_DAYS = Number(DEFAULT_POLICIES.borrow_period_days.value);
export const NONFICTION_BORROW_DAYS = Number(DEFAULT_POLICIES.nonfiction_borrow_period_days.value);

export const borrowDaysFor = (isFiction?: boolean | null) =>
  isFiction ? FICTION_BORROW_DAYS : NONFICTION_BORROW_DAYS;

/** e.g. "Fiction (5 days)" or "Non-fiction (3 days)". */
export const bookTypeLabel = (isFiction?: boolean | null) =>
  `${isFiction ? "Fiction" : "Non-fiction"} (${borrowDaysFor(isFiction)} days)`;
