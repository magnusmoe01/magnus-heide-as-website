import { useCallback, useEffect, useState } from "react";
import { api, isPasskeySession } from "./api";
import { addPasskey, passkeyError, passkeyLogin, passkeySupported } from "./passkey";

const DISMISSED_KEY = "mbot-passkey-offer-done";

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("nb-NO", { dateStyle: "short" }) : "–");
const deviceName = () => navigator.userAgent.match(/iPhone|iPad|Macintosh|Android|Windows/)?.[0] ?? "Passkey";

export function PasskeyLoginButton({ onDone }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!passkeySupported()) return null;

  async function login() {
    setBusy(true);
    setError("");
    try {
      await passkeyLogin();
      onDone();
    } catch (err) {
      setError(passkeyError(err));
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="r-btn" onClick={login} disabled={busy}>
        {busy ? "Venter på Face ID…" : "Logg inn med Face ID"}
      </button>
      {error && <p className="m-error">{error}</p>}
    </>
  );
}

/** Tilbys etter innlogging med passord og kode, til den er satt opp eller avvist. */
export function PasskeyOffer() {
  const [show, setShow] = useState(false);
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!passkeySupported() || isPasskeySession() || localStorage.getItem(DISMISSED_KEY)) return;
    // Vises bare når serveren kjenner passkeys.
    api("/api/passkey").then(() => setShow(true), () => {});
  }, []);

  if (!show) return null;

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, "1");
    setShow(false);
  }

  async function add() {
    setNote("");
    try {
      await addPasskey(deviceName());
      localStorage.setItem(DISMISSED_KEY, "1");
      setDone(true);
    } catch (err) {
      setNote(passkeyError(err));
    }
  }

  return (
    <section className="r-card m-offer">
      <p>{done ? "Face ID er satt opp. Neste gang kan du logge inn med den." : "Vil du logge inn med Face ID neste gang?"}</p>
      <span className="r-actions">
        {!done && (
          <button className="r-btn r-btn-primary" onClick={add}>
            Sett opp Face ID
          </button>
        )}
        <button className="r-btn r-btn-ghost" onClick={dismiss}>
          {done ? "Lukk" : "Ikke nå"}
        </button>
      </span>
      {note && <p className="m-error">{note}</p>}
    </section>
  );
}

export function PasskeyList() {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    setError("");
    api("/api/passkey").then(
      (d) => setList(d.passkeys),
      (e) => setError(passkeyError(e))
    );
  }, []);
  useEffect(load, [load]);

  async function add() {
    setNote("");
    try {
      await addPasskey(deviceName());
      setNote("Lagt til.");
      load();
    } catch (err) {
      setNote(passkeyError(err));
    }
  }

  async function remove(p) {
    if (!confirm(`Fjerne «${p.name}»? Den kan ikke lenger brukes til å logge inn.`)) return;
    setNote("");
    try {
      await api(`/api/passkey?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
      setNote("Fjernet.");
      load();
    } catch (err) {
      setNote(passkeyError(err));
    }
  }

  return (
    <section className="r-card m-conn">
      <h2>Face ID og passkeys</h2>
      {error && (
        <>
          <p className="m-error">{error}</p>
          <button className="r-btn" onClick={load}>Prøv igjen</button>
        </>
      )}
      {!error && !list && <p className="r-muted">Henter…</p>}
      {!error && list && (
        <>
          {list.length === 0 && <p className="r-muted">Ingen er satt opp ennå.</p>}
          {list.map((p) => (
            <div key={p.id} className="m-passkey">
              <div>
                <strong>{p.name}</strong>
                <p className="r-muted m-small">
                  Lagt til {fmtDate(p.created)} · sist brukt {fmtDate(p.lastUsed)}
                </p>
              </div>
              <button className="r-btn r-btn-small" onClick={() => remove(p)}>Fjern</button>
            </div>
          ))}
          {isPasskeySession() ? (
            <p className="r-muted m-small">Logg inn med passord og kode for å legge til en ny.</p>
          ) : passkeySupported() ? (
            <button className="r-btn r-btn-primary" onClick={add}>Sett opp Face ID på denne enheten</button>
          ) : (
            <p className="r-muted">Denne nettleseren støtter ikke passkeys.</p>
          )}
        </>
      )}
      {note && <p className="r-muted">{note}</p>}
    </section>
  );
}
