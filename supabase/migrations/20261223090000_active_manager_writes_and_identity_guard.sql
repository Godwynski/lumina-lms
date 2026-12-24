-- 1. A librarian whose account is not ACTIVE could still delete books, copies and categories and change
--    system settings through the API: these policies checked the role only. is_manager() checks both.
-- 2. A signed-in patron could change their own name, email and patron type through the API. A student
--    who became "faculty" escaped the semestral reset.
-- Undo: supabase/rollback/20261223_undo_active_manager_writes_and_identity_guard.sql
DROP POLICY IF EXISTS "Librarians can delete book_copies" ON public.book_copies;
CREATE POLICY "Librarians can delete book_copies" ON public.book_copies
  FOR DELETE TO authenticated
  USING ((SELECT public.is_manager()));

DROP POLICY IF EXISTS "Librarians can delete books" ON public.books;
CREATE POLICY "Librarians can delete books" ON public.books
  FOR DELETE TO authenticated
  USING ((SELECT public.is_manager()));

DROP POLICY IF EXISTS "Librarians can delete categories" ON public.categories;
CREATE POLICY "Librarians can delete categories" ON public.categories
  FOR DELETE TO authenticated
  USING ((SELECT public.is_manager()));

DROP POLICY IF EXISTS "Admins can insert system settings" ON public.system_settings;
CREATE POLICY "Admins can insert system settings" ON public.system_settings
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_manager()));

DROP POLICY IF EXISTS "Admins can update system settings" ON public.system_settings;
CREATE POLICY "Admins can update system settings" ON public.system_settings
  FOR UPDATE TO authenticated
  USING ((SELECT public.is_manager()))
  WITH CHECK ((SELECT public.is_manager()));

DROP POLICY IF EXISTS "Admins can delete system settings" ON public.system_settings;
CREATE POLICY "Admins can delete system settings" ON public.system_settings
  FOR DELETE TO authenticated
  USING ((SELECT public.is_manager()));

CREATE OR REPLACE FUNCTION public.fn_guard_profile_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_role public.user_role;
BEGIN
  -- The service role (server code, transfer_super_admin_ownership) and direct database sessions
  -- with no API JWT (SQL editor, cron) can update all fields. Checking current_user would not
  -- work here: in a SECURITY DEFINER trigger it is always the function owner.
  IF COALESCE((auth.jwt() ->> 'role'), '') NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  SELECT role INTO v_actor_role FROM public.profiles
  WHERE id = (SELECT auth.uid()) AND status = 'ACTIVE';

  -- There is only one super admin, so they must use the transfer flow instead
  IF OLD.id = (SELECT auth.uid()) AND OLD.role = 'super_admin'::public.user_role
     AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'The super admin cannot change their own role or status; transfer ownership instead';
  END IF;

  IF v_actor_role = 'super_admin'::public.user_role THEN
    RETURN NEW;
  END IF;

  -- Only the super admin may change roles or permissions, or edit the super admin's row
  IF OLD.role = 'super_admin'::public.user_role THEN
    RAISE EXCEPTION 'Only the super admin can edit a super admin profile';
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Cannot modify role: only the super admin can change roles';
  END IF;

  IF NEW.permissions IS DISTINCT FROM OLD.permissions THEN
    RAISE EXCEPTION 'Cannot modify permissions: only the super admin can change permissions';
  END IF;

  -- Librarians may also change status and student_id (approvals, corrections)
  IF v_actor_role = 'librarian'::public.user_role THEN
    IF OLD.role = 'librarian'::public.user_role AND OLD.id IS DISTINCT FROM (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'Cannot edit another librarian profile';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND
       (OLD.role NOT IN ('patron', 'library_staff') OR NEW.status NOT IN ('ACTIVE', 'PENDING', 'INACTIVE')) THEN
      RAISE EXCEPTION 'Cannot modify status: unauthorized status escalation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Cannot modify status: unauthorized status escalation';
  END IF;

  -- Users cannot set or change their own student_id (it is set from the school email)
  IF NEW.student_id IS DISTINCT FROM OLD.student_id THEN
    RAISE EXCEPTION 'Cannot modify student_id: it is assigned by the system or staff';
  END IF;

  -- Name and email come from the school account
  IF NEW.full_name IS DISTINCT FROM OLD.full_name OR NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Cannot modify name or email: ask the library to correct them';
  END IF;

  -- Patron type decides who the semestral reset covers, so it is only chosen on the sign-up form
  IF OLD.onboarding_completed IS TRUE AND OLD.status IS DISTINCT FROM 'PENDING'
     AND (NEW.patron_type IS DISTINCT FROM OLD.patron_type
       OR NEW.department IS DISTINCT FROM OLD.department
       OR NEW.onboarding_completed IS DISTINCT FROM OLD.onboarding_completed) THEN
    RAISE EXCEPTION 'Cannot modify patron type or program: ask the library to correct them';
  END IF;

  RETURN NEW;
END;
$$;
