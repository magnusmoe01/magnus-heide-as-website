import { api, saveSession } from "./api";

/** Passkeys (WebAuthn, f.eks. Face ID). Serveren sjekker svarene; her oversettes de bare til og fra JSON. */

export const passkeySupported = () => !!(window.PublicKeyCredential && navigator.credentials);

const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toB64 = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const withBytes = (list = []) => list.map((c) => ({ ...c, id: fromB64(c.id) }));

function toJSON(credential) {
  const response = {};
  for (const key of ["clientDataJSON", "attestationObject", "authenticatorData", "signature", "userHandle"]) {
    if (credential.response[key]) response[key] = toB64(credential.response[key]);
  }
  return { id: credential.id, rawId: toB64(credential.rawId), type: credential.type, response };
}

export async function addPasskey(name) {
  const o = await api("/api/passkey/register/options", { method: "POST" });
  const credential = await navigator.credentials.create({
    publicKey: {
      ...o,
      challenge: fromB64(o.challenge),
      user: { ...o.user, id: fromB64(o.user.id) },
      excludeCredentials: withBytes(o.excludeCredentials),
    },
  });
  await api("/api/passkey/register/verify", { method: "POST", body: { credential: toJSON(credential), name } });
}

export async function passkeyLogin() {
  let o;
  try {
    o = await api("/api/passkey/login/options", { method: "POST", anonymous: true });
  } catch (err) {
    // En eldre server kjenner ikke adressen, og svarer at man ikke er innlogget.
    if ([401, 403, 404].includes(err.status)) throw new Error("Mbot-serveren støtter ikke Face ID ennå.");
    throw err;
  }
  const credential = await navigator.credentials.get({
    publicKey: { ...o, challenge: fromB64(o.challenge), allowCredentials: withBytes(o.allowCredentials) },
  });
  const { session } = await api("/api/passkey/login/verify", {
    method: "POST",
    body: { credential: toJSON(credential) },
    anonymous: true,
  });
  saveSession(session, "passkey");
}

export function passkeyError(err) {
  if (err.name === "NotAllowedError" || err.name === "AbortError") return "Avbrutt. Prøv igjen.";
  if (err.message === "passkey not accepted") return "Face ID ble ikke godtatt. Logg inn med passord og kode.";
  if (err.message === "not found") return "Mbot-serveren støtter ikke Face ID ennå.";
  return err.message;
}
