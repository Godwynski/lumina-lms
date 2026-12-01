-- 2026-12-02: real library holdings (edition, publisher, author number, register accession numbers).
-- Every new column may stay empty, so the app version before this keeps working.

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS edition TEXT,
  ADD COLUMN IF NOT EXISTS publisher TEXT,
  ADD COLUMN IF NOT EXISTS author_number TEXT,
  ADD COLUMN IF NOT EXISTS copyright_text TEXT;

-- On a copy, empty means "same as the title".
ALTER TABLE public.book_copies
  ADD COLUMN IF NOT EXISTS section TEXT,
  ADD COLUMN IF NOT EXISTS location TEXT,
  ADD COLUMN IF NOT EXISTS call_number TEXT,
  ADD COLUMN IF NOT EXISTS author_number TEXT,
  ADD COLUMN IF NOT EXISTS accession_sort BIGINT GENERATED ALWAYS AS (substring(accession_number from '[0-9]{1,12}')::bigint) STORED;

ALTER TABLE public.book_copies DROP CONSTRAINT IF EXISTS book_copies_accession_format;
ALTER TABLE public.book_copies ADD CONSTRAINT book_copies_accession_format CHECK (accession_number ~ '^[A-Za-z0-9-]{1,20}$');

CREATE INDEX IF NOT EXISTS books_title_key_idx ON public.books (lower(btrim(title)), lower(btrim(author)));
CREATE INDEX IF NOT EXISTS books_isbn_key_idx ON public.books (upper(regexp_replace(isbn, '[[:space:]-]', '', 'g')));
-- The audit view joins on ids as text.
CREATE INDEX IF NOT EXISTS books_id_text_idx ON public.books ((id::text));
CREATE INDEX IF NOT EXISTS book_copies_id_text_idx ON public.book_copies ((id::text));
CREATE UNIQUE INDEX IF NOT EXISTS book_copies_accession_key_idx ON public.book_copies (upper(accession_number));
CREATE INDEX IF NOT EXISTS book_copies_accession_sort_idx ON public.book_copies (accession_sort, accession_number);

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
    is_active, dewey_decimal, description, published_year, edition, publisher, author_number, copyright_text)
  VALUES (v_book.title, v_book.author, v_book.isbn, v_book.category_id, v_book.cover_url,
    coalesce(v_book.tags, '{}'::text[]), v_book.location, v_book.section, coalesce(v_book.is_active, true),
    v_book.dewey_decimal, v_book.description, v_book.published_year, v_book.edition, v_book.publisher,
    v_book.author_number, v_book.copyright_text)
  RETURNING * INTO v_book;
  RETURN v_book;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_catalog_spreadsheet(p_books jsonb, p_copies jsonb)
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
  RETURN jsonb_build_object('books', v_books, 'copyIds', v_copy_ids);
END;
$$;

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
