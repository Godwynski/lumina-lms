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
