const SUPABASE_URL = "https://okwnukxbkgrryrgqbwdg.supabase.co";
const SUPABASE_KEY = "sb_publishable_t-ZfdeapZ9wBwHIElEawFw_s9pNcNi-";
const NOTES_URL = `${SUPABASE_URL}/rest/v1/Notes`;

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
const submitButton = noteForm.querySelector('button[type="submit"]');
const cancelEditButton = document.querySelector("#cancel-edit");

const searchInput = document.querySelector("#note-search");
const clearSearchButton = document.querySelector("#clear-search");
const filterButtons = document.querySelectorAll(".filter-pill");
const notesCountBadge = document.querySelector("#notes-count");
const notesList = document.querySelector("#notes-list");
const statusMessage = document.querySelector("#status");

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
let selectedCategory = "All";
let editingNoteId = null;
let loadedNotes = [];
let searchTimer = null;
let notesChannel = null;

// Send the logged-in user's JWT access_token so Postgres knows auth.uid()
function getHeaders() {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${currentSession ? currentSession.access_token : SUPABASE_KEY}`,
    "Content-Type": "application/json",
  };
}

// Format ISO dates from Supabase into a short label like "Dec 25"
function formatDate(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

// Show the real Supabase error message if one is returned
async function getErrorMessage(response, fallback) {
  try {
    const data = await response.json();
    return data.message || data.error || fallback;
  } catch {
    return fallback;
  }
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
  noteForm.reset();
  composerHeading.textContent = "Create a note";
  submitButton.innerHTML = '<span class="button-plus" aria-hidden="true">+</span> Add note';
  cancelEditButton.hidden = true;
}

// Load a note into the left form for editing
function startEditingNote(note) {
  editingNoteId = note.id;
  titleInput.value = note.Title;
  contentInput.value = note.Content;
  categoryInput.value = note.category || "Personal";
  composerHeading.textContent = "Edit note";
  submitButton.textContent = "Save changes";
  cancelEditButton.hidden = false;
  titleInput.focus();
  noteForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// Open a live WebSocket subscription so changes sync across tabs
function startRealtime() {
  stopRealtime();

  notesChannel = supabaseClient
    .channel("notes-changes")
    .on(
      "postgres_changes",
      {
        event: "*", // Listen for INSERT, UPDATE, and DELETE
        schema: "public",
        table: "Notes",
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
  } catch (error) {
    statusMessage.textContent = error.message;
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

// 1. Read notes from Supabase (GET)
async function loadNotes() {
  if (!currentSession) return;

  const search = searchInput.value.trim();
  const offset = currentPage * NOTES_PER_PAGE;

  clearSearchButton.hidden = searchInput.value.length === 0;
  statusMessage.textContent = search ? "Searching..." : "Loading notes...";

  let url = `${NOTES_URL}?select=*&order=pinned.desc,id.desc&limit=${NOTES_PER_PAGE}&offset=${offset}`;

  if (selectedCategory !== "All") {
    url += `&category=eq.${encodeURIComponent(selectedCategory)}`;
  }

  if (search) {
    const filter = `(Title.ilike.%${search}%,Content.ilike.%${search}%)`;
    url += `&or=${encodeURIComponent(filter)}`;
  }

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        ...getHeaders(),
        Prefer: "count=exact",
      },
    });

    if (!response.ok) {
      throw new Error(await getErrorMessage(response, "Could not load notes."));
    }

    const notes = await response.json();
    const contentRange = response.headers.get("Content-Range"); // e.g. "0-9/200"
    const totalCount = Number(contentRange.split("/")[1]);
    const totalPages = Math.ceil(totalCount / NOTES_PER_PAGE);

    if (totalPages > 0 && currentPage >= totalPages) {
      currentPage = totalPages - 1;
      await loadNotes();
      return;
    }

    loadedNotes = notes;
    notesCountBadge.textContent = `${totalCount} ${totalCount === 1 ? "note" : "notes"}`;
    showNotes(notes, totalCount, search);
    updatePagination(totalPages);
  } catch (error) {
    statusMessage.textContent = error.message;
  }
}

// 2. Display notes on the page
function showNotes(notes, totalCount, search) {
  notesList.innerHTML = "";

  if (notes.length === 0) {
    if (search) {
      statusMessage.textContent = `No notes found for "${search}".`;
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

    if (isPinned) {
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

    const meta = document.createElement("div");
    meta.className = "note-meta";

    const categoryBadge = document.createElement("span");
    categoryBadge.className = "note-category-badge";
    categoryBadge.textContent = category;
    meta.append(categoryBadge);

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

    const actions = document.createElement("div");
    actions.className = "note-actions";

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
    deleteButton.className = "delete-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.dataset.noteId = note.id;

    rightActions.append(editButton, deleteButton);
    actions.append(pinButton, rightActions);
    detailsInner.append(content, meta, actions);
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

// 4. Add a new note (POST) or save edits (PATCH)
noteForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  if (!currentSession) return;

  const title = titleInput.value.trim();
  const content = contentInput.value.trim();
  const category = categoryInput.value;

  if (!title || !content) {
    statusMessage.textContent = "Please enter both a title and content.";
    return;
  }

  const isEditing = editingNoteId !== null;
  submitButton.disabled = true;
  statusMessage.textContent = isEditing ? "Saving changes..." : "Adding note...";

  try {
    if (isEditing) {
      const response = await fetch(`${NOTES_URL}?id=eq.${editingNoteId}`, {
        method: "PATCH",
        headers: {
          ...getHeaders(),
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          Title: title,
          Content: content,
          category,
          updated_at: new Date().toISOString(),
        }),
      });

      if (!response.ok) {
        throw new Error(await getErrorMessage(response, "Could not update note."));
      }

      const updatedRows = await response.json();
      if (updatedRows.length === 0) {
        throw new Error("Note could not be updated. Check your UPDATE policy in Supabase.");
      }

      resetFormMode();
      await loadNotes();
      statusMessage.textContent = "Note updated.";
    } else {
      const response = await fetch(NOTES_URL, {
        method: "POST",
        headers: {
          ...getHeaders(),
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          Title: title,
          Content: content,
          category,
          pinned: false,
        }),
      });

      if (!response.ok) {
        throw new Error(await getErrorMessage(response, "Could not add note."));
      }

      noteForm.reset();
      searchInput.value = "";
      clearSearchButton.hidden = true;
      currentPage = 0;
      await loadNotes();
      statusMessage.textContent = "Note added.";
    }
  } catch (error) {
    statusMessage.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

cancelEditButton.addEventListener("click", function () {
  resetFormMode();
  statusMessage.textContent = "Edit cancelled.";
});

// 5. Handle Pin, Edit, and Delete button clicks inside note cards
notesList.addEventListener("click", async function (event) {
  const button = event.target.closest("button");
  if (!button || !currentSession) return;

  const noteId = Number(button.dataset.noteId);

  // Edit button -> load note into the form
  if (button.classList.contains("edit-button")) {
    const note = loadedNotes.find((item) => item.id === noteId);
    if (note) {
      startEditingNote(note);
    }
    return;
  }

  // Pin / Unpin button -> PATCH pinned boolean
  if (button.classList.contains("pin-button")) {
    const currentlyPinned = button.dataset.pinned === "true";
    button.disabled = true;
    statusMessage.textContent = currentlyPinned ? "Unpinning note..." : "Pinning note...";

    try {
      const response = await fetch(`${NOTES_URL}?id=eq.${noteId}`, {
        method: "PATCH",
        headers: {
          ...getHeaders(),
          Prefer: "return=representation",
        },
        body: JSON.stringify({ pinned: !currentlyPinned }),
      });

      if (!response.ok) {
        throw new Error(await getErrorMessage(response, "Could not update pin status."));
      }

      const updatedRows = await response.json();
      if (updatedRows.length === 0) {
        throw new Error("Could not update pin status. Check your UPDATE policy in Supabase.");
      }

      await loadNotes();
      statusMessage.textContent = currentlyPinned ? "Note unpinned." : "Note pinned.";
    } catch (error) {
      statusMessage.textContent = error.message;
      button.disabled = false;
    }
    return;
  }

  // Delete button -> DELETE row
  if (button.classList.contains("delete-button")) {
    if (!confirm("Delete this note?")) return;

    button.disabled = true;
    statusMessage.textContent = "Deleting note...";

    try {
      const response = await fetch(`${NOTES_URL}?id=eq.${noteId}`, {
        method: "DELETE",
        headers: {
          ...getHeaders(),
          Prefer: "return=representation",
        },
      });

      if (!response.ok) {
        throw new Error(await getErrorMessage(response, "Could not delete note."));
      }

      const deletedRows = await response.json();
      if (deletedRows.length === 0) {
        statusMessage.textContent = "Note could not be deleted.";
        button.disabled = false;
        return;
      }

      if (editingNoteId === noteId) {
        resetFormMode();
      }

      await loadNotes();
      statusMessage.textContent = "Note deleted.";
    } catch (error) {
      statusMessage.textContent = error.message;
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

// 7. Category filter pills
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
