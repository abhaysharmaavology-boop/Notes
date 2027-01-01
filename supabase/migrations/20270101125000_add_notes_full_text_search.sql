ALTER TABLE public."Notes"
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english'::regconfig, coalesce("Title", '')), 'A') ||
    setweight(to_tsvector('english'::regconfig, coalesce("Content", '')), 'B')
  ) STORED;

CREATE INDEX IF NOT EXISTS notes_search_vector_gin_idx
  ON public."Notes" USING GIN (search_vector);

CREATE OR REPLACE FUNCTION public.search_notes(
  p_search_query text,
  p_category text DEFAULT NULL,
  p_trash_only boolean DEFAULT false,
  p_page_size integer DEFAULT 10,
  p_page_offset integer DEFAULT 0
)
RETURNS TABLE(note jsonb, total_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH parsed_query AS (
    SELECT websearch_to_tsquery('english'::regconfig, coalesce(p_search_query, '')) AS query
  ),
  matching AS (
    SELECT
      n.*,
      ts_rank_cd(n.search_vector, parsed_query.query, 32) AS rank
    FROM public."Notes" AS n
    CROSS JOIN parsed_query
    WHERE n.user_id = auth.uid()
      AND n.search_vector @@ parsed_query.query
      AND (p_category IS NULL OR n.category = p_category)
      AND (
        (coalesce(p_trash_only, false) AND n.deleted_at IS NOT NULL)
        OR
        (NOT coalesce(p_trash_only, false) AND n.deleted_at IS NULL)
      )
  ),
  ranked AS (
    SELECT matching.*, count(*) OVER () AS total_count
    FROM matching
  ),
  page AS (
    SELECT
      ranked.*,
      row_number() OVER (ORDER BY rank DESC, pinned DESC, id DESC) AS result_order
    FROM ranked
    ORDER BY rank DESC, pinned DESC, id DESC
    OFFSET greatest(coalesce(p_page_offset, 0), 0)
    LIMIT greatest(least(coalesce(p_page_size, 10), 100), 1)
  ),
  result_rows AS (
    SELECT
      to_jsonb(page) - 'search_vector' - 'rank' - 'total_count' - 'result_order' AS note,
      page.total_count,
      page.result_order
    FROM page

    UNION ALL

    SELECT
      NULL::jsonb,
      (SELECT count(*) FROM matching),
      NULL::bigint
    WHERE NOT EXISTS (SELECT 1 FROM page)
  )
  SELECT result_rows.note, result_rows.total_count
  FROM result_rows
  ORDER BY result_rows.result_order NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.search_notes(text, text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_notes(text, text, boolean, integer, integer) TO authenticated;
