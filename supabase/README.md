# Offline quick capture

Quick captures are stored in the browser's IndexedDB, scoped to the signed-in
user, and uploaded to the `Inbox` category when the app is online. Apply
`migrations/20270101170000_add_offline_capture_id.sql` before deploying the
frontend. The nullable capture ID and unique index make retries safe if a
network response is lost after Supabase has already accepted the note.

Pending captures remain on that browser until they sync or the user discards
them. They are not encrypted by the app; do not use offline capture on a device
that other people can access. Apply
`migrations/20270101171500_allow_inbox_category.sql` as well so the database's
category constraint accepts Inbox captures.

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

## Google sign-in

1. In Google Cloud Console, create an OAuth 2.0 Client ID for a Web application.
2. In Supabase, open **Authentication → Providers → Google**, enable Google, and
   enter the Google Client ID and Client Secret.
3. Add the Supabase callback URL shown on that provider page to the Google OAuth
   client's **Authorized redirect URIs**. It normally has this form:
   `https://<project-ref>.supabase.co/auth/v1/callback`.
4. In **Authentication → URL Configuration**, set the app's production URL as the
   Site URL and add each allowed app origin to Redirect URLs. For local testing,
   add `http://localhost:8000`.

The client uses the current page origin as the OAuth redirect target. Never put
the Google Client Secret in the app or repository.
