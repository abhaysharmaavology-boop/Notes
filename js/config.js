export const SUPABASE_URL = "https://okwnukxbkgrryrgqbwdg.supabase.co";
export const SUPABASE_KEY = "sb_publishable_t-ZfdeapZ9wBwHIElEawFw_s9pNcNi-";
export const NOTES_TABLE = "Notes";
export const STORAGE_BUCKET = "note-images";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const NOTES_PER_PAGE = 10;

// Shared Supabase client (SDK loaded from CDN in index.html)
export const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
