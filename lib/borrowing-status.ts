/** Matches the Overdue tab in get_borrowing_history_v2, including unpaid returns. */
export function overdueBorrowingFilter(now = new Date()) {
  return [
    "status.eq.OVERDUE",
    `and(status.eq.ACTIVE,due_date.lt.${now.toISOString()})`,
    "and(status.eq.RETURNED,fine_amount.gt.0,fine_settled_at.is.null)",
  ].join(",");
}
