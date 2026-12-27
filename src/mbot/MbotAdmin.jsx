import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../reise/supabase";
import { NotConfigured, usePageMeta } from "../reise/ui";
import "../reise/reise.css";
import "./mbot.css";

/**
 * /admin – administrerer Mbot.
 * Innlogging: Supabase-passord + engangskode fra en autentiseringsapp (TOTP). Mbot-serveren godtar
 * bare økter med tofaktor (aal2) for e-poster den kjenner, så siden selv inneholder ingen hemmeligheter.
 */

const API = (import.meta.env.VITE_MBOT_API_URL || "https://mbot-xak38g.fly.dev").replace(/\/+$/, "");
const IDLE_LIMIT_MS = 30 * 60 * 1000; // logger ut etter 30 min uten aktivitet

async function api(path, { method = "GET", body } = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Ikke innlogget.");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Feil ${res.status}`);
  return json;
}

export default function MbotAdmin() {
  usePageMeta("Mbot – admin");
  const [session, setSession] = useState(undefined);
  const [aal, setAal] = useState(null); // { currentLevel, nextLevel }

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const refreshAal = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setAal(data);
  }, []);

  useEffect(() => {
    if (session) refreshAal();
    else setAal(null);
  }, [session?.access_token, refreshAal]);

  useIdleSignOut(!!session);

  if (!supabase) return <NotConfigured />;
  if (session === undefined) return null;
  if (!session) return <Login />;
  if (!aal) return null;
  if (aal.currentLevel !== "aal2") {
    return aal.nextLevel === "aal2" ? <MfaChallenge onDone={refreshAal} /> : <MfaEnroll onDone={refreshAal} />;
  }
  return <Dashboard email={session.user.email} />;
}

function useIdleSignOut(active) {
  useEffect(() => {
    if (!active) return;
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => supabase.auth.signOut(), IDLE_LIMIT_MS);
    };
    const events = ["mousemove", "keydown", "click", "touchstart", "scroll"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [active]);
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setError("Feil e-post eller passord.");
  }

  return (
    <main className="r-center">
      <form className="r-form r-card r-login" onSubmit={submit}>
        <h1>Mbot</h1>
        <label>
          E-post
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Passord
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <p className="m-error">{error}</p>}
        <button className="r-btn r-btn-primary" disabled={busy}>
          {busy ? "Logger inn…" : "Logg inn"}
        </button>
      </form>
    </main>
  );
}

function CodeForm({ title, intro, onSubmit, children }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(code.replace(/\s/g, ""));
    } catch (err) {
      setError(err.message || "Feil kode.");
      setCode("");
    }
    setBusy(false);
  }

  return (
    <main className="r-center">
      <form className="r-form r-card r-login" onSubmit={submit}>
        <h1>{title}</h1>
        <p className="r-muted">{intro}</p>
        {children}
        <label>
          Kode fra appen
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus
            required
          />
        </label>
        {error && <p className="m-error">{error}</p>}
        <button className="r-btn r-btn-primary" disabled={busy}>
          {busy ? "Sjekker…" : "Bekreft"}
        </button>
        <button type="button" className="r-btn r-btn-ghost" onClick={() => supabase.auth.signOut()}>
          Logg ut
        </button>
      </form>
    </main>
  );
}

function MfaChallenge({ onDone }) {
  async function verify(code) {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw error;
    const factor = data.totp.find((f) => f.status === "verified");
    if (!factor) throw new Error("Fant ingen autentiseringsapp.");
    const { error: e2 } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (e2) throw new Error("Feil kode. Prøv igjen.");
    await onDone();
  }
  return <CodeForm title="Tofaktor" intro="Skriv inn den 6-sifrede koden fra autentiseringsappen din." onSubmit={verify} />;
}

function MfaEnroll({ onDone }) {
  const [factor, setFactor] = useState(null);
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      // Rydd bort halvferdige oppsett fra tidligere forsøk.
      const { data } = await supabase.auth.mfa.listFactors();
      for (const f of data?.all ?? []) {
        if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: enrolled, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `Mbot admin ${new Date().toISOString().slice(0, 10)}`,
      });
      if (error) setError(`Kunne ikke starte oppsett: ${error.message}`);
      else setFactor(enrolled);
    })();
  }, []);

  async function verify(code) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) throw new Error("Feil kode. Sjekk at klokka på telefonen stemmer, og prøv igjen.");
    await onDone();
  }

  if (error) return <main className="r-center"><p className="m-error">{error}</p></main>;
  if (!factor) return null;
  return (
    <CodeForm
      title="Sett opp tofaktor"
      intro="Admin krever en autentiseringsapp (f.eks. Google Authenticator, 1Password eller Authy). Skann koden, og skriv inn koden appen viser."
      onSubmit={verify}
    >
      <img className="m-qr" src={factor.totp.qr_code} alt="QR-kode for autentiseringsappen" />
      <details>
        <summary>Kan ikke skanne?</summary>
        <code className="m-secret">{factor.totp.secret}</code>
      </details>
    </CodeForm>
  );
}

const TABS = [
  ["status", "Oversikt"],
  ["files", "Minne og filer"],
  ["logs", "Logg"],
];

function Dashboard({ email }) {
  const [tab, setTab] = useState("status");
  return (
    <div className="r-app">
      <header className="r-nav">
        <span className="r-brand">Mbot</span>
        <nav>
          {TABS.map(([id, label]) => (
            <button key={id} className={tab === id ? "r-active" : ""} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        <span className="r-nav-right">
          <span className="r-muted m-who">{email}</span>
          <button className="r-btn r-btn-ghost r-btn-small" onClick={() => supabase.auth.signOut()}>
            Logg ut
          </button>
        </span>
      </header>
      <main className="r-main">
        {tab === "status" && <Status />}
        {tab === "files" && <Files />}
        {tab === "logs" && <Logs />}
      </main>
    </div>
  );
}

function useLoad(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    api(path).then(setData, (e) => setError(e.message));
  }, [path]);
  useEffect(load, [load]);
  return [data, error, load];
}

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" }) : "–");

function Status() {
  const [s, error, reload] = useLoad("/api/status");
  const [msg, setMsg] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [note, setNote] = useState("");

  async function act(fn, done) {
    setNote("");
    try {
      await fn();
      setNote(done);
    } catch (e) {
      setNote(`Feil: ${e.message}`);
    }
  }

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!s) return <p className="r-muted">Henter status…</p>;

  return (
    <div className="m-grid">
      <section className="r-card">
        <h2>Status</h2>
        <dl className="m-dl">
          <dt>Kjører på</dt><dd>{s.host}</dd>
          <dt>Startet</dt><dd>{fmtTime(s.startedAt)}</dd>
          <dt>Signal-nummer</dt><dd>{s.account}</dd>
          <dt>Kan snakke med</dt><dd>{s.allowedSenders.join(", ")}</dd>
          <dt>Modell</dt><dd>{s.model}</dd>
          <dt>Verktøy</dt><dd>{s.tools.join(", ")}</dd>
          <dt>Taleanrop</dt><dd>{s.voiceCalls ? `på (${s.voiceCalls.language})` : "av"}</dd>
          <dt>Minnebruk</dt><dd>{s.memoryMb} MB</dd>
          <dt>Versjon</dt><dd className="m-mono">{s.version}</dd>
        </dl>
        <h3>Samtaler</h3>
        {s.conversations.length === 0 && <p className="r-muted">Ingen pågående samtale.</p>}
        {s.conversations.map((c) => (
          <p key={c.who} className="r-muted">
            {c.who}: {c.turns} meldinger, sist {fmtTime(c.lastUsedAt)}
          </p>
        ))}
      </section>

      <section className="r-card">
        <h2>Send melding til deg selv</h2>
        <form
          className="r-form"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => api("/api/message", { method: "POST", body: { text: msg, urgent } }), "Sendt.").then(() => setMsg(""));
          }}
        >
          <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={4000} required />
          <label className="m-check">
            <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Haster (Mbot ringer også)
          </label>
          <button className="r-btn r-btn-primary">Send</button>
        </form>

        <h2>Handlinger</h2>
        <div className="r-actions">
          <button
            className="r-btn"
            onClick={() =>
              confirm("Starte nye samtaler? Mbot glemmer samtalehistorikken, men beholder minnet.") &&
              act(() => api("/api/reset-conversations", { method: "POST" }).then(reload), "Samtalene er nullstilt.")
            }
          >
            Ny samtale
          </button>
          <button
            className="r-btn"
            onClick={() =>
              confirm("Starte Mbot på nytt? Den er borte i ca. 30 sekunder.") &&
              act(() => api("/api/restart", { method: "POST" }), "Mbot starter på nytt. Oppdater om et halvt minutt.")
            }
          >
            Start Mbot på nytt
          </button>
        </div>
        {note && <p className="r-muted">{note}</p>}
      </section>
    </div>
  );
}

function Files() {
  const [list, error, reload] = useLoad("/api/files");
  const [open, setOpen] = useState(null); // { path, content, original }
  const [note, setNote] = useState("");

  async function openFile(path) {
    setNote("");
    try {
      const f = await api(`/api/file?path=${encodeURIComponent(path)}`);
      setOpen({ path: f.path, content: f.content, original: f.content });
    } catch (e) {
      setNote(`Feil: ${e.message}`);
    }
  }

  async function save() {
    try {
      await api("/api/file", { method: "PUT", body: { path: open.path, content: open.content } });
      setOpen({ ...open, original: open.content });
      setNote("Lagret.");
      reload();
    } catch (e) {
      setNote(`Feil: ${e.message}`);
    }
  }

  async function remove() {
    if (!confirm(`Slette ${open.path}?`)) return;
    try {
      await api(`/api/file?path=${encodeURIComponent(open.path)}`, { method: "DELETE" });
      setOpen(null);
      setNote("Slettet.");
      reload();
    } catch (e) {
      setNote(`Feil: ${e.message}`);
    }
  }

  function newFile() {
    const name = prompt("Ny fil, f.eks. memory/familie.md eller notes/ideer.md");
    if (!name) return;
    setOpen({ path: name.trim(), content: "", original: null });
  }

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!list) return <p className="r-muted">Henter filer…</p>;

  const dirty = open && open.content !== open.original;
  return (
    <div className="m-files">
      <section className="r-card m-filelist">
        <div className="r-toolbar">
          <h2>Filer</h2>
          <button className="r-btn r-btn-small" onClick={newFile}>Ny fil</button>
        </div>
        {list.files.map((f) => (
          <button
            key={f.path}
            className={`m-file ${open?.path === f.path ? "m-file-open" : ""}`}
            onClick={() => (!dirty || confirm("Forkaste endringene?")) && openFile(f.path)}
          >
            <span>{f.path}</span>
            <span className="r-muted">{fmtTime(f.modified)}</span>
          </button>
        ))}
        <p className="r-hint">
          memory/ er det Mbot husker om deg, notes/ er notater, jobs/ er faste sjekker og outbox/ er planlagte meldinger.
        </p>
      </section>
      <section className="r-card m-editor">
        {!open && <p className="r-muted">Velg en fil.</p>}
        {open && (
          <>
            <div className="r-toolbar">
              <h2 className="m-mono">{open.path}</h2>
              <span className="r-actions">
                {open.original !== null && open.path !== "CLAUDE.md" && (
                  <button className="r-btn r-btn-ghost r-btn-small" onClick={remove}>Slett</button>
                )}
                <button className="r-btn r-btn-primary r-btn-small" disabled={!dirty} onClick={save}>Lagre</button>
              </span>
            </div>
            <textarea
              className="m-textarea"
              spellCheck={false}
              value={open.content}
              onChange={(e) => setOpen({ ...open, content: e.target.value })}
            />
          </>
        )}
        {note && <p className="r-muted">{note}</p>}
      </section>
    </div>
  );
}

function Logs() {
  const [data, error, reload] = useLoad("/api/logs?limit=400");
  const box = useRef(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [data]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <section className="r-card">
      <div className="r-toolbar">
        <h2>Logg</h2>
        <button className="r-btn r-btn-small" onClick={reload}>Oppdater</button>
      </div>
      <pre ref={box} className="m-log">{data ? data.lines.join("\n") : "Henter…"}</pre>
    </section>
  );
}

function ErrorBox({ error, onRetry }) {
  return (
    <section className="r-card">
      <p className="m-error">Kunne ikke nå Mbot: {error}</p>
      <button className="r-btn" onClick={onRetry}>Prøv igjen</button>
    </section>
  );
}
