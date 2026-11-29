-- 2026-11-30: owner-approved fixes.
-- 1. auto_set_student_id: uppercase before sanitizing (FAC-RONJO.LAURON, not FAC-_____),
--    only alabang.sti.edu.ph, and leave the ID NULL on a collision so sign-up never fails.
-- 4. annual_student_reset: suspend only student patrons; faculty are not affected.
-- 5. Bring the live database in line with schema_clean_install.sql.

CREATE OR REPLACE FUNCTION public.auto_set_student_id()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_local_part TEXT;
  v_digit_match TEXT;
  v_student_id TEXT;
  v_domain TEXT;
BEGIN
  -- Only act if student_id is not already set
  IF NEW.student_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Parse email parts
  v_local_part := lower(split_part(COALESCE(NEW.email, ''), '@', 1));
  v_domain     := lower(split_part(COALESCE(NEW.email, ''), '@', 2));

  IF v_local_part = '' THEN
    RETURN NEW;
  END IF;

  -- Only school emails get an ID; anything else stays NULL (staff can set it manually).
  IF v_domain = 'alabang.sti.edu.ph' THEN
    -- Try to extract 6+ digit sequence (student number)
    v_digit_match := (regexp_match(v_local_part, '(\d{6,})'))[1];

    IF v_digit_match IS NOT NULL THEN
      -- Student: lastname.NUMBER@sti.edu.ph → STU-NUMBER
      v_student_id := 'STU-' || v_digit_match;
    ELSE
      -- Faculty/staff: no digit sequence → FAC-localpart
      v_student_id := 'FAC-' || v_local_part;
    END IF;
  END IF;

  -- Sanitize and assign
  -- Uppercase first, then sanitize, so letters are kept (FAC-RONJO.LAURON, not FAC-_____).
  IF v_student_id IS NOT NULL THEN
    v_student_id := regexp_replace(upper(v_student_id), '[^A-Z0-9._\-]', '_', 'g');
    -- Two emails can clean to the same ID. Sign-up must never fail: leave it NULL for staff to set.
    IF EXISTS (SELECT 1 FROM public.profiles WHERE student_id = v_student_id AND id IS DISTINCT FROM NEW.id) THEN
      v_student_id := NULL;
    END IF;
    NEW.student_id := v_student_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.annual_student_reset()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid()) AND status = 'ACTIVE' AND role = 'super_admin'
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Only super_admin can run annual reset';
    END IF;
  END IF;

  WITH updated_profiles AS (
    UPDATE public.profiles
    SET status = 'SUSPENDED', updated_at = NOW()
    WHERE role = 'patron' AND patron_type = 'student'
    RETURNING id
  )
  SELECT count(*)::integer INTO v_count FROM updated_profiles;

  UPDATE public.library_cards lc
  SET status = 'SUSPENDED', updated_at = NOW()
  FROM public.profiles p
  WHERE lc.user_id = p.id
    AND p.role = 'patron'
    AND p.patron_type = 'student';

  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.annual_student_reset() IS 'Suspends student patron accounts and their library cards. Faculty accounts are not affected.';

ALTER TABLE public.attendance ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.book_copies ALTER COLUMN book_id SET NOT NULL;
ALTER TABLE public.library_cards ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.notifications ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.ui_preferences ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.books ALTER COLUMN total_copies SET NOT NULL;
ALTER TABLE public.books ALTER COLUMN available_copies SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN role SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN status SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%priority%'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_priority_check
      CHECK (priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text]));
  END IF;
END $$;

-- Unused column that exists only on the live database (never in the repo schema or the code).
ALTER TABLE public.books DROP COLUMN IF EXISTS material_type;
