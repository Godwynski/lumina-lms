-- Adds the two System Configuration rows a fresh install was missing. Existing values are kept.

INSERT INTO public.system_settings (key, value, description, data_type) VALUES
('max_reservations_per_student', '3', 'Max active holds a student can have at once', 'number'),
('due_soon_reminder_days', '1', 'Days before the due date that the reminder email is sent', 'number')
ON CONFLICT (key) DO NOTHING;
