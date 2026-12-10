-- Undo 20261210180000_realtime_broadcast.sql: back to postgres_changes.
-- Deploy the previous app build (one that uses postgres_changes) together with this.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['books','book_copies','categories','system_settings','reservations','borrowing_records','attendance','library_cards','profiles','notifications'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS broadcast_%1$s_insert ON public.%1$I', t);
    EXECUTE format('DROP TRIGGER IF EXISTS broadcast_%1$s_update ON public.%1$I', t);
    EXECUTE format('DROP TRIGGER IF EXISTS broadcast_%1$s_delete ON public.%1$I', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['profiles','categories','books','book_copies','borrowing_records','reservations','system_settings','notifications','attendance'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
DROP FUNCTION IF EXISTS public.broadcast_change();
DROP POLICY IF EXISTS "Lumina broadcast topics" ON realtime.messages;
DROP POLICY IF EXISTS "Managers can view permitted audit logs" ON public.audit_logs;
CREATE POLICY "Managers can view permitted audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.can_view_audit_log(admin_id));
DROP FUNCTION IF EXISTS public.audit_log_viewer_role();
DROP FUNCTION IF EXISTS public.super_admin_ids();
DROP INDEX IF EXISTS public.audit_logs_created_at_id_idx;
CREATE INDEX IF NOT EXISTS idx_book_copies_book_id ON public.book_copies(book_id);
DROP INDEX IF EXISTS public.book_copies_book_id_status_idx;
DROP INDEX IF EXISTS public.books_active_id_idx;
-- The (SELECT public.is_staff()) policy form is equivalent in meaning and is left in place.
