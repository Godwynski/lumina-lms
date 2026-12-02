-- Undo 20261202220000_new_copies_join_hold_queue.sql. Holds already made stay as they are.
DROP TRIGGER IF EXISTS offer_new_copy_to_queue ON public.book_copies;
DROP FUNCTION IF EXISTS public.offer_new_copy_to_queue();
