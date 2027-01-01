import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const cleanupSecret = Deno.env.get("TRASH_CLEANUP_SECRET");
const imageBucket = "note-images";
const queueTable = "note_image_cleanup_queue";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function hasValidSecret(providedSecret: string | null) {
  if (!providedSecret || !cleanupSecret || providedSecret.length !== cleanupSecret.length) {
    return false;
  }

  let difference = 0;
  for (let index = 0; index < cleanupSecret.length; index += 1) {
    difference |= providedSecret.charCodeAt(index) ^ cleanupSecret.charCodeAt(index);
  }
  return difference === 0;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (!supabaseUrl || !serviceRoleKey || !cleanupSecret) {
    console.error("Trash cleanup function secrets are not configured.");
    return jsonResponse({ error: "Trash cleanup is not configured." }, 500);
  }

  if (!hasValidSecret(request.headers.get("x-cleanup-secret"))) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: deletedNotes, error: deleteNotesError } = await supabase.rpc(
    "claim_expired_trashed_notes",
  );
  if (deleteNotesError) {
    console.error("Could not delete expired trashed notes:", deleteNotesError.message);
    return jsonResponse({ error: "Could not delete expired trashed notes." }, 500);
  }

  let removedImages = 0;
  const batchSize = 100;
  const maxBatchesPerRun = 20;

  for (let batch = 0; batch < maxBatchesPerRun; batch += 1) {
    const { data: queuedImages, error: queueError } = await supabase
      .from(queueTable)
      .select("storage_path")
      .order("created_at", { ascending: true })
      .limit(batchSize);

    if (queueError) {
      console.error("Could not read the image cleanup queue:", queueError.message);
      return jsonResponse({ error: "Could not read the image cleanup queue." }, 500);
    }

    const paths = (queuedImages || []).map((image) => image.storage_path);
    if (paths.length === 0) break;

    const { error: storageError } = await supabase.storage.from(imageBucket).remove(paths);
    if (storageError) {
      console.error("Could not remove queued note images:", storageError.message);
      return jsonResponse({ error: "Could not remove queued note images; they will be retried." }, 500);
    }

    const { error: queueDeleteError } = await supabase
      .from(queueTable)
      .delete()
      .in("storage_path", paths);

    if (queueDeleteError) {
      console.error("Could not clear processed image paths:", queueDeleteError.message);
      return jsonResponse({ error: "Images were removed but their queue entries could not be cleared." }, 500);
    }

    removedImages += paths.length;
  }

  const { data: remainingImages, error: remainingImagesError } = await supabase
    .from(queueTable)
    .select("storage_path")
    .limit(1);

  if (remainingImagesError) {
    console.error("Could not check the remaining image cleanup queue:", remainingImagesError.message);
    return jsonResponse({ error: "Could not check the remaining image cleanup queue." }, 500);
  }
  const moreImagesQueued = (remainingImages || []).length > 0;

  return jsonResponse({
    deletedNotes,
    removedImages,
    moreImagesQueued,
  });
});
