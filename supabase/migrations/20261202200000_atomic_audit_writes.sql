-- Atomic database-side audit entries for circulation, fines, policy updates,
-- staff profile edits / ownership transfer, and catalog spreadsheet/register imports.
-- Every write and its audit entry now commit or roll back in the same transaction.

CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entity text := TG_ARGV[0];
  v_old jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) - ARRAY['updated_at', 'search_vector', 'total_copies', 'available_copies'] END;
  v_new jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) - ARRAY['updated_at', 'search_vector', 'total_copies', 'available_copies'] END;
  v_row jsonb := COALESCE(v_new, v_old);
  v_changed text[];
  v_action text;
  v_actor uuid;
  v_reason text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(n.key ORDER BY n.key) INTO v_changed
    FROM jsonb_each(v_new) n WHERE n.value IS DISTINCT FROM v_old->n.key;
    IF v_changed IS NULL THEN RETURN NULL; END IF;
  END IF;

  v_action := CASE
    WHEN v_entity = 'profile' AND TG_OP = 'INSERT' THEN 'account_created'
    WHEN v_entity = 'attendance' AND TG_OP = 'INSERT' THEN 'check_in'
    WHEN v_entity = 'category' AND TG_OP = 'INSERT' THEN 'category_created'
    WHEN TG_OP = 'INSERT' THEN 'create'
    WHEN TG_OP = 'DELETE' THEN 'delete'
    WHEN v_entity = 'attendance' AND v_old->>'check_out_at' IS NULL AND v_new->>'check_out_at' IS NOT NULL
      THEN CASE WHEN v_new->>'notes' = 'No Log Out' THEN 'auto_check_out' ELSE 'check_out' END
    WHEN v_entity = 'attendance' THEN 'update_attendance'
    WHEN v_entity = 'category' AND 'is_active' = ANY (v_changed) AND NOT (v_new->>'is_active')::boolean THEN 'category_archived'
    WHEN v_entity = 'book' AND 'is_active' = ANY (v_changed)
      THEN CASE WHEN (v_new->>'is_active')::boolean THEN 'restore' ELSE 'archive' END
    WHEN v_entity = 'book_copy' AND 'status' = ANY (v_changed) THEN 'update_status'
    WHEN v_entity = 'book_copy' THEN 'update_copy_details'
    WHEN v_entity = 'category' THEN 'category_updated'
    WHEN v_entity = 'profile' AND v_changed = ARRAY['avatar_url']
      THEN CASE WHEN v_new->>'avatar_url' IS NULL THEN 'avatar_removed' ELSE 'avatar_updated' END
    WHEN v_entity = 'profile' AND 'onboarding_completed' = ANY (v_changed) AND (v_new->>'onboarding_completed')::boolean
      THEN 'onboarding_completed'
    WHEN v_entity = 'profile' THEN 'profile_updated'
    WHEN v_entity = 'reservation' AND 'status' = ANY (v_changed) AND v_new->>'status' = 'READY' THEN 'hold_ready'
    WHEN v_entity = 'reservation' AND 'status' = ANY (v_changed) AND v_new->>'status' = 'EXPIRED' THEN 'expire'
    WHEN v_entity = 'borrowing_record' AND v_old->>'fine_settled_at' IS NULL AND v_new->>'fine_settled_at' IS NOT NULL THEN 'settle_fine'
    WHEN v_entity = 'borrowing_record' AND 'status' = ANY (v_changed) AND v_new->>'status' = 'OVERDUE' THEN 'mark_overdue'
    WHEN v_entity = 'library_card' AND 'status' = ANY (v_changed) THEN 'update_card_status'
    ELSE 'update'
  END;

  v_actor := COALESCE(
    auth.uid(),
    NULLIF(NULLIF(current_setting('lumina.audit_actor', true), ''), 'system')::uuid,
    CASE WHEN v_action = 'settle_fine' THEN NULLIF(v_new->>'fine_settled_by', '')::uuid END,
    -- A new account, or someone's own first sign-in, has no session yet.
    CASE WHEN v_action = 'account_created' THEN (v_row->>'id')::uuid END
  );

  v_reason := CASE
    WHEN v_action = 'settle_fine' THEN
      CASE WHEN v_new->>'fine_resolution' = 'CONDONED' THEN 'Condoned' ELSE 'Paid' END
      || ' overdue fine (PHP ' || to_char(COALESCE((v_new->>'fine_amount')::numeric, 0), 'FM999999990.00') || ')'
      || COALESCE(' — Remarks: ' || NULLIF(v_new->>'fine_remarks', ''), '')
    ELSE
      initcap(replace(v_action, '_', ' '))
      || COALESCE(': ' || COALESCE(v_row->>'title', v_row->>'full_name', v_row->>'name', v_row->>'accession_number', v_row->>'key'), '')
  END;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    v_actor,
    v_entity,
    (v_row->>'id')::uuid,
    v_action,
    v_reason,
    jsonb_strip_nulls(jsonb_build_object(
      'updatedFields', to_jsonb(v_changed),
      'book_id', v_row->'book_id',
      'book_copy_id', COALESCE(v_row->'book_copy_id', v_row->'copy_id'),
      'student_user_id', v_row->'user_id')),
    v_old,
    v_new
  );
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.audit_row_change() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER audit_borrowing_records_update AFTER UPDATE ON public.borrowing_records FOR EACH ROW
  WHEN (
    current_user = 'authenticated'
    OR (NEW.status::text = 'OVERDUE' AND OLD.status IS DISTINCT FROM NEW.status)
    OR (
      OLD.fine_settled_at IS NULL
      AND NEW.fine_settled_at IS NOT NULL
      AND COALESCE(current_setting('lumina.skip_fine_audit', true), '') <> '1'
    )
  )
  EXECUTE FUNCTION public.audit_row_change('borrowing_record');

CREATE OR REPLACE TRIGGER audit_profiles_update AFTER UPDATE ON public.profiles FOR EACH ROW
  WHEN (
    current_user = 'authenticated'
    OR current_setting('lumina.audit_actor', true) <> ''
    OR (current_user = 'service_role' AND NEW.student_id IS DISTINCT FROM OLD.student_id AND OLD.student_id IS NULL)
  )
  EXECUTE FUNCTION public.audit_row_change('profile');

CREATE OR REPLACE TRIGGER audit_library_cards_update AFTER UPDATE ON public.library_cards FOR EACH ROW
  WHEN (
    (current_user IN ('authenticated', 'service_role') OR current_setting('lumina.audit_actor', true) <> '')
    AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.card_number IS DISTINCT FROM OLD.card_number)
  )
  EXECUTE FUNCTION public.audit_row_change('library_card');

-- Atomic checkout with embedded checkout + optional checkout_override audit entries
DROP FUNCTION IF EXISTS public.process_qr_checkout(uuid, text, text, text, boolean);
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

  SELECT lc.user_id, lc.card_number, lc.status as card_status, p.full_name, p.student_id, p.status as profile_status
  INTO v_card
  FROM public.library_cards lc
  JOIN public.profiles p ON p.id = lc.user_id
  WHERE lc.card_number = p_card_qr
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND', 'message', 'Library card not found.');
  END IF;

  IF p_librarian_id IS NOT NULL AND v_card.user_id = p_librarian_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SELF_CHECKOUT_FORBIDDEN',
      'message', 'You cannot check out a book to yourself. Another staff member must process your checkout.'
    );
  END IF;

  IF UPPER(v_card.card_status) <> 'ACTIVE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_INACTIVE', 'message', 'Library card is not active.');
  END IF;

  IF UPPER(v_card.profile_status) <> 'ACTIVE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_INACTIVE', 'message', 'Patron account is not active.');
  END IF;

  SELECT
    COALESCE(MAX(CASE WHEN key = 'max_borrow_limit'   THEN value::INTEGER END), 5),
    COALESCE(MAX(CASE WHEN key = 'borrow_period_days' THEN value::INTEGER END), 14)
  INTO v_max_borrow_limit, v_borrow_days
  FROM public.system_settings
  WHERE key IN ('max_borrow_limit', 'borrow_period_days');

  PERFORM pg_advisory_xact_lock(hashtextextended(v_card.user_id::text, 0));

  SELECT COUNT(*) INTO v_active_borrows
  FROM public.borrowing_records
  WHERE user_id = v_card.user_id AND status IN ('ACTIVE', 'OVERDUE');

  IF v_active_borrows >= v_max_borrow_limit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_EXCEEDED', 'message', 'Borrow limit reached.');
  END IF;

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

  IF v_copy.status = 'RESERVED' THEN
    SELECT r.id
    INTO v_res_id
    FROM public.reservations r
    WHERE r.copy_id   = v_copy.id
      AND r.user_id   = v_card.user_id
      AND r.status    = 'READY'
    LIMIT 1;

    IF v_res_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'COPY_UNAVAILABLE', 'message', 'This copy is reserved for another patron.');
    END IF;
  ELSIF v_copy.status <> 'AVAILABLE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_UNAVAILABLE', 'message', 'This copy is not available for checkout.');
  END IF;

  v_due_date := NOW() + make_interval(days => v_borrow_days);

  IF p_preview_only THEN
    RETURN jsonb_build_object(
      'ok', true, 'preview', true,
      'student_name', v_card.full_name,
      'book_title',   v_copy.title,
      'due_date',     v_due_date
    );
  END IF;

  UPDATE public.book_copies
  SET status = 'BORROWED', updated_at = NOW()
  WHERE id = v_copy.id;

  INSERT INTO public.borrowing_records (user_id, book_copy_id, processed_by, borrowed_at, due_date, status)
  VALUES (v_card.user_id, v_copy.id, p_librarian_id, NOW(), v_due_date, 'ACTIVE')
  RETURNING id INTO v_borrowing_id;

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
REVOKE EXECUTE ON FUNCTION public.process_qr_checkout(uuid, text, text, text, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_qr_checkout(uuid, text, text, text, boolean, text, jsonb) TO service_role;

-- Atomic return with optional in-transaction fine settlement and embedded return audit entry
DROP FUNCTION IF EXISTS public.process_qr_return(uuid, text, text, boolean);
CREATE OR REPLACE FUNCTION public.process_qr_return(
  p_librarian_id uuid,
  p_book_qr text,
  p_idempotency_key text DEFAULT NULL::text,
  p_preview_only boolean DEFAULT false,
  p_settle_fine boolean DEFAULT false,
  p_resolution text DEFAULT 'PAID'::text,
  p_remarks text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_copy              RECORD;
  v_borrow            RECORD;
  v_borrow_id         UUID := NULL;
  v_student_user_id   UUID := NULL;
  v_student_name      TEXT := 'Student';
  v_existing          JSONB;
  v_release           JSONB;
  v_result            JSONB;
  v_now               TIMESTAMPTZ := NOW();
  v_fine_rate         NUMERIC := 5;
  v_overdue_days      INTEGER := 0;
  v_fine_amount       NUMERIC(10,2) := 0;
  v_request_hash      TEXT := md5(COALESCE(p_book_qr, ''));
  v_stored_hash       TEXT;
  v_fine_settled      BOOLEAN := false;
  v_resolution        TEXT := CASE WHEN UPPER(btrim(COALESCE(p_resolution, 'PAID'))) = 'CONDONED' THEN 'CONDONED' ELSE 'PAID' END;
  v_trimmed_remarks   TEXT := NULLIF(btrim(COALESCE(p_remarks, '')), '');
  v_res_ready         BOOLEAN := false;
  v_reserved_for      TEXT := NULL;
  v_fine_suffix       TEXT := '';
  v_details           JSONB;
BEGIN
  IF NOT p_preview_only AND p_idempotency_key IS NOT NULL THEN
    SELECT response, request_hash INTO v_existing, v_stored_hash
    FROM public.return_idempotency
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_stored_hash IS NOT NULL AND v_stored_hash <> v_request_hash THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'This request key was already used for a different return. Please scan again.');
      END IF;
      RETURN v_existing || jsonb_build_object('idempotent', true);
    END IF;
  END IF;

  SELECT bc.id, bc.status, bc.book_id, bc.qr_string, b.title
  INTO v_copy
  FROM public.book_copies bc
  JOIN public.books b ON b.id = bc.book_id
  WHERE bc.qr_string = p_book_qr
  FOR UPDATE OF bc;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_NOT_FOUND', 'message', 'Book copy not found.');
  END IF;

  SELECT br.id, br.user_id, br.borrowed_at, br.due_date, br.status, br.fine_amount, br.fine_settled_at, p.full_name
  INTO v_borrow
  FROM public.borrowing_records br
  LEFT JOIN public.profiles p ON p.id = br.user_id
  WHERE br.book_copy_id = v_copy.id AND br.status IN ('ACTIVE', 'OVERDUE', 'LOST') AND br.returned_at IS NULL
  ORDER BY br.borrowed_at DESC
  LIMIT 1
  FOR UPDATE OF br;

  IF NOT FOUND THEN
    IF v_copy.status = 'BORROWED' THEN
      IF p_preview_only THEN
        RETURN jsonb_build_object(
          'ok', true, 'preview', true,
          'book_title',   v_copy.title,
          'student_name', 'System Recovery (No Record)',
          'fine_amount',  0,
          'overdue_days', 0
        );
      END IF;
    ELSE
      IF v_copy.status = 'AVAILABLE' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_BORROWED', 'message', 'This book copy is already Available.');
      ELSE
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_BORROWED', 'message', 'This book copy is not borrowed (Status: ' || v_copy.status || ').');
      END IF;
    END IF;
  ELSE
    v_borrow_id := v_borrow.id;
    v_student_user_id := v_borrow.user_id;
    v_student_name := COALESCE(v_borrow.full_name, 'Student');

    SELECT COALESCE(MAX(NULLIF(value, '')::NUMERIC), 5)
    INTO v_fine_rate
    FROM public.system_settings
    WHERE key = 'overdue_fine_per_day';

    IF v_now > v_borrow.due_date OR v_borrow.status = 'OVERDUE' THEN
      v_overdue_days := GREATEST(1, ((v_now AT TIME ZONE 'Asia/Manila')::date - (v_borrow.due_date AT TIME ZONE 'Asia/Manila')::date));
      v_fine_amount := COALESCE(v_borrow.fine_amount, v_overdue_days * v_fine_rate);
    ELSE
      v_overdue_days := 0;
      v_fine_amount := COALESCE(v_borrow.fine_amount, 0);
    END IF;

    IF p_preview_only THEN
      RETURN jsonb_build_object(
        'ok', true, 'preview', true,
        'borrowing_id', v_borrow_id,
        'book_title',   v_copy.title,
        'student_name', v_student_name,
        'borrowed_at',  v_borrow.borrowed_at,
        'due_date',     v_borrow.due_date,
        'fine_amount',  v_fine_amount,
        'overdue_days', v_overdue_days
      );
    END IF;

    v_fine_settled := COALESCE(p_settle_fine, false) AND v_fine_amount > 0 AND v_borrow.fine_settled_at IS NULL;

    IF v_fine_settled THEN
      PERFORM set_config('lumina.skip_fine_audit', '1', true);
    END IF;

    UPDATE public.borrowing_records
    SET status = 'RETURNED',
        returned_at = v_now,
        updated_at = v_now,
        fine_amount = v_fine_amount,
        fine_settled_at = CASE WHEN v_fine_settled THEN v_now ELSE fine_settled_at END,
        fine_resolution = CASE WHEN v_fine_settled THEN v_resolution ELSE fine_resolution END,
        fine_remarks = CASE WHEN v_fine_settled THEN v_trimmed_remarks ELSE fine_remarks END,
        fine_settled_by = CASE WHEN v_fine_settled THEN p_librarian_id ELSE fine_settled_by END
    WHERE id = v_borrow.id;
  END IF;

  v_release := public.release_copy(v_copy.id);
  v_res_ready := COALESCE((v_release ->> 'reservation_ready')::boolean, false);
  v_reserved_for := CASE WHEN v_res_ready THEN COALESCE(v_release ->> 'reserved_for', 'Reserved Student') ELSE NULL END;

  IF v_fine_settled THEN
    v_fine_suffix := ' — '
      || CASE WHEN v_resolution = 'CONDONED' THEN 'Condoned' ELSE 'Paid' END
      || ' PHP ' || to_char(v_fine_amount, 'FM999999990.00') || ' fine'
      || COALESCE(' — Remarks: ' || v_trimmed_remarks, '');
  END IF;

  v_details := jsonb_strip_nulls(jsonb_build_object(
    'bookQr', p_book_qr,
    'book_id', v_copy.book_id,
    'book_copy_id', v_copy.id,
    'student_user_id', v_student_user_id,
    'studentName', v_student_name,
    'bookTitle', v_copy.title,
    'reservationReady', v_res_ready,
    'fineAmount', v_fine_amount,
    'fineSettled', v_fine_settled,
    'fineResolution', CASE WHEN v_fine_settled THEN v_resolution ELSE NULL END,
    'fineRemarks', CASE WHEN v_fine_settled THEN v_trimmed_remarks ELSE NULL END
  ));

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    p_librarian_id,
    'book_copy',
    v_copy.id,
    'return',
    'Returned book ''' || v_copy.title || ''' from ' || v_student_name || ' (QR: ' || p_book_qr || ')'
      || CASE WHEN v_res_ready THEN ' — reserved for ' || v_reserved_for ELSE '' END
      || v_fine_suffix,
    v_details,
    jsonb_build_object('status', 'BORROWED'),
    jsonb_build_object('status', 'RETURNED')
  );

  IF v_res_ready THEN
    v_result := jsonb_build_object(
      'ok',                true,
      'borrowing_id',      v_borrow_id,
      'book_title',        v_copy.title,
      'returned_at',       v_now,
      'student_name',      v_student_name,
      'fine_amount',       v_fine_amount,
      'fine_settled',      v_fine_settled,
      'overdue_days',      v_overdue_days,
      'reservation_ready', true,
      'reserved_for',      v_reserved_for
    );
  ELSE
    v_result := jsonb_build_object(
      'ok',                true,
      'borrowing_id',      v_borrow_id,
      'book_title',        v_copy.title,
      'returned_at',       v_now,
      'student_name',      v_student_name,
      'fine_amount',       v_fine_amount,
      'fine_settled',      v_fine_settled,
      'overdue_days',      v_overdue_days,
      'reservation_ready', false
    );
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    INSERT INTO public.return_idempotency
      (idempotency_key, response, request_hash)
    VALUES
      (p_idempotency_key, v_result, v_request_hash)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.process_qr_return(uuid, text, text, boolean, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_qr_return(uuid, text, text, boolean, boolean, text, text) TO service_role;

-- Atomic system policy upsert with embedded audit entry
CREATE OR REPLACE FUNCTION public.upsert_system_setting(
  p_actor_id uuid,
  p_key text,
  p_value text,
  p_description text DEFAULT NULL::text,
  p_reason text DEFAULT NULL::text,
  p_details jsonb DEFAULT NULL::jsonb
)
RETURNS public.system_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.system_settings;
  v_result public.system_settings;
BEGIN
  SELECT * INTO v_existing
  FROM public.system_settings
  WHERE key = p_key
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.system_settings
    SET value = p_value,
        description = COALESCE(p_description, description),
        updated_by = p_actor_id,
        updated_at = NOW()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  ELSE
    INSERT INTO public.system_settings (key, value, description, updated_by)
    VALUES (p_key, p_value, p_description, p_actor_id)
    RETURNING * INTO v_result;
  END IF;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    p_actor_id,
    'policy',
    v_result.id,
    'Updated policy: ' || p_key,
    COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Updated ' || p_key || ' to ' || p_value),
    COALESCE(p_details, '{}'::jsonb),
    CASE WHEN v_existing.id IS NOT NULL THEN jsonb_build_object('value', v_existing.value, 'key', v_existing.key) ELSE NULL END,
    jsonb_build_object('value', v_result.value, 'key', v_result.key)
  );

  RETURN v_result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.upsert_system_setting(uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_system_setting(uuid, text, text, text, text, jsonb) TO service_role;

-- Atomic super_admin ownership transfer with embedded audit entry
CREATE OR REPLACE FUNCTION public.transfer_super_admin_ownership(p_current_admin_id uuid, p_new_admin_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target_email text;
BEGIN
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF (SELECT auth.uid()) IS NULL OR (SELECT auth.uid()) <> p_current_admin_id THEN
      RAISE EXCEPTION 'Unauthorized: Only the current super admin can transfer ownership.';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_current_admin_id AND role = 'super_admin'::public.user_role) THEN
    RAISE EXCEPTION 'Current user is not the super admin';
  END IF;

  SELECT email INTO v_target_email FROM public.profiles WHERE id = p_new_admin_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user does not exist';
  END IF;

  UPDATE public.profiles
  SET role = 'librarian'::public.user_role
  WHERE id = p_current_admin_id;

  UPDATE public.profiles
  SET role = 'super_admin'::public.user_role
  WHERE id = p_new_admin_id;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details)
  VALUES (
    p_current_admin_id,
    'system',
    NULL,
    'ownership_transferred',
    'Super admin ownership transferred from ' || p_current_admin_id::text || ' to ' || COALESCE(NULLIF(v_target_email, ''), p_new_admin_id::text),
    jsonb_build_object('from', p_current_admin_id, 'to', p_new_admin_id)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.transfer_super_admin_ownership(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_super_admin_ownership(uuid, uuid) TO service_role;

-- Atomic staff profile update (+ library_cards status sync + trigger-driven audit under p_actor_id)
CREATE OR REPLACE FUNCTION public.admin_update_profile(
  p_actor_id uuid,
  p_target_id uuid,
  p_updates jsonb
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated public.profiles;
  v_profile_status text;
  v_card_status text;
BEGIN
  PERFORM public.audit_as(p_actor_id);

  UPDATE public.profiles
  SET
    full_name   = CASE WHEN p_updates ? 'full_name'   THEN p_updates->>'full_name' ELSE full_name END,
    student_id  = CASE WHEN p_updates ? 'student_id'  THEN p_updates->>'student_id' ELSE student_id END,
    email       = CASE WHEN p_updates ? 'email'       THEN p_updates->>'email' ELSE email END,
    role        = CASE WHEN p_updates ? 'role'        THEN (p_updates->>'role')::public.user_role ELSE role END,
    status      = CASE WHEN p_updates ? 'status'      THEN p_updates->>'status' ELSE status END,
    patron_type = CASE WHEN p_updates ? 'patron_type' THEN p_updates->>'patron_type' ELSE patron_type END,
    department  = CASE WHEN p_updates ? 'department'  THEN p_updates->>'department' ELSE department END,
    permissions = CASE WHEN p_updates ? 'permissions' THEN p_updates->'permissions' ELSE permissions END,
    address     = CASE WHEN p_updates ? 'address'     THEN p_updates->>'address' ELSE address END,
    phone       = CASE WHEN p_updates ? 'phone'       THEN p_updates->>'phone' ELSE phone END,
    updated_at  = NOW()
  WHERE id = p_target_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target profile not found';
  END IF;

  IF p_updates ? 'status' AND NULLIF(p_updates->>'status', '') IS NOT NULL THEN
    v_profile_status := UPPER(p_updates->>'status');
    v_card_status := CASE v_profile_status
      WHEN 'INACTIVE' THEN 'SUSPENDED'
      WHEN 'GRADUATED' THEN 'EXPIRED'
      WHEN 'DELETED' THEN 'ARCHIVED'
      ELSE v_profile_status
    END;

    UPDATE public.library_cards
    SET status = v_card_status,
        updated_at = NOW()
    WHERE user_id = p_target_id;
  END IF;

  RETURN v_updated;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid, uuid, jsonb) TO service_role;

-- Atomic catalog spreadsheet & register import with embedded summary audit entry
DROP FUNCTION IF EXISTS public.apply_catalog_spreadsheet(jsonb, jsonb);
CREATE OR REPLACE FUNCTION public.apply_catalog_spreadsheet(
  p_books jsonb,
  p_copies jsonb,
  p_actor_id uuid DEFAULT NULL::uuid,
  p_audit_action text DEFAULT NULL::text,
  p_audit_reason text DEFAULT NULL::text,
  p_audit_details jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item jsonb;
  v_metadata jsonb;
  v_book public.books;
  v_category_name text;
  v_category_id uuid;
  v_slug text;
  v_isbn text;
  v_book_copies jsonb;
  v_books jsonb := '[]'::jsonb;
  v_copy_ids jsonb := '[]'::jsonb;
  v_all_book_ids jsonb;
  v_books_count integer;
  v_copies_count integer;
  v_reason text;
  v_details jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('catalog-spreadsheet-import', 0));
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_books) LOOP
    v_metadata := v_item->'book';
    v_isbn := upper(regexp_replace(coalesce(v_metadata->>'isbn', ''), '[[:space:]-]', '', 'g'));
    IF v_isbn <> '' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('catalog-isbn-' || v_isbn, 0));
    END IF;
    IF EXISTS (SELECT 1 FROM public.books b WHERE
      (v_isbn <> '' AND upper(regexp_replace(b.isbn, '[[:space:]-]', '', 'g')) = v_isbn)
      OR (lower(btrim(b.title)) = lower(btrim(v_metadata->>'title'))
        AND lower(btrim(b.author)) = lower(btrim(v_metadata->>'author'))
        AND lower(btrim(coalesce(b.edition, ''))) = lower(btrim(coalesce(v_metadata->>'edition', '')))
        AND coalesce(nullif(lower(btrim(b.copyright_text)), ''), b.published_year::text, '')
          = coalesce(nullif(lower(btrim(v_metadata->>'copyright_text')), ''), v_metadata->>'published_year', ''))
    ) THEN
      RAISE EXCEPTION 'A matching title was added during import. Review the spreadsheet and try again.';
    END IF;

    v_category_name := nullif(btrim(v_item->>'categoryName'), '');
    IF v_category_name IS NOT NULL THEN
      SELECT id INTO v_category_id FROM public.categories
      WHERE lower(name) = lower(v_category_name) ORDER BY id LIMIT 1;
      IF NOT FOUND THEN
        v_slug := trim(both '-' FROM regexp_replace(lower(v_category_name), '[^a-z0-9]+', '-', 'g'));
        IF v_slug = '' OR EXISTS (SELECT 1 FROM public.categories WHERE slug = v_slug) THEN
          v_slug := coalesce(nullif(v_slug, ''), 'category') || '-' || left(md5(v_category_name), 8);
        END IF;
        INSERT INTO public.categories(name, slug, is_active, description)
        VALUES (v_category_name, v_slug, true, 'Category created during batch import of books.')
        RETURNING id INTO v_category_id;
      END IF;
      v_metadata := v_metadata || jsonb_build_object('category_id', v_category_id);
    END IF;

    v_book := public.insert_catalog_book(v_metadata);
    SELECT coalesce(jsonb_agg(created.id), '[]'::jsonb) INTO v_book_copies
    FROM public.create_book_copy_batch((
      SELECT coalesce(jsonb_agg(CASE WHEN v_item ? 'copies' THEN a.value || jsonb_build_object('book_id', v_book.id)
        ELSE jsonb_build_object('book_id', v_book.id, 'acquisition', a.value) END), '[]'::jsonb)
      FROM jsonb_array_elements(coalesce(v_item->'copies', v_item->'acquisitions')) AS a
    )) AS created;
    v_books := v_books || jsonb_build_array(jsonb_build_object('id', v_book.id, 'title', v_book.title,
      'author', v_book.author, 'isbn', v_book.isbn, 'cover_url', v_book.cover_url, 'copyIds', v_book_copies));
    v_copy_ids := v_copy_ids || v_book_copies;
  END LOOP;
  SELECT v_copy_ids || coalesce(jsonb_agg(created.id), '[]'::jsonb) INTO v_copy_ids
  FROM public.create_book_copy_batch(p_copies) AS created;

  IF NULLIF(btrim(COALESCE(p_audit_action, '')), '') IS NOT NULL THEN
    v_books_count := jsonb_array_length(v_books);
    v_copies_count := jsonb_array_length(v_copy_ids);
    SELECT COALESCE(jsonb_agg(DISTINCT id_text), '[]'::jsonb) INTO v_all_book_ids
    FROM (
      SELECT b.value->>'id' AS id_text FROM jsonb_array_elements(v_books) AS b
      UNION
      SELECT c.value->>'book_id' AS id_text FROM jsonb_array_elements(p_copies) AS c
    ) ids
    WHERE id_text IS NOT NULL;

    v_reason := COALESCE(
      replace(replace(NULLIF(btrim(COALESCE(p_audit_reason, '')), ''), '{{books}}', v_books_count::text), '{{copies}}', v_copies_count::text),
      'Catalog import: ' || v_books_count || ' titles, ' || v_copies_count || ' copies.'
    );
    v_details := COALESCE(p_audit_details, '{}'::jsonb)
      || jsonb_build_object('bookIds', v_all_book_ids, 'copyIds', v_copy_ids)
      || CASE
        WHEN p_audit_action = 'register_import' THEN jsonb_build_object('titles', v_books_count, 'copies', v_copies_count)
        ELSE jsonb_build_object('imported', v_books_count, 'copiesAdded', v_copies_count)
      END;

    INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details)
    VALUES (p_actor_id, 'book', NULL, p_audit_action, v_reason, v_details);
  END IF;

  RETURN jsonb_build_object('books', v_books, 'copyIds', v_copy_ids);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.apply_catalog_spreadsheet(jsonb, jsonb, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_catalog_spreadsheet(jsonb, jsonb, uuid, text, text, jsonb) TO service_role;
