import { initAuth } from "./auth.js";
import { activateNotesForSession, clearNotesState, initNotes } from "./notes.js";
import { initSharedView } from "./share.js";
import { initThemeToggle } from "./ui.js";

initThemeToggle();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js").catch((error) => {
    console.error("Service worker registration failed:", error);
  });
}

// If URL has ?share=<uuid>, show the read-only shared note view instead of login
const isSharedPage = initSharedView();
if (!isSharedPage) {
  initNotes();
  initAuth({
    onSignIn: activateNotesForSession,
    onSignOut: clearNotesState,
  });
}
