-- 2026-11-30: use the word "borrow" instead of "loan" everywhere in the database.
-- Renames the setting (value kept) and updates the functions and view that used the old word.

UPDATE public.system_settings SET key = 'borrow_period_days'
WHERE key = 'loan_period_days'
  AND NOT EXISTS (SELECT 1 FROM public.system_settings WHERE key = 'borrow_period_days');
DELETE FROM public.system_settings WHERE key = 'loan_period_days';

CREATE OR REPLACE VIEW public.audit_log_records WITH (security_invoker = true) AS
WITH linked AS (
  SELECT a.*, COALESCE(
      CASE WHEN a.entity_type IN ('book', 'books') THEN a.entity_id::text END,
      a.details->>'book_id', a.new_value->>'book_id', a.old_value->>'book_id',
      r.book_id::text, c.book_id::text
    ) AS subject_book_id,
    COALESCE(
      CASE WHEN a.entity_type IN ('profile', 'profiles') THEN a.entity_id::text END,
      a.details->>'student_user_id', a.details->>'targetUserId',
      a.new_value->>'user_id', a.old_value->>'user_id',
      borrow.user_id::text, r.user_id::text, card.user_id::text, legacy_return.user_id::text
    ) AS subject_student_id,
    COALESCE(c.id::text, a.details->>'book_copy_id', a.new_value->>'book_copy_id', a.old_value->>'book_copy_id') AS subject_copy_id,
    COALESCE(c.qr_string, a.details->>'bookQr', a.new_value->>'qr_string', a.old_value->>'qr_string') AS copy_barcode,
    c.accession_number AS copy_accession
  FROM public.audit_logs a
  LEFT JOIN public.borrowing_records borrow ON a.entity_type IN ('borrowing_record', 'borrowing_records') AND borrow.id = a.entity_id
  LEFT JOIN public.reservations r ON a.entity_type IN ('reservation', 'reservations') AND r.id = a.entity_id
  LEFT JOIN public.library_cards card ON
    (a.entity_type IN ('library_card', 'library_cards') AND card.id = a.entity_id)
    OR card.card_number = a.details->>'studentCardQr'
  LEFT JOIN public.book_copies c ON c.id::text = COALESCE(
    CASE WHEN a.entity_type IN ('book_copy', 'book_copies') THEN a.entity_id::text END,
    borrow.book_copy_id::text, r.copy_id::text, a.details->>'book_copy_id',
    a.new_value->>'book_copy_id', a.old_value->>'book_copy_id'
  ) OR (a.entity_id IS NULL AND c.qr_string = a.details->>'bookQr')
  LEFT JOIN LATERAL (
    SELECT br.user_id FROM public.borrowing_records br
    WHERE a.action = 'return' AND a.entity_id IS NULL AND br.book_copy_id = c.id
      AND br.returned_at BETWEEN a.created_at - INTERVAL '5 minutes' AND a.created_at + INTERVAL '5 minutes'
      AND NOT EXISTS (
        SELECT 1 FROM public.borrowing_records other
        WHERE other.id <> br.id AND other.book_copy_id = c.id
          AND other.returned_at BETWEEN a.created_at - INTERVAL '5 minutes' AND a.created_at + INTERVAL '5 minutes'
      )
  ) legacy_return ON true
)
SELECT linked.*,
  COALESCE(b.title, linked.details->>'bookTitle', linked.details->>'book_title',
    CASE WHEN linked.entity_type IN ('book', 'books') THEN COALESCE(linked.new_value->>'title', linked.old_value->>'title') END) AS book_title,
  b.isbn AS book_isbn,
  COALESCE(p.full_name, linked.details->>'studentName', linked.details->>'student_name',
    CASE WHEN linked.entity_type IN ('profile', 'profiles') THEN COALESCE(linked.new_value->>'full_name', linked.old_value->>'full_name') END) AS student_name,
  p.student_id AS student_number,
  p.email AS student_email,
  actor.full_name AS actor_name,
  actor.email AS actor_email
FROM linked
LEFT JOIN public.books b ON b.id::text = linked.subject_book_id
LEFT JOIN public.profiles p ON p.id::text = linked.subject_student_id
LEFT JOIN public.profiles actor ON actor.id = linked.admin_id;

CREATE OR REPLACE FUNCTION public.create_reservation_atomic(p_actor_id uuid, p_book_id uuid, p_target_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
    v_target_id      UUID    := COALESCE(p_target_user_id, p_actor_id);
    v_queue_pos      INTEGER;
    v_res_id         UUID;
    v_profile_status TEXT;
    v_copy_id        UUID;
    v_exp_copy_id    UUID;
    v_hold_days      INTEGER;
    v_expiry         TIMESTAMPTZ;
    v_actor_role     user_role;
    v_max_res        INTEGER;
    v_fine_rate      NUMERIC;
    v_overdue_count  INTEGER;
    v_receivable     NUMERIC;
BEGIN
    -- Authorization Enforcements:
    -- 1. Require authentication: anonymous callers are prohibited unless executed via service_role.
    IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
        IF (SELECT auth.uid()) IS NULL THEN
            RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'message', 'Authentication required.');
        END IF;

        IF p_actor_id <> (SELECT auth.uid()) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'message', 'Actor ID must match authenticated user.');
        END IF;
    END IF;

    -- 2. If reserving on behalf of another user, verify that p_actor_id has an active staff role.
    IF v_target_id <> p_actor_id THEN
        SELECT role INTO v_actor_role FROM public.profiles WHERE id = p_actor_id AND status = 'ACTIVE';
        IF v_actor_role NOT IN ('super_admin', 'librarian', 'library_staff') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Only library staff can reserve books on behalf of other users.');
        END IF;
    END IF;

    SELECT status INTO v_profile_status FROM public.profiles WHERE id = v_target_id;
    IF UPPER(COALESCE(v_profile_status, '')) <> 'ACTIVE' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_INACTIVE', 'message', 'Only active accounts can reserve books.');
    END IF;

    -- Archived titles are out of circulation (P3-CAT-021).
    IF EXISTS (SELECT 1 FROM public.books WHERE id = p_book_id AND is_active = false) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BOOK_ARCHIVED', 'message', 'This title is archived and cannot be reserved.');
    END IF;

    -- Same borrowing block as checkout: overdue or lost borrows and unpaid fines (GAP-033).
    SELECT COALESCE(MAX(NULLIF(value, '')::NUMERIC), 5) INTO v_fine_rate
    FROM public.system_settings WHERE key = 'overdue_fine_per_day';

    SELECT
        COUNT(*) FILTER (WHERE br.status IN ('OVERDUE', 'LOST') OR (br.status = 'ACTIVE' AND br.due_date < NOW())),
        COALESCE(SUM(CASE
            WHEN br.fine_settled_at IS NOT NULL THEN 0
            WHEN br.fine_amount IS NOT NULL THEN br.fine_amount
            WHEN br.returned_at IS NULL AND (br.status = 'OVERDUE' OR br.due_date < NOW())
                THEN GREATEST(1, ((NOW() AT TIME ZONE 'Asia/Manila')::date - (br.due_date AT TIME ZONE 'Asia/Manila')::date)) * COALESCE(v_fine_rate, 5)
            ELSE 0
        END), 0)
    INTO v_overdue_count, v_receivable
    FROM public.borrowing_records br
    WHERE br.user_id = v_target_id
      AND (br.status IN ('ACTIVE', 'OVERDUE', 'LOST') OR br.fine_settled_at IS NULL);

    IF v_overdue_count > 0 OR v_receivable > 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BORROWING_BLOCKED', 'message',
            CASE
                WHEN v_overdue_count > 0 AND v_receivable > 0 THEN
                    format('User has %s overdue book(s) and ₱%s in unpaid fines. Please settle them before borrowing more.', v_overdue_count, to_char(v_receivable, 'FM999999990.00'))
                WHEN v_overdue_count > 0 THEN
                    format('User has %s overdue book(s). Please return them before borrowing more.', v_overdue_count)
                ELSE
                    format('User has ₱%s in unpaid fines. Please settle them before borrowing more.', to_char(v_receivable, 'FM999999990.00'))
            END);
    END IF;

    -- Lock the user, then the book, so the per-user hold count below can't race
    PERFORM pg_advisory_xact_lock(hashtextextended(v_target_id::text, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended(p_book_id::text, 0));

    -- Expire old READY reservations and hand their copies to the next person in line (or AVAILABLE)
    FOR v_exp_copy_id IN
        UPDATE public.reservations
        SET status = 'EXPIRED', updated_at = NOW()
        WHERE book_id = p_book_id
          AND status = 'READY'
          AND hold_expires_at < NOW()
        RETURNING copy_id
    LOOP
        IF v_exp_copy_id IS NOT NULL THEN
            PERFORM public.release_copy(v_exp_copy_id);
        END IF;
    END LOOP;

    IF EXISTS (
        SELECT 1 FROM public.reservations
        WHERE user_id = v_target_id AND book_id = p_book_id AND status IN ('ACTIVE', 'READY')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE', 'message', 'You already have an active reservation for this book.');
    END IF;

    SELECT COALESCE(MAX(NULLIF(value, '')::INTEGER), 3) INTO v_max_res
    FROM public.system_settings WHERE key = 'max_reservations_per_student';

    IF (SELECT COUNT(*) FROM public.reservations
        WHERE user_id = v_target_id AND status IN ('ACTIVE', 'READY')) >= COALESCE(v_max_res, 3) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'RESERVATION_LIMIT', 'message', 'Reservation limit reached.');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.book_copies WHERE book_id = p_book_id
          AND status IN ('AVAILABLE', 'BORROWED', 'RESERVED')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NO_CIRCULATING_COPIES', 'message', 'This title has no copies available for circulation.');
    END IF;

    SELECT id INTO v_copy_id
    FROM public.book_copies
    WHERE book_id = p_book_id AND status = 'AVAILABLE'
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;

    IF v_copy_id IS NOT NULL THEN
        SELECT COALESCE(MAX(NULLIF(value, '')::INTEGER), 3) INTO v_hold_days
        FROM public.system_settings WHERE key = 'hold_expiry_days';

        v_hold_days := GREATEST(COALESCE(v_hold_days, 3), 1);
        v_expiry := NOW() + make_interval(days => v_hold_days);

        UPDATE public.book_copies SET status = 'RESERVED', updated_at = NOW() WHERE id = v_copy_id;

        INSERT INTO public.reservations (user_id, book_id, copy_id, queue_position, status, hold_expires_at)
        VALUES (v_target_id, p_book_id, v_copy_id, 1, 'READY', v_expiry)
        RETURNING id INTO v_res_id;

        RETURN jsonb_build_object('ok', true, 'reservation_id', v_res_id, 'status', 'READY', 'copy_id', v_copy_id, 'hold_expires_at', v_expiry);
    ELSE
        SELECT COALESCE(MAX(queue_position), 0) + 1 INTO v_queue_pos
        FROM public.reservations WHERE book_id = p_book_id AND status = 'ACTIVE';

        INSERT INTO public.reservations (user_id, book_id, queue_position, status)
        VALUES (v_target_id, p_book_id, v_queue_pos, 'ACTIVE')
        RETURNING id INTO v_res_id;

        RETURN jsonb_build_object('ok', true, 'reservation_id', v_res_id, 'status', 'ACTIVE', 'queue_position', v_queue_pos);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.process_qr_checkout(p_librarian_id uuid, p_card_qr text, p_book_qr text, p_idempotency_key text DEFAULT NULL::text, p_preview_only boolean DEFAULT false)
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
  v_borrow_days         INTEGER;
  v_due_date          TIMESTAMPTZ;
  v_borrowing_id      UUID;
  v_existing          JSONB;
  v_result            JSONB;
  v_res_id            UUID := NULL;
  v_request_hash      TEXT := md5(COALESCE(p_card_qr, '') || '|' || COALESCE(p_book_qr, ''));
  v_stored_hash       TEXT;
BEGIN
  -- Idempotency check: a replayed key must carry the same card + book (QA idempotency conflict)
  IF NOT p_preview_only AND p_idempotency_key IS NOT NULL THEN
    SELECT response, request_hash INTO v_existing, v_stored_hash
    FROM public.checkout_idempotency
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
    COALESCE(MAX(CASE WHEN key = 'borrow_period_days'      THEN value::INTEGER END), 14)
  INTO v_max_borrow_limit, v_borrow_days
  FROM public.system_settings
  WHERE key IN ('max_borrow_limit', 'borrow_period_days');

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
  SELECT bc.id, bc.book_id, bc.status, b.title, b.is_active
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

  v_due_date := NOW() + make_interval(days => v_borrow_days);

  -- Preview mode: return info without committing
  IF p_preview_only THEN
    RETURN jsonb_build_object(
      'ok', true, 'preview', true,
      'student_name', v_card.full_name,
      'book_title',   v_copy.title,
      'due_date',     v_due_date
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

  v_result := jsonb_build_object(
    'ok',           true,
    'borrowing_id', v_borrowing_id,
    'student_name', v_card.full_name,
    'book_title',   v_copy.title,
    'due_date',     v_due_date
  );

  IF p_idempotency_key IS NOT NULL THEN
    INSERT INTO public.checkout_idempotency
      (idempotency_key, response, request_hash)
    VALUES
      (p_idempotency_key, v_result, v_request_hash)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.recover_book_copy(p_copy_id uuid, p_expected_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public.book_copies WHERE id = p_copy_id FOR UPDATE;
  IF NOT FOUND OR v_status IS DISTINCT FROM p_expected_status OR coalesce(v_status, '') NOT IN ('LOST', 'MAINTENANCE') THEN
    RAISE EXCEPTION 'This copy changed while you were editing. Refresh and try again.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.borrowing_records WHERE book_copy_id = p_copy_id
      AND returned_at IS NULL AND status IN ('ACTIVE', 'OVERDUE', 'LOST')) THEN
    RAISE EXCEPTION 'This copy is still on an open borrowing record. Scan it at the return desk to close the record.';
  END IF;
  RETURN public.release_copy(p_copy_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.change_book_copy_lifecycle(p_actor uuid, p_copy_id uuid, p_change jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_copy public.book_copies;
  v_before public.book_copy_lifecycle;
  v_after public.book_copy_lifecycle;
  v_status text := p_change->>'status';
  v_date date := (p_change->>'occurredOn')::date;
  v_sale text := p_change->>'saleAmount';
  v_action text;
  v_waiting boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = p_actor AND p.status = 'ACTIVE'
      AND p.role::text IN ('librarian', 'super_admin')
  ) THEN
    RAISE EXCEPTION 'Unauthorized to manage copy records.';
  END IF;

  SELECT * INTO v_copy FROM public.book_copies WHERE id = p_copy_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy not found.'; END IF;
  SELECT * INTO v_before FROM public.book_copy_lifecycle WHERE copy_id = p_copy_id;

  IF v_status IS NULL AND jsonb_typeof(p_change->'acquisition') = 'object' THEN
    IF (p_change->'acquisition'->>'acquiredOn')::date > least(v_before.disposition_on, v_before.last_lost_on) THEN
      RAISE EXCEPTION 'Acquisition date cannot be after a recorded sale, donation, or loss.';
    END IF;
    PERFORM public.save_book_copy_acquisition(p_copy_id, p_change->'acquisition');
    v_action := 'update_copy_acquisition';
  ELSIF v_status IN ('SOLD', 'DONATED_OUT', 'LOST') THEN
    IF v_copy.status IN ('SOLD', 'DONATED_OUT') THEN
      RAISE EXCEPTION 'This copy has already left circulation.';
    END IF;
    IF v_date IS NULL OR v_date > (now() AT TIME ZONE 'Asia/Manila')::date THEN
      RAISE EXCEPTION 'Enter the event date, no later than today.';
    END IF;
    IF v_date < v_before.acquired_on THEN
      RAISE EXCEPTION 'The event date cannot be before the acquisition date.';
    END IF;
    IF v_date < v_before.last_lost_on OR EXISTS (
      SELECT 1 FROM public.borrowing_records WHERE book_copy_id = p_copy_id
        AND (greatest(borrowed_at, returned_at) AT TIME ZONE 'Asia/Manila')::date > v_date
    ) THEN
      RAISE EXCEPTION 'The event date cannot be before the latest loss or borrowing activity.';
    END IF;
    IF v_status = 'SOLD' AND (v_sale IS NULL OR v_sale !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$') THEN
      RAISE EXCEPTION 'Enter a valid sale amount.';
    ELSIF v_status <> 'SOLD' AND v_sale IS NOT NULL THEN
      RAISE EXCEPTION 'Sale amount only applies to a sold copy.';
    END IF;
    IF v_copy.status = 'RESERVED' OR EXISTS (
      SELECT 1 FROM public.reservations WHERE copy_id = p_copy_id AND status = 'READY'
    ) THEN
      RAISE EXCEPTION 'This copy is on hold. Resolve the hold before changing its status.';
    END IF;
    IF v_status <> 'LOST' AND (v_copy.status IN ('BORROWED', 'LOST') OR EXISTS (
      SELECT 1 FROM public.borrowing_records WHERE book_copy_id = p_copy_id
        AND returned_at IS NULL AND status IN ('ACTIVE', 'OVERDUE', 'LOST')
    )) THEN
      RAISE EXCEPTION 'Return or recover this copy before recording a sale or donation.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(v_copy.book_id::text, 0));
    v_waiting := EXISTS (
      SELECT 1 FROM public.reservations WHERE book_id = v_copy.book_id AND status IN ('ACTIVE', 'READY')
    ) AND NOT EXISTS (
      SELECT 1 FROM public.book_copies WHERE book_id = v_copy.book_id AND id <> p_copy_id
        AND status IN ('AVAILABLE', 'BORROWED', 'RESERVED')
    );
    IF v_waiting AND v_status <> 'LOST' THEN
      RAISE EXCEPTION 'This is the last copy that could serve the reservation queue.';
    END IF;

    UPDATE public.book_copies SET status = v_status WHERE id = p_copy_id AND status IS DISTINCT FROM v_status;
    IF v_status = 'LOST' THEN
      UPDATE public.borrowing_records SET status = 'LOST', updated_at = now()
      WHERE book_copy_id = p_copy_id AND returned_at IS NULL AND status IN ('ACTIVE', 'OVERDUE');
      INSERT INTO public.book_copy_lifecycle (copy_id, last_lost_on) VALUES (p_copy_id, v_date)
      ON CONFLICT (copy_id) DO UPDATE SET last_lost_on = EXCLUDED.last_lost_on;
    ELSE
      INSERT INTO public.book_copy_lifecycle (copy_id, disposition_on, sale_amount)
      VALUES (p_copy_id, v_date, v_sale::numeric)
      ON CONFLICT (copy_id) DO UPDATE SET disposition_on = EXCLUDED.disposition_on, sale_amount = EXCLUDED.sale_amount;
    END IF;
    v_action := 'update_copy_' || lower(v_status);
  ELSE
    RAISE EXCEPTION 'Choose a valid copy change.';
  END IF;

  SELECT * INTO v_after FROM public.book_copy_lifecycle WHERE copy_id = p_copy_id;
  IF v_before IS DISTINCT FROM v_after OR (v_status IS NOT NULL AND v_copy.status IS DISTINCT FROM v_status) THEN
    INSERT INTO public.audit_logs(admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
    VALUES (p_actor, 'book_copy', p_copy_id, v_action,
      CASE v_action WHEN 'update_copy_acquisition' THEN 'Updated copy acquisition'
        WHEN 'update_copy_sold' THEN 'Recorded sale' WHEN 'update_copy_donated_out' THEN 'Recorded outgoing donation'
        ELSE 'Reported copy lost' END || ' for ' || coalesce(v_copy.accession_number, v_copy.qr_string),
      jsonb_build_object('book_id', v_copy.book_id, 'book_copy_id', p_copy_id, 'occurred_on', coalesce(v_date, v_after.acquired_on)),
      coalesce(to_jsonb(v_before), '{}'::jsonb) || jsonb_build_object('status', v_copy.status),
      to_jsonb(v_after) || jsonb_build_object('status', coalesce(v_status, v_copy.status)));
  END IF;
  RETURN jsonb_build_object('id', p_copy_id, 'bookId', v_copy.book_id,
    'status', coalesce(v_status, v_copy.status), 'queueWaiting', v_waiting);
END;
$$;
