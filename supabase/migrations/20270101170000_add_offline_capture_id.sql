ALTER TABLE public."Notes"
  ADD COLUMN IF NOT EXISTS offline_capture_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS notes_user_offline_capture_id_uidx
  ON public."Notes" (user_id, offline_capture_id);
