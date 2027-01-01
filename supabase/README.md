# Scheduled trash cleanup

The `auto-empty-expired-trash` Edge Function removes note rows whose `deleted_at`
is older than 30 days, then removes their image files through the Supabase Storage
API. If Storage cleanup fails, the image paths remain in a private database queue
and are retried on the next scheduled run.

## One-time setup

1. Link the Supabase CLI to the project, if it is not already linked:

   ```sh
   supabase link --project-ref <project-ref>
   ```

2. Generate a random secret and keep the value for the next steps:

   ```sh
   cleanup_secret="$(node -p "require('crypto').randomBytes(32).toString('hex')")"
   ```

3. Configure that value for the Edge Function and deploy it:

   ```sh
   supabase secrets set TRASH_CLEANUP_SECRET="$cleanup_secret"
   supabase functions deploy auto-empty-expired-trash
   ```

   The function uses Supabase's built-in `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` environment variables. Do not put the service-role
   key in the repository or in the cron request.

4. In the Supabase SQL Editor, store the project URL, publishable key, and same
   generated cleanup secret in Vault. Replace the placeholders; do not commit the
   actual secret:

   ```sql
   select vault.create_secret(
     'https://<project-ref>.supabase.co',
     'notes_cleanup_project_url'
   );
   select vault.create_secret(
     '<publishable-key>',
     'notes_cleanup_publishable_key'
   );
   select vault.create_secret(
     '<generated-secret>',
     'notes_cleanup_function_secret'
   );
   ```

5. Apply `migrations/20270101131000_schedule_auto_trash_cleanup.sql` in the SQL
   Editor. It enables `pg_cron` and `pg_net`, creates the private image retry
   queue and restricted cleanup function, and schedules the Edge Function daily
   at 03:15 UTC.

The scheduled request only sends the publishable key and the dedicated cleanup
secret. The Edge Function checks the cleanup secret and uses the service-role key
only on the server to delete expired notes and their Storage images.
