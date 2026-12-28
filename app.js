const SUPABASE_URL = "https://okwnukxbkgrryrgqbwdg.supabase.co";
const SUPABASE_KEY = "sb_publishable_t-ZfdeapZ9wBwHIElEawFw_s9pNcNi-";
const NOTES_TABLE = "Notes";
const STORAGE_BUCKET = "note-images";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

// Official Supabase JS client (loaded from CDN in index.html)
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Auth UI elements
const userBar = document.querySelector("#user-bar");
const userEmailLabel = document.querySelector("#user-email");
const logoutButton = document.querySelector("#logout-button");
const authPanel = document.querySelector("#auth-panel");
const authTabs = document.querySelector("#auth-tabs");
const authHeading = document.querySelector("#auth-heading");
const authDescription = document.querySelector("#auth-description");
const loginTab = document.querySelector("#login-tab");
const signupTab = document.querySelector("#signup-tab");
const authForm = document.querySelector("#auth-form");
const nameGroup = document.querySelector("#name-group");
const authNameInput = document.querySelector("#auth-name");
const authEmailInput = document.querySelector("#auth-email");
const passwordGroup = document.querySelector("#password-group");
const authPasswordInput = document.querySelector("#auth-password");
const togglePasswordButton = document.querySelector("#toggle-password");
const forgotPasswordLink = document.querySelector("#forgot-password-link");
const backToLoginButton = document.querySelector("#back-to-login");
const authSubmitButton = document.querySelector("#auth-submit");
const authStatus = document.querySelector("#auth-status");
const recoveryPanel = document.querySelector("#recovery-panel");
const recoveryForm = document.querySelector("#recovery-form");
const newPasswordInput = document.querySelector("#new-password");
const toggleNewPasswordButton = document.querySelector("#toggle-new-password");
const recoverySubmitButton = document.querySelector("#recovery-submit");
const recoveryStatus = document.querySelector("#recovery-status");
const workspace = document.querySelector("#workspace");

// Notes UI elements
const noteForm = document.querySelector("#note-form");
const composerHeading = document.querySelector("#composer-heading");
const titleInput = document.querySelector("#note-title");
const categoryInput = document.querySelector("#note-category");
const contentInput = document.querySelector("#note-content");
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
const themeToggleButton = document.querySelector("#theme-toggle");
const toastContainer = document.querySelector("#toast-container");

const paginationControls = document.querySelector("#pagination-controls");
const previousButton = document.querySelector("#previous-page");
const nextButton = document.querySelector("#next-page");
const pageIndicator = document.querySelector("#page-indicator");

const NOTES_PER_PAGE = 10;
let authMode = "login"; // "login", "signup", or "forgot"
let isRecoveringPassword = false;
let currentSession = null;
let activeUserId = null;
let currentPage = 0;
let selectedCategory = "All"; // "All", "Personal", "Work", "Ideas", or "Trash"
let selectedSort = "newest"; // "newest", "oldest", "updated", or "title"
let editingNoteId = null;
let editingImagePath = null;
let removeExistingImage = false;
let loadedNotes = [];
let searchTimer = null;
let notesChannel = null;
let hasLoadedOnce = false;

// --- Dark Mode ---
const sunIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const moonIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>';

function updateThemeButton() {
  const isDark = document.documentElement.dataset.theme === "dark";
  themeToggleButton.innerHTML = isDark ? sunIcon : moonIcon;
  themeToggleButton.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
  themeToggleButton.title = isDark ? "Switch to light mode" : "Switch to dark mode";
}

themeToggleButton.addEventListener("click", function () {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = nextTheme;
  localStorage.setItem("notes-theme", nextTheme);
  updateThemeButton();
});

updateThemeButton();

// --- Toast Notifications ---
function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast is-${type}`;
  toast.textContent = message;
  toastContainer.append(toast);

  setTimeout(function () {
    toast.classList.add("is-leaving");
    setTimeout(function () {
      toast.remove();
    }, 200);
  }, 3000);
}

// --- Loading Skeletons ---
function showLoadingSkeletons(count = 6) {
  notesList.innerHTML = "";
  for (let i = 0; i < count; i += 1) {
    const skeleton = document.createElement("li");
    skeleton.className = "skeleton-item";
    skeleton.setAttribute("aria-hidden", "true");
    notesList.append(skeleton);
  }
}

// --- Export Notes (JSON / CSV) ---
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
    .select("id,Title,Content,category,pinned,created_at,updated_at")
    .is("deleted_at", null)
    .order("pinned", { ascending: false })
    .order("id", { ascending: false });

  if (error) throw error;
  return data || [];
}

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

// Format ISO dates from Supabase into a short label like "Dec 25"
function formatDate(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

// Show either the user's saved display name or their email
function getUserLabel(user) {
  return user?.user_metadata?.display_name || user?.email || "";
}

// Toggle password input visibility (eye button)
function setupPasswordToggle(input, button) {
  const eyeOpenIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOffIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.3"/><path d="M6.6 6.6A17.7 17.7 0 0 0 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.4-1.6"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

  button.addEventListener("click", function () {
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    button.setAttribute("aria-pressed", String(isHidden));
    button.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
    button.innerHTML = isHidden ? eyeOffIcon : eyeOpenIcon;
  });
}

setupPasswordToggle(authPasswordInput, togglePasswordButton);
setupPasswordToggle(newPasswordInput, toggleNewPasswordButton);

// Switch between Log in, Sign up, and Forgot password modes
function setAuthMode(mode) {
  authMode = mode;
  const isLogin = mode === "login";
  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";

  authTabs.hidden = isForgot;
  loginTab.setAttribute("aria-pressed", String(isLogin));
  signupTab.setAttribute("aria-pressed", String(isSignup));
  nameGroup.hidden = !isSignup;
  passwordGroup.hidden = isForgot;
  authPasswordInput.required = !isForgot;
  forgotPasswordLink.hidden = !isLogin;
  backToLoginButton.hidden = !isForgot;

  if (isLogin) {
    authHeading.textContent = "Welcome back";
    authDescription.textContent = "Log in with your email and password to access your notes.";
    authPasswordInput.autocomplete = "current-password";
    authSubmitButton.textContent = "Log in";
  } else if (isSignup) {
    authHeading.textContent = "Create your account";
    authDescription.textContent = "Sign up with an email and password (at least 6 characters).";
    authPasswordInput.autocomplete = "new-password";
    authSubmitButton.textContent = "Create account";
  } else {
    authHeading.textContent = "Reset your password";
    authDescription.textContent = "Enter your email and we will send you a password reset link.";
    authSubmitButton.textContent = "Send reset link";
  }

  authStatus.textContent = "";
}

// Switch the left form back from Edit mode to Create mode
function resetFormMode() {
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

// Load a note into the left form for editing
function startEditingNote(note) {
  editingNoteId = note.id;
  editingImagePath = note.image_path || null;
  removeExistingImage = false;
  titleInput.value = note.Title;
  contentInput.value = note.Content;
  categoryInput.value = note.category || "Personal";
  imageInput.value = "";

  if (editingImagePath) {
    const fileName = editingImagePath.split("/").pop();
    existingImageName.textContent = `Current: ${fileName}`;
    existingImageRow.hidden = false;
  } else {
    existingImageRow.hidden = true;
  }

  composerHeading.textContent = "Edit note";
  submitButton.textContent = "Save changes";
  cancelEditButton.hidden = false;
  titleInput.focus();
  noteForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// Upload an image file to Supabase Storage inside the user's own folder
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

// Fetch temporary signed URLs for all image attachments on the current page
async function getSignedImageUrls(notes) {
  const paths = notes.map((note) => note.image_path).filter(Boolean);
  const urlMap = {};

  if (paths.length === 0) {
    return urlMap;
  }

  const { data, error } = await supabaseClient.storage
    .from(STORAGE_BUCKET)
    .createSignedUrls(paths, 3600); // Valid for 1 hour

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

// Delete a file from Supabase Storage (best effort)
async function deleteStorageImage(path) {
  if (!path) return;
  const { error } = await supabaseClient.storage.from(STORAGE_BUCKET).remove([path]);
  if (error) {
    console.warn("Could not remove image from storage:", error);
  }
}

// Open a live WebSocket subscription so changes sync across tabs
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

// Close the Realtime subscription when signing out
function stopRealtime() {
  if (notesChannel) {
    supabaseClient.removeChannel(notesChannel);
    notesChannel = null;
  }
}

// Show either the Login screen, Password Reset screen, or Notes workspace
function updateAuthUI(session) {
  const nextUserId = session ? session.user.id : null;
  currentSession = session;

  if (isRecoveringPassword && session) {
    authPanel.hidden = true;
    workspace.hidden = true;
    userBar.hidden = true;
    recoveryPanel.hidden = false;
    return;
  }

  recoveryPanel.hidden = true;

  if (session) {
    authPanel.hidden = true;
    workspace.hidden = false;
    userBar.hidden = false;
    userEmailLabel.textContent = getUserLabel(session.user);

    if (activeUserId !== nextUserId) {
      activeUserId = nextUserId;
      currentPage = 0;
      loadNotes();
      startRealtime();
    }
  } else {
    activeUserId = null;
    hasLoadedOnce = false;
    stopRealtime();
    authPanel.hidden = false;
    workspace.hidden = true;
    userBar.hidden = true;
    userEmailLabel.textContent = "";
    loadedNotes = [];
    notesList.innerHTML = "";
    searchInput.value = "";
    clearSearchButton.hidden = true;
    resetFormMode();
    statusMessage.textContent = "";
  }
}

// Listen for login, logout, password recovery links, saved session, and token refresh
supabaseClient.auth.onAuthStateChange(function (event, session) {
  if (event === "PASSWORD_RECOVERY") {
    isRecoveringPassword = true;
  }
  updateAuthUI(session);
});

loginTab.addEventListener("click", function () {
  setAuthMode("login");
});

signupTab.addEventListener("click", function () {
  setAuthMode("signup");
});

forgotPasswordLink.addEventListener("click", function () {
  setAuthMode("forgot");
});

backToLoginButton.addEventListener("click", function () {
  setAuthMode("login");
});

// Handle Sign up, Log in, or Forgot password form submit
authForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  const email = authEmailInput.value.trim();
  const password = authPasswordInput.value;
  const displayName = authNameInput.value.trim();

  authSubmitButton.disabled = true;
  if (authMode === "login") {
    authStatus.textContent = "Logging in...";
  } else if (authMode === "signup") {
    authStatus.textContent = "Creating account...";
  } else {
    authStatus.textContent = "Sending reset link...";
  }

  try {
    if (authMode === "login") {
      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      authForm.reset();
      authStatus.textContent = "";
    } else if (authMode === "signup") {
      const { data, error } = await supabaseClient.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: displayName ? { display_name: displayName } : {},
        },
      });
      if (error) throw error;

      authForm.reset();
      if (data.session) {
        authStatus.textContent = "";
      } else {
        authStatus.textContent = "Account created! Check your email to confirm before logging in.";
      }
    } else {
      const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) throw error;
      authStatus.textContent = "Password reset link sent! Check your email inbox.";
    }
  } catch (error) {
    authStatus.textContent = error.message;
  } finally {
    authSubmitButton.disabled = false;
  }
});

// Handle setting a new password after clicking the reset email link
recoveryForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  const newPassword = newPasswordInput.value;
  recoverySubmitButton.disabled = true;
  recoveryStatus.textContent = "Updating password...";

  try {
    const { data, error } = await supabaseClient.auth.updateUser({ password: newPassword });
    if (error) throw error;

    isRecoveringPassword = false;
    recoveryForm.reset();
    recoveryStatus.textContent = "";
    currentSession.user = data.user;
    updateAuthUI(currentSession);
    statusMessage.textContent = "Password updated successfully.";
  } catch (error) {
    recoveryStatus.textContent = error.message;
  } finally {
    recoverySubmitButton.disabled = false;
  }
});

// Click your name/email pill at the top right to edit your display name
userEmailLabel.addEventListener("click", async function () {
  if (!currentSession) return;

  const currentName = currentSession.user.user_metadata?.display_name || "";
  const updatedName = prompt("Enter your display name:", currentName);
  if (updatedName === null) return;

  try {
    const { data, error } = await supabaseClient.auth.updateUser({
      data: { display_name: updatedName.trim() },
    });
    if (error) throw error;

    currentSession.user = data.user;
    userEmailLabel.textContent = getUserLabel(data.user);
    statusMessage.textContent = "Display name updated.";
    showToast("Display name updated.", "success");
  } catch (error) {
    statusMessage.textContent = error.message;
    showToast(error.message, "error");
  }
});

// Sign out
logoutButton.addEventListener("click", async function () {
  logoutButton.disabled = true;
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
    authStatus.textContent = "You have been signed out.";
  } catch (error) {
    statusMessage.textContent = error.message;
  } finally {
    logoutButton.disabled = false;
  }
});

removeImageButton.addEventListener("click", function () {
  removeExistingImage = true;
  imageInput.value = "";
  existingImageRow.hidden = true;
  statusMessage.textContent = "Image will be removed when you save changes.";
});

// 1. Read notes using supabaseClient.from("Notes")
async function loadNotes() {
  if (!currentSession) return;

  const isTrashView = selectedCategory === "Trash";
  const search = searchInput.value.trim();
  const from = currentPage * NOTES_PER_PAGE;
  const to = from + NOTES_PER_PAGE - 1;

  clearSearchButton.hidden = searchInput.value.length === 0;
  statusMessage.textContent = search ? "Searching..." : "Loading notes...";

  if (!hasLoadedOnce) {
    showLoadingSkeletons(6);
  }

  let query = supabaseClient
    .from(NOTES_TABLE)
    .select("*", { count: "exact" })
    .range(from, to);

  if (isTrashView) {
    query = query
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false });
  } else {
    query = query
      .is("deleted_at", null)
      .order("pinned", { ascending: false });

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

  if (search) {
    query = query.or(`Title.ilike.%${search}%,Content.ilike.%${search}%`);
  }

  try {
    const { data: notes, count, error } = await query;
    if (error) throw error;

    const totalCount = count ?? 0;
    const totalPages = Math.ceil(totalCount / NOTES_PER_PAGE);

    if (totalPages > 0 && currentPage >= totalPages) {
      currentPage = totalPages - 1;
      await loadNotes();
      return;
    }

    const imageUrls = await getSignedImageUrls(notes);

    hasLoadedOnce = true;
    loadedNotes = notes;
    notesCountBadge.textContent = isTrashView
      ? `${totalCount} in trash`
      : `${totalCount} ${totalCount === 1 ? "note" : "notes"}`;
    showNotes(notes, totalCount, search, imageUrls, isTrashView);
    updatePagination(totalPages);
  } catch (error) {
    hasLoadedOnce = true;
    statusMessage.textContent = error.message;
    showToast(error.message, "error");
  }
}

// 2. Display notes on the page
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

    const details = document.createElement("div");
    details.className = "note-details";

    const detailsInner = document.createElement("div");
    detailsInner.className = "note-details-inner";

    const content = document.createElement("p");
    content.textContent = note.Content;
    detailsInner.append(content);

    // Optional image attachment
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
      const pinButton = document.createElement("button");
      pinButton.className = "card-button pin-button";
      pinButton.type = "button";
      pinButton.textContent = isPinned ? "Unpin" : "Pin";
      pinButton.dataset.noteId = note.id;
      pinButton.dataset.pinned = String(isPinned);
      pinButton.setAttribute("aria-pressed", String(isPinned));

      const rightActions = document.createElement("div");
      rightActions.className = "note-actions-right";

      const editButton = document.createElement("button");
      editButton.className = "card-button edit-button";
      editButton.type = "button";
      editButton.textContent = "Edit";
      editButton.dataset.noteId = note.id;

      const deleteButton = document.createElement("button");
      deleteButton.className = "delete-button trash-button";
      deleteButton.type = "button";
      deleteButton.textContent = "Trash";
      deleteButton.dataset.noteId = note.id;

      rightActions.append(editButton, deleteButton);
      actions.append(pinButton, rightActions);
    }

    detailsInner.append(meta, actions);
    details.append(detailsInner);
    card.append(title, details);
    item.append(card);
    notesList.append(item);
  }

  statusMessage.textContent = `Showing ${notes.length} of ${totalCount} note(s).`;
}

// 3. Update Previous / Next buttons
function updatePagination(totalPages) {
  paginationControls.hidden = totalPages <= 1;
  pageIndicator.textContent = `Page ${currentPage + 1} of ${totalPages}`;
  previousButton.disabled = currentPage === 0;
  nextButton.disabled = currentPage >= totalPages - 1;
}

// 4. Add a new note (INSERT) or save edits (UPDATE)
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

      // Postgres trigger automatically updates updated_at!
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

      // Clean up old file if replaced or removed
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
    // If database write failed after uploading a new file, clean up the orphan image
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

// 5. Handle Pin, Edit, Trash, Restore, and Delete Forever button clicks
notesList.addEventListener("click", async function (event) {
  const button = event.target.closest("button");
  if (!button || !currentSession) return;

  const noteId = Number(button.dataset.noteId);
  const note = loadedNotes.find((item) => item.id === noteId);

  // Edit button
  if (button.classList.contains("edit-button")) {
    if (note) startEditingNote(note);
    return;
  }

  // Pin / Unpin button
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

  // Move to Trash (soft delete)
  if (button.classList.contains("trash-button")) {
    button.disabled = true;
    statusMessage.textContent = "Moving to trash...";

    try {
      const { data, error } = await supabaseClient
        .from(NOTES_TABLE)
        .update({ deleted_at: new Date().toISOString(), pinned: false })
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

  // Restore from Trash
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

  // Step 1 of inline Delete forever confirmation (replaces browser confirm())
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

  // Cancel inline delete confirmation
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

  // Confirm permanent delete + remove image from Storage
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

// 6. Search (waits 250ms after you stop typing) + Clear button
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

// 7. Category & Trash filter pills
for (const button of filterButtons) {
  button.addEventListener("click", function () {
    selectedCategory = button.dataset.category;
    currentPage = 0;

    for (const pill of filterButtons) {
      pill.setAttribute("aria-pressed", String(pill === button));
    }

    loadNotes();
  });
}

// 8. Pagination buttons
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

// 9. Sort dropdown
sortSelect.addEventListener("change", function () {
  selectedSort = sortSelect.value;
  currentPage = 0;
  loadNotes();
});

// 10. Keyboard shortcuts ("/" or Ctrl+K to search, Escape to clear/cancel)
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
