-- Performance (2026-12-10 lag audit): Realtime postgres_changes used 91% of database time, because the
-- Realtime server re-checks RLS for every change and every subscriber. Move to Broadcast from Database,
-- evaluate is_staff()/is_manager() and the audit log rule once per query in policies, and stop
-- replicating tables to Realtime.
-- No feature, role or rule changes. Undo: supabase/rollback/20261210_undo_realtime_broadcast.sql

-- Policies: wrap the helper calls so Postgres runs them once per query (initPlan), not once per row.
DO $$
DECLARE
  p record;
  v_using text;
  v_check text;
BEGIN
  FOR p IN SELECT schemaname, tablename, policyname, qual, with_check FROM pg_policies
           WHERE schemaname IN ('public', 'storage')
             AND (coalesce(qual, '') || coalesce(with_check, '')) ~ 'is_(staff|manager)\(\)'
  LOOP
    -- Unwrap first so running this twice never nests the SELECT.
    v_using := regexp_replace(regexp_replace(p.qual, '\(\s*SELECT\s+(public\.)?is_(staff|manager)\(\)(\s+AS\s+is_(staff|manager))?\s*\)', 'is_\2()', 'g'),
                              '(public\.)?is_(staff|manager)\(\)', '(SELECT public.is_\2())', 'g');
    v_check := regexp_replace(regexp_replace(p.with_check, '\(\s*SELECT\s+(public\.)?is_(staff|manager)\(\)(\s+AS\s+is_(staff|manager))?\s*\)', 'is_\2()', 'g'),
                              '(public\.)?is_(staff|manager)\(\)', '(SELECT public.is_\2())', 'g');
    BEGIN
      EXECUTE format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename)
        || CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END
        || CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Left policy % on %.% as it was (not owner)', p.policyname, p.schemaname, p.tablename;
    END;
  END LOOP;
END $$;

-- Same rule as can_view_audit_log(), split so the audit_logs policy looks the caller up once per query
-- instead of once per row (the log only grows).
CREATE OR REPLACE FUNCTION public.audit_log_viewer_role()
 RETURNS public.user_role
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
  SELECT role FROM public.profiles WHERE id = (SELECT auth.uid()) AND status = 'ACTIVE';
$$;

CREATE OR REPLACE FUNCTION public.super_admin_ids()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
  SELECT coalesce(array_agg(id), '{}') FROM public.profiles WHERE role = 'super_admin'::public.user_role;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_log_viewer_role(), public.super_admin_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.audit_log_viewer_role(), public.super_admin_ids() TO authenticated, service_role;

DROP POLICY IF EXISTS "Managers can view permitted audit logs" ON public.audit_logs;
CREATE POLICY "Managers can view permitted audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    CASE (SELECT public.audit_log_viewer_role())
      WHEN 'super_admin'::public.user_role THEN true
      WHEN 'librarian'::public.user_role THEN admin_id IS NULL OR NOT (admin_id = ANY ((SELECT public.super_admin_ids())::uuid[]))
      ELSE false
    END
  );

-- Newest-first audit pages.
CREATE INDEX IF NOT EXISTS audit_logs_created_at_id_idx ON public.audit_logs(created_at DESC, id DESC);

-- Dashboard copy count reads indexes only (56 ms -> 9 ms measured on the live data).
CREATE INDEX IF NOT EXISTS book_copies_book_id_status_idx ON public.book_copies(book_id, status);
CREATE INDEX IF NOT EXISTS books_active_id_idx ON public.books(id) WHERE is_active;
DROP INDEX IF EXISTS public.book_copies_book_id_idx;
DROP INDEX IF EXISTS public.idx_book_copies_book_id;

-- One private message per statement, not per row, and access is checked once per channel join,
-- not per change per subscriber. Topics:
--   lumina:catalog     any signed-in user; ids, book ids, status and titles only (no user ids)
--   lumina:staff       active staff; ids, book/copy ids, user ids and status
--   lumina:user:<uid>  that user only; their own full rows (at most 50 per message)
CREATE OR REPLACE FUNCTION public.broadcast_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows_table text := CASE WHEN TG_OP = 'DELETE' THEN 'old_rows' ELSE 'new_rows' END;
  v_owner text := NULLIF(TG_ARGV[1], '');
  v_topic text;
  v_rows jsonb;
  v_user record;
BEGIN
  FOREACH v_topic IN ARRAY COALESCE(string_to_array(NULLIF(TG_ARGV[0], ''), ','), '{}') LOOP
    EXECUTE format(
      'SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
         ''id'', j->''id'', ''key'', j->''key'', ''book_id'', j->''book_id'', ''book_copy_id'', j->''book_copy_id'',
         ''status'', j->''status'', ''title'', j->''title'', ''user_id'', CASE WHEN %L = ''staff'' THEN j->''user_id'' END
       ))), ''[]''::jsonb) FROM (SELECT to_jsonb(t) AS j FROM %I t LIMIT 50) x',
      v_topic, v_rows_table) INTO v_rows;
    IF jsonb_array_length(v_rows) > 0 THEN
      PERFORM realtime.send(jsonb_build_object('op', TG_OP, 'rows', v_rows), TG_TABLE_NAME, 'lumina:' || v_topic, true);
    END IF;
  END LOOP;

  IF v_owner IS NOT NULL THEN
    FOR v_user IN EXECUTE format(
      'SELECT j->>%L AS uid, jsonb_agg(j) AS rows FROM (SELECT to_jsonb(t) AS j FROM %I t) x
        WHERE j->>%L IS NOT NULL GROUP BY 1', v_owner, v_rows_table, v_owner)
    LOOP
      PERFORM realtime.send(
        jsonb_build_object('op', TG_OP, 'rows', (SELECT jsonb_agg(r) FROM (SELECT r FROM jsonb_array_elements(v_user.rows) r LIMIT 50) s)),
        TG_TABLE_NAME, 'lumina:user:' || v_user.uid, true);
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.broadcast_change() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('books', 'catalog', ''), ('book_copies', 'catalog', ''), ('categories', 'catalog', ''),
    ('system_settings', 'catalog', ''), ('reservations', 'catalog,staff', 'user_id'),
    ('borrowing_records', 'staff', 'user_id'), ('attendance', 'staff', 'user_id'),
    ('library_cards', 'staff', 'user_id'), ('profiles', 'staff', 'id'), ('notifications', '', 'user_id')
  ) AS v(tbl, topics, owner) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS broadcast_%1$s_insert ON public.%1$I', t.tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS broadcast_%1$s_update ON public.%1$I', t.tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS broadcast_%1$s_delete ON public.%1$I', t.tbl);
    EXECUTE format('CREATE TRIGGER broadcast_%1$s_insert AFTER INSERT ON public.%1$I REFERENCING NEW TABLE AS new_rows
      FOR EACH STATEMENT EXECUTE FUNCTION public.broadcast_change(%2$L, %3$L)', t.tbl, t.topics, t.owner);
    EXECUTE format('CREATE TRIGGER broadcast_%1$s_update AFTER UPDATE ON public.%1$I REFERENCING NEW TABLE AS new_rows
      FOR EACH STATEMENT EXECUTE FUNCTION public.broadcast_change(%2$L, %3$L)', t.tbl, t.topics, t.owner);
    EXECUTE format('CREATE TRIGGER broadcast_%1$s_delete AFTER DELETE ON public.%1$I REFERENCING OLD TABLE AS old_rows
      FOR EACH STATEMENT EXECUTE FUNCTION public.broadcast_change(%2$L, %3$L)', t.tbl, t.topics, t.owner);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Lumina broadcast topics" ON realtime.messages;
CREATE POLICY "Lumina broadcast topics" ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    extension = 'broadcast' AND (
      (SELECT realtime.topic()) = 'lumina:catalog'
      OR ((SELECT realtime.topic()) = 'lumina:staff' AND (SELECT public.is_staff()))
      OR (SELECT realtime.topic()) = 'lumina:user:' || (SELECT auth.uid())::text
    )
  );

-- Nothing subscribes to postgres_changes any more.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','categories','books','book_copies','borrowing_records','reservations','system_settings','notifications','attendance'] LOOP
    IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
