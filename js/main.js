import { initAuth } from "./auth.js";
import { activateNotesForSession, clearNotesState, initNotes } from "./notes.js";
import { initThemeToggle } from "./ui.js";

initThemeToggle();
initNotes();
initAuth({
  onSignIn: activateNotesForSession,
  onSignOut: clearNotesState,
});
