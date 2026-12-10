-- Fixed hold rules (owner request, 2026-12-10): pickup window 3 days, at most 2 active holds.
-- The app shows both as fixed values; this sets the stored values to match.
-- Undo: supabase/rollback/20261210_undo_fixed_hold_limits.sql
UPDATE public.system_settings SET value = '3', updated_at = NOW() WHERE key = 'hold_expiry_days';
UPDATE public.system_settings SET value = '2', updated_at = NOW() WHERE key = 'max_reservations_per_student';
