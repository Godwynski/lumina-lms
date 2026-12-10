-- Undo 20261210160000_fixed_hold_limits.sql: back to the previous default of 3 active holds.
UPDATE public.system_settings SET value = '3', updated_at = NOW() WHERE key = 'max_reservations_per_student';
