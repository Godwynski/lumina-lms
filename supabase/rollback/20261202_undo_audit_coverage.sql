-- Undo 20261202180000_audit_coverage.sql. Audit entries already written are kept.
DROP TRIGGER IF EXISTS audit_books_insert ON public.books;
DROP TRIGGER IF EXISTS audit_books_update ON public.books;
DROP TRIGGER IF EXISTS audit_books_delete ON public.books;
DROP TRIGGER IF EXISTS audit_book_copies_update ON public.book_copies;
DROP TRIGGER IF EXISTS audit_book_copies_delete ON public.book_copies;
DROP TRIGGER IF EXISTS audit_categories_insert ON public.categories;
DROP TRIGGER IF EXISTS audit_categories_update ON public.categories;
DROP TRIGGER IF EXISTS audit_categories_delete ON public.categories;
DROP TRIGGER IF EXISTS audit_system_settings_insert ON public.system_settings;
DROP TRIGGER IF EXISTS audit_system_settings_update ON public.system_settings;
DROP TRIGGER IF EXISTS audit_system_settings_delete ON public.system_settings;
DROP TRIGGER IF EXISTS audit_borrowing_records_insert ON public.borrowing_records;
DROP TRIGGER IF EXISTS audit_borrowing_records_update ON public.borrowing_records;
DROP TRIGGER IF EXISTS audit_borrowing_records_delete ON public.borrowing_records;
DROP TRIGGER IF EXISTS audit_reservations_insert ON public.reservations;
DROP TRIGGER IF EXISTS audit_reservations_update ON public.reservations;
DROP TRIGGER IF EXISTS audit_reservations_delete ON public.reservations;
DROP TRIGGER IF EXISTS audit_attendance_insert ON public.attendance;
DROP TRIGGER IF EXISTS audit_attendance_update ON public.attendance;
DROP TRIGGER IF EXISTS audit_attendance_delete ON public.attendance;
DROP TRIGGER IF EXISTS audit_profiles_insert ON public.profiles;
DROP TRIGGER IF EXISTS audit_profiles_update ON public.profiles;
DROP TRIGGER IF EXISTS audit_profiles_delete ON public.profiles;
DROP TRIGGER IF EXISTS audit_library_cards_update ON public.library_cards;
DROP TRIGGER IF EXISTS audit_book_copies_insert ON public.book_copies;
DROP FUNCTION IF EXISTS public.audit_row_change();
DROP FUNCTION IF EXISTS public.audit_copies_created();

CREATE OR REPLACE FUNCTION public.catalog_import_apply_book(p_item uuid, p_lease uuid, p_data jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  i public.catalog_import_items;
  target uuid;
  v_copy_ids jsonb;
BEGIN
  SELECT * INTO i FROM public.catalog_import_items WHERE id = p_item FOR UPDATE;
  IF i.lease IS DISTINCT FROM p_lease OR i.status <> 'processing' THEN
    RAISE EXCEPTION 'Import lease expired';
  END IF;
  target := i.book_id;
  IF target IS NULL AND i.mode = 'enrich' THEN
    RAISE EXCEPTION 'Original book no longer exists';
  END IF;
  IF target IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('catalog-isbn-' || i.isbn, 0));
    SELECT id INTO target FROM public.books WHERE upper(regexp_replace(isbn, '[[:space:]-]', '', 'g')) = i.isbn LIMIT 1 FOR UPDATE;
    IF target IS NULL THEN
      IF NULLIF(p_data->>'title', '') IS NULL THEN
        RETURN NULL;
      END IF;
      INSERT INTO public.books(title, author, isbn, is_active)
      VALUES (p_data->>'title', COALESCE(p_data->>'author', ''), i.isbn, true)
      RETURNING id INTO target;
    END IF;
  END IF;
  UPDATE public.books SET
    title = COALESCE(NULLIF(title, ''), p_data->>'title', ''),
    author = COALESCE(NULLIF(author, ''), p_data->>'author', ''),
    description = COALESCE(NULLIF(description, ''), NULLIF(p_data->>'description', '')),
    dewey_decimal = COALESCE(NULLIF(dewey_decimal, ''), NULLIF(p_data->>'dewey_decimal', '')),
    published_year = COALESCE(published_year, NULLIF(p_data->>'published_year', '')::integer),
    tags = CASE WHEN COALESCE(cardinality(tags), 0) > 0 THEN tags ELSE ARRAY(SELECT jsonb_array_elements_text(COALESCE(p_data->'tags', '[]'))) END,
    updated_at = NOW()
  WHERE id = target;
  IF NOT i.copies_applied AND i.mode = 'create' THEN
    WITH created AS (
      INSERT INTO public.book_copies(book_id, status)
      SELECT target, 'AVAILABLE' FROM generate_series(1, i.requested_copies)
      RETURNING id
    )
    SELECT coalesce(jsonb_agg(id), '[]'::jsonb) INTO v_copy_ids FROM created;
    IF jsonb_array_length(v_copy_ids) > 0 THEN
      INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details)
      SELECT j.created_by, 'book_copy', NULL, 'create_isbn_import',
        'Created copies from an ISBN import',
        jsonb_build_object('bookIds', jsonb_build_array(target), 'copyIds', v_copy_ids, 'copiesCount', jsonb_array_length(v_copy_ids), 'jobId', i.job_id)
      FROM public.catalog_import_jobs j WHERE j.id = i.job_id
;
    END IF;
  END IF;
  UPDATE public.catalog_import_items
  SET book_id = target, copies_applied = true, title = (SELECT title FROM public.books WHERE id = target)
  WHERE id = i.id;
  RETURN target;
END;
$$;

CREATE OR REPLACE FUNCTION public.catalog_import_finish(
  p_item uuid,
  p_lease uuid,
  p_status text,
  p_metadata text,
  p_cover text,
  p_error text,
  p_covers jsonb,
  p_delay_ms integer,
  p_cover_url text DEFAULT NULL,
  p_expected_cover text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  i public.catalog_import_items;
BEGIN
  SELECT * INTO i FROM public.catalog_import_items WHERE id = p_item FOR UPDATE;
  IF i.lease IS DISTINCT FROM p_lease OR i.status <> 'processing' THEN
    RETURN false;
  END IF;
  IF p_cover_url IS NOT NULL THEN
    UPDATE public.books
    SET cover_url = p_cover_url, updated_at = NOW()
    WHERE id = i.book_id AND cover_url IS NOT DISTINCT FROM p_expected_cover;
    IF NOT FOUND THEN
      p_status := 'review';
      p_error := 'Cover changed during import; kept the newer value.';
    END IF;
  END IF;
  UPDATE public.catalog_import_items SET
    status = p_status,
    metadata_status = p_metadata,
    cover_status = p_cover,
    error = p_error,
    covers = p_covers,
    next_attempt_at = NOW() + make_interval(secs => greatest(0, p_delay_ms) / 1000.0),
    lease = NULL,
    lease_until = NULL
  WHERE id = i.id;
  RETURN true;
END;
$$;

DROP FUNCTION IF EXISTS public.audit_as(uuid);
