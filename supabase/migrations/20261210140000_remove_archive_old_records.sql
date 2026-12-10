-- Remove Archive Old Records (2026-12-10).
-- The owner removed the feature: the Lifecycle tool, the archive_old_logs RPC and the
-- two archive tables are dropped. Both archive tables were empty on the live database.
-- Undo: supabase/rollback/20261210_undo_remove_archive_old_records.sql

DROP FUNCTION IF EXISTS public.archive_old_logs(date);
DROP TABLE IF EXISTS public.borrowing_records_archive;
DROP TABLE IF EXISTS public.attendance_archive;
