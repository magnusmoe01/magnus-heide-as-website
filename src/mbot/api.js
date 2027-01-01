import { initializeApp } from "firebase/app";
import { browserSessionPersistence, getAuth, setPersistence, signOut as firebaseSignOut } from "firebase/auth";

const firebaseApp = initializeApp({
  apiKey: "AIzaSyBfPpXx0kxuFsaLM_CTnl5YWgpHYupquCk",
  authDomain: "magnusheide-admin.firebaseapp.com",
  projectId: "magnusheide-admin",
  appId: "1:419209093759:web:32c49b09d5dcfb3b20d54a",
});
export const auth = getAuth(firebaseApp);
// Innloggingen varer bare så lenge fanen er åpen.
export const ready = setPersistence(auth, browserSessionPersistence);

const API = (import.meta.env.VITE_MBOT_API_URL || "https://mbot-xak38g.fly.dev").replace(/\/+$/, "");
const SESSION_KEY = "mbot-admin-session";
const KIND_KEY = "mbot-admin-session-kind"; // "passkey" når økten står på egne bein, uten Firebase

let sessionEnded = () => {};
export const onSessionEnd = (fn) => (sessionEnded = fn);

export const hasSession = () => !!sessionStorage.getItem(SESSION_KEY);
export const isPasskeySession = () => hasSession() && sessionStorage.getItem(KIND_KEY) === "passkey";

export function saveSession(session, kind = "code") {
  sessionStorage.setItem(SESSION_KEY, session);
  sessionStorage.setItem(KIND_KEY, kind);
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(KIND_KEY);
}

export async function signOut() {
  clearSession();
  sessionEnded();
  await firebaseSignOut(auth);
}

/** `anonymous`: uten innlogging (innlogging med passkey). */
export async function api(path, { method = "GET", body, anonymous = false } = {}) {
  const headers = {};
  if (!anonymous) {
    const user = auth.currentUser;
    const session = sessionStorage.getItem(SESSION_KEY);
    if (!user && !isPasskeySession()) throw new Error("Ikke innlogget.");
    if (user) headers.authorization = `Bearer ${await user.getIdToken()}`;
    if (session) headers["x-mbot-session"] = session;
  }
  if (body) headers["content-type"] = "application/json";
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  const json = await res.json().catch(() => ({}));
  if (!anonymous && res.status === 401 && (json.needCode || isPasskeySession())) {
    clearSession();
    sessionEnded();
  }
  if (!res.ok) throw Object.assign(new Error(json.error || `Feil ${res.status}`), { status: res.status });
  return json;
}
