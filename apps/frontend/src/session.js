import { reactive } from "vue";
import { api } from "./api.js";

// Who is signed in, plus server settings the sign-in page needs
export const session = reactive({
  loaded: false,
  user: null,            // { id, email, displayName, nameHint } or null
  googleClientId: null,  // null when Google sign-in is not set up
});

export async function loadSession(force = false) {
  if (session.loaded && !force) return;
  const [me, cfg] = await Promise.allSettled([api("/me"), api("/config")]);
  session.user = me.status === "fulfilled" ? me.value.user : null;
  if (cfg.status === "fulfilled") session.googleClientId = cfg.value.googleClientId;
  session.loaded = true;
}

// An invite link opened before signing in is remembered here until sign-in finishes
const PENDING_INVITE = "pendingInvite";

export function rememberInvite(code) {
  try { sessionStorage.setItem(PENDING_INVITE, code); } catch { /* storage unavailable */ }
}

export function takePendingInvite() {
  try {
    const code = sessionStorage.getItem(PENDING_INVITE);
    sessionStorage.removeItem(PENDING_INVITE);
    return code;
  } catch {
    return null;
  }
}

// Where to go once someone is signed in
export function homeFor(user) {
  if (!user?.displayName) return "/welcome";
  const invite = takePendingInvite();
  return invite ? `/invite/${invite}` : "/";
}

export async function signOut() {
  await api("/auth/logout", { method: "POST" }).catch(() => {});
  session.user = null;
}
