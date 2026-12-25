import type { SupabaseClient } from '@supabase/supabase-js';
import { computeOverdueFine, parseFineRate } from '@/lib/fines';
import { count } from '@/lib/format-count';

/** What stops a patron from borrowing: late or lost books still out, and unpaid fines. */
export interface BorrowingBlock {
  overdueCount: number;
  receivableTotal: number;
}

export async function getBorrowingBlock(supabase: SupabaseClient, userId: string): Promise<BorrowingBlock> {
  const [{ data: records, error }, { data: setting }] = await Promise.all([
    supabase
      .from('borrowing_records')
      .select('id, status, due_date, returned_at, fine_amount, fine_settled_at')
      .eq('user_id', userId)
      .or('status.in.(ACTIVE,OVERDUE,LOST),fine_settled_at.is.null'),
    supabase.from('system_settings').select('value').eq('key', 'overdue_fine_per_day').maybeSingle(),
  ]);
  if (error) throw new Error('Failed to verify borrowing history.');

  const fineRate = parseFineRate(setting?.value);
  let overdueCount = 0;
  let receivableTotal = 0;
  for (const row of records ?? []) {
    const status = String(row.status ?? '').toUpperCase();
    // An unreturned lost book blocks borrowing like an overdue one.
    if (
      status === 'OVERDUE'
      || (status === 'LOST' && row.returned_at == null)
      || (status === 'ACTIVE' && new Date(row.due_date).getTime() < Date.now())
    ) overdueCount += 1;

    const mayOwe = row.fine_amount != null || ['ACTIVE', 'OVERDUE', 'LOST'].includes(status);
    if (row.fine_settled_at == null && mayOwe) {
      const fine = computeOverdueFine({ ...row, returned_at: row.returned_at ?? null }, fineRate);
      if (fine > 0) receivableTotal = Number((receivableTotal + fine).toFixed(2));
    }
  }
  return { overdueCount, receivableTotal };
}

export const isBlocked = (block?: BorrowingBlock | null) => !!block && (block.overdueCount > 0 || block.receivableTotal > 0);

export function blockMessage({ overdueCount, receivableTotal }: BorrowingBlock): string {
  const books = count(overdueCount, 'overdue book');
  const fines = `₱${receivableTotal.toFixed(2)} in unpaid fines`;
  if (!overdueCount) return `User has ${fines}. Please settle them before borrowing more.`;
  if (!receivableTotal) return `User has ${books}. Please return ${overdueCount === 1 ? 'it' : 'them'} before borrowing more.`;
  return `User has ${books} and ${fines}. Please settle them before borrowing more.`;
}
