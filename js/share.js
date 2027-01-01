import { NOTES_TABLE, supabaseClient } from "./config.js";
import { renderMarkdown } from "./markdown.js";
import { formatDate, showToast } from "./ui.js";

const authPanel = document.querySelector("#auth-panel");
const workspace = document.querySelector("#workspace");
const sharedPanel = document.querySelector("#shared-panel");
const sharedTitle = document.querySelector("#shared-title");
const sharedMeta = document.querySelector("#shared-meta");
const sharedContent = document.querySelector("#shared-content");
const sharedCopyButton = document.querySelector("#shared-copy-button");

const CATEGORY_COLORS = {
  Personal: "var(--cat-personal)",
  Work: "var(--cat-work)",
  Ideas: "var(--cat-ideas)",
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildShareUrl(shareId) {
  return `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(shareId)}`;
}

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    prompt("Copy this share link:", text);
    return false;
  }
}

function renderSharedError(message) {
  sharedTitle.textContent = "Note unavailable";
  sharedMeta.innerHTML = "";
  sharedContent.textContent = message;
  sharedCopyButton.hidden = true;
}

export function initSharedView() {
  const shareId = new URLSearchParams(window.location.search).get("share");
  if (!shareId) {
    return false;
  }

  authPanel.hidden = true;
  workspace.hidden = true;
  sharedPanel.hidden = false;

  if (!UUID_PATTERN.test(shareId)) {
    renderSharedError("This share link is invalid.");
    return true;
  }

  const shareUrl = buildShareUrl(shareId);
  sharedCopyButton.addEventListener("click", async function () {
    const copied = await copyToClipboard(shareUrl);
    if (copied) {
      showToast("Share link copied!", "success");
    }
  });

  loadSharedNote(shareId);
  return true;
}

async function loadSharedNote(shareId) {
  try {
    // Only select safe public columns (no user_id or private image_path)
    const { data: note, error } = await supabaseClient
      .from(NOTES_TABLE)
      .select("Title,Content,category,created_at,updated_at")
      .eq("share_id", shareId)
      .eq("is_public", true)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) throw error;

    if (!note) {
      renderSharedError("This shared note wasn't found or is no longer public.");
      return;
    }

    const category = note.category || "Personal";
    sharedTitle.textContent = note.Title;
    sharedContent.replaceChildren(renderMarkdown(note.Content));
    document.title = `${note.Title} | Shared Note`;

    sharedMeta.innerHTML = "";
    const categoryBadge = document.createElement("span");
    categoryBadge.className = "note-category-badge";
    categoryBadge.textContent = category;
    categoryBadge.style.setProperty("--dot-color", CATEGORY_COLORS[category] || "var(--accent)");
    sharedMeta.append(categoryBadge);

    if (note.created_at) {
      const dateText = document.createElement("span");
      dateText.textContent = note.updated_at
        ? `Updated ${formatDate(note.updated_at)}`
        : formatDate(note.created_at);
      sharedMeta.append(dateText);
    }

    sharedCopyButton.hidden = false;
  } catch (error) {
    renderSharedError(error.message || "Could not load this shared note.");
  }
}
