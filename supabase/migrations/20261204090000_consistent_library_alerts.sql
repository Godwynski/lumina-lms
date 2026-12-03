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
