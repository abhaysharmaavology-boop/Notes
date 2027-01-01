import { supabaseClient } from "./config.js";
import { setupPasswordToggle, showToast } from "./ui.js";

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
const googleSignInButton = document.querySelector("#google-signin-button");
const googleSignInDivider = document.querySelector("#google-signin-divider");
const authStatus = document.querySelector("#auth-status");
const recoveryPanel = document.querySelector("#recovery-panel");
const recoveryForm = document.querySelector("#recovery-form");
const newPasswordInput = document.querySelector("#new-password");
const toggleNewPasswordButton = document.querySelector("#toggle-new-password");
const recoverySubmitButton = document.querySelector("#recovery-submit");
const recoveryStatus = document.querySelector("#recovery-status");
const workspace = document.querySelector("#workspace");

let authMode = "login"; // "login", "signup", or "forgot"
let isRecoveringPassword = false;
let currentSession = null;
let activeUserId = null;

function getUserLabel(user) {
  return (
    user?.user_metadata?.display_name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email ||
    ""
  );
}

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
  googleSignInButton.hidden = isForgot;
  googleSignInDivider.hidden = isForgot;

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

export function initAuth({ onSignIn, onSignOut }) {
  setupPasswordToggle(authPasswordInput, togglePasswordButton);
  setupPasswordToggle(newPasswordInput, toggleNewPasswordButton);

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
        onSignIn(session);
      }
    } else {
      activeUserId = null;
      authPanel.hidden = false;
      workspace.hidden = true;
      userBar.hidden = true;
      userEmailLabel.textContent = "";
      onSignOut();
    }
  }

  supabaseClient.auth.onAuthStateChange(function (event, session) {
    if (event === "PASSWORD_RECOVERY") {
      isRecoveringPassword = true;
    }
    updateAuthUI(session);
  });

  loginTab.addEventListener("click", () => setAuthMode("login"));
  signupTab.addEventListener("click", () => setAuthMode("signup"));
  forgotPasswordLink.addEventListener("click", () => setAuthMode("forgot"));
  backToLoginButton.addEventListener("click", () => setAuthMode("login"));

  googleSignInButton.addEventListener("click", async function () {
    googleSignInButton.disabled = true;
    authStatus.textContent = "Redirecting to Google...";

    try {
      const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch (error) {
      authStatus.textContent = error.message;
      googleSignInButton.disabled = false;
    }
  });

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
        authStatus.textContent = data.session
          ? ""
          : "Account created! Check your email to confirm before logging in.";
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
      showToast("Password updated successfully.", "success");
    } catch (error) {
      recoveryStatus.textContent = error.message;
    } finally {
      recoverySubmitButton.disabled = false;
    }
  });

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
      showToast("Display name updated.", "success");
    } catch (error) {
      showToast(error.message, "error");
    }
  });

  logoutButton.addEventListener("click", async function () {
    logoutButton.disabled = true;
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) throw error;
      authStatus.textContent = "You have been signed out.";
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      logoutButton.disabled = false;
    }
  });
}
