-- Audit entries written by the database, in the same transaction as the change.
-- Direct writes (a user's own API token) are always recorded. Functions that write their own entry
-- run as the owner and are left alone, except for the changes nobody else records.
-- audit_as() also records the book changes of the ISBN import worker, under the person who started it.
CREATE OR REPLACE FUNCTION public.audit_as(p_actor uuid)
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  SELECT set_config('lumina.audit_actor', COALESCE(p_actor::text, 'system'), true);
$$;
REVOKE EXECUTE ON FUNCTION public.audit_as(uuid) FROM PUBLIC, anon, authenticated, service_role;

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
    WHEN v_entity = 'borrowing_record' AND 'status' = ANY (v_changed) AND v_new->>'status' = 'OVERDUE' THEN 'mark_overdue'
    WHEN v_entity = 'library_card' AND 'status' = ANY (v_changed) THEN 'update_card_status'
    ELSE 'update'
  END;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    COALESCE(auth.uid(), NULLIF(NULLIF(current_setting('lumina.audit_actor', true), ''), 'system')::uuid,
      -- A new account, or someone's own first sign-in, has no session yet.
      CASE WHEN v_action = 'account_created' THEN (v_row->>'id')::uuid END),
    v_entity, (v_row->>'id')::uuid, v_action,
    initcap(replace(v_action, '_', ' '))
      || COALESCE(': ' || COALESCE(v_row->>'title', v_row->>'full_name', v_row->>'name', v_row->>'accession_number', v_row->>'key'), ''),
    jsonb_strip_nulls(jsonb_build_object(
      'updatedFields', to_jsonb(v_changed),
      'book_id', v_row->'book_id',
      'book_copy_id', COALESCE(v_row->'book_copy_id', v_row->'copy_id'),
      'student_user_id', v_row->'user_id')),
    v_old, v_new);
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.audit_row_change() FROM PUBLIC, anon, authenticated, service_role;

-- Copies are added many at a time: one entry per statement, not one per copy.
CREATE OR REPLACE FUNCTION public.audit_copies_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details)
  SELECT auth.uid(), 'book_copy', CASE WHEN count(*) = 1 THEN (array_agg(c.id))[1] END, 'create',
    'Added ' || count(*) || CASE WHEN count(*) = 1 THEN ' copy' ELSE ' copies' END,
    jsonb_build_object('book_id', c.book_id, 'copiesCount', count(*), 'copyIds', jsonb_agg(c.id))
  FROM created c GROUP BY c.book_id;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.audit_copies_created() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER audit_books_insert AFTER INSERT ON public.books FOR EACH ROW
  WHEN (current_user = 'authenticated' OR current_setting('lumina.audit_actor', true) <> '')
  EXECUTE FUNCTION public.audit_row_change('book');
CREATE OR REPLACE TRIGGER audit_books_update AFTER UPDATE ON public.books FOR EACH ROW
  WHEN (current_user = 'authenticated' OR current_setting('lumina.audit_actor', true) <> '')
  EXECUTE FUNCTION public.audit_row_change('book');
CREATE OR REPLACE TRIGGER audit_books_delete AFTER DELETE ON public.books FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('book');
CREATE OR REPLACE TRIGGER audit_book_copies_update AFTER UPDATE ON public.book_copies FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('book_copy');
CREATE OR REPLACE TRIGGER audit_book_copies_delete AFTER DELETE ON public.book_copies FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('book_copy');
CREATE OR REPLACE TRIGGER audit_categories_insert AFTER INSERT ON public.categories FOR EACH ROW
  WHEN (current_user <> 'service_role')
  EXECUTE FUNCTION public.audit_row_change('category');
CREATE OR REPLACE TRIGGER audit_categories_update AFTER UPDATE ON public.categories FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('category');
CREATE OR REPLACE TRIGGER audit_categories_delete AFTER DELETE ON public.categories FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('category');
CREATE OR REPLACE TRIGGER audit_system_settings_insert AFTER INSERT ON public.system_settings FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('policy');
CREATE OR REPLACE TRIGGER audit_system_settings_update AFTER UPDATE ON public.system_settings FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('policy');
CREATE OR REPLACE TRIGGER audit_system_settings_delete AFTER DELETE ON public.system_settings FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('policy');
CREATE OR REPLACE TRIGGER audit_borrowing_records_insert AFTER INSERT ON public.borrowing_records FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('borrowing_record');
CREATE OR REPLACE TRIGGER audit_borrowing_records_update AFTER UPDATE ON public.borrowing_records FOR EACH ROW
  WHEN (current_user = 'authenticated' OR (NEW.status::text = 'OVERDUE' AND OLD.status IS DISTINCT FROM NEW.status))
  EXECUTE FUNCTION public.audit_row_change('borrowing_record');
CREATE OR REPLACE TRIGGER audit_borrowing_records_delete AFTER DELETE ON public.borrowing_records FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('borrowing_record');
CREATE OR REPLACE TRIGGER audit_reservations_insert AFTER INSERT ON public.reservations FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('reservation');
CREATE OR REPLACE TRIGGER audit_reservations_update AFTER UPDATE ON public.reservations FOR EACH ROW
  WHEN (current_user = 'authenticated' OR (NEW.status::text IN ('READY', 'EXPIRED') AND OLD.status IS DISTINCT FROM NEW.status))
  EXECUTE FUNCTION public.audit_row_change('reservation');
CREATE OR REPLACE TRIGGER audit_reservations_delete AFTER DELETE ON public.reservations FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('reservation');
-- The service role adds attendance only when demo data is loaded.
CREATE OR REPLACE TRIGGER audit_attendance_insert AFTER INSERT ON public.attendance FOR EACH ROW
  WHEN (current_user <> 'service_role')
  EXECUTE FUNCTION public.audit_row_change('attendance');
CREATE OR REPLACE TRIGGER audit_attendance_update AFTER UPDATE ON public.attendance FOR EACH ROW
  EXECUTE FUNCTION public.audit_row_change('attendance');
CREATE OR REPLACE TRIGGER audit_attendance_delete AFTER DELETE ON public.attendance FOR EACH ROW
  WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.audit_row_change('attendance');
CREATE OR REPLACE TRIGGER audit_profiles_insert AFTER INSERT ON public.profiles FOR EACH ROW
  EXECUTE FUNCTION public.audit_row_change('profile');
CREATE OR REPLACE TRIGGER audit_profiles_update AFTER UPDATE ON public.profiles FOR EACH ROW
  WHEN (current_user = 'authenticated' OR (current_user = 'service_role' AND NEW.student_id IS DISTINCT FROM OLD.student_id AND OLD.student_id IS NULL))
  EXECUTE FUNCTION public.audit_row_change('profile');
CREATE OR REPLACE TRIGGER audit_profiles_delete AFTER DELETE ON public.profiles FOR EACH ROW
  EXECUTE FUNCTION public.audit_row_change('profile');
CREATE OR REPLACE TRIGGER audit_library_cards_update AFTER UPDATE ON public.library_cards FOR EACH ROW
  WHEN (current_user IN ('authenticated', 'service_role') AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.card_number IS DISTINCT FROM OLD.card_number))
  EXECUTE FUNCTION public.audit_row_change('library_card');
CREATE OR REPLACE TRIGGER audit_book_copies_insert AFTER INSERT ON public.book_copies
  REFERENCING NEW TABLE AS created FOR EACH STATEMENT
  WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.audit_copies_created();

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
  PERFORM public.audit_as((SELECT created_by FROM public.catalog_import_jobs WHERE id = i.job_id));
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
    PERFORM public.audit_as((SELECT created_by FROM public.catalog_import_jobs WHERE id = i.job_id));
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
