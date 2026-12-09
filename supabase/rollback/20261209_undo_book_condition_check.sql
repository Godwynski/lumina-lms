-- Undo 20261209120000_book_condition_check.sql (drops the recorded conditions).
ALTER TABLE public.borrowing_records
  DROP CONSTRAINT IF EXISTS borrowing_records_borrow_condition_check,
  DROP CONSTRAINT IF EXISTS borrowing_records_return_condition_check,
  DROP COLUMN IF EXISTS borrow_condition,
  DROP COLUMN IF EXISTS borrow_condition_remarks,
  DROP COLUMN IF EXISTS return_condition,
  DROP COLUMN IF EXISTS return_condition_remarks;
