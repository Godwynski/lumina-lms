-- Book-condition check at the Circulation Desk (panel review, 2026-12-09).
-- The librarian records the copy's condition when it is borrowed and again when
-- it is returned. Comparing the two shows whether new damage happened during the borrow.
-- Older records have no condition, so the columns stay nullable.

ALTER TABLE public.borrowing_records
  ADD COLUMN IF NOT EXISTS borrow_condition TEXT,
  ADD COLUMN IF NOT EXISTS borrow_condition_remarks TEXT,
  ADD COLUMN IF NOT EXISTS return_condition TEXT,
  ADD COLUMN IF NOT EXISTS return_condition_remarks TEXT;

ALTER TABLE public.borrowing_records
  DROP CONSTRAINT IF EXISTS borrowing_records_borrow_condition_check,
  DROP CONSTRAINT IF EXISTS borrowing_records_return_condition_check;

-- "Other" needs remarks that say what is wrong.
ALTER TABLE public.borrowing_records
  ADD CONSTRAINT borrowing_records_borrow_condition_check CHECK (
    borrow_condition IS NULL
    OR (borrow_condition IN ('GOOD', 'MISSING_PAGES', 'TORN', 'OTHER')
        AND (borrow_condition <> 'OTHER' OR length(btrim(coalesce(borrow_condition_remarks, ''))) >= 3))
  ),
  ADD CONSTRAINT borrowing_records_return_condition_check CHECK (
    return_condition IS NULL
    OR (return_condition IN ('GOOD', 'MISSING_PAGES', 'TORN', 'OTHER')
        AND (return_condition <> 'OTHER' OR length(btrim(coalesce(return_condition_remarks, ''))) >= 3))
  );
