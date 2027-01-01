import {
  MAX_IMAGE_BYTES,
  NOTES_PER_PAGE,
  NOTES_TABLE,
  STORAGE_BUCKET,
  supabaseClient,
} from "./config.js";
import { renderMarkdown, updateChecklistItem } from "./markdown.js";
import {
  deleteOfflineCapture,
  listOfflineCaptures,
  saveOfflineCapture,
} from "./offline-captures.js";
import { buildShareUrl, copyToClipboard } from "./share.js";
import { formatDate, showLoadingSkeletons, showToast } from "./ui.js";

const workspace = document.querySelector("#workspace");
const noteForm = document.querySelector("#note-form");
const composerHeading = document.querySelector("#composer-heading");
const titleInput = document.querySelector("#note-title");
const categoryInput = document.querySelector("#note-category");
const contentInput = document.querySelector("#note-content");
const contentPreview = document.querySelector("#note-content-preview");
const writeModeButton = document.querySelector("#content-write-mode");
const previewModeButton = document.querySelector("#content-preview-mode");
const insertChecklistButton = document.querySelector("#insert-checklist-item");
const imageInput = document.querySelector("#note-image");
const existingImageRow = document.querySelector("#existing-image-row");
const existingImageName = document.querySelector("#existing-image-name");
const removeImageButton = document.querySelector("#remove-image-button");
const submitButton = noteForm.querySelector('button[type="submit"]');
const cancelEditButton = document.querySelector("#cancel-edit");

const searchInput = document.querySelector("#note-search");
const clearSearchButton = document.querySelector("#clear-search");
const sortSelect = document.querySelector("#sort-select");
const exportJsonButton = document.querySelector("#export-json");
const exportCsvButton = document.querySelector("#export-csv");
const filterButtons = document.querySelectorAll(".filter-pill");
const notesCountBadge = document.querySelector("#notes-count");
const notesList = document.querySelector("#notes-list");
const statusMessage = document.querySelector("#status");
const quickCaptureForm = document.querySelector("#quick-capture-form");
const quickCaptureInput = document.querySelector("#quick-capture-input");
const quickCaptureSubmitButton = document.querySelector("#quick-capture-submit");
const quickCaptureStatus = document.querySelector("#quick-capture-status");
const quickCapturePendingContainer = document.querySelector("#quick-capture-pending-container");
const quickCapturePendingList = document.querySelector("#quick-capture-pending");
const trashActions = document.querySelector("#trash-actions");
const emptyTrashButton = document.querySelector("#empty-trash-button");
const emptyTrashConfirm = document.querySelector("#empty-trash-confirm");
const cancelEmptyTrashButton = document.querySelector("#cancel-empty-trash");
const confirmEmptyTrashButton = document.querySelector("#confirm-empty-trash");

const paginationControls = document.querySelector("#pagination-controls");
const previousButton = document.querySelector("#previous-page");
const nextButton = document.querySelector("#next-page");
const pageIndicator = document.querySelector("#page-indicator");

let currentSession = null;
let currentPage = 0;
let selectedCategory = "All"; // "All", "Inbox", a note category, or "Trash"
let selectedSort = "newest"; // "newest", "oldest", "updated", or "title"
let editingNoteId = null;
let editingImagePath = null;
let removeExistingImage = false;
let loadedNotes = [];
let searchTimer = null;
let notesChannel = null;
let hasLoadedOnce = false;
let isPreviewingContent = false;
let pendingQuickCaptures = [];
let quickCaptureSyncPromise = null;

function setContentMode(mode) {
  isPreviewingContent = mode === "preview";
  contentInput.hidden = isPreviewingContent;
  contentInput.required = !isPreviewingContent;
  contentPreview.hidden = !isPreviewingContent;
  writeModeButton.setAttribute("aria-pressed", String(!isPreviewingContent));
  previewModeButton.setAttribute("aria-pressed", String(isPreviewingContent));

  if (isPreviewingContent) {
    contentPreview.replaceChildren();
    if (contentInput.value.trim()) {
      contentPreview.append(
        renderMarkdown(contentInput.value, {
          onChecklistChange: (lineIndex, checked) => {
            const content = updateChecklistItem(contentInput.value, lineIndex, checked);
            if (content === null) return false;
            contentInput.value = content;
            setContentMode("preview");
            return true;
          },
        }),
      );
    } else {
      const emptyMessage = document.createElement("p");
      emptyMessage.className = "markdown-empty";
      emptyMessage.textContent = "Nothing to preview yet.";
      contentPreview.append(emptyMessage);
    }
  }
}

function addChecklistItem() {
  setContentMode("write");

  const value = contentInput.value;
  const start = contentInput.selectionStart;
  const end = contentInput.selectionEnd;
  const before = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
  const after = end < value.length && value[end] !== "\n" ? "\n" : "";
  const marker = "- [ ] ";
  const insertion = `${before}${marker}${after}`;
  const nextValue = value.slice(0, start) + insertion + value.slice(end);
  const cursor = start + before.length + marker.length;

  contentInput.value = nextValue;
  contentInput.focus();
  contentInput.setSelectionRange(cursor, cursor);
  contentInput.dispatchEvent(new Event("input", { bubbles: true }));
}

function continueChecklistOnEnter(event) {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  if (contentInput.selectionStart !== contentInput.selectionEnd) return;

  const value = contentInput.value;
  const cursor = contentInput.selectionStart;
  const lineStart = value.lastIndexOf("\n", cursor - 1) + 1;
  const newlineIndex = value.indexOf("\n", cursor);
  const lineEnd = newlineIndex === -1 ? value.length : newlineIndex;
  const line = value.slice(lineStart, lineEnd);
  const task = /^(\s*[-*+]\s+\[)[ xX](\]\s*)(.*)$/.exec(line);
  if (!task) return;

  event.preventDefault();

  if (!task[3].trim() && cursor === lineEnd) {
    contentInput.value = value.slice(0, lineStart) + value.slice(lineEnd);
    contentInput.setSelectionRange(lineStart, lineStart);
  } else {
    const marker = `${task[1]} ${task[2]}`;
    contentInput.value =
      value.slice(0, cursor) + "\n" + marker + value.slice(cursor);
    const nextCursor = cursor + 1 + marker.length;
    contentInput.setSelectionRange(nextCursor, nextCursor);
  }

  contentInput.dispatchEvent(new Event("input", { bubbles: true }));
}

// --- Form Mode Helpers ---
function resetFormMode() {
  setContentMode("write");
  editingNoteId = null;
  editingImagePath = null;
  removeExistingImage = false;
  noteForm.reset();
  existingImageRow.hidden = true;
  existingImageName.textContent = "";
  composerHeading.textContent = "Create a note";
  submitButton.innerHTML = '<span class="button-plus" aria-hidden="true">+</span> Add note';
  cancelEditButton.hidden = true;
}

function startEditingNote(note) {
  editingNoteId = note.id;
  editingImagePath = note.image_path || null;
  removeExistingImage = false;
  titleInput.value = note.Title;
  contentInput.value = note.Content;
  categoryInput.value = note.category || "Personal";
  imageInput.value = "";

  if (editingImagePath) {
    existingImageName.textContent = `Current: ${editingImagePath.split("/").pop()}`;
    existingImageRow.hidden = false;
  } else {
    existingImageRow.hidden = true;
  }

  setContentMode("write");
  composerHeading.textContent = "Edit note";
  submitButton.textContent = "Save changes";
  cancelEditButton.hidden = false;
  titleInput.focus();
  noteForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// --- Storage Helpers ---
async function uploadNoteImage(file) {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file.");
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("Image must be 5 MB or smaller.");
  }

  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const filePath = `${currentSession.user.id}/${Date.now()}-${cleanName}`;

  const { error } = await supabaseClient.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, file, { contentType: file.type });

  if (error) throw error;
  return filePath;
}

async function getSignedImageUrls(notes) {
  const paths = notes.map((note) => note.image_path).filter(Boolean);
  const urlMap = {};
  if (paths.length === 0) return urlMap;

  const { data, error } = await supabaseClient.storage
    .from(STORAGE_BUCKET)
    .createSignedUrls(paths, 3600);

  if (error || !Array.isArray(data)) {
    console.warn("Could not load image URLs:", error);
    return urlMap;
  }

  for (const entry of data) {
    if (entry.path && entry.signedUrl) {
      urlMap[entry.path] = entry.signedUrl;
    }
  }

  return urlMap;
}

async function deleteStorageImage(path) {
  if (!path) return;
  const { error } = await supabaseClient.storage.from(STORAGE_BUCKET).remove([path]);
  if (error) {
    console.warn("Could not remove image from storage:", error);
  }
}

async function removeStorageImage(path) {
  const { error } = await supabaseClient.storage.from(STORAGE_BUCKET).remove([path]);
  if (error) throw error;
}

async function copyStorageImage(path, userId) {
  const fileName = (path.split("/").pop() || "attachment").replace(
    /[^a-zA-Z0-9._-]/g,
    "_",
  );
  const uniqueId = globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const copyPath = `${userId}/${uniqueId}-${fileName}`;
  const { error } = await supabaseClient.storage.from(STORAGE_BUCKET).copy(path, copyPath);
  if (error) throw error;
  return copyPath;
}

async function fetchAllTrashedNotes(userId) {
  const pageSize = 500;
  const notes = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabaseClient
      .from(NOTES_TABLE)
      .select("id,image_path")
      .eq("user_id", userId)
      .not("deleted_at", "is", null)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const page = data || [];
    notes.push(...page);
    if (page.length < pageSize) return notes;
  }
}

async function deleteStorageImages(paths) {
  const batchSize = 100;

  for (let index = 0; index < paths.length; index += batchSize) {
    const batch = paths.slice(index, index + batchSize);
    const { error } = await supabaseClient.storage.from(STORAGE_BUCKET).remove(batch);
    if (error) throw error;
  }
}

function renderPendingQuickCaptures() {
  quickCapturePendingList.replaceChildren();
  quickCapturePendingContainer.hidden = pendingQuickCaptures.length === 0;

  for (const capture of pendingQuickCaptures) {
    const item = document.createElement("li");
    item.className = "quick-capture-pending-item";

    const text = document.createElement("p");
    text.className = "quick-capture-pending-text";
    text.textContent = capture.text;

    const meta = document.createElement("div");
    meta.className = "quick-capture-pending-meta";
    const savedStatus = document.createElement("span");
    savedStatus.textContent = navigator.onLine ? "Saved on this device" : "Offline";

    const discardButton = document.createElement("button");
    discardButton.className = "card-button quick-capture-discard";
    discardButton.type = "button";
    discardButton.textContent = "Discard";
    discardButton.dataset.captureId = capture.id;
    discardButton.disabled = quickCaptureSyncPromise !== null;

    meta.append(savedStatus, discardButton);
    item.append(text, meta);
    quickCapturePendingList.append(item);
  }
}

async function refreshPendingQuickCaptures() {
  const userId = currentSession?.user.id;
  if (!userId) {
    pendingQuickCaptures = [];
    renderPendingQuickCaptures();
    return;
  }

  const captures = await listOfflineCaptures(userId);
  if (currentSession?.user.id !== userId) return;

  pendingQuickCaptures = captures;
  renderPendingQuickCaptures();
}

async function syncPendingQuickCaptures() {
  const userId = currentSession?.user.id;
  if (!userId || !navigator.onLine) return;
  if (quickCaptureSyncPromise) return quickCaptureSyncPromise;

  const syncRun = (async function () {
    let syncedCount = 0;

    try {
      const captures = await listOfflineCaptures(userId);
      if (currentSession?.user.id !== userId) return;

      pendingQuickCaptures = captures;
      renderPendingQuickCaptures();

      for (const capture of captures) {
        if (currentSession?.user.id !== userId) return;

        const { error } = await supabaseClient.from(NOTES_TABLE).upsert(
          {
            user_id: userId,
            offline_capture_id: capture.id,
            Title: capture.text.slice(0, 200),
            Content: capture.text,
            category: "Inbox",
            pinned: false,
            is_public: false,
            image_path: null,
          },
          {
            onConflict: "user_id,offline_capture_id",
            ignoreDuplicates: true,
          },
        );

        if (error) throw error;

        await deleteOfflineCapture(userId, capture.id);
        syncedCount += 1;
        pendingQuickCaptures = pendingQuickCaptures.filter(
          (pendingCapture) => pendingCapture.id !== capture.id,
        );
        renderPendingQuickCaptures();
      }

      if (currentSession?.user.id !== userId) return;
      if (syncedCount > 0) {
        quickCaptureStatus.textContent = `Synced ${syncedCount} capture(s) to your Inbox.`;
        if (selectedCategory === "Inbox") currentPage = 0;
        await loadNotes();
      }
    } catch (error) {
      if (currentSession?.user.id === userId) {
        quickCaptureStatus.textContent =
          `Saved on this device, but sync failed: ${error.message}`;
      }
    }
  })();

  quickCaptureSyncPromise = syncRun;
  try {
    await syncRun;
  } finally {
    if (quickCaptureSyncPromise === syncRun) {
      quickCaptureSyncPromise = null;
    }

    const nextUserId = currentSession?.user.id;
    if (nextUserId && nextUserId !== userId && navigator.onLine) {
      setTimeout(() => {
        void syncPendingQuickCaptures();
      }, 0);
    }
  }
}

// --- Export Helpers ---
function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

async function fetchAllActiveNotes() {
  const { data, error } = await supabaseClient
    .from(NOTES_TABLE)
    .select("id,Title,Content,category,pinned,is_public,share_id,created_at,updated_at")
    .eq("user_id", currentSession.user.id)
    .is("deleted_at", null)
    .order("pinned", { ascending: false })
    .order("id", { ascending: false });

  if (error) throw error;
  return data || [];
}

// --- Realtime ---
function stopRealtime() {
  if (notesChannel) {
    supabaseClient.removeChannel(notesChannel);
    notesChannel = null;
  }
}

function startRealtime() {
  stopRealtime();

  notesChannel = supabaseClient
    .channel("notes-changes")
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: NOTES_TABLE,
      },
      function (payload) {
        console.log("Realtime change:", payload.eventType, payload);
        loadNotes();
      },
    )
    .subscribe(function (status) {
      console.log("Realtime status:", status);
    });
}

// --- Read & Render ---
function updatePagination(totalPages) {
  paginationControls.hidden = totalPages <= 1;
  pageIndicator.textContent = `Page ${currentPage + 1} of ${totalPages}`;
  previousButton.disabled = currentPage === 0;
  nextButton.disabled = currentPage >= totalPages - 1;
}

function updateTrashActions(isTrashView) {
  trashActions.hidden = !isTrashView;
  if (!isTrashView) {
    emptyTrashConfirm.hidden = true;
    emptyTrashButton.hidden = false;
  }
}

function highlightSearchMatches(root, search) {
  const query = String(search || "").trim();
  if (!query) return;

  let pattern;
  try {
    pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  } catch {
    return;
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes = [];

  while (walker.nextNode()) {
    if (walker.currentNode.parentElement?.closest("mark,script,style")) continue;
    textNodes.push(walker.currentNode);
  }

  for (const textNode of textNodes) {
    const text = textNode.textContent || "";
    pattern.lastIndex = 0;
    if (!pattern.test(text)) continue;

    pattern.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let position = 0;
    let match;

    while ((match = pattern.exec(text)) !== null) {
      fragment.append(document.createTextNode(text.slice(position, match.index)));
      const mark = document.createElement("mark");
      mark.className = "search-highlight";
      mark.textContent = match[0];
      fragment.append(mark);
      position = pattern.lastIndex;
    }

    fragment.append(document.createTextNode(text.slice(position)));
    textNode.replaceWith(fragment);
  }
}

async function emptyTrash() {
  if (!currentSession || selectedCategory !== "Trash") return;

  const userId = currentSession.user.id;
  let notes = [];
  let imageRemovalStarted = false;
  let imageRemovalCompleted = false;
  let deletedCount = 0;
  confirmEmptyTrashButton.disabled = true;
  cancelEmptyTrashButton.disabled = true;
  statusMessage.textContent = "Deleting trashed notes and images...";

  try {
    notes = await fetchAllTrashedNotes(userId);
    if (notes.length === 0) {
      await loadNotes();
      showToast("Trash is already empty.", "info");
      return;
    }

    const imagePaths = [...new Set(notes.map((note) => note.image_path).filter(Boolean))];
    if (imagePaths.length > 0) {
      imageRemovalStarted = true;
      await deleteStorageImages(imagePaths);
      imageRemovalCompleted = true;
    }

    const batchSize = 200;
    const noteIds = notes.map((note) => note.id);
    for (let index = 0; index < noteIds.length; index += batchSize) {
      const batch = noteIds.slice(index, index + batchSize);
      const { data, error } = await supabaseClient
        .from(NOTES_TABLE)
        .delete()
        .eq("user_id", userId)
        .not("deleted_at", "is", null)
        .in("id", batch)
        .select("id");

      if (error) throw error;
      deletedCount += data?.length || 0;
      if (!data || data.length !== batch.length) {
        throw new Error("Some trashed notes changed before they could be deleted.");
      }
    }

    await loadNotes();
    showToast(`Permanently deleted ${deletedCount} note(s) and their images.`, "success");
  } catch (error) {
    await loadNotes();
    let message = error.message;
    if (imageRemovalStarted && !imageRemovalCompleted) {
      message = `Could not remove all stored images; some may already be deleted. Notes were not deleted. ${message}`;
    } else if (imageRemovalCompleted && deletedCount < notes.length) {
      message = `Images were deleted, but only ${deletedCount} of ${notes.length} note(s) were deleted. ${message}`;
    } else if (deletedCount > 0 && deletedCount < notes.length) {
      message = `Only ${deletedCount} of ${notes.length} note(s) were deleted. ${message}`;
    }
    statusMessage.textContent = message;
    showToast(message, "error");
  } finally {
    emptyTrashConfirm.hidden = true;
    emptyTrashButton.hidden = false;
    confirmEmptyTrashButton.disabled = false;
    cancelEmptyTrashButton.disabled = false;
  }
}

function showNotes(notes, totalCount, search, imageUrls, isTrashView) {
  notesList.innerHTML = "";

  if (notes.length === 0) {
    if (search) {
      statusMessage.textContent = `No notes found for "${search}".`;
    } else if (isTrashView) {
      statusMessage.textContent = "Trash is empty.";
    } else if (selectedCategory !== "All") {
      statusMessage.textContent = `No notes in ${selectedCategory} yet.`;
    } else {
      statusMessage.textContent = "No notes yet. Add one using the form.";
    }
    return;
  }

  for (const note of notes) {
    const category = note.category || "Personal";
    const isPinned = Boolean(note.pinned);
    const isPublic = Boolean(note.is_public);

    const item = document.createElement("li");

    const card = document.createElement("div");
    card.className = "note-card";
    card.dataset.category = category;
    card.tabIndex = 0;

    if (isTrashView) {
      card.classList.add("is-trashed");
    } else if (isPinned) {
      card.classList.add("is-pinned");
    }

    const title = document.createElement("h3");
    title.textContent = note.Title;
    highlightSearchMatches(title, search);

    const details = document.createElement("div");
    details.className = "note-details";

    const detailsInner = document.createElement("div");
    detailsInner.className = "note-details-inner";

    const content = document.createElement("div");
    content.className = "markdown-content";
    const isEditingThisNote = editingNoteId === note.id;
    content.append(
      renderMarkdown(note.Content, {
        onChecklistChange:
          isTrashView || isEditingThisNote
            ? null
            : (lineIndex, checked) => saveChecklistItem(note, lineIndex, checked),
        checklistDisabledLabel: isEditingThisNote
          ? "Save or cancel editing before changing checklist items."
          : undefined,
      }),
    );
    highlightSearchMatches(content, search);
    detailsInner.append(content);

    if (note.image_path && imageUrls[note.image_path]) {
      const imageLink = document.createElement("a");
      imageLink.className = "note-image-link";
      imageLink.href = imageUrls[note.image_path];
      imageLink.target = "_blank";
      imageLink.rel = "noopener noreferrer";

      const image = document.createElement("img");
      image.className = "note-image";
      image.src = imageUrls[note.image_path];
      image.alt = `Attachment for ${note.Title}`;
      image.loading = "lazy";

      imageLink.append(image);
      detailsInner.append(imageLink);
    }

    const meta = document.createElement("div");
    meta.className = "note-meta";

    const categoryBadge = document.createElement("span");
    categoryBadge.className = "note-category-badge";
    categoryBadge.textContent = category;
    meta.append(categoryBadge);

    if (isTrashView) {
      const trashBadge = document.createElement("span");
      trashBadge.className = "note-trash-badge";
      trashBadge.textContent = `Deleted ${formatDate(note.deleted_at)}`;
      meta.append(trashBadge);
    } else {
      if (isPinned) {
        const pinBadge = document.createElement("span");
        pinBadge.className = "note-pin-badge";
        pinBadge.textContent = "Pinned";
        meta.append(pinBadge);
      }

      if (isPublic) {
        const shareBadge = document.createElement("span");
        shareBadge.className = "note-share-badge";
        shareBadge.textContent = "Shared";
        meta.append(shareBadge);
      }

      if (note.created_at) {
        const dateText = document.createElement("span");
        dateText.textContent = note.updated_at
          ? `Edited ${formatDate(note.updated_at)}`
          : formatDate(note.created_at);
        meta.append(dateText);
      }
    }

    const actions = document.createElement("div");
    actions.className = "note-actions";

    if (isTrashView) {
      const restoreButton = document.createElement("button");
      restoreButton.className = "card-button restore-button";
      restoreButton.type = "button";
      restoreButton.textContent = "Restore";
      restoreButton.dataset.noteId = note.id;

      const deleteForeverButton = document.createElement("button");
      deleteForeverButton.className = "delete-button delete-forever-button";
      deleteForeverButton.type = "button";
      deleteForeverButton.textContent = "Delete forever";
      deleteForeverButton.dataset.noteId = note.id;

      actions.append(restoreButton, deleteForeverButton);
    } else {
      const leftActions = document.createElement("div");
      leftActions.className = "note-actions-left";

      const pinButton = document.createElement("button");
      pinButton.className = "card-button pin-button";
      pinButton.type = "button";
      pinButton.textContent = isPinned ? "Unpin" : "Pin";
      pinButton.dataset.noteId = note.id;
      pinButton.dataset.pinned = String(isPinned);
      pinButton.setAttribute("aria-pressed", String(isPinned));

      const shareButton = document.createElement("button");
      shareButton.className = "card-button share-button";
      shareButton.type = "button";
      shareButton.textContent = isPublic ? "Shared" : "Share";
      shareButton.dataset.noteId = note.id;
      shareButton.dataset.public = String(isPublic);
      shareButton.setAttribute("aria-pressed", String(isPublic));

      const copyTextButton = document.createElement("button");
      copyTextButton.className = "card-button copy-note-button";
      copyTextButton.type = "button";
      copyTextButton.textContent = "Copy text";
      copyTextButton.dataset.noteId = note.id;

      leftActions.append(pinButton, shareButton, copyTextButton);

      const rightActions = document.createElement("div");
      rightActions.className = "note-actions-right";

      const editButton = document.createElement("button");
      editButton.className = "card-button edit-button";
      editButton.type = "button";
      editButton.textContent = "Edit";
      editButton.dataset.noteId = note.id;

      const duplicateButton = document.createElement("button");
      duplicateButton.className = "card-button duplicate-note-button";
      duplicateButton.type = "button";
      duplicateButton.textContent = "Duplicate";
      duplicateButton.dataset.noteId = note.id;

      const deleteButton = document.createElement("button");
      deleteButton.className = "delete-button trash-button";
      deleteButton.type = "button";
      deleteButton.textContent = "Trash";
      deleteButton.dataset.noteId = note.id;

      rightActions.append(editButton, duplicateButton, deleteButton);
      actions.append(leftActions, rightActions);
    }

    detailsInner.append(meta);

    if (!isTrashView && isPublic && note.share_id) {
      const shareRow = document.createElement("div");
      shareRow.className = "note-share-row";

      const shareLabel = document.createElement("span");
      shareLabel.textContent = "Public link active";

      const shareActions = document.createElement("div");
      shareActions.className = "note-share-actions";

      const copyLinkBtn = document.createElement("button");
      copyLinkBtn.className = "card-button copy-share-button";
      copyLinkBtn.type = "button";
      copyLinkBtn.textContent = "Copy link";
      copyLinkBtn.dataset.shareId = note.share_id;

      shareActions.append(copyLinkBtn);
      shareRow.append(shareLabel, shareActions);
      detailsInner.append(shareRow);
    }

    detailsInner.append(actions);
    details.append(detailsInner);
    card.append(title, details);
    item.append(card);
    notesList.append(item);
  }

  statusMessage.textContent = `Showing ${notes.length} of ${totalCount} note(s).`;
}

async function saveChecklistItem(note, lineIndex, checked) {
  if (!currentSession) return false;

  const content = updateChecklistItem(note.Content, lineIndex, checked);
  if (content === null) {
    statusMessage.textContent = "This checklist item could not be updated.";
    showToast(statusMessage.textContent, "error");
    return false;
  }

  try {
    const { data, error } = await supabaseClient
      .from(NOTES_TABLE)
      .update({ Content: content })
      .eq("id", note.id)
      .eq("user_id", currentSession.user.id)
      .select("id");

    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error("Checklist item could not be saved.");
    }

    await loadNotes();
    statusMessage.textContent = "Checklist updated.";
    showToast("Checklist updated.", "success");
    return true;
  } catch (error) {
    statusMessage.textContent = error.message;
    showToast(error.message, "error");
    return false;
  }
}

export async function loadNotes() {
  if (!currentSession) return;

  const isTrashView = selectedCategory === "Trash";
  const search = searchInput.value.trim();
  const from = currentPage * NOTES_PER_PAGE;
  const to = from + NOTES_PER_PAGE - 1;

  clearSearchButton.hidden = searchInput.value.length === 0;
  statusMessage.textContent = search ? "Searching..." : "Loading notes...";

  if (!hasLoadedOnce) {
    showLoadingSkeletons(notesList, 6);
  }

  try {
    let notes;
    let count;

    if (search) {
      const { data, error } = await supabaseClient.rpc("search_notes", {
        p_search_query: search,
        p_category: isTrashView || selectedCategory === "All" ? null : selectedCategory,
        p_trash_only: isTrashView,
        p_page_size: NOTES_PER_PAGE,
        p_page_offset: from,
      });

      if (error) throw error;
      notes = (data || []).map((row) => row.note).filter(Boolean);
      count = data?.[0]?.total_count ?? 0;
    } else {
      // Scope the personal library to the signed-in user.
      let query = supabaseClient
        .from(NOTES_TABLE)
        .select("*", { count: "exact" })
        .eq("user_id", currentSession.user.id)
        .range(from, to);

      if (isTrashView) {
        query = query
          .not("deleted_at", "is", null)
          .order("deleted_at", { ascending: false });
      } else {
        query = query.is("deleted_at", null).order("pinned", { ascending: false });

        if (selectedSort === "oldest") {
          query = query.order("id", { ascending: true });
        } else if (selectedSort === "updated") {
          query = query
            .order("updated_at", { ascending: false, nullsFirst: false })
            .order("id", { ascending: false });
        } else if (selectedSort === "title") {
          query = query.order("Title", { ascending: true });
        } else {
          query = query.order("id", { ascending: false });
        }

        if (selectedCategory !== "All") {
          query = query.eq("category", selectedCategory);
        }
      }

      const result = await query;
      if (result.error) throw result.error;
      notes = result.data || [];
      count = result.count;
    }

    const totalCount = count ?? 0;
    const totalPages = Math.ceil(totalCount / NOTES_PER_PAGE);

    const lastPage = Math.max(totalPages - 1, 0);
    if (currentPage > lastPage) {
      currentPage = lastPage;
      await loadNotes();
      return;
    }

    const imageUrls = await getSignedImageUrls(notes);

    hasLoadedOnce = true;
    loadedNotes = notes;
    notesCountBadge.textContent = isTrashView
      ? `${totalCount} in trash`
      : `${totalCount} ${totalCount === 1 ? "note" : "notes"}`;
    updateTrashActions(isTrashView);
    showNotes(notes, totalCount, search, imageUrls, isTrashView);
    updatePagination(totalPages);
  } catch (error) {
    hasLoadedOnce = true;
    statusMessage.textContent = error.message;
    showToast(error.message, "error");
  }
}

// --- Session Lifecycle Hooks (called by main.js) ---
export function activateNotesForSession(session) {
  currentSession = session;
  currentPage = 0;
  loadNotes();
  startRealtime();
  refreshPendingQuickCaptures()
    .then(syncPendingQuickCaptures)
    .catch((error) => {
      if (currentSession?.user.id === session.user.id) {
        quickCaptureStatus.textContent =
          `Offline capture storage is unavailable: ${error.message}`;
      }
    });
}

export function clearNotesState() {
  currentSession = null;
  hasLoadedOnce = false;
  stopRealtime();
  loadedNotes = [];
  notesList.innerHTML = "";
  updateTrashActions(false);
  searchInput.value = "";
  clearSearchButton.hidden = true;
  quickCaptureInput.value = "";
  quickCaptureStatus.textContent = "";
  pendingQuickCaptures = [];
  renderPendingQuickCaptures();
  resetFormMode();
  statusMessage.textContent = "";
}

// --- Event Wiring ---
export function initNotes() {
  quickCaptureForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const userId = currentSession?.user.id;
    const text = quickCaptureInput.value.trim();

    if (!userId) {
      quickCaptureStatus.textContent = "Sign in before saving a quick capture.";
      return;
    }
    if (!text) {
      quickCaptureStatus.textContent = "Enter a thought before saving.";
      quickCaptureInput.focus();
      return;
    }

    quickCaptureSubmitButton.disabled = true;
    quickCaptureStatus.textContent = "Saving on this device...";

    try {
      await saveOfflineCapture(userId, text);
      quickCaptureInput.value = "";
      quickCaptureStatus.textContent = navigator.onLine
        ? "Saved on this device. Syncing to your Inbox..."
        : "Saved on this device. It will sync when you’re online.";

      try {
        await refreshPendingQuickCaptures();
      } catch (error) {
        quickCaptureStatus.textContent =
          `Capture saved on this device, but the queue could not be refreshed: ${error.message}`;
        return;
      }

      if (navigator.onLine) {
        await syncPendingQuickCaptures();
      }
    } catch (error) {
      quickCaptureStatus.textContent = `Could not save this capture: ${error.message}`;
    } finally {
      quickCaptureSubmitButton.disabled = false;
    }
  });

  quickCapturePendingList.addEventListener("click", async function (event) {
    const button = event.target.closest(".quick-capture-discard");
    const userId = currentSession?.user.id;
    if (!button || !userId || quickCaptureSyncPromise) return;

    button.disabled = true;
    try {
      await deleteOfflineCapture(userId, button.dataset.captureId);
      if (currentSession?.user.id !== userId) return;

      pendingQuickCaptures = pendingQuickCaptures.filter(
        (capture) => capture.id !== button.dataset.captureId,
      );
      renderPendingQuickCaptures();
      quickCaptureStatus.textContent = "Offline capture discarded.";
    } catch (error) {
      if (currentSession?.user.id === userId) {
        quickCaptureStatus.textContent = `Could not discard this capture: ${error.message}`;
      }
      button.disabled = false;
    }
  });

  window.addEventListener("online", function () {
    if (pendingQuickCaptures.length > 0) {
      quickCaptureStatus.textContent = "Connection restored. Syncing your Inbox...";
    }
    renderPendingQuickCaptures();
    void syncPendingQuickCaptures();
  });

  window.addEventListener("offline", function () {
    renderPendingQuickCaptures();
    if (pendingQuickCaptures.length > 0) {
      quickCaptureStatus.textContent =
        "You’re offline. Captures are saved on this device and will sync later.";
    }
  });

  writeModeButton.addEventListener("click", () => setContentMode("write"));
  previewModeButton.addEventListener("click", () => setContentMode("preview"));
  insertChecklistButton.addEventListener("click", addChecklistItem);
  contentInput.addEventListener("keydown", continueChecklistOnEnter);
  emptyTrashButton.addEventListener("click", function () {
    emptyTrashButton.hidden = true;
    emptyTrashConfirm.hidden = false;
    confirmEmptyTrashButton.focus();
  });
  cancelEmptyTrashButton.addEventListener("click", function () {
    emptyTrashConfirm.hidden = true;
    emptyTrashButton.hidden = false;
    emptyTrashButton.focus();
  });
  confirmEmptyTrashButton.addEventListener("click", emptyTrash);

  removeImageButton.addEventListener("click", function () {
    removeExistingImage = true;
    imageInput.value = "";
    existingImageRow.hidden = true;
    statusMessage.textContent = "Image will be removed when you save changes.";
  });

  exportJsonButton.addEventListener("click", async function () {
    if (!currentSession) return;
    exportJsonButton.disabled = true;
    try {
      const notes = await fetchAllActiveNotes();
      triggerDownload(
        JSON.stringify(notes, null, 2),
        "my-notes-backup.json",
        "application/json",
      );
      showToast(`Exported ${notes.length} note(s) as JSON.`, "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      exportJsonButton.disabled = false;
    }
  });

  exportCsvButton.addEventListener("click", async function () {
    if (!currentSession) return;
    exportCsvButton.disabled = true;
    try {
      const notes = await fetchAllActiveNotes();
      const header = ["id", "Title", "Content", "category", "pinned", "created_at", "updated_at"];
      const rows = notes.map((note) =>
        header.map((col) => escapeCsvCell(note[col])).join(","),
      );
      const csv = [header.join(","), ...rows].join("\n");
      triggerDownload(csv, "my-notes-backup.csv", "text/csv;charset=utf-8");
      showToast(`Exported ${notes.length} note(s) as CSV.`, "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      exportCsvButton.disabled = false;
    }
  });

  noteForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!currentSession) return;

    const title = titleInput.value.trim();
    const content = contentInput.value.trim();
    const category = categoryInput.value;
    const selectedFile = imageInput.files[0] || null;

    if (!title || !content) {
      statusMessage.textContent = "Please enter both a title and content.";
      return;
    }

    const isEditing = editingNoteId !== null;
    submitButton.disabled = true;
    statusMessage.textContent = selectedFile
      ? "Uploading image..."
      : isEditing
        ? "Saving changes..."
        : "Adding note...";

    let uploadedPath = null;

    try {
      if (selectedFile) {
        uploadedPath = await uploadNoteImage(selectedFile);
      }

      if (isEditing) {
        const oldImagePath = editingImagePath;
        const nextImagePath = uploadedPath
          ? uploadedPath
          : removeExistingImage
            ? null
            : editingImagePath;

        const { data, error } = await supabaseClient
          .from(NOTES_TABLE)
          .update({
            Title: title,
            Content: content,
            category,
            image_path: nextImagePath,
          })
          .eq("id", editingNoteId)
          .select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("Note could not be updated. Check your UPDATE policy in Supabase.");
        }

        if (oldImagePath && oldImagePath !== nextImagePath) {
          await deleteStorageImage(oldImagePath);
        }

        resetFormMode();
        await loadNotes();
        statusMessage.textContent = "Note updated.";
        showToast("Note updated.", "success");
      } else {
        const { error } = await supabaseClient.from(NOTES_TABLE).insert({
          Title: title,
          Content: content,
          category,
          pinned: false,
          image_path: uploadedPath,
        });

        if (error) throw error;

        noteForm.reset();
        searchInput.value = "";
        clearSearchButton.hidden = true;
        currentPage = 0;

        if (selectedCategory === "Trash") {
          selectedCategory = "All";
          for (const pill of filterButtons) {
            pill.setAttribute("aria-pressed", String(pill.dataset.category === "All"));
          }
        }

        await loadNotes();
        statusMessage.textContent = "Note added.";
        showToast("Note added.", "success");
      }
    } catch (error) {
      if (uploadedPath) {
        await deleteStorageImage(uploadedPath);
      }
      statusMessage.textContent = error.message;
      showToast(error.message, "error");
    } finally {
      submitButton.disabled = false;
    }
  });

  cancelEditButton.addEventListener("click", function () {
    resetFormMode();
    statusMessage.textContent = "Edit cancelled.";
  });

  notesList.addEventListener("click", async function (event) {
    const button = event.target.closest("button");
    if (!button || !currentSession) return;

    const noteId = Number(button.dataset.noteId);
    const note = loadedNotes.find((item) => item.id === noteId);

    if (button.classList.contains("edit-button")) {
      if (note) startEditingNote(note);
      return;
    }

    if (button.classList.contains("pin-button")) {
      const currentlyPinned = button.dataset.pinned === "true";
      button.disabled = true;
      statusMessage.textContent = currentlyPinned ? "Unpinning note..." : "Pinning note...";

      try {
        const { data, error } = await supabaseClient
          .from(NOTES_TABLE)
          .update({ pinned: !currentlyPinned })
          .eq("id", noteId)
          .select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("Could not update pin status.");
        }

        await loadNotes();
        statusMessage.textContent = currentlyPinned ? "Note unpinned." : "Note pinned.";
        showToast(currentlyPinned ? "Note unpinned." : "Note pinned.", "success");
      } catch (error) {
        statusMessage.textContent = error.message;
        showToast(error.message, "error");
        button.disabled = false;
      }
      return;
    }

    if (button.classList.contains("copy-share-button")) {
      const shareId = button.dataset.shareId;
      if (shareId) {
        const copied = await copyToClipboard(buildShareUrl(shareId));
        if (copied) showToast("Share link copied!", "success");
      }
      return;
    }

    if (button.classList.contains("copy-note-button")) {
      if (!note) return;
      const copied = await copyToClipboard(`${note.Title}\n\n${note.Content}`);
      if (copied) showToast("Note text copied to clipboard.", "success");
      return;
    }

    if (button.classList.contains("duplicate-note-button")) {
      if (!note) return;

      button.disabled = true;
      statusMessage.textContent = "Duplicating note...";
      let copiedImagePath = null;

      try {
        if (note.image_path) {
          copiedImagePath = await copyStorageImage(note.image_path, currentSession.user.id);
        }

        const suffix = " (copy)";
        const title = `${String(note.Title).slice(0, 200 - suffix.length)}${suffix}`;
        const { error } = await supabaseClient.from(NOTES_TABLE).insert({
          Title: title,
          Content: note.Content,
          category: note.category || "Personal",
          pinned: false,
          is_public: false,
          image_path: copiedImagePath,
        });

        if (error) throw error;
        copiedImagePath = null;
        currentPage = 0;
        await loadNotes();
        statusMessage.textContent = "Note duplicated.";
        showToast("Note duplicated.", "success");
      } catch (error) {
        let message = error.message;
        if (copiedImagePath) {
          try {
            await removeStorageImage(copiedImagePath);
          } catch (cleanupError) {
            message = `${message} The copied image could not be removed: ${cleanupError.message}`;
          }
        }
        statusMessage.textContent = message;
        showToast(message, "error");
      } finally {
        button.disabled = false;
      }
      return;
    }

    if (button.classList.contains("share-button")) {
      const currentlyPublic = button.dataset.public === "true";
      button.disabled = true;
      statusMessage.textContent = currentlyPublic ? "Making note private..." : "Creating share link...";

      try {
        const { data, error } = await supabaseClient
          .from(NOTES_TABLE)
          .update({ is_public: !currentlyPublic })
          .eq("id", noteId)
          .select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("Could not update sharing status.");
        }

        const updatedNote = data[0];
        await loadNotes();

        if (!currentlyPublic && updatedNote.share_id) {
          const copied = await copyToClipboard(buildShareUrl(updatedNote.share_id));
          statusMessage.textContent = "Note is now public.";
          showToast(
            copied ? "Public link created & copied!" : "Note is now public.",
            "success",
          );
        } else {
          statusMessage.textContent = "Note is now private.";
          showToast("Sharing turned off.", "info");
        }
      } catch (error) {
        statusMessage.textContent = error.message;
        showToast(error.message, "error");
        button.disabled = false;
      }
      return;
    }

    if (button.classList.contains("trash-button")) {
      button.disabled = true;
      statusMessage.textContent = "Moving to trash...";

      try {
        const { data, error } = await supabaseClient
          .from(NOTES_TABLE)
          .update({
            deleted_at: new Date().toISOString(),
            pinned: false,
            is_public: false,
          })
          .eq("id", noteId)
          .select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("Note could not be moved to trash.");
        }

        if (editingNoteId === noteId) resetFormMode();

        await loadNotes();
        statusMessage.textContent = "Moved to trash.";
        showToast("Moved to trash.", "info");
      } catch (error) {
        statusMessage.textContent = error.message;
        showToast(error.message, "error");
        button.disabled = false;
      }
      return;
    }

    if (button.classList.contains("restore-button")) {
      button.disabled = true;
      statusMessage.textContent = "Restoring note...";

      try {
        const { data, error } = await supabaseClient
          .from(NOTES_TABLE)
          .update({ deleted_at: null })
          .eq("id", noteId)
          .select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("Note could not be restored.");
        }

        await loadNotes();
        statusMessage.textContent = "Note restored.";
        showToast("Note restored.", "success");
      } catch (error) {
        statusMessage.textContent = error.message;
        showToast(error.message, "error");
        button.disabled = false;
      }
      return;
    }

    if (button.classList.contains("delete-forever-button")) {
      const actionsRow = button.closest(".note-actions");
      if (!actionsRow) return;

      actionsRow.innerHTML = "";
      const confirmWrap = document.createElement("div");
      confirmWrap.className = "inline-confirm";

      const label = document.createElement("span");
      label.textContent = "Delete forever?";

      const btnGroup = document.createElement("div");
      btnGroup.className = "inline-confirm-actions";

      const cancelBtn = document.createElement("button");
      cancelBtn.className = "card-button cancel-delete-button";
      cancelBtn.type = "button";
      cancelBtn.textContent = "Cancel";
      cancelBtn.dataset.noteId = noteId;

      const yesBtn = document.createElement("button");
      yesBtn.className = "delete-button confirm-delete-button";
      yesBtn.type = "button";
      yesBtn.textContent = "Yes";
      yesBtn.dataset.noteId = noteId;

      btnGroup.append(cancelBtn, yesBtn);
      confirmWrap.append(label, btnGroup);
      actionsRow.append(confirmWrap);
      return;
    }

    if (button.classList.contains("cancel-delete-button")) {
      const actionsRow = button.closest(".note-actions");
      if (!actionsRow) return;

      actionsRow.innerHTML = "";
      const restoreBtn = document.createElement("button");
      restoreBtn.className = "card-button restore-button";
      restoreBtn.type = "button";
      restoreBtn.textContent = "Restore";
      restoreBtn.dataset.noteId = noteId;

      const deleteForeverBtn = document.createElement("button");
      deleteForeverBtn.className = "delete-button delete-forever-button";
      deleteForeverBtn.type = "button";
      deleteForeverBtn.textContent = "Delete forever";
      deleteForeverBtn.dataset.noteId = noteId;

      actionsRow.append(restoreBtn, deleteForeverBtn);
      return;
    }

    if (button.classList.contains("confirm-delete-button")) {
      button.disabled = true;
      statusMessage.textContent = "Deleting permanently...";

      try {
        const { data, error } = await supabaseClient
          .from(NOTES_TABLE)
          .delete()
          .eq("id", noteId)
          .select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("Note could not be deleted.");
        }

        if (data[0].image_path) {
          await deleteStorageImage(data[0].image_path);
        }

        await loadNotes();
        statusMessage.textContent = "Note permanently deleted.";
        showToast("Note permanently deleted.", "info");
      } catch (error) {
        statusMessage.textContent = error.message;
        showToast(error.message, "error");
        button.disabled = false;
      }
    }
  });

  searchInput.addEventListener("input", function () {
    clearSearchButton.hidden = searchInput.value.length === 0;
    currentPage = 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadNotes, 250);
  });

  clearSearchButton.addEventListener("click", function () {
    searchInput.value = "";
    clearSearchButton.hidden = true;
    currentPage = 0;
    clearTimeout(searchTimer);
    searchInput.focus();
    loadNotes();
  });

  for (const button of filterButtons) {
    button.addEventListener("click", function () {
      selectedCategory = button.dataset.category;
      currentPage = 0;
      trashActions.hidden = true;
      emptyTrashConfirm.hidden = true;
      emptyTrashButton.hidden = false;

      for (const pill of filterButtons) {
        pill.setAttribute("aria-pressed", String(pill === button));
      }

      loadNotes();
    });
  }

  previousButton.addEventListener("click", function () {
    if (currentPage > 0) {
      currentPage -= 1;
      loadNotes();
    }
  });

  nextButton.addEventListener("click", function () {
    currentPage += 1;
    loadNotes();
  });

  sortSelect.addEventListener("change", function () {
    selectedSort = sortSelect.value;
    currentPage = 0;
    loadNotes();
  });

  document.addEventListener("keydown", function (event) {
    if (!currentSession || workspace.hidden) return;

    const target = event.target;
    const isTypingField =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
      return;
    }

    if (event.key === "/" && !isTypingField) {
      event.preventDefault();
      searchInput.focus();
      return;
    }

    if (event.key === "Escape") {
      if (document.activeElement === searchInput && searchInput.value.length > 0) {
        searchInput.value = "";
        clearSearchButton.hidden = true;
        currentPage = 0;
        clearTimeout(searchTimer);
        loadNotes();
      } else if (editingNoteId !== null) {
        resetFormMode();
        showToast("Edit cancelled.", "info");
      } else if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
  });
}
