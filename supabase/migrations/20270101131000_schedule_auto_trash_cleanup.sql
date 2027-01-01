CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.note_image_cleanup_queue (
  storage_path text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.note_image_cleanup_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.note_image_cleanup_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.note_image_cleanup_queue TO service_role;

CREATE OR REPLACE FUNCTION public.claim_expired_trashed_notes()
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH expired AS (
    DELETE FROM public."Notes"
    WHERE deleted_at < now() - interval '30 days'
    RETURNING image_path
  ),
  queued AS (
    INSERT INTO public.note_image_cleanup_queue (storage_path)
    SELECT DISTINCT image_path
    FROM expired
    WHERE image_path IS NOT NULL
    ON CONFLICT (storage_path) DO NOTHING
    RETURNING storage_path
  )
  SELECT count(*)::integer
  FROM expired
  CROSS JOIN (SELECT count(*) FROM queued) AS queue_result;
$$;

REVOKE ALL ON FUNCTION public.claim_expired_trashed_notes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_expired_trashed_notes() TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'notes_cleanup_project_url'
  ) OR NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'notes_cleanup_publishable_key'
  ) OR NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'notes_cleanup_function_secret'
  ) THEN
    RAISE EXCEPTION
      'Add Vault secrets notes_cleanup_project_url, notes_cleanup_publishable_key, and notes_cleanup_function_secret before scheduling cleanup.';
  END IF;
END;
$$;

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'auto-empty-expired-trash';

SELECT cron.schedule(
  'auto-empty-expired-trash',
  '15 3 * * *',
  $job$
    SELECT net.http_post(
      url := (
        SELECT decrypted_secret
        FROM vault.decrypted_secrets
        WHERE name = 'notes_cleanup_project_url'
      ) || '/functions/v1/auto-empty-expired-trash',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          SELECT decrypted_secret
          FROM vault.decrypted_secrets
          WHERE name = 'notes_cleanup_publishable_key'
        ),
        'x-cleanup-secret', (
          SELECT decrypted_secret
          FROM vault.decrypted_secrets
          WHERE name = 'notes_cleanup_function_secret'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $job$
);
