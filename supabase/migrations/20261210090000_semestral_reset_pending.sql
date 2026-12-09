-- Semestral reset returns student patrons to PENDING (paper v30 REQ033), not SUSPENDED.
-- They show proof of enrollment at the desk and are approved again with Verify & Approve.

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
    SET status = 'PENDING', updated_at = NOW()
    WHERE role = 'patron' AND patron_type = 'student'
    RETURNING id
  )
  SELECT count(*)::integer INTO v_count FROM updated_profiles;

  UPDATE public.library_cards lc
  SET status = 'PENDING', updated_at = NOW()
  FROM public.profiles p
  WHERE lc.user_id = p.id
    AND p.role = 'patron'
    AND p.patron_type = 'student';

  RETURN v_count;
END;
$$;
COMMENT ON FUNCTION public.annual_student_reset() IS 'Semestral reset: returns student patron accounts and their library cards to PENDING until a Librarian or Super Administrator approves them again. Faculty accounts are not affected.';
