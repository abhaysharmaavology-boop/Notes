import { initAuth } from "./auth.js";
import { activateNotesForSession, clearNotesState, initNotes } from "./notes.js";
import { initSharedView } from "./share.js";
import { initThemeToggle } from "./ui.js";

initThemeToggle();

// If URL has ?share=<uuid>, show the read-only shared note view instead of login
const isSharedPage = initSharedView();
if (!isSharedPage) {
  initNotes();
  initAuth({
    onSignIn: activateNotesForSession,
    onSignOut: clearNotesState,
  });
}
