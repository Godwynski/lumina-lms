import { libraryDate } from "@/lib/date-range";

const libraryDayNumber = (value: number) => Date.parse(libraryDate(value)) / 86_400_000;

const DEFAULT_FINE_RATE = 5;

/** The saved `overdue_fine_per_day` setting as a number; a missing or broken value means the default. */
export function parseFineRate(value: unknown): number {
  const rate = value == null || value === "" ? DEFAULT_FINE_RATE : Number(value);
  return Number.isFinite(rate) ? rate : DEFAULT_FINE_RATE;
}

/**
 * Computes the overdue fine in PHP using Asia/Manila calendar days.
 * Returns any snapshotted fine_amount when already recorded.
 */
export function computeOverdueFine(
  record: { due_date: string; returned_at: string | null; status?: string; fine_amount?: number | string | null },
  fineRate = DEFAULT_FINE_RATE
): number {
  if (record.fine_amount != null) return Number(record.fine_amount);
  if (record.returned_at != null) return 0;
  const dueMs = new Date(record.due_date).getTime();
  if (Number.isNaN(dueMs)) return 0;
  const now = Date.now();
  if (now <= dueMs && record.status?.toUpperCase() !== "OVERDUE") return 0;
  const days = Math.max(1, libraryDayNumber(now) - libraryDayNumber(dueMs));
  return Number((days * fineRate).toFixed(2));
}
