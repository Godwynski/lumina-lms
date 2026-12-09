/** The paper says "borrow", not "check out". The database RPC still returns its older wording. */
export const SELF_BORROW_MESSAGE = 'You cannot borrow a book for yourself. Another staff member must process it.';
const BORROW_WORDING: Record<string, string> = {
  'You cannot check out a book to yourself. Another staff member must process your checkout.': SELF_BORROW_MESSAGE,
  'This title is archived and cannot be checked out.': 'This title is archived and cannot be borrowed.',
  'This copy is not available for checkout.': 'This copy is not available to borrow.',
  'This request key was already used for a different checkout. Please scan again.': 'This request key was already used for a different borrow. Please scan again.',
};
export const toBorrowWording = (message?: string | null) => (message ? BORROW_WORDING[message] ?? message : message);

// Audit logs are append-only, so borrows already recorded as "Checked out book ..." are reworded when shown.
const CHECKED_OUT_REASON = /^Checked out book '(.*)' to (.*) \(QR: ([^()]*)\)$/;
export const toBorrowAuditReason = <T extends string | null | undefined>(reason: T): T =>
  (reason ? reason.replace(CHECKED_OUT_REASON, "Recorded borrowing of book '$1' by $2 (QR: $3)") : reason) as T;
