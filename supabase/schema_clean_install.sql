-- LUMINA LMS: CLEAN INSTALL SCHEMA
-- Version: 1.2 (Unified Production-Grade Edition)
-- This file contains the complete database structure, excluding sample data.
-- Setup is ordered strictly to resolve topological dependencies, RLS constraints, and execution requirements.

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 2. CUSTOM TYPES & ENUMS
DO $$ BEGIN
    CREATE TYPE public.user_role AS ENUM ('super_admin', 'librarian', 'patron', 'library_staff');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public."BorrowStatus" AS ENUM ('ACTIVE', 'RETURNED', 'OVERDUE', 'LOST');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public."ReservationStatus" AS ENUM ('ACTIVE', 'READY', 'FULFILLED', 'CANCELLED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. SEQUENCES
CREATE SEQUENCE IF NOT EXISTS public.book_copy_qr_seq START WITH 10000;
CREATE SEQUENCE IF NOT EXISTS public.book_accession_seq START WITH 1;

-- 4. TABLES (IN TOPO-DEPENDENT ORDER)

-- Categories Table
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT UNIQUE NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Books Table
CREATE TABLE IF NOT EXISTS public.books (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    isbn TEXT,
    category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    cover_url TEXT,
    tags TEXT[] DEFAULT '{}'::text[],
    location TEXT,
    section TEXT,
    total_copies INTEGER NOT NULL DEFAULT 0,
    available_copies INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    dewey_decimal TEXT,
    description TEXT,
    published_year INTEGER,
    edition TEXT,
    publisher TEXT,
    author_number TEXT,
    copyright_text TEXT,
    -- Fiction titles are borrowed for 5 days, non-fiction for 3 (set by the librarian per title).
    is_fiction BOOLEAN NOT NULL DEFAULT FALSE,
    search_vector TSVECTOR GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(author, '')), 'B') ||
        setweight(to_tsvector('english', coalesce(isbn, '')), 'C')
    ) STORED,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT books_total_copies_check CHECK (total_copies >= 0),
    CONSTRAINT books_available_copies_check CHECK (available_copies >= 0),
    CONSTRAINT books_available_lte_total_check CHECK (available_copies <= total_copies),
    CONSTRAINT books_published_year_check CHECK (published_year IS NULL OR (published_year >= -3000 AND published_year <= 2100))
);

-- Book Copies Table
CREATE TABLE IF NOT EXISTS public.book_copies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    book_id UUID NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
    qr_string TEXT UNIQUE NOT NULL DEFAULT ('QR-'::text || nextval('public.book_copy_qr_seq'::regclass)),
    status TEXT DEFAULT 'AVAILABLE'::text CHECK (status = ANY (ARRAY['AVAILABLE'::text, 'BORROWED'::text, 'MAINTENANCE'::text, 'LOST'::text, 'RESERVED'::text])),
    condition TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    accession_number TEXT UNIQUE DEFAULT ('ACC-'::text || lpad((nextval('public.book_accession_seq'::regclass))::text, 5, '0'::text)),
    -- Empty means "same as the title".
    section TEXT,
    location TEXT,
    call_number TEXT,
    author_number TEXT,
    accession_sort BIGINT GENERATED ALWAYS AS (substring(accession_number from '[0-9]{1,12}')::bigint) STORED,
    CONSTRAINT book_copies_accession_format CHECK (accession_number ~ '^[A-Za-z0-9-]{1,20}$')
);

-- Profiles Table (Referencing auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE,
    full_name TEXT,
    avatar_url TEXT,
    role public.user_role NOT NULL DEFAULT 'patron'::public.user_role,
    patron_type TEXT NOT NULL DEFAULT 'student'::text CHECK (patron_type = ANY (ARRAY['student'::text, 'faculty'::text])),
    student_id TEXT UNIQUE,
    department TEXT,
    phone TEXT,
    address TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING'::text CHECK (status = ANY (ARRAY['PENDING'::text, 'ACTIVE'::text, 'INACTIVE'::text, 'SUSPENDED'::text, 'GRADUATED'::text, 'DELETED'::text, 'ARCHIVED'::text])),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    onboarding_completed BOOLEAN DEFAULT FALSE,
    permissions JSONB DEFAULT '{}'::jsonb
);

-- Library Cards Table
CREATE TABLE IF NOT EXISTS public.library_cards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    card_number TEXT UNIQUE NOT NULL,
    status TEXT DEFAULT 'PENDING'::text CHECK (status = ANY (ARRAY['PENDING'::text, 'ACTIVE'::text, 'SUSPENDED'::text, 'EXPIRED'::text, 'ARCHIVED'::text])),
    issued_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT library_cards_dates_check CHECK (expires_at IS NULL OR expires_at > issued_at)
);

-- Borrowing Records Table
CREATE TABLE IF NOT EXISTS public.borrowing_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL CONSTRAINT borrowing_records_user_id_fkey REFERENCES public.profiles(id) ON DELETE RESTRICT,
    book_copy_id UUID NOT NULL CONSTRAINT borrowing_records_book_copy_id_fkey REFERENCES public.book_copies(id) ON DELETE RESTRICT,
    processed_by UUID CONSTRAINT borrowing_records_processed_by_fkey REFERENCES public.profiles(id) ON DELETE SET NULL,
    borrowed_at TIMESTAMPTZ DEFAULT NOW(),
    due_date TIMESTAMPTZ NOT NULL,
    returned_at TIMESTAMPTZ,
    status public."BorrowStatus" DEFAULT 'ACTIVE'::public."BorrowStatus",
    returned_by UUID CONSTRAINT borrowing_records_returned_by_fkey REFERENCES public.profiles(id) ON DELETE SET NULL,
    reminder_sent BOOLEAN DEFAULT FALSE,
    overdue_notified BOOLEAN DEFAULT FALSE,
    fine_amount NUMERIC(10,2),
    fine_settled_at TIMESTAMPTZ,
    fine_resolution TEXT CONSTRAINT borrowing_records_fine_resolution_check CHECK (fine_resolution IN ('PAID', 'CONDONED')),
    fine_remarks TEXT,
    fine_settled_by UUID CONSTRAINT borrowing_records_fine_settled_by_fkey REFERENCES public.profiles(id) ON DELETE SET NULL,
    -- Book-condition check at borrow and at return; "Other" needs remarks.
    borrow_condition TEXT,
    borrow_condition_remarks TEXT,
    return_condition TEXT,
    return_condition_remarks TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT borrowing_records_borrow_condition_check CHECK (
      borrow_condition IS NULL
      OR (borrow_condition IN ('GOOD', 'MISSING_PAGES', 'TORN', 'OTHER')
          AND (borrow_condition <> 'OTHER' OR length(btrim(coalesce(borrow_condition_remarks, ''))) >= 3))
    ),
    CONSTRAINT borrowing_records_return_condition_check CHECK (
      return_condition IS NULL
      OR (return_condition IN ('GOOD', 'MISSING_PAGES', 'TORN', 'OTHER')
          AND (return_condition <> 'OTHER' OR length(btrim(coalesce(return_condition_remarks, ''))) >= 3))
    ),
    CONSTRAINT borrowing_records_due_date_check CHECK (due_date >= borrowed_at),
    CONSTRAINT borrowing_records_returned_at_check CHECK (returned_at IS NULL OR returned_at >= borrowed_at),
    CONSTRAINT borrowing_records_fine_settlement_pair_check CHECK (
      (fine_settled_at IS NULL AND fine_resolution IS NULL)
      OR (fine_settled_at IS NOT NULL AND fine_resolution IS NOT NULL)
    )
);

-- Borrowing Records Archive Table
CREATE TABLE IF NOT EXISTS public.borrowing_records_archive (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    book_copy_id UUID NOT NULL,
    processed_by UUID,
    borrowed_at TIMESTAMPTZ,
    due_date TIMESTAMPTZ NOT NULL,
    returned_at TIMESTAMPTZ,
    status public."BorrowStatus",
    returned_by UUID,
    reminder_sent BOOLEAN,
    overdue_notified BOOLEAN,
    fine_amount NUMERIC(10,2),
    fine_settled_at TIMESTAMPTZ,
    fine_resolution TEXT,
    fine_remarks TEXT,
    fine_settled_by UUID,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Reservations Table
CREATE TABLE IF NOT EXISTS public.reservations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL CONSTRAINT reservations_user_id_fkey REFERENCES public.profiles(id) ON DELETE CASCADE,
    book_id UUID NOT NULL CONSTRAINT reservations_book_id_fkey REFERENCES public.books(id) ON DELETE CASCADE,
    copy_id UUID CONSTRAINT reservations_copy_id_fkey REFERENCES public.book_copies(id) ON DELETE SET NULL,
    status public."ReservationStatus" DEFAULT 'ACTIVE'::public."ReservationStatus",
    queue_position INTEGER NOT NULL CHECK (queue_position > 0),
    reserved_at TIMESTAMPTZ DEFAULT NOW(),
    hold_expires_at TIMESTAMPTZ,
    fulfilled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT reservations_hold_dates_check CHECK (hold_expires_at IS NULL OR hold_expires_at >= reserved_at),
    CONSTRAINT reservations_fulfilled_dates_check CHECK (fulfilled_at IS NULL OR fulfilled_at >= reserved_at)
);

-- System Settings Table
CREATE TABLE IF NOT EXISTS public.system_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key TEXT UNIQUE NOT NULL,
    value TEXT NOT NULL,
    description TEXT,
    data_type TEXT DEFAULT 'string'::text CHECK (data_type IN ('string', 'number', 'boolean', 'json')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    updated_by UUID CONSTRAINT system_settings_updated_by_fkey REFERENCES public.profiles(id) ON DELETE SET NULL
);

-- Audit Logs Table
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID,
    entity_type TEXT NOT NULL,
    entity_id UUID,
    action TEXT NOT NULL,
    old_value JSONB,
    new_value JSONB,
    reason TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    details JSONB DEFAULT '{}'::jsonb
);

-- Idempotency Tables
CREATE TABLE IF NOT EXISTS public.borrow_idempotency (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT UNIQUE NOT NULL,
    response JSONB NOT NULL,
    request_hash TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.return_idempotency (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT UNIQUE NOT NULL,
    response JSONB NOT NULL,
    request_hash TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Notifications Table
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT DEFAULT 'SYSTEM'::text,
    priority TEXT DEFAULT 'medium'::text CHECK (priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text])),
    is_read BOOLEAN DEFAULT FALSE,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Attendance Table
CREATE TABLE IF NOT EXISTS public.attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    check_in_at TIMESTAMPTZ DEFAULT NOW(),
    check_out_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT attendance_checkout_check CHECK (check_out_at IS NULL OR check_out_at >= check_in_at)
);

-- Attendance Archive Table
CREATE TABLE IF NOT EXISTS public.attendance_archive (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    check_in_at TIMESTAMPTZ,
    check_out_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ,
    archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- UI Preferences Table
CREATE TABLE IF NOT EXISTS public.ui_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    preferences JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Catalog Import Queue Tables
CREATE TABLE IF NOT EXISTS public.catalog_import_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    label TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.catalog_import_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES public.catalog_import_jobs(id) ON DELETE CASCADE,
    isbn TEXT,
    book_id UUID REFERENCES public.books(id) ON DELETE SET NULL,
    mode TEXT NOT NULL CHECK (mode IN ('create', 'enrich')),
    requested_copies INTEGER NOT NULL DEFAULT 1 CHECK (requested_copies BETWEEN 0 AND 50),
    copies_applied BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'retry', 'complete', 'review', 'failed')),
    metadata_status TEXT NOT NULL DEFAULT 'pending' CHECK (metadata_status IN ('pending', 'complete', 'missing')),
    cover_status TEXT NOT NULL DEFAULT 'pending' CHECK (cover_status IN ('pending', 'complete', 'missing')),
    covers JSONB NOT NULL DEFAULT '[]',
    cover_source TEXT,
    title TEXT,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
    lease UUID,
    lease_until TIMESTAMPTZ,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Audit Log Records View (security_invoker preserves audit_logs RLS & role restrictions)
CREATE OR REPLACE VIEW public.audit_log_records WITH (security_invoker = true) AS
WITH linked AS (
  SELECT a.*, COALESCE(
      CASE WHEN a.entity_type IN ('book', 'books') THEN a.entity_id::text END,
      a.details->>'book_id', a.new_value->>'book_id', a.old_value->>'book_id',
      r.book_id::text, c.book_id::text
    ) AS subject_book_id,
    COALESCE(
      CASE WHEN a.entity_type IN ('profile', 'profiles') THEN a.entity_id::text END,
      a.details->>'student_user_id', a.details->>'targetUserId',
      a.new_value->>'user_id', a.old_value->>'user_id',
      borrow.user_id::text, r.user_id::text, card.user_id::text, legacy_return.user_id::text
    ) AS subject_student_id,
    COALESCE(c.id::text, a.details->>'book_copy_id', a.new_value->>'book_copy_id', a.old_value->>'book_copy_id') AS subject_copy_id,
    COALESCE(c.qr_string, a.details->>'bookQr', a.new_value->>'qr_string', a.old_value->>'qr_string') AS copy_barcode,
    c.accession_number AS copy_accession
  FROM public.audit_logs a
  LEFT JOIN public.borrowing_records borrow ON a.entity_type IN ('borrowing_record', 'borrowing_records') AND borrow.id = a.entity_id
  LEFT JOIN public.reservations r ON a.entity_type IN ('reservation', 'reservations') AND r.id = a.entity_id
  LEFT JOIN public.library_cards card ON
    (a.entity_type IN ('library_card', 'library_cards') AND card.id = a.entity_id)
    OR card.card_number = a.details->>'studentCardQr'
  LEFT JOIN public.book_copies c ON c.id::text = COALESCE(
    CASE WHEN a.entity_type IN ('book_copy', 'book_copies') THEN a.entity_id::text END,
    borrow.book_copy_id::text, r.copy_id::text, a.details->>'book_copy_id',
    a.new_value->>'book_copy_id', a.old_value->>'book_copy_id'
  ) OR (a.entity_id IS NULL AND c.qr_string = a.details->>'bookQr')
  LEFT JOIN LATERAL (
    SELECT br.user_id FROM public.borrowing_records br
    WHERE a.action = 'return' AND a.entity_id IS NULL AND br.book_copy_id = c.id
      AND br.returned_at BETWEEN a.created_at - INTERVAL '5 minutes' AND a.created_at + INTERVAL '5 minutes'
      AND NOT EXISTS (
        SELECT 1 FROM public.borrowing_records other
        WHERE other.id <> br.id AND other.book_copy_id = c.id
          AND other.returned_at BETWEEN a.created_at - INTERVAL '5 minutes' AND a.created_at + INTERVAL '5 minutes'
      )
  ) legacy_return ON true
)
SELECT linked.*,
  COALESCE(b.title, linked.details->>'bookTitle', linked.details->>'book_title',
    CASE WHEN linked.entity_type IN ('book', 'books') THEN COALESCE(linked.new_value->>'title', linked.old_value->>'title') END) AS book_title,
  b.isbn AS book_isbn,
  COALESCE(p.full_name, linked.details->>'studentName', linked.details->>'student_name',
    CASE WHEN linked.entity_type IN ('profile', 'profiles') THEN COALESCE(linked.new_value->>'full_name', linked.old_value->>'full_name') END) AS student_name,
  p.student_id AS student_number,
  p.email AS student_email,
  actor.full_name AS actor_name,
  actor.email AS actor_email
FROM linked
LEFT JOIN public.books b ON b.id::text = linked.subject_book_id
LEFT JOIN public.profiles p ON p.id::text = linked.subject_student_id
LEFT JOIN public.profiles actor ON actor.id = linked.admin_id;

GRANT SELECT ON public.audit_log_records TO authenticated;


-- 5. INDEXES & VECTOR OPTIMIZATIONS
-- Full-text search vector index
CREATE INDEX IF NOT EXISTS books_search_vector_idx ON public.books USING GIN(search_vector);

-- Super admin singleton partial unique index
CREATE UNIQUE INDEX IF NOT EXISTS one_super_admin_idx ON public.profiles(role) WHERE (role = 'super_admin'::public.user_role);

-- Mandatory Foreign Key B-Tree Indexes (prevents sequential scans on joins and parent deletes)
CREATE INDEX IF NOT EXISTS books_category_id_idx ON public.books(category_id);
CREATE INDEX IF NOT EXISTS books_title_id_idx ON public.books (title, id);
CREATE INDEX IF NOT EXISTS books_author_id_idx ON public.books (author, id);
CREATE INDEX IF NOT EXISTS books_available_copies_id_idx ON public.books (available_copies, id);
CREATE INDEX IF NOT EXISTS books_created_at_id_idx ON public.books (created_at, id);
CREATE INDEX IF NOT EXISTS book_copies_book_id_idx ON public.book_copies(book_id);
CREATE INDEX IF NOT EXISTS books_title_key_idx ON public.books (lower(btrim(title)), lower(btrim(author)));
CREATE INDEX IF NOT EXISTS books_isbn_key_idx ON public.books (upper(regexp_replace(isbn, '[[:space:]-]', '', 'g')));
-- The audit view joins on ids as text.
CREATE INDEX IF NOT EXISTS books_id_text_idx ON public.books ((id::text));
CREATE INDEX IF NOT EXISTS book_copies_id_text_idx ON public.book_copies ((id::text));
CREATE UNIQUE INDEX IF NOT EXISTS book_copies_accession_key_idx ON public.book_copies (upper(accession_number));
CREATE INDEX IF NOT EXISTS book_copies_accession_sort_idx ON public.book_copies (accession_sort, accession_number);
CREATE INDEX IF NOT EXISTS borrowing_records_user_id_idx ON public.borrowing_records(user_id);
CREATE INDEX IF NOT EXISTS borrowing_records_book_copy_id_idx ON public.borrowing_records(book_copy_id);
CREATE INDEX IF NOT EXISTS borrowing_records_processed_by_idx ON public.borrowing_records(processed_by);
CREATE INDEX IF NOT EXISTS borrowing_records_returned_by_idx ON public.borrowing_records(returned_by);
CREATE INDEX IF NOT EXISTS borrowing_records_fine_settled_by_idx ON public.borrowing_records(fine_settled_by);
CREATE INDEX IF NOT EXISTS reservations_user_id_idx ON public.reservations(user_id);
CREATE INDEX IF NOT EXISTS reservations_book_id_idx ON public.reservations(book_id);
CREATE INDEX IF NOT EXISTS reservations_copy_id_idx ON public.reservations(copy_id);
CREATE INDEX IF NOT EXISTS system_settings_updated_by_idx ON public.system_settings(updated_by);
CREATE INDEX IF NOT EXISTS notifications_user_id_idx ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS attendance_user_id_idx ON public.attendance(user_id);
CREATE INDEX IF NOT EXISTS audit_logs_admin_id_idx ON public.audit_logs(admin_id);
CREATE INDEX IF NOT EXISTS catalog_import_items_book_id_idx ON public.catalog_import_items(book_id);
CREATE INDEX IF NOT EXISTS catalog_import_jobs_created_by_idx ON public.catalog_import_jobs(created_by);

-- High-Frequency Composite & Partial Indexes
CREATE INDEX IF NOT EXISTS borrowing_records_user_status_idx ON public.borrowing_records(user_id, status);
CREATE INDEX IF NOT EXISTS borrowing_records_user_borrowed_idx ON public.borrowing_records(user_id, borrowed_at DESC);
CREATE INDEX IF NOT EXISTS borrowing_records_due_active_idx ON public.borrowing_records(due_date) WHERE status = 'ACTIVE' AND reminder_sent = false;
CREATE INDEX IF NOT EXISTS borrowing_records_overdue_unnotified_idx ON public.borrowing_records(due_date) WHERE status IN ('ACTIVE', 'OVERDUE') AND overdue_notified = false;
CREATE INDEX IF NOT EXISTS reservations_queue_idx ON public.reservations(book_id, status, queue_position, created_at);
CREATE INDEX IF NOT EXISTS reservations_user_book_status_idx ON public.reservations(user_id, book_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_user_active_idx ON public.attendance(user_id) WHERE check_out_at IS NULL;
CREATE INDEX IF NOT EXISTS attendance_checkout_cron_idx ON public.attendance(check_in_at) WHERE check_out_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON public.notifications(user_id) WHERE is_read = false;
CREATE INDEX IF NOT EXISTS catalog_import_items_pending ON public.catalog_import_items(next_attempt_at, created_at) WHERE status IN ('queued', 'retry', 'processing');
CREATE INDEX IF NOT EXISTS catalog_import_items_job ON public.catalog_import_items(job_id);
CREATE INDEX IF NOT EXISTS borrowing_records_archive_archived_at_idx ON public.borrowing_records_archive(archived_at DESC);
CREATE INDEX IF NOT EXISTS borrowing_records_archive_user_id_idx ON public.borrowing_records_archive(user_id);
CREATE INDEX IF NOT EXISTS attendance_archive_archived_at_idx ON public.attendance_archive(archived_at DESC);
CREATE INDEX IF NOT EXISTS attendance_archive_user_id_idx ON public.attendance_archive(user_id);

-- 6. TRIGGER & HELPER FUNCTIONS

-- Helper function to check if active actor is a staff role
CREATE OR REPLACE FUNCTION public.is_staff()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
    AND status = 'ACTIVE'
    AND role IN ('super_admin', 'librarian', 'library_staff')
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated, service_role;

-- Active super_admin or librarian (is_staff() also includes student assistants).
CREATE OR REPLACE FUNCTION public.is_manager()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
    AND status = 'ACTIVE'
    AND role IN ('super_admin', 'librarian')
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_manager() TO authenticated, service_role;

-- Audit log visibility: super_admin sees all; librarian sees rows whose actor is not a super_admin (null = system rows, visible)
CREATE OR REPLACE FUNCTION public.can_view_audit_log(p_actor_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role public.user_role;
BEGIN
  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = (SELECT auth.uid())
    AND status = 'ACTIVE';

  IF v_caller_role = 'super_admin'::public.user_role THEN
    RETURN TRUE;
  END IF;

  IF v_caller_role = 'librarian'::public.user_role THEN
    IF p_actor_id IS NULL THEN
      RETURN TRUE;
    END IF;
    RETURN NOT EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = p_actor_id
        AND role = 'super_admin'::public.user_role
    );
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.can_view_audit_log(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_audit_log(uuid) TO authenticated, service_role;

-- Ensures every inserted profile gets a library card (even if inserted outside handle_new_user)
CREATE OR REPLACE FUNCTION public.ensure_profile_library_card()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_card_number TEXT;
BEGIN
  v_card_number := 'LIB-' || to_char(now(), 'YYYY') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.library_cards (user_id, card_number, status, expires_at)
  VALUES (
    NEW.id,
    v_card_number,
    CASE WHEN UPPER(COALESCE(NEW.status, 'PENDING')) = 'ACTIVE' THEN 'ACTIVE' ELSE 'PENDING' END,
    now() + interval '100 years'
  )
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_profile_library_card()
  FROM PUBLIC, anon, authenticated, service_role;

-- Atomic transaction-safe ownership transfer function
CREATE OR REPLACE FUNCTION public.transfer_super_admin_ownership(p_current_admin_id uuid, p_new_admin_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
 AS $$
DECLARE
  v_target_email text;
BEGIN
  -- Verify caller is service_role OR an authenticated super_admin whose UID matches p_current_admin_id
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF (SELECT auth.uid()) IS NULL OR (SELECT auth.uid()) <> p_current_admin_id THEN
      RAISE EXCEPTION 'Unauthorized: Only the current super admin can transfer ownership.';
    END IF;
  END IF;

  -- Verify p_current_admin_id is indeed a super_admin
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_current_admin_id AND role = 'super_admin'::public.user_role) THEN
    RAISE EXCEPTION 'Current user is not the super admin';
  END IF;

  -- Verify p_new_admin_id exists
  SELECT email INTO v_target_email FROM public.profiles WHERE id = p_new_admin_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user does not exist';
  END IF;

  -- 1. Demote current super admin to librarian first to avoid transient uniqueness violation
  UPDATE public.profiles
  SET role = 'librarian'::public.user_role
  WHERE id = p_current_admin_id;

  -- 2. Promote target user to super admin
  UPDATE public.profiles
  SET role = 'super_admin'::public.user_role
  WHERE id = p_new_admin_id;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details)
  VALUES (
    p_current_admin_id,
    'system',
    NULL,
    'ownership_transferred',
    'Super admin ownership transferred from ' || p_current_admin_id::text || ' to ' || COALESCE(NULLIF(v_target_email, ''), p_new_admin_id::text),
    jsonb_build_object('from', p_current_admin_id, 'to', p_new_admin_id)
  );
END;
$$;


-- Auto student_id set based on email pattern matching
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

-- Keeps books total_copies and available_copies counts dynamically updated
CREATE OR REPLACE FUNCTION public.fn_sync_book_counts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
BEGIN
    -- Lock the title before counting so simultaneous changes to different copies stay in sync.
    IF TG_OP = 'UPDATE' THEN
        PERFORM id FROM public.books WHERE id IN (OLD.book_id, NEW.book_id) ORDER BY id FOR NO KEY UPDATE;
    ELSIF TG_OP = 'INSERT' THEN
        PERFORM id FROM public.books WHERE id = NEW.book_id FOR NO KEY UPDATE;
    ELSE
        PERFORM id FROM public.books WHERE id = OLD.book_id FOR NO KEY UPDATE;
    END IF;

    IF (TG_OP = 'DELETE') THEN
        UPDATE public.books
        SET 
            total_copies = (SELECT COUNT(*) FROM public.book_copies WHERE book_id = OLD.book_id AND coalesce(status, '') NOT IN ('SOLD', 'DONATED_OUT')),
            available_copies = (SELECT COUNT(*) FROM public.book_copies WHERE book_id = OLD.book_id AND status = 'AVAILABLE'),
            updated_at = NOW()
        WHERE id = OLD.book_id;
    ELSE
        UPDATE public.books
        SET 
            total_copies = (SELECT COUNT(*) FROM public.book_copies WHERE book_id = NEW.book_id AND coalesce(status, '') NOT IN ('SOLD', 'DONATED_OUT')),
            available_copies = (SELECT COUNT(*) FROM public.book_copies WHERE book_id = NEW.book_id AND status = 'AVAILABLE'),
            updated_at = NOW()
        WHERE id = NEW.book_id;
        
        IF (TG_OP = 'UPDATE' AND OLD.book_id <> NEW.book_id) THEN
            UPDATE public.books
            SET 
                total_copies = (SELECT COUNT(*) FROM public.book_copies WHERE book_id = OLD.book_id AND coalesce(status, '') NOT IN ('SOLD', 'DONATED_OUT')),
                available_copies = (SELECT COUNT(*) FROM public.book_copies WHERE book_id = OLD.book_id AND status = 'AVAILABLE'),
                updated_at = NOW()
            WHERE id = OLD.book_id;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

-- Closes any open attendance records from previous days automatically
CREATE OR REPLACE FUNCTION public.auto_checkout_forgotten_attendance()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_closing_raw TEXT;
  v_closing_time TIME := time '17:00:00';
BEGIN
  SELECT value
  INTO v_closing_raw
  FROM public.system_settings
  WHERE key = 'library_closing_time'
  LIMIT 1;

  IF v_closing_raw IS NOT NULL AND trim(v_closing_raw) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    v_closing_time := (trim(v_closing_raw) || ':00')::time;
  END IF;

  -- Close any open attendance records from previous days
  -- Setting checkout time to GREATEST(check_in_at, closing time Asia/Manila of that check-in day)
  UPDATE public.attendance
  SET
    check_out_at = GREATEST(
      check_in_at,
      (((check_in_at AT TIME ZONE 'Asia/Manila')::date + v_closing_time) AT TIME ZONE 'Asia/Manila')
    ),
    notes = 'No Log Out'
  WHERE
    check_out_at IS NULL
    AND (check_in_at AT TIME ZONE 'Asia/Manila')::date < (NOW() AT TIME ZONE 'Asia/Manila')::date;
END;
$$;

-- Creates user profiles & library cards automatically upon auth registration
-- The first sign-up becomes the ACTIVE super admin; everyone after defaults to student / PENDING
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  card_number_val TEXT;
  v_first BOOLEAN;
BEGIN
  IF lower(COALESCE(new.email, '')) !~ '^[^@]+@alabang\.sti\.edu\.ph$' THEN
    RAISE EXCEPTION 'Sign-up is limited to @alabang.sti.edu.ph accounts';
  END IF;

  -- Serialise sign-ups so two people can never both become the first super admin.
  PERFORM pg_advisory_xact_lock(hashtext('lumina_first_super_admin'));
  v_first := NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'super_admin'::public.user_role);

  -- Insert profile
  INSERT INTO public.profiles (id, full_name, avatar_url, email, status, role)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url',
    new.email,
    'PENDING',
    'patron'::public.user_role
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email, full_name = EXCLUDED.full_name, updated_at = NOW();

  -- Create library card with PENDING status
  card_number_val := 'LIB-' || to_char(now(), 'YYYY') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.library_cards (user_id, card_number, status, expires_at)
  VALUES (new.id, card_number_val, 'PENDING', now() + interval '100 years')
  ON CONFLICT (user_id) DO NOTHING;

  IF v_first THEN
    UPDATE public.profiles SET role = 'super_admin'::public.user_role, status = 'ACTIVE' WHERE id = new.id;
    UPDATE public.library_cards SET status = 'ACTIVE' WHERE user_id = new.id;
  END IF;

  RETURN new;
END;
$$;

-- Prevents patron/student self-promotion or status/permission escalation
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

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_audit_logs_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND COALESCE((auth.jwt() ->> 'role'), '') NOT IN ('anon', 'authenticated') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Audit logs are append-only';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_audit_logs_append_only() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.guard_audit_logs_append_only();

-- 7. TABLE TRIGGERS
CREATE OR REPLACE TRIGGER trg_auto_student_id
    BEFORE INSERT ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.auto_set_student_id();

CREATE OR REPLACE TRIGGER tr_sync_book_counts
    AFTER INSERT OR UPDATE OF status, book_id OR DELETE ON public.book_copies
    FOR EACH ROW EXECUTE FUNCTION public.fn_sync_book_counts();

CREATE OR REPLACE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE TRIGGER trg_guard_profile_updates
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_profile_updates();

CREATE OR REPLACE TRIGGER trg_ensure_profile_library_card
    AFTER INSERT ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.ensure_profile_library_card();

-- 8. ATOMIC SECURITY-DEFINER RPCs

-- Atomic reservation queue position compressor
CREATE OR REPLACE FUNCTION public.compress_reservation_queue(p_book_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
BEGIN
    WITH updated_queue AS (
        SELECT id, row_number() OVER (ORDER BY created_at ASC) as new_pos
        FROM public.reservations
        WHERE book_id = p_book_id AND status = 'ACTIVE'
    )
    UPDATE public.reservations r
    SET queue_position = u.new_pos, updated_at = NOW()
    FROM updated_queue u
    WHERE r.id = u.id AND r.queue_position IS DISTINCT FROM u.new_pos;
END;
$$;

-- Atomic transaction-safe release_copy procedure (M1)
CREATE OR REPLACE FUNCTION public.release_copy(p_copy_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_copy_status text;
  v_book_id          UUID;
  v_now              TIMESTAMPTZ := NOW();
  v_next_reservation RECORD;
  v_hold_days        INTEGER;
  v_hold_expires_at  TIMESTAMPTZ;
  v_student_name     TEXT;
  v_book_title       TEXT;
BEGIN
  -- Lock the copy and read its book_id
  SELECT bc.book_id, bc.status
  INTO v_book_id, v_copy_status
  FROM public.book_copies bc
  WHERE bc.id = p_copy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_NOT_FOUND', 'reservation_ready', false);
  END IF;

  IF v_copy_status IN ('SOLD', 'DONATED_OUT') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_RETIRED', 'reservation_ready', false);
  END IF;

  -- Serialize queue changes per book
  PERFORM pg_advisory_xact_lock(hashtextextended(v_book_id::text, 0));

  -- Find the next ACTIVE reservation in line
  SELECT r.id, r.user_id
  INTO v_next_reservation
  FROM public.reservations r
  WHERE r.book_id = v_book_id
    AND r.status  = 'ACTIVE'
  ORDER BY r.queue_position ASC, r.created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    SELECT COALESCE(MAX(NULLIF(value, '')::INTEGER), 3)
    INTO v_hold_days
    FROM public.system_settings
    WHERE key = 'hold_expiry_days';

    v_hold_days := GREATEST(COALESCE(v_hold_days, 3), 1);
    v_hold_expires_at := v_now + make_interval(days => v_hold_days);

    UPDATE public.reservations
    SET
      status          = 'READY',
      copy_id         = p_copy_id,
      fulfilled_at    = v_now,
      hold_expires_at = v_hold_expires_at,
      updated_at      = v_now
    WHERE id = v_next_reservation.id;

    UPDATE public.book_copies
    SET status = 'RESERVED', updated_at = v_now
    WHERE id = p_copy_id;

    PERFORM public.compress_reservation_queue(v_book_id);

    SELECT full_name INTO v_student_name
    FROM public.profiles
    WHERE id = v_next_reservation.user_id;

    -- Tell the patron their hold is ready (every path that promotes a hold comes through here).
    SELECT title INTO v_book_title FROM public.books WHERE id = v_book_id;
    INSERT INTO public.notifications (user_id, title, content, type, priority, metadata)
    VALUES (
      v_next_reservation.user_id,
      'Reservation Ready for Pickup',
      format('"%s" is ready for pickup. Please claim it by %s.',
             COALESCE(v_book_title, 'Your reserved book'),
             to_char(v_hold_expires_at AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY')),
      'RESERVATION',
      'high',
      jsonb_build_object('reservationId', v_next_reservation.id, 'bookId', v_book_id, 'holdExpiresAt', v_hold_expires_at)
    );

    RETURN jsonb_build_object(
      'ok',                true,
      'reservation_ready', true,
      'reservation_id',    v_next_reservation.id,
      'user_id',           v_next_reservation.user_id,
      'reserved_for',      COALESCE(v_student_name, 'Reserved Student'),
      'hold_expires_at',   v_hold_expires_at
    );
  ELSE
    UPDATE public.book_copies
    SET status = 'AVAILABLE', updated_at = v_now
    WHERE id = p_copy_id;

    PERFORM public.compress_reservation_queue(v_book_id);

    RETURN jsonb_build_object(
      'ok',                true,
      'reservation_ready', false
    );
  END IF;
END;
$$;

-- A new copy of a title with people waiting goes to the next reservation, as a returned copy does.
CREATE OR REPLACE FUNCTION public.offer_new_copy_to_queue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.reservations r WHERE r.book_id = NEW.book_id AND r.status = 'ACTIVE') THEN
    PERFORM public.release_copy(NEW.id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.offer_new_copy_to_queue() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS offer_new_copy_to_queue ON public.book_copies;
CREATE TRIGGER offer_new_copy_to_queue
  AFTER INSERT ON public.book_copies
  FOR EACH ROW WHEN (NEW.status = 'AVAILABLE')
  EXECUTE FUNCTION public.offer_new_copy_to_queue();

-- Atomic transaction-safe reservation procedure
CREATE OR REPLACE FUNCTION public.create_reservation_atomic(p_actor_id uuid, p_book_id uuid, p_target_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
    v_target_id      UUID    := COALESCE(p_target_user_id, p_actor_id);
    v_queue_pos      INTEGER;
    v_res_id         UUID;
    v_profile_status TEXT;
    v_copy_id        UUID;
    v_exp_copy_id    UUID;
    v_hold_days      INTEGER;
    v_expiry         TIMESTAMPTZ;
    v_actor_role     user_role;
    v_max_res        INTEGER;
    v_fine_rate      NUMERIC;
    v_overdue_count  INTEGER;
    v_receivable     NUMERIC;
BEGIN
    -- Authorization Enforcements:
    -- 1. Require authentication: anonymous callers are prohibited unless executed via service_role.
    IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
        IF (SELECT auth.uid()) IS NULL THEN
            RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'message', 'Authentication required.');
        END IF;

        IF p_actor_id <> (SELECT auth.uid()) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'message', 'Actor ID must match authenticated user.');
        END IF;
    END IF;

    -- 2. If reserving on behalf of another user, verify that p_actor_id has an active staff role.
    IF v_target_id <> p_actor_id THEN
        SELECT role INTO v_actor_role FROM public.profiles WHERE id = p_actor_id AND status = 'ACTIVE';
        IF v_actor_role NOT IN ('super_admin', 'librarian', 'library_staff') THEN
            RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Only library staff can reserve books on behalf of other users.');
        END IF;
    END IF;

    SELECT status INTO v_profile_status FROM public.profiles WHERE id = v_target_id;
    IF UPPER(COALESCE(v_profile_status, '')) <> 'ACTIVE' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_INACTIVE', 'message', 'Only active accounts can reserve books.');
    END IF;

    -- Archived titles are out of circulation (P3-CAT-021).
    IF EXISTS (SELECT 1 FROM public.books WHERE id = p_book_id AND is_active = false) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BOOK_ARCHIVED', 'message', 'This title is archived and cannot be reserved.');
    END IF;

    -- Same borrowing block as checkout: overdue or lost borrows and unpaid fines (GAP-033).
    SELECT COALESCE(MAX(NULLIF(value, '')::NUMERIC), 5) INTO v_fine_rate
    FROM public.system_settings WHERE key = 'overdue_fine_per_day';

    SELECT
        COUNT(*) FILTER (WHERE br.status IN ('OVERDUE', 'LOST') OR (br.status = 'ACTIVE' AND br.due_date < NOW())),
        COALESCE(SUM(CASE
            WHEN br.fine_settled_at IS NOT NULL THEN 0
            WHEN br.fine_amount IS NOT NULL THEN br.fine_amount
            WHEN br.returned_at IS NULL AND (br.status = 'OVERDUE' OR br.due_date < NOW())
                THEN GREATEST(1, ((NOW() AT TIME ZONE 'Asia/Manila')::date - (br.due_date AT TIME ZONE 'Asia/Manila')::date)) * COALESCE(v_fine_rate, 5)
            ELSE 0
        END), 0)
    INTO v_overdue_count, v_receivable
    FROM public.borrowing_records br
    WHERE br.user_id = v_target_id
      AND (br.status IN ('ACTIVE', 'OVERDUE', 'LOST') OR br.fine_settled_at IS NULL);

    IF v_overdue_count > 0 OR v_receivable > 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BORROWING_BLOCKED', 'message',
            CASE
                WHEN v_overdue_count > 0 AND v_receivable > 0 THEN
                    format('User has %s overdue book(s) and ₱%s in unpaid fines. Please settle them before borrowing more.', v_overdue_count, to_char(v_receivable, 'FM999999990.00'))
                WHEN v_overdue_count > 0 THEN
                    format('User has %s overdue book(s). Please return them before borrowing more.', v_overdue_count)
                ELSE
                    format('User has ₱%s in unpaid fines. Please settle them before borrowing more.', to_char(v_receivable, 'FM999999990.00'))
            END);
    END IF;

    -- Lock the user, then the book, so the per-user hold count below can't race
    PERFORM pg_advisory_xact_lock(hashtextextended(v_target_id::text, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended(p_book_id::text, 0));

    -- Expire old READY reservations and hand their copies to the next person in line (or AVAILABLE)
    FOR v_exp_copy_id IN
        UPDATE public.reservations
        SET status = 'EXPIRED', updated_at = NOW()
        WHERE book_id = p_book_id
          AND status = 'READY'
          AND hold_expires_at < NOW()
        RETURNING copy_id
    LOOP
        IF v_exp_copy_id IS NOT NULL THEN
            PERFORM public.release_copy(v_exp_copy_id);
        END IF;
    END LOOP;

    IF EXISTS (
        SELECT 1 FROM public.reservations
        WHERE user_id = v_target_id AND book_id = p_book_id AND status IN ('ACTIVE', 'READY')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE', 'message', 'You already have an active reservation for this book.');
    END IF;

    SELECT COALESCE(MAX(NULLIF(value, '')::INTEGER), 3) INTO v_max_res
    FROM public.system_settings WHERE key = 'max_reservations_per_student';

    IF (SELECT COUNT(*) FROM public.reservations
        WHERE user_id = v_target_id AND status IN ('ACTIVE', 'READY')) >= COALESCE(v_max_res, 3) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'RESERVATION_LIMIT', 'message', 'Reservation limit reached.');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.book_copies WHERE book_id = p_book_id
          AND status IN ('AVAILABLE', 'BORROWED', 'RESERVED')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NO_CIRCULATING_COPIES', 'message', 'This title has no copies available for circulation.');
    END IF;

    SELECT id INTO v_copy_id
    FROM public.book_copies
    WHERE book_id = p_book_id AND status = 'AVAILABLE'
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;

    IF v_copy_id IS NOT NULL THEN
        SELECT COALESCE(MAX(NULLIF(value, '')::INTEGER), 3) INTO v_hold_days
        FROM public.system_settings WHERE key = 'hold_expiry_days';

        v_hold_days := GREATEST(COALESCE(v_hold_days, 3), 1);
        v_expiry := NOW() + make_interval(days => v_hold_days);

        UPDATE public.book_copies SET status = 'RESERVED', updated_at = NOW() WHERE id = v_copy_id;

        INSERT INTO public.reservations (user_id, book_id, copy_id, queue_position, status, hold_expires_at)
        VALUES (v_target_id, p_book_id, v_copy_id, 1, 'READY', v_expiry)
        RETURNING id INTO v_res_id;

        RETURN jsonb_build_object('ok', true, 'reservation_id', v_res_id, 'status', 'READY', 'copy_id', v_copy_id, 'hold_expires_at', v_expiry);
    ELSE
        SELECT COALESCE(MAX(queue_position), 0) + 1 INTO v_queue_pos
        FROM public.reservations WHERE book_id = p_book_id AND status = 'ACTIVE';

        INSERT INTO public.reservations (user_id, book_id, queue_position, status)
        VALUES (v_target_id, p_book_id, v_queue_pos, 'ACTIVE')
        RETURNING id INTO v_res_id;

        RETURN jsonb_build_object('ok', true, 'reservation_id', v_res_id, 'status', 'ACTIVE', 'queue_position', v_queue_pos);
    END IF;
END;
$$;

-- Earliest due date among a book's current borrows. Returns only the date, so students
-- can see when a copy comes back without reading other people's borrowing rows.
CREATE OR REPLACE FUNCTION public.get_next_due_date(p_book_id uuid)
 RETURNS timestamptz
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
  SELECT MIN(br.due_date)
  FROM public.borrowing_records br
  JOIN public.book_copies bc ON bc.id = br.book_copy_id
  WHERE bc.book_id = p_book_id AND br.status IN ('ACTIVE', 'OVERDUE');
$$;

-- Atomic transaction-safe QR checkout procedure
CREATE OR REPLACE FUNCTION public.process_qr_checkout(
  p_librarian_id uuid,
  p_card_qr text,
  p_book_qr text,
  p_idempotency_key text DEFAULT NULL::text,
  p_preview_only boolean DEFAULT false,
  p_override_reason text DEFAULT NULL::text,
  p_override_meta jsonb DEFAULT NULL::jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_card              RECORD;
  v_copy              RECORD;
  v_active_borrows    INTEGER := 0;
  v_max_borrow_limit  INTEGER;
  v_borrow_days       INTEGER;
  v_fiction_days      INTEGER;
  v_nonfiction_days   INTEGER;
  v_due_date          TIMESTAMPTZ;
  v_borrowing_id      UUID;
  v_existing          JSONB;
  v_result            JSONB;
  v_res_id            UUID := NULL;
  v_request_hash      TEXT := md5(COALESCE(p_card_qr, '') || '|' || COALESCE(p_book_qr, ''));
  v_stored_hash       TEXT;
  v_trimmed_override  TEXT := NULLIF(btrim(COALESCE(p_override_reason, '')), '');
  v_overdue_count     INTEGER;
  v_receivable_total  NUMERIC;
BEGIN
  -- Idempotency check: a replayed key must carry the same card + book (QA idempotency conflict)
  IF NOT p_preview_only AND p_idempotency_key IS NOT NULL THEN
    SELECT response, request_hash INTO v_existing, v_stored_hash
    FROM public.borrow_idempotency
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_stored_hash IS NOT NULL AND v_stored_hash <> v_request_hash THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'This request key was already used for a different checkout. Please scan again.');
      END IF;
      RETURN v_existing || jsonb_build_object('idempotent', true);
    END IF;
  END IF;

  -- Resolve student card → profile
  SELECT lc.user_id, lc.card_number, lc.status as card_status, p.full_name, p.student_id, p.status as profile_status
  INTO v_card
  FROM public.library_cards lc
  JOIN public.profiles p ON p.id = lc.user_id
  WHERE lc.card_number = p_card_qr
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND', 'message', 'Library card not found.');
  END IF;

  -- Block self-checkout: a staff member cannot check out a book to themself
  IF p_librarian_id IS NOT NULL AND v_card.user_id = p_librarian_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SELF_CHECKOUT_FORBIDDEN',
      'message', 'You cannot check out a book to yourself. Another staff member must process your checkout.'
    );
  END IF;

  -- Use UPPER() for case-insensitive status check
  IF UPPER(v_card.card_status) <> 'ACTIVE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_INACTIVE', 'message', 'Library card is not active.');
  END IF;

  -- Check if the profile (account) itself is active
  IF UPPER(v_card.profile_status) <> 'ACTIVE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_INACTIVE', 'message', 'Patron account is not active.');
  END IF;

  -- Read policy settings from system_settings
  SELECT
    COALESCE(MAX(CASE WHEN key = 'max_borrow_limit'      THEN value::INTEGER END), 5),
    COALESCE(MAX(CASE WHEN key = 'borrow_period_days'      THEN value::INTEGER END), 5),
    COALESCE(MAX(CASE WHEN key = 'nonfiction_borrow_period_days' THEN value::INTEGER END), 3)
  INTO v_max_borrow_limit, v_fiction_days, v_nonfiction_days
  FROM public.system_settings
  WHERE key IN ('max_borrow_limit', 'borrow_period_days', 'nonfiction_borrow_period_days');

  -- Serialize checkouts per student so two desks can't both pass the limit check
  PERFORM pg_advisory_xact_lock(hashtextextended(v_card.user_id::text, 0));

  -- Check current borrow count (overdue borrows still count)
  SELECT COUNT(*) INTO v_active_borrows
  FROM public.borrowing_records
  WHERE user_id = v_card.user_id AND status IN ('ACTIVE', 'OVERDUE');

  IF v_active_borrows >= v_max_borrow_limit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_EXCEEDED', 'message', 'Borrow limit reached.');
  END IF;

  -- Lock + fetch the copy
  SELECT bc.id, bc.book_id, bc.status, b.title, b.is_active, b.is_fiction
  INTO v_copy
  FROM public.book_copies bc
  JOIN public.books b ON b.id = bc.book_id
  WHERE bc.qr_string = p_book_qr
  FOR UPDATE OF bc;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_NOT_FOUND', 'message', 'Book copy not found.');
  END IF;

  IF NOT COALESCE(v_copy.is_active, true) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BOOK_ARCHIVED', 'message', 'This title is archived and cannot be checked out.');
  END IF;

  -- Handle RESERVED copies
  IF v_copy.status = 'RESERVED' THEN
    SELECT r.id
    INTO v_res_id
    FROM public.reservations r
    WHERE r.copy_id   = v_copy.id
      AND r.user_id   = v_card.user_id
      AND r.status    = 'READY'
    LIMIT 1;

    IF v_res_id IS NULL THEN
      -- Reserved for someone else
      RETURN jsonb_build_object('ok', false, 'code', 'COPY_UNAVAILABLE', 'message', 'This copy is reserved for another patron.');
    END IF;
  ELSIF v_copy.status <> 'AVAILABLE' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_UNAVAILABLE', 'message', 'This copy is not available for checkout.');
  END IF;

  -- Fiction: 5 days; non-fiction: 3 days.
  v_borrow_days := CASE WHEN COALESCE(v_copy.is_fiction, false) THEN v_fiction_days ELSE v_nonfiction_days END;
  v_due_date := NOW() + make_interval(days => v_borrow_days);

  -- Preview mode: return info without committing
  IF p_preview_only THEN
    RETURN jsonb_build_object(
      'ok', true, 'preview', true,
      'student_name', v_card.full_name,
      'book_title',   v_copy.title,
      'due_date',     v_due_date,
      'is_fiction',   COALESCE(v_copy.is_fiction, false),
      'borrow_days',  v_borrow_days
    );
  END IF;

  -- Commit: mark copy as BORROWED, create borrowing record
  UPDATE public.book_copies
  SET status = 'BORROWED', updated_at = NOW()
  WHERE id = v_copy.id;

  INSERT INTO public.borrowing_records (user_id, book_copy_id, processed_by, borrowed_at, due_date, status)
  VALUES (v_card.user_id, v_copy.id, p_librarian_id, NOW(), v_due_date, 'ACTIVE')
  RETURNING id INTO v_borrowing_id;

  -- Fulfill reservation if applicable
  IF v_res_id IS NOT NULL THEN
    UPDATE public.reservations
    SET status = 'FULFILLED', fulfilled_at = NOW(), updated_at = NOW()
    WHERE id = v_res_id;
  END IF;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    p_librarian_id,
    'borrowing_record',
    v_borrowing_id,
    'checkout',
    'Checked out book ''' || v_copy.title || ''' to ' || COALESCE(v_card.full_name, 'Student') || ' (QR: ' || p_book_qr || ')',
    jsonb_build_object(
      'studentCardQr', p_card_qr,
      'bookQr', p_book_qr,
      'book_id', v_copy.book_id,
      'book_copy_id', v_copy.id,
      'student_user_id', v_card.user_id,
      'studentName', v_card.full_name,
      'bookTitle', v_copy.title
    ),
    NULL,
    jsonb_build_object('status', 'ACTIVE', 'book_qr', p_book_qr)
  );

  IF v_trimmed_override IS NOT NULL THEN
    v_overdue_count := COALESCE((p_override_meta->>'overdueCount')::integer, 0);
    v_receivable_total := COALESCE((p_override_meta->>'receivableTotal')::numeric, 0);
    INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
    VALUES (
      p_librarian_id,
      'borrowing_record',
      v_borrowing_id,
      'checkout_override',
      v_trimmed_override,
      jsonb_build_object(
        'studentCardQr', p_card_qr,
        'bookQr', p_book_qr,
        'book_id', v_copy.book_id,
        'book_copy_id', v_copy.id,
        'student_user_id', v_card.user_id,
        'studentName', v_card.full_name,
        'bookTitle', v_copy.title,
        'overdueCount', v_overdue_count,
        'receivableTotal', v_receivable_total
      ),
      jsonb_build_object(
        'blocked', true,
        'overdueCount', v_overdue_count,
        'receivableTotal', v_receivable_total
      ),
      jsonb_build_object('overridden', true, 'reason', v_trimmed_override)
    );
  END IF;

  v_result := jsonb_build_object(
    'ok',           true,
    'borrowing_id', v_borrowing_id,
    'student_name', v_card.full_name,
    'book_title',   v_copy.title,
    'due_date',     v_due_date,
      'is_fiction',   COALESCE(v_copy.is_fiction, false),
      'borrow_days',  v_borrow_days
  );

  IF p_idempotency_key IS NOT NULL THEN
    INSERT INTO public.borrow_idempotency
      (idempotency_key, response, request_hash)
    VALUES
      (p_idempotency_key, v_result, v_request_hash)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

-- Atomic transaction-safe QR return procedure
CREATE OR REPLACE FUNCTION public.process_qr_return(
  p_librarian_id uuid,
  p_book_qr text,
  p_idempotency_key text DEFAULT NULL::text,
  p_preview_only boolean DEFAULT false,
  p_settle_fine boolean DEFAULT false,
  p_resolution text DEFAULT 'PAID'::text,
  p_remarks text DEFAULT NULL::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_copy              RECORD;
  v_borrow            RECORD;
  v_borrow_id         UUID := NULL;
  v_student_user_id   UUID := NULL;
  v_student_name      TEXT := 'Student';
  v_existing          JSONB;
  v_release           JSONB;
  v_result            JSONB;
  v_now               TIMESTAMPTZ := NOW();
  v_fine_rate         NUMERIC := 5;
  v_overdue_days      INTEGER := 0;
  v_fine_amount       NUMERIC(10,2) := 0;
  v_request_hash      TEXT := md5(COALESCE(p_book_qr, ''));
  v_stored_hash       TEXT;
  v_fine_settled      BOOLEAN := false;
  v_resolution        TEXT := CASE WHEN UPPER(btrim(COALESCE(p_resolution, 'PAID'))) = 'CONDONED' THEN 'CONDONED' ELSE 'PAID' END;
  v_trimmed_remarks   TEXT := NULLIF(btrim(COALESCE(p_remarks, '')), '');
  v_res_ready         BOOLEAN := false;
  v_reserved_for      TEXT := NULL;
  v_fine_suffix       TEXT := '';
  v_details           JSONB;
BEGIN
  -- Idempotency check: a replayed key must carry the same book
  IF NOT p_preview_only AND p_idempotency_key IS NOT NULL THEN
    SELECT response, request_hash INTO v_existing, v_stored_hash
    FROM public.return_idempotency
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_stored_hash IS NOT NULL AND v_stored_hash <> v_request_hash THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'This request key was already used for a different return. Please scan again.');
      END IF;
      RETURN v_existing || jsonb_build_object('idempotent', true);
    END IF;
  END IF;

  -- Lock + fetch the copy
  SELECT bc.id, bc.status, bc.book_id, bc.qr_string, b.title
  INTO v_copy
  FROM public.book_copies bc
  JOIN public.books b ON b.id = bc.book_id
  WHERE bc.qr_string = p_book_qr
  FOR UPDATE OF bc;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'COPY_NOT_FOUND', 'message', 'Book copy not found.');
  END IF;

  -- Find the active borrowing record
  SELECT br.id, br.user_id, br.borrowed_at, br.due_date, br.status, br.fine_amount, br.fine_settled_at, p.full_name
  INTO v_borrow
  FROM public.borrowing_records br
  LEFT JOIN public.profiles p ON p.id = br.user_id
  WHERE br.book_copy_id = v_copy.id AND br.status IN ('ACTIVE', 'OVERDUE', 'LOST') AND br.returned_at IS NULL
  ORDER BY br.borrowed_at DESC
  LIMIT 1
  FOR UPDATE OF br;

  IF NOT FOUND THEN
    IF v_copy.status = 'BORROWED' THEN
      -- Auto-recover orphaned copy state
      IF p_preview_only THEN
        RETURN jsonb_build_object(
          'ok', true, 'preview', true,
          'book_title',   v_copy.title,
          'student_name', 'System Recovery (No Record)',
          'fine_amount',  0,
          'overdue_days', 0
        );
      END IF;
    ELSE
      IF v_copy.status = 'AVAILABLE' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_BORROWED', 'message', 'This book copy is already Available.');
      ELSE
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_BORROWED', 'message', 'This book copy is not borrowed (Status: ' || v_copy.status || ').');
      END IF;
    END IF;
  ELSE
    v_borrow_id := v_borrow.id;
    v_student_user_id := v_borrow.user_id;
    v_student_name := COALESCE(v_borrow.full_name, 'Student');

    SELECT COALESCE(MAX(NULLIF(value, '')::NUMERIC), 5)
    INTO v_fine_rate
    FROM public.system_settings
    WHERE key = 'overdue_fine_per_day';

    IF v_now > v_borrow.due_date OR v_borrow.status = 'OVERDUE' THEN
      v_overdue_days := GREATEST(1, ((v_now AT TIME ZONE 'Asia/Manila')::date - (v_borrow.due_date AT TIME ZONE 'Asia/Manila')::date));
      v_fine_amount := COALESCE(v_borrow.fine_amount, v_overdue_days * v_fine_rate);
    ELSE
      v_overdue_days := 0;
      v_fine_amount := COALESCE(v_borrow.fine_amount, 0);
    END IF;

    -- Preview mode
    IF p_preview_only THEN
      RETURN jsonb_build_object(
        'ok', true, 'preview', true,
        'borrowing_id', v_borrow_id,
        'book_title',   v_copy.title,
        'student_name', v_student_name,
        'borrowed_at',  v_borrow.borrowed_at,
        'due_date',     v_borrow.due_date,
        'fine_amount',  v_fine_amount,
        'overdue_days', v_overdue_days
      );
    END IF;

    v_fine_settled := COALESCE(p_settle_fine, false) AND v_fine_amount > 0 AND v_borrow.fine_settled_at IS NULL;

    IF v_fine_settled THEN
      PERFORM set_config('lumina.skip_fine_audit', '1', true);
    END IF;

    -- Mark borrow record as returned and snapshot fine amount (and settle atomically if requested)
    UPDATE public.borrowing_records
    SET status = 'RETURNED',
        returned_at = v_now,
        updated_at = v_now,
        fine_amount = v_fine_amount,
        fine_settled_at = CASE WHEN v_fine_settled THEN v_now ELSE fine_settled_at END,
        fine_resolution = CASE WHEN v_fine_settled THEN v_resolution ELSE fine_resolution END,
        fine_remarks = CASE WHEN v_fine_settled THEN v_trimmed_remarks ELSE fine_remarks END,
        fine_settled_by = CASE WHEN v_fine_settled THEN p_librarian_id ELSE fine_settled_by END
    WHERE id = v_borrow.id;
  END IF;

  -- Release copy to the next queued reservation or mark AVAILABLE
  v_release := public.release_copy(v_copy.id);
  v_res_ready := COALESCE((v_release ->> 'reservation_ready')::boolean, false);
  v_reserved_for := CASE WHEN v_res_ready THEN COALESCE(v_release ->> 'reserved_for', 'Reserved Student') ELSE NULL END;

  IF v_fine_settled THEN
    v_fine_suffix := ' — '
      || CASE WHEN v_resolution = 'CONDONED' THEN 'Condoned' ELSE 'Paid' END
      || ' PHP ' || to_char(v_fine_amount, 'FM999999990.00') || ' fine'
      || COALESCE(' — Remarks: ' || v_trimmed_remarks, '');
  END IF;

  v_details := jsonb_strip_nulls(jsonb_build_object(
    'bookQr', p_book_qr,
    'book_id', v_copy.book_id,
    'book_copy_id', v_copy.id,
    'student_user_id', v_student_user_id,
    'studentName', v_student_name,
    'bookTitle', v_copy.title,
    'reservationReady', v_res_ready,
    'fineAmount', v_fine_amount,
    'fineSettled', v_fine_settled,
    'fineResolution', CASE WHEN v_fine_settled THEN v_resolution ELSE NULL END,
    'fineRemarks', CASE WHEN v_fine_settled THEN v_trimmed_remarks ELSE NULL END
  ));

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    p_librarian_id,
    'book_copy',
    v_copy.id,
    'return',
    'Returned book ''' || v_copy.title || ''' from ' || v_student_name || ' (QR: ' || p_book_qr || ')'
      || CASE WHEN v_res_ready THEN ' — reserved for ' || v_reserved_for ELSE '' END
      || v_fine_suffix,
    v_details,
    jsonb_build_object('status', 'BORROWED'),
    jsonb_build_object('status', 'RETURNED')
  );

  IF v_res_ready THEN
    v_result := jsonb_build_object(
      'ok',                true,
      'borrowing_id',      v_borrow_id,
      'book_title',        v_copy.title,
      'returned_at',       v_now,
      'student_name',      v_student_name,
      'fine_amount',       v_fine_amount,
      'fine_settled',      v_fine_settled,
      'overdue_days',      v_overdue_days,
      'reservation_ready', true,
      'reserved_for',      v_reserved_for
    );
  ELSE
    v_result := jsonb_build_object(
      'ok',                true,
      'borrowing_id',      v_borrow_id,
      'book_title',        v_copy.title,
      'returned_at',       v_now,
      'student_name',      v_student_name,
      'fine_amount',       v_fine_amount,
      'fine_settled',      v_fine_settled,
      'overdue_days',      v_overdue_days,
      'reservation_ready', false
    );
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    INSERT INTO public.return_idempotency
      (idempotency_key, response, request_hash)
    VALUES
      (p_idempotency_key, v_result, v_request_hash)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

-- Semestral reset: student patrons go back to PENDING until they show proof of enrollment
-- (paper REQ033). Faculty accounts are not affected. No 1,000-row cap.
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

-- WP6 #10: Archive eligible completed borrowing_records and attendance rows older than p_before
CREATE OR REPLACE FUNCTION public.archive_old_logs(p_before DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_min_cutoff       DATE;
  v_cutoff           TIMESTAMPTZ;
  v_borrowing_count  INTEGER := 0;
  v_attendance_count INTEGER := 0;
BEGIN
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND status = 'ACTIVE'
        AND role = 'super_admin'::public.user_role
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Only super_admin can archive old logs';
    END IF;
  END IF;

  v_min_cutoff := ((NOW() AT TIME ZONE 'Asia/Manila')::date - INTERVAL '1 year')::date;
  IF p_before IS NULL OR p_before > v_min_cutoff THEN
    RAISE EXCEPTION 'Cutoff date must be at least 1 year old (on or before %)', v_min_cutoff;
  END IF;

  v_cutoff := (p_before::timestamp AT TIME ZONE 'Asia/Manila');

  WITH moved_attendance AS (
    DELETE FROM public.attendance a
    WHERE a.check_out_at IS NOT NULL
      AND a.check_out_at < v_cutoff
    RETURNING a.id, a.user_id, a.check_in_at, a.check_out_at, a.notes, a.created_at
  ),
  inserted_attendance AS (
    INSERT INTO public.attendance_archive (
      id, user_id, check_in_at, check_out_at, notes, created_at, archived_at
    )
    SELECT id, user_id, check_in_at, check_out_at, notes, created_at, NOW()
    FROM moved_attendance
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  ),
  moved_borrowing AS (
    DELETE FROM public.borrowing_records br
    WHERE br.status = 'RETURNED'::public."BorrowStatus"
      AND COALESCE(br.returned_at, br.borrowed_at) < v_cutoff
      AND (COALESCE(br.fine_amount, 0) <= 0 OR br.fine_settled_at IS NOT NULL)
    RETURNING
      br.id, br.user_id, br.book_copy_id, br.processed_by,
      br.borrowed_at, br.due_date, br.returned_at, br.status,
      br.returned_by, br.reminder_sent, br.overdue_notified,
      br.fine_amount, br.fine_settled_at, br.fine_resolution,
      br.fine_remarks, br.fine_settled_by, br.created_at, br.updated_at
  ),
  inserted_borrowing AS (
    INSERT INTO public.borrowing_records_archive (
      id, user_id, book_copy_id, processed_by,
      borrowed_at, due_date, returned_at, status,
      returned_by, reminder_sent, overdue_notified,
      fine_amount, fine_settled_at, fine_resolution,
      fine_remarks, fine_settled_by, created_at, updated_at, archived_at
    )
    SELECT
      id, user_id, book_copy_id, processed_by,
      borrowed_at, due_date, returned_at, status,
      returned_by, reminder_sent, overdue_notified,
      fine_amount, fine_settled_at, fine_resolution,
      fine_remarks, fine_settled_by, created_at, updated_at, NOW()
    FROM moved_borrowing
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  )
  SELECT
    (SELECT count(*)::integer FROM inserted_borrowing),
    (SELECT count(*)::integer FROM inserted_attendance)
  INTO v_borrowing_count, v_attendance_count;

  RETURN jsonb_build_object(
    'before', p_before::text,
    'borrowing_count', v_borrowing_count,
    'attendance_count', v_attendance_count,
    'total_count', v_borrowing_count + v_attendance_count
  );
END;
$$;

-- M8 & M9: Analytics summary aggregated in SQL in Asia/Manila time (no 1,000-row cap)
CREATE OR REPLACE FUNCTION public.get_analytics_summary(p_range text DEFAULT '30d')
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_now_local         timestamp := NOW() AT TIME ZONE 'Asia/Manila';
  v_group             text;
  v_start_local       timestamp;
  v_end_local         timestamp;
  v_step              interval;
  v_fmt               text;
  v_start_timestamptz timestamptz;
  v_attendance_trends jsonb;
  v_borrowing_trends  jsonb;
  v_peak_hours        jsonb;
  v_category_dist     jsonb;
  v_popular_books     jsonb;
BEGIN
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF NOT public.is_manager() THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;
  END IF;

  IF p_range = '7d' THEN
    v_group       := 'day';
    v_start_local := date_trunc('day', v_now_local) - interval '6 days';
    v_end_local   := date_trunc('day', v_now_local);
    v_step        := interval '1 day';
    v_fmt         := 'Mon DD';
  ELSIF p_range = '1y' THEN
    v_group       := 'month';
    v_start_local := date_trunc('month', v_now_local - interval '364 days');
    v_end_local   := date_trunc('month', v_now_local);
    v_step        := interval '1 month';
    v_fmt         := 'Mon YYYY';
  ELSE
    v_group       := 'day';
    v_start_local := date_trunc('day', v_now_local) - interval '29 days';
    v_end_local   := date_trunc('day', v_now_local);
    v_step        := interval '1 day';
    v_fmt         := 'Mon DD';
  END IF;

  v_start_timestamptz := v_start_local AT TIME ZONE 'Asia/Manila';

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'label', to_char(s.bucket, v_fmt),
      'count', COALESCE(c.cnt, 0)
    ) ORDER BY s.bucket
  ), '[]'::jsonb)
  INTO v_attendance_trends
  FROM generate_series(v_start_local, v_end_local, v_step) AS s(bucket)
  LEFT JOIN (
    SELECT date_trunc(v_group, check_in_at AT TIME ZONE 'Asia/Manila') AS bucket,
           count(*)::int AS cnt
    FROM public.attendance
    WHERE check_in_at >= v_start_timestamptz
    GROUP BY 1
  ) c ON c.bucket = s.bucket;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'label', to_char(s.bucket, v_fmt),
      'count', COALESCE(c.cnt, 0)
    ) ORDER BY s.bucket
  ), '[]'::jsonb)
  INTO v_borrowing_trends
  FROM generate_series(v_start_local, v_end_local, v_step) AS s(bucket)
  LEFT JOIN (
    SELECT date_trunc(v_group, borrowed_at AT TIME ZONE 'Asia/Manila') AS bucket,
           count(*)::int AS cnt
    FROM public.borrowing_records
    WHERE borrowed_at >= v_start_timestamptz
    GROUP BY 1
  ) c ON c.bucket = s.bucket;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'hour', CASE
        WHEN h.hr = 12 THEN '12 PM'
        WHEN h.hr > 12 THEN (h.hr - 12)::text || ' PM'
        ELSE h.hr::text || ' AM'
      END,
      'count', COALESCE(c.cnt, 0)
    ) ORDER BY h.hr
  ), '[]'::jsonb)
  INTO v_peak_hours
  FROM generate_series(8, 18) AS h(hr)
  LEFT JOIN (
    SELECT EXTRACT(HOUR FROM (check_in_at AT TIME ZONE 'Asia/Manila'))::int AS hr,
           count(*)::int AS cnt
    FROM public.attendance
    WHERE check_in_at >= v_start_timestamptz
      AND EXTRACT(HOUR FROM (check_in_at AT TIME ZONE 'Asia/Manila'))::int BETWEEN 8 AND 18
    GROUP BY 1
  ) c ON c.hr = h.hr;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('name', cat_name, 'value', cnt)
    ORDER BY cnt DESC, cat_name ASC
  ), '[]'::jsonb)
  INTO v_category_dist
  FROM (
    SELECT COALESCE(cat.name, 'General') AS cat_name,
           count(*)::int AS cnt
    FROM public.borrowing_records br
    LEFT JOIN public.book_copies bc ON bc.id = br.book_copy_id
    LEFT JOIN public.books b ON b.id = bc.book_id
    LEFT JOIN public.categories cat ON cat.id = b.category_id
    WHERE br.borrowed_at >= v_start_timestamptz
    GROUP BY 1
  ) t;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('id', book_id, 'title', title, 'count', cnt)
    ORDER BY cnt DESC, title ASC
  ), '[]'::jsonb)
  INTO v_popular_books
  FROM (
    SELECT b.id AS book_id,
           b.title,
           count(*)::int AS cnt
    FROM public.borrowing_records br
    JOIN public.book_copies bc ON bc.id = br.book_copy_id
    JOIN public.books b ON b.id = bc.book_id
    WHERE br.borrowed_at >= v_start_timestamptz
    GROUP BY b.id, b.title
    ORDER BY cnt DESC, b.title ASC
    LIMIT 5
  ) t;

  RETURN jsonb_build_object(
    'attendanceTrends', v_attendance_trends,
    'borrowingTrends', v_borrowing_trends,
    'categoryDistribution', v_category_dist,
    'peakHours', v_peak_hours,
    'popularBooks', v_popular_books
  );
END;
$$;

-- M8: Bulk notifications via INSERT ... SELECT (no 1,000-row cap)
CREATE OR REPLACE FUNCTION public.send_bulk_notifications_by_target(
  p_target text,
  p_title text,
  p_content text,
  p_type text DEFAULT 'SYSTEM',
  p_priority text DEFAULT 'high',
  p_metadata jsonb DEFAULT '{}'::jsonb
)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF NOT public.is_manager() THEN
      RAISE EXCEPTION 'Unauthorized';
    END IF;
  END IF;

  WITH inserted AS (
    INSERT INTO public.notifications (user_id, title, content, type, priority, metadata)
    SELECT
      p.id,
      p_title,
      p_content,
      COALESCE(p_type, 'SYSTEM'),
      COALESCE(p_priority, 'high'),
      COALESCE(p_metadata, '{}'::jsonb)
    FROM public.profiles p
    WHERE p_target = 'all'
       OR (p_target = 'students' AND p.role IN ('patron', 'library_staff'))
    RETURNING id
  )
  SELECT count(*)::integer INTO v_count FROM inserted;

  RETURN v_count;
END;
$$;

-- M23: Bulk re-activate selected users and their library cards
CREATE OR REPLACE FUNCTION public.reactivate_users_bulk(p_user_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role public.user_role;
  v_count       integer;
BEGIN
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF NOT public.is_manager() THEN
      RAISE EXCEPTION 'Unauthorized: Only super_admin or librarian can reactivate users';
    END IF;
    SELECT role INTO v_caller_role FROM public.profiles WHERE id = (SELECT auth.uid());
  ELSE
    v_caller_role := 'super_admin'::public.user_role;
  END IF;

  IF p_user_ids IS NULL OR coalesce(array_length(p_user_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  -- Cards follow only the profiles this call re-activated (librarians: students only).
  WITH updated AS (
    UPDATE public.profiles
    SET status = 'ACTIVE', updated_at = NOW()
    WHERE id = ANY(p_user_ids)
      AND (v_caller_role = 'super_admin'::public.user_role OR role = 'patron'::public.user_role)
    RETURNING id
  ), cards AS (
    UPDATE public.library_cards
    SET status = 'ACTIVE', updated_at = NOW()
    WHERE user_id IN (SELECT id FROM updated)
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_count FROM updated;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.catalog_import_enqueue(p_job uuid, p_actor uuid, p_label text, p_items jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Import requires 1–500 items';
  END IF;
  INSERT INTO public.catalog_import_jobs(id, created_by, label)
  VALUES (p_job, p_actor, p_label)
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM public.catalog_import_jobs WHERE id = p_job AND created_by IS NOT DISTINCT FROM p_actor) THEN
      RAISE EXCEPTION 'Import request belongs to another user';
    END IF;
    RETURN p_job;
  END IF;
  INSERT INTO public.catalog_import_items(job_id, isbn, book_id, mode, requested_copies, copies_applied, cover_source, title)
  SELECT p_job, x->>'isbn', NULLIF(x->>'book_id', '')::uuid, x->>'mode', COALESCE((x->>'requested_copies')::integer, 0),
    x->>'mode' = 'enrich', x->>'cover_source', x->>'title'
  FROM jsonb_array_elements(p_items) x;
  RETURN p_job;
END;
$$;

CREATE OR REPLACE FUNCTION public.catalog_import_claim()
RETURNS SETOF public.catalog_import_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  slots integer;
BEGIN
  PERFORM pg_advisory_xact_lock(80431192);
  UPDATE public.catalog_import_items
  SET status = 'failed', error = 'Worker interrupted repeatedly. Retry this item.', lease = NULL, lease_until = NULL
  WHERE status = 'processing' AND lease_until < NOW() AND attempts >= 4;

  SELECT greatest(0, 2 - count(*))::integer INTO slots
  FROM public.catalog_import_items
  WHERE status = 'processing' AND lease_until > NOW();

  RETURN QUERY
  UPDATE public.catalog_import_items i
  SET status = 'processing', attempts = i.attempts + 1, lease = gen_random_uuid(), lease_until = NOW() + INTERVAL '120 seconds'
  WHERE i.id IN (
    SELECT id FROM public.catalog_import_items
    WHERE attempts < 4
      AND ((status IN ('queued', 'retry') AND next_attempt_at <= NOW()) OR (status = 'processing' AND lease_until < NOW()))
    ORDER BY next_attempt_at, created_at
    FOR UPDATE SKIP LOCKED
    LIMIT slots
  )
  RETURNING i.*;
END;
$$;

-- Book and copies are committed together; replaying a cover never adds copies again.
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

-- 9. ROW LEVEL SECURITY (RLS) ACTIVATION
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_archive ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.borrowing_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.borrowing_records_archive ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_import_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.borrow_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ui_preferences ENABLE ROW LEVEL SECURITY;

-- 10. CONSOLIDATED RLS POLICIES

-- attendance Policies (recorded by staff only; no self check-in/out)
CREATE POLICY "Staff can insert attendance" ON public.attendance
  FOR INSERT TO authenticated
  WITH CHECK (public.is_staff());

CREATE POLICY "Attendance select policy" ON public.attendance
  FOR SELECT TO authenticated
  USING (public.is_staff() OR (SELECT auth.uid()) = user_id);

CREATE POLICY "Staff can update attendance" ON public.attendance
  FOR UPDATE TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

-- attendance_archive & borrowing_records_archive Policies (super_admin read-only)
CREATE POLICY "Super admins can view attendance archive" ON public.attendance_archive
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND status = 'ACTIVE'
        AND role = 'super_admin'::public.user_role
    )
  );

CREATE POLICY "Super admins can view borrowing archive" ON public.borrowing_records_archive
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND status = 'ACTIVE'
        AND role = 'super_admin'::public.user_role
    )
  );

-- audit_logs Policies
CREATE POLICY "Managers can view permitted audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.can_view_audit_log(admin_id));

-- book_copies Policies
CREATE POLICY "Librarians can delete book_copies" ON public.book_copies
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid()) AND profiles.role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)));

-- Writes are librarian/super_admin only; student assistants go through the circulation RPCs
CREATE POLICY "Librarians can insert book_copies" ON public.book_copies
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager());

-- Signed-in users only: anon must not read QR strings (GAP-027)
CREATE POLICY "Book copies are viewable by signed-in users" ON public.book_copies
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Librarians can update book_copies" ON public.book_copies
  FOR UPDATE TO authenticated
  USING (public.is_manager())
  WITH CHECK (public.is_manager());

-- books Policies
CREATE POLICY "Librarians can delete books" ON public.books
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid()) AND profiles.role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)));

CREATE POLICY "Librarians can insert books" ON public.books
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager());

-- Inline the active-staff check instead of calling public.is_staff() because
-- EXECUTE on is_staff() is revoked from anon; referencing it in a TO public
-- policy raises permission-denied errors on anonymous catalog queries.
CREATE POLICY "Books select policy" ON public.books
  FOR SELECT TO public
  USING (
    is_active = true
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND status = 'ACTIVE'
        AND role IN (
          'super_admin'::public.user_role,
          'librarian'::public.user_role,
          'library_staff'::public.user_role
        )
    )
  );

CREATE POLICY "Librarians can update books" ON public.books
  FOR UPDATE TO authenticated
  USING (public.is_manager())
  WITH CHECK (public.is_manager());

-- borrowing_records Policies
CREATE POLICY "Librarians can insert borrowing records" ON public.borrowing_records
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager());

CREATE POLICY "Borrowing records select policy" ON public.borrowing_records
  FOR SELECT TO authenticated
  USING (public.is_staff() OR (SELECT auth.uid()) = user_id);

-- catalog_import_jobs & catalog_import_items Policies
CREATE POLICY "import_staff_read" ON public.catalog_import_jobs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)
        AND status = 'ACTIVE'
    )
  );

CREATE POLICY "import_staff_read" ON public.catalog_import_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)
        AND status = 'ACTIVE'
    )
  );

CREATE POLICY "Librarians can update borrowing records" ON public.borrowing_records
  FOR UPDATE TO authenticated
  USING (public.is_manager())
  WITH CHECK (public.is_manager());

-- categories Policies
CREATE POLICY "Librarians can delete categories" ON public.categories
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = (SELECT auth.uid()) AND profiles.role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)));

CREATE POLICY "Librarians can insert categories" ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager());

CREATE POLICY "Categories are viewable by everyone" ON public.categories
  FOR SELECT TO public
  USING (true);

CREATE POLICY "Librarians can update categories" ON public.categories
  FOR UPDATE TO authenticated
  USING (public.is_manager())
  WITH CHECK (public.is_manager());

-- borrow_idempotency Policies
CREATE POLICY "Staff can manage borrow idempotency" ON public.borrow_idempotency
  FOR ALL TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

-- library_cards Policies
CREATE POLICY "Library cards select policy" ON public.library_cards
  FOR SELECT TO authenticated
  USING (public.is_staff() OR (SELECT auth.uid()) = user_id);

-- notifications Policies
CREATE POLICY "Users can view own notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update own notifications" ON public.notifications
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete own notifications" ON public.notifications
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- profiles Policies
CREATE POLICY "Users can view own profile, staff can view all" ON public.profiles
  FOR SELECT TO authenticated
  USING ((id = (SELECT auth.uid())) OR public.is_staff());

-- Use public.is_manager() (SECURITY DEFINER) so updating profiles never recurses into SELECT policies.
CREATE POLICY "Profiles update policy" ON public.profiles
  FOR UPDATE TO authenticated
  USING (((SELECT auth.uid()) = id) OR public.is_manager())
  WITH CHECK (((SELECT auth.uid()) = id) OR public.is_manager());

-- reservations Policies
CREATE POLICY "Reservations select policy" ON public.reservations
  FOR SELECT TO authenticated
  USING (public.is_staff() OR (SELECT auth.uid()) = user_id);

CREATE POLICY "Librarians can insert reservations" ON public.reservations
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager());

CREATE POLICY "Librarians can update reservations" ON public.reservations
  FOR UPDATE TO authenticated
  USING (public.is_manager())
  WITH CHECK (public.is_manager());

CREATE POLICY "Librarians can delete reservations" ON public.reservations
  FOR DELETE TO authenticated
  USING (public.is_manager());

-- return_idempotency Policies
CREATE POLICY "Staff can manage return idempotency" ON public.return_idempotency
  FOR ALL TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

-- system_settings Policies
CREATE POLICY "System settings are viewable by signed-in users" ON public.system_settings
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Admins can insert system settings" ON public.system_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
      AND role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)
    )
  );

CREATE POLICY "Admins can update system settings" ON public.system_settings
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
      AND role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
      AND role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)
    )
  );

CREATE POLICY "Admins can delete system settings" ON public.system_settings
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = (SELECT auth.uid())
      AND role IN ('super_admin'::public.user_role, 'librarian'::public.user_role)
    )
  );

-- ui_preferences Policies
CREATE POLICY "Users can insert own preferences" ON public.ui_preferences
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can view own preferences" ON public.ui_preferences
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update own preferences" ON public.ui_preferences
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete own preferences" ON public.ui_preferences
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 11. SENSITIVE PRIVILEGE REVOCATIONS (REST/CLIENT-SIDE PROTECTION)
REVOKE EXECUTE ON FUNCTION public.process_qr_checkout(uuid, text, text, text, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_qr_checkout(uuid, text, text, text, boolean, text, jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public.process_qr_return(uuid, text, text, boolean, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_qr_return(uuid, text, text, boolean, boolean, text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.compress_reservation_queue(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.auto_checkout_forgotten_attendance() FROM PUBLIC, anon, authenticated;

-- Trigger functions revoked from direct execution
REVOKE EXECUTE ON FUNCTION public.auto_set_student_id() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_sync_book_counts() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_guard_profile_updates() FROM PUBLIC, anon, authenticated;

-- Administrative RPCs revoked from public/anon
REVOKE EXECUTE ON FUNCTION public.transfer_super_admin_ownership(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_super_admin_ownership(uuid, uuid) TO service_role;

-- Reservation RPC revoked from public/anon, granted to authenticated
REVOKE EXECUTE ON FUNCTION public.create_reservation_atomic(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_reservation_atomic(uuid, uuid, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.get_next_due_date(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_next_due_date(uuid) TO authenticated, service_role;

-- No role check inside: only the server (service role) and other SECURITY DEFINER functions call it.
REVOKE EXECUTE ON FUNCTION public.release_copy(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_copy(uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.annual_student_reset() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.annual_student_reset() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.archive_old_logs(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_old_logs(date) TO authenticated, service_role;

REVOKE ALL ON public.borrowing_records_archive, public.attendance_archive FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.borrowing_records_archive, public.attendance_archive TO authenticated;
GRANT ALL ON public.borrowing_records_archive, public.attendance_archive TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_analytics_summary(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_analytics_summary(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.send_bulk_notifications_by_target(text, text, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_bulk_notifications_by_target(text, text, text, text, text, jsonb) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.reactivate_users_bulk(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivate_users_bulk(uuid[]) TO authenticated, service_role;

-- Catalog import queue tables and worker RPCs
REVOKE ALL ON public.catalog_import_jobs, public.catalog_import_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.catalog_import_jobs, public.catalog_import_items TO authenticated;
GRANT ALL ON public.catalog_import_jobs, public.catalog_import_items TO service_role;

REVOKE EXECUTE ON FUNCTION public.catalog_import_enqueue(uuid, uuid, text, jsonb), public.catalog_import_claim(), public.catalog_import_apply_book(uuid, uuid, jsonb), public.catalog_import_finish(uuid, uuid, text, text, text, text, jsonb, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_import_enqueue(uuid, uuid, text, jsonb), public.catalog_import_claim(), public.catalog_import_apply_book(uuid, uuid, jsonb), public.catalog_import_finish(uuid, uuid, text, text, text, text, jsonb, integer, text, text) TO service_role;

-- 12. DEFAULT SYSTEM SETTINGS SEED VALUES
INSERT INTO public.system_settings (key, value, description, data_type) VALUES
('max_borrow_limit', '2', 'Max books a student can borrow at once', 'number'),
('borrow_period_days', '5', 'Borrowing duration in days for fiction titles', 'number'),
('nonfiction_borrow_period_days', '3', 'Borrowing duration in days for non-fiction titles', 'number'),
('hold_expiry_days', '3', 'Days a student has to pick up a reserved book', 'number'),
('overdue_fine_per_day', '5', 'Daily overdue penalty in PHP', 'number'),
('max_reservations_per_student', '3', 'Max active holds a student can have at once', 'number'),
('due_soon_reminder_days', '1', 'Days before the due date that the reminder email is sent', 'number'),
('library_closing_time', '17:00', 'Daily library closing time (24h HH:MM, Asia/Manila) used to close forgotten check-outs', 'string')
ON CONFLICT (key) DO NOTHING;


-- 13. STORAGE BUCKETS CONFIGURATION & STORAGE POLICIES
-- Setup default storage buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES 
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  -- Private: the QR images are the library cards; the app serves them with signed URLs.
  ('library-cards', 'library-cards', false, 10000000, ARRAY['image/png', 'image/jpeg', 'image/webp']),
  ('book-covers', 'book-covers', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Enable RLS on storage.objects
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- Avatar Policies
CREATE POLICY "Avatar User Insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK ((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = ((SELECT auth.uid())::text)));

CREATE POLICY "Avatar User Update" ON storage.objects
  FOR UPDATE TO authenticated
  USING ((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = ((SELECT auth.uid())::text)))
  WITH CHECK ((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = ((SELECT auth.uid())::text)));

CREATE POLICY "Avatar User Delete" ON storage.objects
  FOR DELETE TO authenticated
  USING ((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = ((SELECT auth.uid())::text)));

-- Book Cover Policies (Restricted to Staff)
CREATE POLICY "Staff insert book covers" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'book-covers'::text AND public.is_staff());

CREATE POLICY "Staff update book covers" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'book-covers'::text AND public.is_staff())
  WITH CHECK (bucket_id = 'book-covers'::text AND public.is_staff());

CREATE POLICY "Staff delete book covers" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'book-covers'::text AND public.is_staff());

-- Public Read access for public buckets (library-cards excluded to protect student PII)
CREATE POLICY "Public Read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id IN ('avatars', 'book-covers'));

-- Library Cards Privacy Policy (Only staff or card owner can view)
CREATE POLICY "Authorized view library cards" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'library-cards'::text AND (
      public.is_staff() OR
      (storage.foldername(name))[1] = ((SELECT auth.uid())::text) OR
      EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = (SELECT auth.uid())
        AND (
          name LIKE '%' || UPPER(REPLACE(student_id, '-', '_')) || '%' OR
          name LIKE '%' || UPPER(student_id) || '%' OR
          name LIKE '%' || ((SELECT auth.uid())::text) || '%'
        )
      )
    )
  );

-- Staff manage library cards in storage
CREATE POLICY "Staff manage library card assets" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'library-cards'::text AND public.is_staff())
  WITH CHECK (bucket_id = 'library-cards'::text AND public.is_staff());


-- 5. Enable Supabase Realtime Replication
ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
ALTER PUBLICATION supabase_realtime ADD TABLE public.categories;
ALTER PUBLICATION supabase_realtime ADD TABLE public.books;
ALTER PUBLICATION supabase_realtime ADD TABLE public.book_copies;
ALTER PUBLICATION supabase_realtime ADD TABLE public.borrowing_records;
ALTER PUBLICATION supabase_realtime ADD TABLE public.reservations;
ALTER PUBLICATION supabase_realtime ADD TABLE public.system_settings;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance;



-- 6. RPC: High-Performance Unified Borrowing History & Timeline Search
DROP FUNCTION IF EXISTS public.get_borrowing_history_v2(uuid, integer, integer, text, text);
DROP FUNCTION IF EXISTS public.get_borrowing_history_v2(uuid, integer, integer, text, text, text);
DROP FUNCTION IF EXISTS public.get_borrowing_history_v2(uuid, int, int, text, text, text, text);
CREATE OR REPLACE FUNCTION public.get_borrowing_history_v2(
  p_user_id uuid DEFAULT NULL,
  p_page int DEFAULT 1,
  p_page_size int DEFAULT 10,
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_resolution text DEFAULT NULL,
  p_sort text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  book_copy_id uuid,
  user_id uuid,
  status public."BorrowStatus",
  borrowed_at timestamptz,
  due_date timestamptz,
  returned_at timestamptz,
  book_id uuid,
  book_title text,
  book_author text,
  book_cover_url text,
  book_isbn text,
  copy_qr text,
  copy_accession text,
  profile_id uuid,
  profile_name text,
  profile_email text,
  profile_student_id text,
  fine_amount numeric,
  fine_settled_at timestamptz,
  fine_resolution text,
  fine_remarks text,
  fine_settled_by uuid,
  borrow_condition text,
  borrow_condition_remarks text,
  return_condition text,
  return_condition_remarks text,
  total_count bigint
) 
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_offset int := (p_page - 1) * p_page_size;
  v_norm_status public."BorrowStatus" := NULL;
  v_fine_rate numeric := 5;
BEGIN
  -- Restrict unauthorized/patron access to their own records only
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF (SELECT auth.uid()) IS NULL THEN
      RETURN;
    END IF;
    IF NOT public.is_staff() THEN
      p_user_id := (SELECT auth.uid());
    END IF;
  END IF;

  SELECT COALESCE(MAX(NULLIF(value, '')::numeric), 5)
  INTO v_fine_rate
  FROM public.system_settings
  WHERE key = 'overdue_fine_per_day';

  IF p_status IS NOT NULL AND p_status != 'all' AND p_status != '' THEN
    BEGIN
      v_norm_status := UPPER(p_status)::public."BorrowStatus";
    EXCEPTION WHEN OTHERS THEN
      v_norm_status := NULL;
    END;
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT 
      br.id,
      br.book_copy_id,
      br.user_id,
      br.status,
      br.borrowed_at,
      br.due_date,
      br.returned_at,
      b.id AS book_id,
      b.title AS book_title,
      b.author AS book_author,
      b.cover_url AS book_cover_url,
      b.isbn AS book_isbn,
      bc.qr_string AS copy_qr,
      bc.accession_number AS copy_accession,
      p.id AS profile_id,
      p.full_name AS profile_name,
      p.email AS profile_email,
      p.student_id AS profile_student_id,
      CASE
        WHEN br.fine_amount IS NOT NULL THEN br.fine_amount
        WHEN br.returned_at IS NULL AND (NOW() > br.due_date OR br.status = 'OVERDUE')
          THEN GREATEST(1, ((NOW() AT TIME ZONE 'Asia/Manila')::date - (br.due_date AT TIME ZONE 'Asia/Manila')::date)) * v_fine_rate
        ELSE 0
      END::numeric(10,2) AS fine_amount,
      br.fine_settled_at,
      br.fine_resolution,
      br.fine_remarks,
      br.fine_settled_by,
      br.borrow_condition,
      br.borrow_condition_remarks,
      br.return_condition,
      br.return_condition_remarks
    FROM borrowing_records br
    JOIN book_copies bc ON br.book_copy_id = bc.id
    JOIN books b ON bc.book_id = b.id
    LEFT JOIN profiles p ON br.user_id = p.id
    WHERE (p_user_id IS NULL OR br.user_id = p_user_id)
      AND (
        p_status IS NULL OR p_status = '' OR LOWER(p_status) = 'all'
        OR (UPPER(p_status) = 'ACTIVE' AND br.status = 'ACTIVE' AND br.due_date >= NOW())
        OR (UPPER(p_status) = 'OVERDUE' AND (
          br.status = 'OVERDUE'
          OR (br.status = 'ACTIVE' AND br.due_date < NOW())
          OR (br.status = 'RETURNED' AND COALESCE(br.fine_amount, 0) > 0 AND br.fine_settled_at IS NULL)
        ))
        OR (UPPER(p_status) = 'CURRENT' AND (
          br.status IN ('ACTIVE', 'OVERDUE')
          OR (br.status = 'RETURNED' AND COALESCE(br.fine_amount, 0) > 0 AND br.fine_settled_at IS NULL)
        ))
        OR (UPPER(p_status) = 'RETURNED' AND br.status = 'RETURNED' AND (COALESCE(br.fine_amount, 0) = 0 OR br.fine_settled_at IS NOT NULL))
        OR (UPPER(p_status) = 'SETTLED' AND COALESCE(br.fine_amount, 0) > 0 AND br.fine_settled_at IS NOT NULL)
        OR (v_norm_status IS NOT NULL AND UPPER(p_status) NOT IN ('ACTIVE', 'OVERDUE', 'CURRENT', 'RETURNED', 'SETTLED') AND br.status = v_norm_status)
      )
      AND (
        p_resolution IS NULL OR p_resolution = '' OR LOWER(p_resolution) = 'all'
        OR br.fine_resolution = UPPER(p_resolution)
      )
      AND (
        p_search IS NULL OR p_search = '' OR (
          -- Borrower
          p.full_name ILIKE '%' || p_search || '%'
          OR p.student_id ILIKE '%' || p_search || '%'
          OR p.email ILIKE '%' || p_search || '%'
          -- Book
          OR b.title ILIKE '%' || p_search || '%'
          OR b.author ILIKE '%' || p_search || '%'
          OR b.isbn ILIKE '%' || p_search || '%'
          -- Copy / Barcode
          OR bc.qr_string ILIKE '%' || p_search || '%'
          OR bc.accession_number ILIKE '%' || p_search || '%'
          -- Status
          OR br.status::text ILIKE '%' || p_search || '%'
          -- Timeline: Borrowed (Local & UTC, full month & short month)
          OR to_char(br.borrowed_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD FMMonth FMDD, YYYY FMMon FMDD, YYYY FMDD Dy') ILIKE '%' || p_search || '%'
          OR to_char(br.borrowed_at, 'YYYY-MM-DD FMMonth FMDD, YYYY FMMon FMDD, YYYY FMDD Dy') ILIKE '%' || p_search || '%'
          -- Timeline: Due Date (Local & UTC)
          OR to_char(br.due_date AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD FMMonth FMDD, YYYY FMMon FMDD, YYYY FMDD Dy') ILIKE '%' || p_search || '%'
          OR to_char(br.due_date, 'YYYY-MM-DD FMMonth FMDD, YYYY FMMon FMDD, YYYY FMDD Dy') ILIKE '%' || p_search || '%'
          -- Timeline: Returned Date (Local & UTC)
          OR (br.returned_at IS NOT NULL AND (
            to_char(br.returned_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD FMMonth FMDD, YYYY FMMon FMDD, YYYY FMDD Dy') ILIKE '%' || p_search || '%'
            OR to_char(br.returned_at, 'YYYY-MM-DD FMMonth FMDD, YYYY FMMon FMDD, YYYY FMDD Dy') ILIKE '%' || p_search || '%'
          ))
        )
      )
  )
  SELECT 
    f.id,
    f.book_copy_id,
    f.user_id,
    f.status,
    f.borrowed_at,
    f.due_date,
    f.returned_at,
    f.book_id,
    f.book_title,
    f.book_author,
    f.book_cover_url,
    f.book_isbn,
    f.copy_qr,
    f.copy_accession,
    f.profile_id,
    f.profile_name,
    f.profile_email,
    f.profile_student_id,
    f.fine_amount,
    f.fine_settled_at,
    f.fine_resolution,
    f.fine_remarks,
    f.fine_settled_by,
    f.borrow_condition,
    f.borrow_condition_remarks,
    f.return_condition,
    f.return_condition_remarks,
    COUNT(*) OVER() AS total_count
  FROM filtered f
  ORDER BY
    -- Column sorting from the history table (P4-HIS-005); unknown values fall through to the default order
    CASE WHEN p_sort = 'borrowed_asc' THEN f.borrowed_at END ASC,
    CASE WHEN p_sort = 'borrowed_desc' THEN f.borrowed_at END DESC,
    CASE WHEN p_sort = 'due_asc' THEN f.due_date END ASC,
    CASE WHEN p_sort = 'due_desc' THEN f.due_date END DESC,
    CASE WHEN p_sort = 'title_asc' THEN lower(f.book_title) END ASC,
    CASE WHEN p_sort = 'title_desc' THEN lower(f.book_title) END DESC,
    CASE WHEN p_sort = 'patron_asc' THEN lower(f.profile_name) END ASC,
    CASE WHEN p_sort = 'patron_desc' THEN lower(f.profile_name) END DESC,
    CASE
      WHEN UPPER(COALESCE(p_status, '')) = 'CURRENT' THEN
        CASE
          WHEN f.status = 'OVERDUE'
            OR (f.status = 'ACTIVE' AND f.due_date < NOW())
            OR (f.status = 'RETURNED' AND COALESCE(f.fine_amount, 0) > 0 AND f.fine_settled_at IS NULL)
          THEN 0
          ELSE 1
        END
      ELSE 0
    END ASC,
    CASE WHEN UPPER(COALESCE(p_status, '')) = 'CURRENT' THEN f.due_date ELSE NULL END ASC,
    f.borrowed_at DESC,
    f.id DESC
  LIMIT p_page_size
  OFFSET v_offset;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_borrowing_history_v2(uuid, int, int, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_borrowing_history_v2(uuid, int, int, text, text, text, text) TO authenticated, service_role;

-- Ranked book search ("Best match"). See migrations/20261106120000_search_book_ids_ranked.sql.
CREATE OR REPLACE FUNCTION public.search_book_ids(
  p_query text,
  p_status text DEFAULT 'ACTIVE',
  p_category_ids uuid[] DEFAULT NULL,
  p_section text DEFAULT NULL,
  p_available_only boolean DEFAULT false,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 20
)
 RETURNS TABLE(id uuid, total_count bigint)
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $$
  WITH q AS (
    SELECT
      lower(btrim(coalesce(p_query, ''))) AS raw,
      replace(replace(replace(lower(btrim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') AS esc,
      regexp_replace(lower(btrim(coalesce(p_query, ''))), '[^0-9a-z]', '', 'g') AS isbn_key
  ),
  words AS (
    SELECT w
    FROM q, regexp_split_to_table(regexp_replace(q.raw, '[^[:alnum:][:space:]]', ' ', 'g'), '\s+') AS w
    WHERE w <> ''
  ),
  tsq AS (
    SELECT CASE
             WHEN length((SELECT raw FROM q)) >= 3 AND EXISTS (SELECT 1 FROM words)
             THEN to_tsquery('english', (SELECT string_agg(w || ':*', ' & ') FROM words))
           END AS v
  ),
  -- Signed-out visitors cannot read copies, so this is empty for them.
  accession AS (
    SELECT c.book_id FROM public.book_copies c, q WHERE q.raw <> '' AND upper(c.accession_number) = upper(q.raw)
  ),
  matched AS (
    SELECT
      b.id,
      b.title,
      CASE
        WHEN q.isbn_key <> '' AND regexp_replace(lower(coalesce(b.isbn, '')), '[^0-9a-z]', '', 'g') = q.isbn_key THEN 0
        WHEN b.id IN (SELECT book_id FROM accession) THEN 0
        WHEN lower(b.title) = q.raw THEN 1
        WHEN lower(b.title) LIKE q.esc || '%' THEN 2
        WHEN (tsq.v IS NOT NULL AND to_tsvector('english', coalesce(b.title, '')) @@ tsq.v)
          OR lower(b.title) LIKE '%' || q.esc || '%' THEN 3
        WHEN (tsq.v IS NOT NULL AND to_tsvector('english', coalesce(b.author, '')) @@ tsq.v)
          OR lower(coalesce(b.author, '')) LIKE '%' || q.esc || '%' THEN 4
        ELSE 5
      END AS tier,
      CASE WHEN tsq.v IS NOT NULL THEN ts_rank_cd(b.search_vector, tsq.v) ELSE 0 END AS score
    FROM public.books b, q, tsq
    WHERE q.raw <> ''
      AND (
        CASE
          WHEN length(q.raw) < 3 THEN lower(b.title) LIKE '%' || q.esc || '%' OR b.id IN (SELECT book_id FROM accession)
          ELSE b.id IN (SELECT book_id FROM accession)
            OR lower(coalesce(b.publisher, '')) LIKE '%' || q.esc || '%'
            OR lower(coalesce(b.dewey_decimal, '')) LIKE q.esc || '%'
            OR (tsq.v IS NOT NULL AND b.search_vector @@ tsq.v)
            OR lower(b.title) LIKE '%' || q.esc || '%'
            OR lower(coalesce(b.author, '')) LIKE '%' || q.esc || '%'
            OR lower(coalesce(b.isbn, '')) LIKE '%' || q.esc || '%'
            -- ISBN typed with hyphens or spaces (P3-CAT-004)
            OR (q.isbn_key ~ '^[0-9]{4,}x?$'
                AND regexp_replace(lower(coalesce(b.isbn, '')), '[^0-9a-z]', '', 'g') LIKE '%' || q.isbn_key || '%')
        END
      )
      AND (p_status = 'ALL'
           OR (p_status = 'ARCHIVED' AND b.is_active = false)
           OR (coalesce(p_status, 'ACTIVE') = 'ACTIVE' AND b.is_active = true))
      AND (p_category_ids IS NULL OR cardinality(p_category_ids) = 0 OR b.category_id = ANY (p_category_ids))
      AND (p_section IS NULL OR p_section = '' OR b.section = p_section)
      AND (NOT coalesce(p_available_only, false) OR b.available_copies > 0)
  )
  SELECT m.id, count(*) OVER () AS total_count
  FROM matched m
  ORDER BY m.tier, m.score DESC, lower(m.title), m.id
  OFFSET greatest(coalesce(p_offset, 0), 0)
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

REVOKE EXECUTE ON FUNCTION public.search_book_ids(text, text, uuid[], text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_book_ids(text, text, uuid[], text, boolean, integer, integer) TO anon, authenticated, service_role;

-- Section choices for the catalog filters. Titles only, so signed-out visitors can use it too.
CREATE OR REPLACE FUNCTION public.book_sections()
RETURNS TABLE(section text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT DISTINCT b.section FROM public.books b WHERE b.is_active AND btrim(b.section) <> '' ORDER BY 1;
$$;
REVOKE EXECUTE ON FUNCTION public.book_sections() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.book_sections() TO anon, authenticated, service_role;

-- Date-scoped analytics and drilldowns
CREATE OR REPLACE FUNCTION public.get_analytics_summary_window(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE
  v_now_local         timestamp := NOW() AT TIME ZONE 'Asia/Manila';
  v_group             text;
  v_start_local       timestamp;
  v_end_local         timestamp;
  v_step              interval;
  v_fmt               text;
  v_start_timestamptz timestamptz;
  v_attendance_trends jsonb;
  v_borrowing_trends  jsonb;
  v_peak_hours        jsonb;
  v_category_dist     jsonb;
  v_popular_books     jsonb;
BEGIN
  IF COALESCE((auth.jwt() ->> 'role'), '') <> 'service_role' AND current_user <> 'service_role' THEN
    IF NOT public.is_manager() THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'Choose a valid date range of at most one year';
  END IF;
  v_group := CASE WHEN p_to - p_from > 90 THEN 'month' ELSE 'day' END;
  v_start_local := date_trunc(v_group, p_from::timestamp);
  v_end_local := date_trunc(v_group, p_to::timestamp);
  v_step := CASE WHEN v_group = 'month' THEN interval '1 month' ELSE interval '1 day' END;
  v_fmt := CASE WHEN v_group = 'month' THEN 'Mon YYYY' ELSE 'Mon DD' END;
  v_start_timestamptz := p_from::timestamp AT TIME ZONE 'Asia/Manila';

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'label', to_char(s.bucket, v_fmt),
      'from', greatest(s.bucket::date, p_from),
      'to', least((s.bucket + v_step - interval '1 day')::date, p_to),
      'count', COALESCE(c.cnt, 0)
    ) ORDER BY s.bucket
  ), '[]'::jsonb)
  INTO v_attendance_trends
  FROM generate_series(v_start_local, v_end_local, v_step) AS s(bucket)
  LEFT JOIN (
    SELECT date_trunc(v_group, check_in_at AT TIME ZONE 'Asia/Manila') AS bucket,
           count(*)::int AS cnt
    FROM public.attendance
    WHERE check_in_at >= v_start_timestamptz AND check_in_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Manila')
    GROUP BY 1
  ) c ON c.bucket = s.bucket;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'label', to_char(s.bucket, v_fmt),
      'from', greatest(s.bucket::date, p_from),
      'to', least((s.bucket + v_step - interval '1 day')::date, p_to),
      'count', COALESCE(c.cnt, 0)
    ) ORDER BY s.bucket
  ), '[]'::jsonb)
  INTO v_borrowing_trends
  FROM generate_series(v_start_local, v_end_local, v_step) AS s(bucket)
  LEFT JOIN (
    SELECT date_trunc(v_group, borrowed_at AT TIME ZONE 'Asia/Manila') AS bucket,
           count(*)::int AS cnt
    FROM public.borrowing_records
    WHERE borrowed_at >= v_start_timestamptz AND borrowed_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Manila')
    GROUP BY 1
  ) c ON c.bucket = s.bucket;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'hour', CASE
        WHEN h.hr = 12 THEN '12 PM'
        WHEN h.hr > 12 THEN (h.hr - 12)::text || ' PM'
        ELSE h.hr::text || ' AM'
      END,
      'count', COALESCE(c.cnt, 0)
    ) ORDER BY h.hr
  ), '[]'::jsonb)
  INTO v_peak_hours
  FROM generate_series(8, 18) AS h(hr)
  LEFT JOIN (
    SELECT EXTRACT(HOUR FROM (check_in_at AT TIME ZONE 'Asia/Manila'))::int AS hr,
           count(*)::int AS cnt
    FROM public.attendance
    WHERE check_in_at >= v_start_timestamptz AND check_in_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Manila')
      AND EXTRACT(HOUR FROM (check_in_at AT TIME ZONE 'Asia/Manila'))::int BETWEEN 8 AND 18
    GROUP BY 1
  ) c ON c.hr = h.hr;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('name', cat_name, 'value', cnt)
    ORDER BY cnt DESC, cat_name ASC
  ), '[]'::jsonb)
  INTO v_category_dist
  FROM (
    SELECT COALESCE(cat.name, 'General') AS cat_name,
           count(*)::int AS cnt
    FROM public.borrowing_records br
    LEFT JOIN public.book_copies bc ON bc.id = br.book_copy_id
    LEFT JOIN public.books b ON b.id = bc.book_id
    LEFT JOIN public.categories cat ON cat.id = b.category_id
    WHERE br.borrowed_at >= v_start_timestamptz AND br.borrowed_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Manila')
    GROUP BY 1
  ) t;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('id', book_id, 'title', title, 'count', cnt)
    ORDER BY cnt DESC, title ASC
  ), '[]'::jsonb)
  INTO v_popular_books
  FROM (
    SELECT b.id AS book_id,
           b.title,
           count(*)::int AS cnt
    FROM public.borrowing_records br
    JOIN public.book_copies bc ON bc.id = br.book_copy_id
    JOIN public.books b ON b.id = bc.book_id
    WHERE br.borrowed_at >= v_start_timestamptz AND br.borrowed_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Manila')
    GROUP BY b.id, b.title
    ORDER BY cnt DESC, b.title ASC
    LIMIT 5
  ) t;

  RETURN jsonb_build_object(
    'attendanceTrends', v_attendance_trends,
    'borrowingTrends', v_borrowing_trends,
    'categoryDistribution', v_category_dist,
    'peakHours', v_peak_hours,
    'popularBooks', v_popular_books
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_analytics_summary_window(date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_analytics_summary_window(date,date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_analytics_detail(p_from date, p_to date, p_kind text, p_key text DEFAULT '', p_page integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_manager() AND COALESCE(auth.jwt()->>'role','') <> 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 366 OR p_page < 1 OR p_kind NOT IN ('hour','period','genre') THEN RAISE EXCEPTION 'Invalid analytics selection'; END IF;
  WITH records AS (
    SELECT a.id, a.check_in_at AS occurred_at, p.id AS borrower_id, p.full_name AS borrower_name,
      p.email, p.student_id, null::uuid AS book_id, null::text AS book_title, 'CHECK_IN'::text AS status
    FROM public.attendance a LEFT JOIN public.profiles p ON p.id=a.user_id
    WHERE p_kind='hour' AND a.check_in_at >= (p_from::timestamp AT TIME ZONE 'Asia/Manila')
      AND a.check_in_at < ((p_to+1)::timestamp AT TIME ZONE 'Asia/Manila')
      AND trim(to_char(a.check_in_at AT TIME ZONE 'Asia/Manila','FMHH12 AM'))=p_key
    UNION ALL
    SELECT br.id, br.borrowed_at, p.id, p.full_name, p.email, p.student_id, b.id, b.title, br.status::text
    FROM public.borrowing_records br LEFT JOIN public.profiles p ON p.id=br.user_id
      LEFT JOIN public.book_copies bc ON bc.id=br.book_copy_id LEFT JOIN public.books b ON b.id=bc.book_id
      LEFT JOIN public.categories c ON c.id=b.category_id
    WHERE p_kind IN ('period','genre') AND br.borrowed_at >= (p_from::timestamp AT TIME ZONE 'Asia/Manila')
      AND br.borrowed_at < ((p_to+1)::timestamp AT TIME ZONE 'Asia/Manila')
      AND (p_kind='period' OR coalesce(c.name,'General')=p_key)
  ), page AS (SELECT * FROM records ORDER BY occurred_at DESC,id LIMIT 20 OFFSET (p_page-1)*20)
  SELECT jsonb_build_object('total', (SELECT count(*) FROM records), 'rows', coalesce((SELECT jsonb_agg(to_jsonb(page)) FROM page),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_analytics_detail(date,date,text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_analytics_detail(date,date,text,text,integer) TO authenticated, service_role;

-- Keep financial details out of the public copy row and Realtime publication.
CREATE TABLE IF NOT EXISTS public.book_copy_lifecycle (
  copy_id uuid PRIMARY KEY REFERENCES public.book_copies(id) ON DELETE CASCADE,
  acquisition_method text CHECK (acquisition_method IN ('PURCHASED', 'DONATED')),
  acquired_on date,
  purchase_price numeric(12,2) CHECK (purchase_price IS NULL OR (purchase_price >= 0 AND acquisition_method IS NOT DISTINCT FROM 'PURCHASED')),
  disposition_on date,
  sale_amount numeric(12,2) CHECK (sale_amount IS NULL OR (sale_amount >= 0 AND disposition_on IS NOT NULL)),
  last_lost_on date
);

ALTER TABLE public.book_copy_lifecycle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.book_copy_lifecycle FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.book_copy_lifecycle TO service_role;

CREATE POLICY "Deny direct access to book copy lifecycle" ON public.book_copy_lifecycle
  FOR ALL TO public
  USING (false)
  WITH CHECK (false);

ALTER TABLE public.book_copies DROP CONSTRAINT IF EXISTS book_copies_status_check;
ALTER TABLE public.book_copies ADD CONSTRAINT book_copies_status_check
  CHECK (status IN ('AVAILABLE', 'BORROWED', 'MAINTENANCE', 'LOST', 'RESERVED', 'SOLD', 'DONATED_OUT'));

CREATE OR REPLACE FUNCTION public.guard_retired_copy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('SOLD', 'DONATED_OUT') THEN
      RAISE EXCEPTION 'This copy has already left circulation and its record must be kept.';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('SOLD', 'DONATED_OUT') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'This copy has already left circulation.';
  END IF;
  IF current_user IN ('anon', 'authenticated') AND NEW.status IN ('SOLD', 'DONATED_OUT', 'LOST') THEN
    IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Record this change through Inventory.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_retired_copy ON public.book_copies;
CREATE TRIGGER guard_retired_copy
  BEFORE INSERT OR UPDATE OF status OR DELETE ON public.book_copies
  FOR EACH ROW EXECUTE FUNCTION public.guard_retired_copy();

CREATE OR REPLACE FUNCTION public.save_book_copy_acquisition(p_copy_id uuid, p_acquisition jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_method text := p_acquisition->>'method';
  v_date date := (p_acquisition->>'acquiredOn')::date;
  v_price text := p_acquisition->>'purchasePrice';
BEGIN
  IF v_price IS NOT NULL AND (v_method IS DISTINCT FROM 'PURCHASED' OR v_price !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$') THEN
    RAISE EXCEPTION 'Enter a valid purchase price for a bought copy.';
  END IF;
  IF v_date > (now() AT TIME ZONE 'Asia/Manila')::date THEN
    RAISE EXCEPTION 'Acquisition date cannot be in the future.';
  END IF;
  INSERT INTO public.book_copy_lifecycle (copy_id, acquisition_method, acquired_on, purchase_price)
  VALUES (p_copy_id, v_method, v_date, v_price::numeric)
  ON CONFLICT (copy_id) DO UPDATE
  SET acquisition_method = EXCLUDED.acquisition_method, acquired_on = EXCLUDED.acquired_on,
      purchase_price = EXCLUDED.purchase_price;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_book_copy_batch(p_copies jsonb)
RETURNS TABLE(id uuid, book_id uuid, qr_string text, accession_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item jsonb;
  v_copy public.book_copies;
BEGIN
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_copies) LOOP
    IF nullif(v_item->>'accession_number', '') IS NULL THEN
      INSERT INTO public.book_copies AS c (book_id, status)
      VALUES ((v_item->>'book_id')::uuid, 'AVAILABLE') RETURNING c.* INTO v_copy;
    ELSE
      INSERT INTO public.book_copies AS c (book_id, status, accession_number, section, location, call_number, author_number)
      VALUES ((v_item->>'book_id')::uuid, 'AVAILABLE', v_item->>'accession_number', nullif(v_item->>'section', ''),
        nullif(v_item->>'location', ''), nullif(v_item->>'call_number', ''), nullif(v_item->>'author_number', ''))
      RETURNING c.* INTO v_copy;
    END IF;
    IF jsonb_typeof(v_item->'acquisition') = 'object' THEN
      PERFORM public.save_book_copy_acquisition(v_copy.id, v_item->'acquisition');
    END IF;
    RETURN QUERY SELECT v_copy.id, v_copy.book_id, v_copy.qr_string, v_copy.accession_number;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.insert_catalog_book(p_book jsonb)
RETURNS public.books
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_book public.books := jsonb_populate_record(NULL::public.books, p_book);
BEGIN
  INSERT INTO public.books(title, author, isbn, category_id, cover_url, tags, location, section,
    is_active, dewey_decimal, description, published_year, edition, publisher, author_number, copyright_text, is_fiction)
  VALUES (v_book.title, v_book.author, v_book.isbn, v_book.category_id, v_book.cover_url,
    coalesce(v_book.tags, '{}'::text[]), v_book.location, v_book.section, coalesce(v_book.is_active, true),
    v_book.dewey_decimal, v_book.description, v_book.published_year, v_book.edition, v_book.publisher,
    v_book.author_number, v_book.copyright_text, coalesce(v_book.is_fiction, false))
  RETURNING * INTO v_book;
  RETURN v_book;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_book_with_acquisition(p_book jsonb, p_count integer, p_acquisition jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_book public.books;
  v_copy_ids jsonb;
BEGIN
  v_book := public.insert_catalog_book(p_book);
  SELECT coalesce(jsonb_agg(created.id), '[]'::jsonb) INTO v_copy_ids FROM public.create_book_copy_batch(
    (SELECT coalesce(jsonb_agg(jsonb_build_object('book_id', v_book.id, 'acquisition', p_acquisition)), '[]'::jsonb)
     FROM generate_series(1, p_count))
  ) AS created;
  RETURN jsonb_build_object('id', v_book.id, 'copyIds', v_copy_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_catalog_spreadsheet(
  p_books jsonb,
  p_copies jsonb,
  p_actor_id uuid DEFAULT NULL::uuid,
  p_audit_action text DEFAULT NULL::text,
  p_audit_reason text DEFAULT NULL::text,
  p_audit_details jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item jsonb;
  v_metadata jsonb;
  v_book public.books;
  v_category_name text;
  v_category_id uuid;
  v_slug text;
  v_isbn text;
  v_book_copies jsonb;
  v_books jsonb := '[]'::jsonb;
  v_copy_ids jsonb := '[]'::jsonb;
  v_all_book_ids jsonb;
  v_books_count integer;
  v_copies_count integer;
  v_reason text;
  v_details jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('catalog-spreadsheet-import', 0));
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_books) LOOP
    v_metadata := v_item->'book';
    v_isbn := upper(regexp_replace(coalesce(v_metadata->>'isbn', ''), '[[:space:]-]', '', 'g'));
    IF v_isbn <> '' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('catalog-isbn-' || v_isbn, 0));
    END IF;
    IF EXISTS (SELECT 1 FROM public.books b WHERE
      (v_isbn <> '' AND upper(regexp_replace(b.isbn, '[[:space:]-]', '', 'g')) = v_isbn)
      OR (lower(btrim(b.title)) = lower(btrim(v_metadata->>'title'))
        AND lower(btrim(b.author)) = lower(btrim(v_metadata->>'author'))
        AND lower(btrim(coalesce(b.edition, ''))) = lower(btrim(coalesce(v_metadata->>'edition', '')))
        AND coalesce(nullif(lower(btrim(b.copyright_text)), ''), b.published_year::text, '')
          = coalesce(nullif(lower(btrim(v_metadata->>'copyright_text')), ''), v_metadata->>'published_year', ''))
    ) THEN
      RAISE EXCEPTION 'A matching title was added during import. Review the spreadsheet and try again.';
    END IF;

    v_category_name := nullif(btrim(v_item->>'categoryName'), '');
    IF v_category_name IS NOT NULL THEN
      SELECT id INTO v_category_id FROM public.categories
      WHERE lower(name) = lower(v_category_name) ORDER BY id LIMIT 1;
      IF NOT FOUND THEN
        v_slug := trim(both '-' FROM regexp_replace(lower(v_category_name), '[^a-z0-9]+', '-', 'g'));
        IF v_slug = '' OR EXISTS (SELECT 1 FROM public.categories WHERE slug = v_slug) THEN
          v_slug := coalesce(nullif(v_slug, ''), 'category') || '-' || left(md5(v_category_name), 8);
        END IF;
        INSERT INTO public.categories(name, slug, is_active, description)
        VALUES (v_category_name, v_slug, true, 'Category created during batch import of books.')
        RETURNING id INTO v_category_id;
      END IF;
      v_metadata := v_metadata || jsonb_build_object('category_id', v_category_id);
    END IF;

    v_book := public.insert_catalog_book(v_metadata);
    SELECT coalesce(jsonb_agg(created.id), '[]'::jsonb) INTO v_book_copies
    FROM public.create_book_copy_batch((
      SELECT coalesce(jsonb_agg(CASE WHEN v_item ? 'copies' THEN a.value || jsonb_build_object('book_id', v_book.id)
        ELSE jsonb_build_object('book_id', v_book.id, 'acquisition', a.value) END), '[]'::jsonb)
      FROM jsonb_array_elements(coalesce(v_item->'copies', v_item->'acquisitions')) AS a
    )) AS created;
    v_books := v_books || jsonb_build_array(jsonb_build_object('id', v_book.id, 'title', v_book.title,
      'author', v_book.author, 'isbn', v_book.isbn, 'cover_url', v_book.cover_url, 'copyIds', v_book_copies));
    v_copy_ids := v_copy_ids || v_book_copies;
  END LOOP;
  SELECT v_copy_ids || coalesce(jsonb_agg(created.id), '[]'::jsonb) INTO v_copy_ids
  FROM public.create_book_copy_batch(p_copies) AS created;

  IF NULLIF(btrim(COALESCE(p_audit_action, '')), '') IS NOT NULL THEN
    v_books_count := jsonb_array_length(v_books);
    v_copies_count := jsonb_array_length(v_copy_ids);
    SELECT COALESCE(jsonb_agg(DISTINCT id_text), '[]'::jsonb) INTO v_all_book_ids
    FROM (
      SELECT b.value->>'id' AS id_text FROM jsonb_array_elements(v_books) AS b
      UNION
      SELECT c.value->>'book_id' AS id_text FROM jsonb_array_elements(p_copies) AS c
    ) ids
    WHERE id_text IS NOT NULL;

    v_reason := COALESCE(
      replace(replace(NULLIF(btrim(COALESCE(p_audit_reason, '')), ''), '{{books}}', v_books_count::text), '{{copies}}', v_copies_count::text),
      'Catalog import: ' || v_books_count || ' titles, ' || v_copies_count || ' copies.'
    );
    v_details := COALESCE(p_audit_details, '{}'::jsonb)
      || jsonb_build_object('bookIds', v_all_book_ids, 'copyIds', v_copy_ids)
      || CASE
        WHEN p_audit_action = 'register_import' THEN jsonb_build_object('titles', v_books_count, 'copies', v_copies_count)
        ELSE jsonb_build_object('imported', v_books_count, 'copiesAdded', v_copies_count)
      END;

    INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details)
    VALUES (p_actor_id, 'book', NULL, p_audit_action, v_reason, v_details);
  END IF;

  RETURN jsonb_build_object('books', v_books, 'copyIds', v_copy_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.recover_book_copy(p_copy_id uuid, p_expected_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public.book_copies WHERE id = p_copy_id FOR UPDATE;
  IF NOT FOUND OR v_status IS DISTINCT FROM p_expected_status OR coalesce(v_status, '') NOT IN ('LOST', 'MAINTENANCE') THEN
    RAISE EXCEPTION 'This copy changed while you were editing. Refresh and try again.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.borrowing_records WHERE book_copy_id = p_copy_id
      AND returned_at IS NULL AND status IN ('ACTIVE', 'OVERDUE', 'LOST')) THEN
    RAISE EXCEPTION 'This copy is still on an open borrowing record. Scan it at the return desk to close the record.';
  END IF;
  RETURN public.release_copy(p_copy_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.change_book_copy_lifecycle(p_actor uuid, p_copy_id uuid, p_change jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_copy public.book_copies;
  v_before public.book_copy_lifecycle;
  v_after public.book_copy_lifecycle;
  v_status text := p_change->>'status';
  v_date date := (p_change->>'occurredOn')::date;
  v_sale text := p_change->>'saleAmount';
  v_action text;
  v_waiting boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = p_actor AND p.status = 'ACTIVE'
      AND p.role::text IN ('librarian', 'super_admin')
  ) THEN
    RAISE EXCEPTION 'Unauthorized to manage copy records.';
  END IF;

  SELECT * INTO v_copy FROM public.book_copies WHERE id = p_copy_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy not found.'; END IF;
  SELECT * INTO v_before FROM public.book_copy_lifecycle WHERE copy_id = p_copy_id;

  IF v_status IS NULL AND jsonb_typeof(p_change->'acquisition') = 'object' THEN
    IF (p_change->'acquisition'->>'acquiredOn')::date > least(v_before.disposition_on, v_before.last_lost_on) THEN
      RAISE EXCEPTION 'Acquisition date cannot be after a recorded sale, donation, or loss.';
    END IF;
    PERFORM public.save_book_copy_acquisition(p_copy_id, p_change->'acquisition');
    v_action := 'update_copy_acquisition';
  ELSIF v_status IN ('SOLD', 'DONATED_OUT', 'LOST') THEN
    IF v_copy.status IN ('SOLD', 'DONATED_OUT') THEN
      RAISE EXCEPTION 'This copy has already left circulation.';
    END IF;
    IF v_date IS NULL OR v_date > (now() AT TIME ZONE 'Asia/Manila')::date THEN
      RAISE EXCEPTION 'Enter the event date, no later than today.';
    END IF;
    IF v_date < v_before.acquired_on THEN
      RAISE EXCEPTION 'The event date cannot be before the acquisition date.';
    END IF;
    IF v_date < v_before.last_lost_on OR EXISTS (
      SELECT 1 FROM public.borrowing_records WHERE book_copy_id = p_copy_id
        AND (greatest(borrowed_at, returned_at) AT TIME ZONE 'Asia/Manila')::date > v_date
    ) THEN
      RAISE EXCEPTION 'The event date cannot be before the latest loss or borrowing activity.';
    END IF;
    IF v_status = 'SOLD' AND (v_sale IS NULL OR v_sale !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$') THEN
      RAISE EXCEPTION 'Enter a valid sale amount.';
    ELSIF v_status <> 'SOLD' AND v_sale IS NOT NULL THEN
      RAISE EXCEPTION 'Sale amount only applies to a sold copy.';
    END IF;
    IF v_copy.status = 'RESERVED' OR EXISTS (
      SELECT 1 FROM public.reservations WHERE copy_id = p_copy_id AND status = 'READY'
    ) THEN
      RAISE EXCEPTION 'This copy is on hold. Resolve the hold before changing its status.';
    END IF;
    IF v_status <> 'LOST' AND (v_copy.status IN ('BORROWED', 'LOST') OR EXISTS (
      SELECT 1 FROM public.borrowing_records WHERE book_copy_id = p_copy_id
        AND returned_at IS NULL AND status IN ('ACTIVE', 'OVERDUE', 'LOST')
    )) THEN
      RAISE EXCEPTION 'Return or recover this copy before recording a sale or donation.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(v_copy.book_id::text, 0));
    v_waiting := EXISTS (
      SELECT 1 FROM public.reservations WHERE book_id = v_copy.book_id AND status IN ('ACTIVE', 'READY')
    ) AND NOT EXISTS (
      SELECT 1 FROM public.book_copies WHERE book_id = v_copy.book_id AND id <> p_copy_id
        AND status IN ('AVAILABLE', 'BORROWED', 'RESERVED')
    );
    IF v_waiting AND v_status <> 'LOST' THEN
      RAISE EXCEPTION 'This is the last copy that could serve the reservation queue.';
    END IF;

    UPDATE public.book_copies SET status = v_status WHERE id = p_copy_id AND status IS DISTINCT FROM v_status;
    IF v_status = 'LOST' THEN
      UPDATE public.borrowing_records SET status = 'LOST', updated_at = now()
      WHERE book_copy_id = p_copy_id AND returned_at IS NULL AND status IN ('ACTIVE', 'OVERDUE');
      INSERT INTO public.book_copy_lifecycle (copy_id, last_lost_on) VALUES (p_copy_id, v_date)
      ON CONFLICT (copy_id) DO UPDATE SET last_lost_on = EXCLUDED.last_lost_on;
    ELSE
      INSERT INTO public.book_copy_lifecycle (copy_id, disposition_on, sale_amount)
      VALUES (p_copy_id, v_date, v_sale::numeric)
      ON CONFLICT (copy_id) DO UPDATE SET disposition_on = EXCLUDED.disposition_on, sale_amount = EXCLUDED.sale_amount;
    END IF;
    v_action := 'update_copy_' || lower(v_status);
  ELSE
    RAISE EXCEPTION 'Choose a valid copy change.';
  END IF;

  SELECT * INTO v_after FROM public.book_copy_lifecycle WHERE copy_id = p_copy_id;
  IF v_before IS DISTINCT FROM v_after OR (v_status IS NOT NULL AND v_copy.status IS DISTINCT FROM v_status) THEN
    INSERT INTO public.audit_logs(admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
    VALUES (p_actor, 'book_copy', p_copy_id, v_action,
      CASE v_action WHEN 'update_copy_acquisition' THEN 'Updated copy acquisition'
        WHEN 'update_copy_sold' THEN 'Recorded sale' WHEN 'update_copy_donated_out' THEN 'Recorded outgoing donation'
        ELSE 'Reported copy lost' END || ' for ' || coalesce(v_copy.accession_number, v_copy.qr_string),
      jsonb_build_object('book_id', v_copy.book_id, 'book_copy_id', p_copy_id, 'occurred_on', coalesce(v_date, v_after.acquired_on)),
      coalesce(to_jsonb(v_before), '{}'::jsonb) || jsonb_build_object('status', v_copy.status),
      to_jsonb(v_after) || jsonb_build_object('status', coalesce(v_status, v_copy.status)));
  END IF;
  RETURN jsonb_build_object('id', p_copy_id, 'bookId', v_copy.book_id,
    'status', coalesce(v_status, v_copy.status), 'queueWaiting', v_waiting);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_book_copy_acquisition(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.insert_catalog_book(jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.create_book_copy_batch(jsonb),
  public.create_book_with_acquisition(jsonb, integer, jsonb),
  public.apply_catalog_spreadsheet(jsonb, jsonb, uuid, text, text, jsonb), public.recover_book_copy(uuid, text),
  public.change_book_copy_lifecycle(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_book_copy_batch(jsonb),
  public.create_book_with_acquisition(jsonb, integer, jsonb),
  public.apply_catalog_spreadsheet(jsonb, jsonb, uuid, text, text, jsonb), public.recover_book_copy(uuid, text),
  public.change_book_copy_lifecycle(uuid, uuid, jsonb) TO service_role;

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
  v_actor uuid;
  v_reason text;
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
    WHEN v_entity = 'borrowing_record' AND v_old->>'fine_settled_at' IS NULL AND v_new->>'fine_settled_at' IS NOT NULL THEN 'settle_fine'
    WHEN v_entity = 'borrowing_record' AND 'status' = ANY (v_changed) AND v_new->>'status' = 'OVERDUE' THEN 'mark_overdue'
    WHEN v_entity = 'library_card' AND 'status' = ANY (v_changed) THEN 'update_card_status'
    ELSE 'update'
  END;

  v_actor := COALESCE(
    auth.uid(),
    NULLIF(NULLIF(current_setting('lumina.audit_actor', true), ''), 'system')::uuid,
    CASE WHEN v_action = 'settle_fine' THEN NULLIF(v_new->>'fine_settled_by', '')::uuid END,
    -- A new account, or someone's own first sign-in, has no session yet.
    CASE WHEN v_action = 'account_created' THEN (v_row->>'id')::uuid END
  );

  v_reason := CASE
    WHEN v_action = 'settle_fine' THEN
      CASE WHEN v_new->>'fine_resolution' = 'CONDONED' THEN 'Condoned' ELSE 'Paid' END
      || ' overdue fine (PHP ' || to_char(COALESCE((v_new->>'fine_amount')::numeric, 0), 'FM999999990.00') || ')'
      || COALESCE(' — Remarks: ' || NULLIF(v_new->>'fine_remarks', ''), '')
    ELSE
      initcap(replace(v_action, '_', ' '))
      || COALESCE(': ' || COALESCE(v_row->>'title', v_row->>'full_name', v_row->>'name', v_row->>'accession_number', v_row->>'key'), '')
  END;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    v_actor,
    v_entity, (v_row->>'id')::uuid, v_action,
    v_reason,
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
  WHEN (
    current_user = 'authenticated'
    OR (NEW.status::text = 'OVERDUE' AND OLD.status IS DISTINCT FROM NEW.status)
    OR (
      OLD.fine_settled_at IS NULL
      AND NEW.fine_settled_at IS NOT NULL
      AND COALESCE(current_setting('lumina.skip_fine_audit', true), '') <> '1'
    )
  )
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
  WHEN (
    current_user = 'authenticated'
    OR current_setting('lumina.audit_actor', true) <> ''
    OR (current_user = 'service_role' AND NEW.student_id IS DISTINCT FROM OLD.student_id AND OLD.student_id IS NULL)
  )
  EXECUTE FUNCTION public.audit_row_change('profile');
CREATE OR REPLACE TRIGGER audit_profiles_delete AFTER DELETE ON public.profiles FOR EACH ROW
  EXECUTE FUNCTION public.audit_row_change('profile');
CREATE OR REPLACE TRIGGER audit_library_cards_update AFTER UPDATE ON public.library_cards FOR EACH ROW
  WHEN (
    (current_user IN ('authenticated', 'service_role') OR current_setting('lumina.audit_actor', true) <> '')
    AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.card_number IS DISTINCT FROM OLD.card_number)
  )
  EXECUTE FUNCTION public.audit_row_change('library_card');
CREATE OR REPLACE TRIGGER audit_book_copies_insert AFTER INSERT ON public.book_copies
  REFERENCING NEW TABLE AS created FOR EACH STATEMENT
  WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.audit_copies_created();

-- Atomic system policy upsert with embedded audit entry
CREATE OR REPLACE FUNCTION public.upsert_system_setting(
  p_actor_id uuid,
  p_key text,
  p_value text,
  p_description text DEFAULT NULL::text,
  p_reason text DEFAULT NULL::text,
  p_details jsonb DEFAULT NULL::jsonb
)
RETURNS public.system_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.system_settings;
  v_result public.system_settings;
BEGIN
  SELECT * INTO v_existing
  FROM public.system_settings
  WHERE key = p_key
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.system_settings
    SET value = p_value,
        description = COALESCE(p_description, description),
        updated_by = p_actor_id,
        updated_at = NOW()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  ELSE
    INSERT INTO public.system_settings (key, value, description, updated_by)
    VALUES (p_key, p_value, p_description, p_actor_id)
    RETURNING * INTO v_result;
  END IF;

  INSERT INTO public.audit_logs (admin_id, entity_type, entity_id, action, reason, details, old_value, new_value)
  VALUES (
    p_actor_id,
    'policy',
    v_result.id,
    'Updated policy: ' || p_key,
    COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Updated ' || p_key || ' to ' || p_value),
    COALESCE(p_details, '{}'::jsonb),
    CASE WHEN v_existing.id IS NOT NULL THEN jsonb_build_object('value', v_existing.value, 'key', v_existing.key) ELSE NULL END,
    jsonb_build_object('value', v_result.value, 'key', v_result.key)
  );

  RETURN v_result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.upsert_system_setting(uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_system_setting(uuid, text, text, text, text, jsonb) TO service_role;

-- Atomic staff profile update (+ library_cards status sync + trigger-driven audit under p_actor_id)
CREATE OR REPLACE FUNCTION public.admin_update_profile(
  p_actor_id uuid,
  p_target_id uuid,
  p_updates jsonb
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated public.profiles;
  v_profile_status text;
  v_card_status text;
BEGIN
  PERFORM public.audit_as(p_actor_id);

  UPDATE public.profiles
  SET
    full_name   = CASE WHEN p_updates ? 'full_name'   THEN p_updates->>'full_name' ELSE full_name END,
    student_id  = CASE WHEN p_updates ? 'student_id'  THEN p_updates->>'student_id' ELSE student_id END,
    email       = CASE WHEN p_updates ? 'email'       THEN p_updates->>'email' ELSE email END,
    role        = CASE WHEN p_updates ? 'role'        THEN (p_updates->>'role')::public.user_role ELSE role END,
    status      = CASE WHEN p_updates ? 'status'      THEN p_updates->>'status' ELSE status END,
    patron_type = CASE WHEN p_updates ? 'patron_type' THEN p_updates->>'patron_type' ELSE patron_type END,
    department  = CASE WHEN p_updates ? 'department'  THEN p_updates->>'department' ELSE department END,
    permissions = CASE WHEN p_updates ? 'permissions' THEN p_updates->'permissions' ELSE permissions END,
    address     = CASE WHEN p_updates ? 'address'     THEN p_updates->>'address' ELSE address END,
    phone       = CASE WHEN p_updates ? 'phone'       THEN p_updates->>'phone' ELSE phone END,
    updated_at  = NOW()
  WHERE id = p_target_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target profile not found';
  END IF;

  IF p_updates ? 'status' AND NULLIF(p_updates->>'status', '') IS NOT NULL THEN
    v_profile_status := UPPER(p_updates->>'status');
    v_card_status := CASE v_profile_status
      WHEN 'INACTIVE' THEN 'SUSPENDED'
      WHEN 'GRADUATED' THEN 'EXPIRED'
      WHEN 'DELETED' THEN 'ARCHIVED'
      ELSE v_profile_status
    END;

    UPDATE public.library_cards
    SET status = v_card_status,
        updated_at = NOW()
    WHERE user_id = p_target_id;
  END IF;

  RETURN v_updated;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid, uuid, jsonb) TO service_role;

-- Reservation expiry and borrowing reminder delivery
ALTER TABLE public.borrowing_records
  ADD COLUMN IF NOT EXISTS reminder_bell_types text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS reminder_claim_until timestamptz;

-- Both reservation paths write the same bell event as part of the status update.
CREATE OR REPLACE FUNCTION public.notify_reservation_expired()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, title, content, type, priority, metadata)
  SELECT NEW.user_id, 'Reservation Expired',
         format('Your reservation for "%s" has expired as it was not picked up before the hold deadline.', b.title),
         'RESERVATION_EXPIRED', 'low', jsonb_build_object('reservationId', NEW.id, 'bookId', NEW.book_id)
  FROM public.books AS b WHERE b.id = NEW.book_id;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_reservation_expired() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS reservation_expired_notification ON public.reservations;
CREATE TRIGGER reservation_expired_notification
  AFTER UPDATE OF status ON public.reservations
  FOR EACH ROW WHEN (OLD.status = 'READY' AND NEW.status = 'EXPIRED')
  EXECUTE FUNCTION public.notify_reservation_expired();

-- Maintenance atomically expires a still-ready reservation and releases its copy.
CREATE OR REPLACE FUNCTION public.expire_ready_reservation(p_reservation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_book_id uuid;
  v_copy_id uuid;
BEGIN
  SELECT book_id INTO v_book_id FROM public.reservations WHERE id = p_reservation_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_book_id::text, 0));

  UPDATE public.reservations SET status = 'EXPIRED', updated_at = now()
  WHERE id = p_reservation_id AND status = 'READY' AND hold_expires_at < now()
  RETURNING copy_id INTO v_copy_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_copy_id IS NOT NULL THEN
    PERFORM public.release_copy(v_copy_id);
  END IF;
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.expire_ready_reservation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_ready_reservation(uuid) TO service_role;

-- A short lease serializes delivery attempts, including overlapping manual dispatch and cron.
-- Track the bell on the borrowing record so retrying SMTP cannot recreate a cleared alert.
CREATE OR REPLACE FUNCTION public.claim_borrowing_reminder(
  p_borrowing_id uuid, p_type text, p_title text, p_content text, p_metadata jsonb
)
RETURNS timestamptz
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_borrow public.borrowing_records%ROWTYPE;
  v_lease timestamptz := now() + interval '5 minutes';
BEGIN
  IF p_type IS NULL OR p_type NOT IN ('DUE_SOON', 'OVERDUE') THEN
    RAISE EXCEPTION 'Invalid reminder type' USING ERRCODE = '22023';
  END IF;

  UPDATE public.borrowing_records
  SET reminder_claim_until = v_lease,
      status = CASE WHEN p_type = 'OVERDUE' THEN 'OVERDUE' ELSE status END,
      updated_at = CASE WHEN p_type = 'OVERDUE' AND status = 'ACTIVE' THEN now() ELSE updated_at END
  WHERE id = p_borrowing_id AND returned_at IS NULL
    AND (reminder_claim_until IS NULL OR reminder_claim_until <= now())
    AND (
      (p_type = 'DUE_SOON' AND status = 'ACTIVE' AND NOT reminder_sent AND due_date > now())
      OR
      (p_type = 'OVERDUE' AND status IN ('ACTIVE', 'OVERDUE') AND NOT overdue_notified AND due_date < now())
    )
  RETURNING * INTO v_borrow;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF NOT (p_type = ANY(v_borrow.reminder_bell_types)) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.notifications AS n
      WHERE n.user_id = v_borrow.user_id AND n.type = p_type
        AND n.metadata->>'borrowingId' = p_borrowing_id::text
    ) THEN
      -- Older reminders used the book and due date instead of a borrowing ID.
      UPDATE public.notifications AS n
      SET metadata = n.metadata || jsonb_build_object('borrowingId', p_borrowing_id)
      WHERE n.id = (
        SELECT previous.id FROM public.notifications AS previous
        WHERE previous.user_id = v_borrow.user_id AND previous.type = p_type
          AND previous.metadata->>'borrowingId' IS NULL
          AND previous.metadata->>'bookId' = p_metadata->>'bookId'
          AND previous.metadata->>'dueDate' = p_metadata->>'dueDate'
        ORDER BY previous.created_at, previous.id LIMIT 1
      ) AND n.metadata->>'borrowingId' IS NULL;
      IF NOT FOUND THEN
        INSERT INTO public.notifications (user_id, title, content, type, priority, metadata)
        VALUES (v_borrow.user_id, p_title, p_content, p_type,
                CASE WHEN p_type = 'OVERDUE' THEN 'high' ELSE 'medium' END,
                COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object('borrowingId', p_borrowing_id));
      END IF;
    END IF;
    UPDATE public.borrowing_records
    SET reminder_bell_types = array_append(reminder_bell_types, p_type)
    WHERE id = p_borrowing_id;
  END IF;
  RETURN v_lease;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_borrowing_reminder(uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_borrowing_reminder(uuid, text, text, text, jsonb) TO service_role;
