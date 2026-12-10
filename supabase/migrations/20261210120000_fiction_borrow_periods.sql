-- Fiction titles are borrowed for 5 days, non-fiction for 3. The librarian marks each title.
-- Existing titles in the "Literature & Fiction" category start as fiction; all others as non-fiction.

ALTER TABLE public.books ADD COLUMN IF NOT EXISTS is_fiction BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.books b
SET is_fiction = TRUE
FROM public.categories c
WHERE b.category_id = c.id AND c.name = 'Literature & Fiction' AND b.is_fiction = FALSE;

UPDATE public.system_settings
SET value = '5', description = 'Borrowing duration in days for fiction titles'
WHERE key = 'borrow_period_days';

INSERT INTO public.system_settings (key, value, description, data_type) VALUES
('nonfiction_borrow_period_days', '3', 'Borrowing duration in days for non-fiction titles', 'number')
ON CONFLICT (key) DO UPDATE SET value = '3', description = EXCLUDED.description;

CREATE OR REPLACE FUNCTION public.process_qr_checkout(
  p_librarian_id uuid,
  p_card_qr text,
  p_book_qr text,
  p_idempotency_key text DEFAULT NULL::text,
  p_preview_only boolean DEFAULT false,
  p_override_reason text DEFAULT NULL::text,
  p_override_meta jsonb DEFAULT NULL::jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_card              RECORD;
  v_copy              RECORD;
  v_active_borrows    INTEGER := 0;
  v_max_borrow_limit  INTEGER;
  v_borrow_days       INTEGER;
  v_fiction_days      INTEGER;
  v_nonfiction_days   INTEGER;
  v_due_date          TIMESTAMPTZ;
  v_borrowing_id      UUID;
  v_existing          JSONB;
  v_result            JSONB;
  v_res_id            UUID := NULL;
  v_request_hash      TEXT := md5(COALESCE(p_card_qr, '') || '|' || COALESCE(p_book_qr, ''));
  v_stored_hash       TEXT;
  v_trimmed_override  TEXT := NULLIF(btrim(COALESCE(p_override_reason, '')), '');
  v_overdue_count     INTEGER;
  v_receivable_total  NUMERIC;
BEGIN
  -- Idempotency check: a replayed key must carry the same card + book (QA idempotency conflict)
  IF NOT p_preview_only AND p_idempotency_key IS NOT NULL THEN
    SELECT response, request_hash INTO v_existing, v_stored_hash
    FROM public.borrow_idempotency
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_stored_hash IS NOT NULL AND v_stored_hash <> v_request_hash THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'This request key was already used for a different checkout. Please scan again.');
      END IF;
      RETURN v_existing || jsonb_build_object('idempotent', true);
    END IF;
  END IF;

  -- Resolve student card → profile
  SELECT lc.user_id, lc.card_number, lc.status as card_status, p.full_name, p.student_id, p.status as profile_status
  INTO v_card
  FROM public.library_cards lc
  JOIN public.profiles p ON p.id = lc.user_id
  WHERE lc.card_number = p_card_qr
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND', 'message', 'Library card not found.');
  END IF;

  -- Block self-checkout: a staff member cannot check out a book to themself
  IF p_librarian_id IS NOT NULL AND v_card.user_id = p_librarian_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SELF_CHECKOUT_FORBIDDEN',
      'message', 'You cannot check out a book to yourself. Another staff member must process your checkout.'
    );
  END IF;

  -- Use UPPER() for case-insensitive status check
  IF UPPER(v_card.card_status) <> 'ACTIVE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_INACTIVE', 'message', 'Library card is not active.');
  END IF;

  -- Check if the profile (account) itself is active
  IF UPPER(v_card.profile_status) <> 'ACTIVE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_INACTIVE', 'message', 'Patron account is not active.');
  END IF;

  -- Read policy settings from system_settings
  SELECT
    COALESCE(MAX(CASE WHEN key = 'max_borrow_limit'      THEN value::INTEGER END), 5),
    COALESCE(MAX(CASE WHEN key = 'borrow_period_days'      THEN value::INTEGER END), 5),
    COALESCE(MAX(CASE WHEN key = 'nonfiction_borrow_period_days' THEN value::INTEGER END), 3)
  INTO v_max_borrow_limit, v_fiction_days, v_nonfiction_days
  FROM public.system_settings
  WHERE key IN ('max_borrow_limit', 'borrow_period_days', 'nonfiction_borrow_period_days');

  -- Serialize checkouts per student so two desks can't both pass the limit check
  PERFORM pg_advisory_xact_lock(hashtextextended(v_card.user_id::text, 0));

  -- Check current borrow count (overdue borrows still count)
  SELECT COUNT(*) INTO v_active_borrows
  FROM public.borrowing_records
  WHERE user_id = v_card.user_id AND status IN ('ACTIVE', 'OVERDUE');

  IF v_active_borrows >= v_max_borrow_limit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_EXCEEDED', 'message', 'Borrow limit reached.');
  END IF;

  -- Lock + fetch the copy
  SELECT bc.id, bc.book_id, bc.status, b.title, b.is_active, b.is_fiction
  INTO v_copy
  FROM public.book_copies bc
  JOIN public.books b ON b.id = bc.book_id
  WHERE bc.qr_string = p_book_qr
  FOR UPDATE OF bc;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_NOT_FOUND', 'message', 'Book copy not found.');
  END IF;

  IF NOT COALESCE(v_copy.is_active, true) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BOOK_ARCHIVED', 'message', 'This title is archived and cannot be checked out.');
  END IF;

  -- Handle RESERVED copies
  IF v_copy.status = 'RESERVED' THEN
    SELECT r.id
    INTO v_res_id
    FROM public.reservations r
    WHERE r.copy_id   = v_copy.id
      AND r.user_id   = v_card.user_id
      AND r.status    = 'READY'
    LIMIT 1;

    IF v_res_id IS NULL THEN
      -- Reserved for someone else
      RETURN jsonb_build_object('ok', false, 'code', 'COPY_UNAVAILABLE', 'message', 'This copy is reserved for another patron.');
    END IF;
  ELSIF v_copy.status <> 'AVAILABLE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_UNAVAILABLE', 'message', 'This copy is not available for checkout.');
  END IF;

  -- Fiction: 5 days; non-fiction: 3 days.
  v_borrow_days := CASE WHEN COALESCE(v_copy.is_fiction, false) THEN v_fiction_days ELSE v_nonfiction_days END;
  v_due_date := NOW() + make_interval(days => v_borrow_days);

  -- Preview mode: return info without committing
  IF p_preview_only THEN
    RETURN jsonb_build_object(
      'ok', true, 'preview', true,
      'student_name', v_card.full_name,
      'book_title',   v_copy.title,
      'due_date',     v_due_date,
      'is_fiction',   COALESCE(v_copy.is_fiction, false),
      'borrow_days',  v_borrow_days
    );
  END IF;

  -- Commit: mark copy as BORROWED, create borrowing record
  UPDATE public.book_copies
  SET status = 'BORROWED', updated_at = NOW()
  WHERE id = v_copy.id;

  INSERT INTO public.borrowing_records (user_id, book_copy_id, processed_by, borrowed_at, due_date, status)
  VALUES (v_card.user_id, v_copy.id, p_librarian_id, NOW(), v_due_date, 'ACTIVE')
  RETURNING id INTO v_borrowing_id;

  -- Fulfill reservation if applicable
  IF v_res_id IS NOT NULL THEN
    UPDATE public.reservations
    SET status = 'FULFILLED', fulfilled_at = NOW(), updated_at = NOW()
    WHERE id = v_res_id;
  END IF;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    p_librarian_id,
    'borrowing_record',
    v_borrowing_id,
    'checkout',
    'Checked out book ''' || v_copy.title || ''' to ' || COALESCE(v_card.full_name, 'Student') || ' (QR: ' || p_book_qr || ')',
    jsonb_build_object(
      'studentCardQr', p_card_qr,
      'bookQr', p_book_qr,
      'book_id', v_copy.book_id,
      'book_copy_id', v_copy.id,
      'student_user_id', v_card.user_id,
      'studentName', v_card.full_name,
      'bookTitle', v_copy.title
    ),
    NULL,
    jsonb_build_object('status', 'ACTIVE', 'book_qr', p_book_qr)
  );

  IF v_trimmed_override IS NOT NULL THEN
    v_overdue_count := COALESCE((p_override_meta->>'overdueCount')::integer, 0);
    v_receivable_total := COALESCE((p_override_meta->>'receivableTotal')::numeric, 0);
    INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
    VALUES (
      p_librarian_id,
      'borrowing_record',
      v_borrowing_id,
      'checkout_override',
      v_trimmed_override,
      jsonb_build_object(
        'studentCardQr', p_card_qr,
        'bookQr', p_book_qr,
        'book_id', v_copy.book_id,
        'book_copy_id', v_copy.id,
        'student_user_id', v_card.user_id,
        'studentName', v_card.full_name,
        'bookTitle', v_copy.title,
        'overdueCount', v_overdue_count,
        'receivableTotal', v_receivable_total
      ),
      jsonb_build_object(
        'blocked', true,
        'overdueCount', v_overdue_count,
        'receivableTotal', v_receivable_total
      ),
      jsonb_build_object('overridden', true, 'reason', v_trimmed_override)
    );
  END IF;

  v_result := jsonb_build_object(
    'ok',           true,
    'borrowing_id', v_borrowing_id,
    'student_name', v_card.full_name,
    'book_title',   v_copy.title,
    'due_date',     v_due_date,
      'is_fiction',   COALESCE(v_copy.is_fiction, false),
      'borrow_days',  v_borrow_days
  );

  IF p_idempotency_key IS NOT NULL THEN
    INSERT INTO public.borrow_idempotency
      (idempotency_key, response, request_hash)
    VALUES
      (p_idempotency_key, v_result, v_request_hash)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

-- New titles keep the fiction mark given on the book form.
CREATE OR REPLACE FUNCTION public.insert_catalog_book(p_book jsonb)
RETURNS public.books
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_book public.books := jsonb_populate_record(NULL::public.books, p_book);
BEGIN
  INSERT INTO public.books(title, author, isbn, category_id, cover_url, tags, location, section,
    is_active, dewey_decimal, description, published_year, edition, publisher, author_number, copyright_text, is_fiction)
  VALUES (v_book.title, v_book.author, v_book.isbn, v_book.category_id, v_book.cover_url,
    coalesce(v_book.tags, '{}'::text[]), v_book.location, v_book.section, coalesce(v_book.is_active, true),
    v_book.dewey_decimal, v_book.description, v_book.published_year, v_book.edition, v_book.publisher,
    v_book.author_number, v_book.copyright_text, coalesce(v_book.is_fiction, false))
  RETURNING * INTO v_book;
  RETURN v_book;
END;
$$;
