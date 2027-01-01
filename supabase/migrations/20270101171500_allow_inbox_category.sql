ALTER TABLE public."Notes"
  DROP CONSTRAINT IF EXISTS notes_category_valid;

ALTER TABLE public."Notes"
  ADD CONSTRAINT notes_category_valid
  CHECK (category IN ('Personal', 'Work', 'Ideas', 'Inbox'));
