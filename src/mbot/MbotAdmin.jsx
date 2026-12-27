import { useCallback, useEffect, useRef, useState } from "react";
import { initializeApp } from "firebase/app";
import {
  browserSessionPersistence,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { usePageMeta } from "../reise/ui";
import "../reise/reise.css";
import "./mbot.css";

/**
 * /admin – administrerer Mbot.
 * Innlogging i to steg: e-post og passord (Firebase), deretter en engangskode fra en autentiseringsapp
 * som Mbot-serveren selv sjekker. Serveren godtar bare én bestemt Firebase-bruker, så siden selv
 * inneholder ingen hemmeligheter (Firebase-oppsettet under er offentlig av natur).
 */

const firebaseApp = initializeApp({
  apiKey: "AIzaSyBfPpXx0kxuFsaLM_CTnl5YWgpHYupquCk",
  authDomain: "magnusheide-admin.firebaseapp.com",
  projectId: "magnusheide-admin",
  appId: "1:419209093759:web:32c49b09d5dcfb3b20d54a",
});
const auth = getAuth(firebaseApp);
// Innloggingen varer bare så lenge fanen er åpen.
const ready = setPersistence(auth, browserSessionPersistence);

const API = (import.meta.env.VITE_MBOT_API_URL || "https://mbot-xak38g.fly.dev").replace(/\/+$/, "");
const IDLE_LIMIT_MS = 30 * 60 * 1000; // logger ut etter 30 min uten aktivitet
const SESSION_KEY = "mbot-admin-session";

let onNeedCode = () => {};

async function signOut() {
  sessionStorage.removeItem(SESSION_KEY);
  await firebaseSignOut(auth);
}

async function api(path, { method = "GET", body } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Ikke innlogget.");
  const headers = { authorization: `Bearer ${await user.getIdToken()}` };
  const session = sessionStorage.getItem(SESSION_KEY);
  if (session) headers["x-mbot-session"] = session;
  if (body) headers["content-type"] = "application/json";
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && json.needCode) {
    sessionStorage.removeItem(SESSION_KEY);
    onNeedCode();
  }
  if (!res.ok) throw new Error(json.error || `Feil ${res.status}`);
  return json;
}

export default function MbotAdmin() {
  usePageMeta("Mbot – admin");
  const [user, setUser] = useState(undefined);
  const [hasSession, setHasSession] = useState(() => !!sessionStorage.getItem(SESSION_KEY));

  useEffect(() => {
    onNeedCode = () => setHasSession(false);
    let unsub = () => {};
    ready.finally(() => {
      unsub = onAuthStateChanged(auth, (u) => {
        setUser(u);
        if (!u) {
          sessionStorage.removeItem(SESSION_KEY);
          setHasSession(false);
        }
      });
    });
    return () => unsub();
  }, []);

  useIdleSignOut(!!user);

  if (user === undefined) return null;
  if (!user) return <Login />;
  if (!hasSession) return <CodeStep onDone={() => setHasSession(true)} />;
  return <Dashboard email={user.email} />;
}

function useIdleSignOut(active) {
  useEffect(() => {
    if (!active) return;
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(signOut, IDLE_LIMIT_MS);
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
    try {
      await ready;
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      setError(err?.code === "auth/too-many-requests" ? "For mange forsøk. Vent litt og prøv igjen." : "Feil e-post eller passord.");
    }
    setBusy(false);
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

function CodeStep({ onDone }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { session } = await api("/api/login", { method: "POST", body: { code: code.replace(/\s/g, "") } });
      sessionStorage.setItem(SESSION_KEY, session);
      onDone();
    } catch (err) {
      setError(err.message === "wrong code" ? "Feil kode. Prøv igjen." : err.message);
      setCode("");
    }
    setBusy(false);
  }

  return (
    <main className="r-center">
      <form className="r-form r-card r-login" onSubmit={submit}>
        <h1>Tofaktor</h1>
        <p className="r-muted">Skriv inn den 6-sifrede koden fra autentiseringsappen din.</p>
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
        <button type="button" className="r-btn r-btn-ghost" onClick={signOut}>
          Logg ut
        </button>
      </form>
    </main>
  );
}

const TABS = [
  ["status", "Oversikt"],
  ["connections", "Tilganger"],
  ["files", "Minne og filer"],
  ["logs", "Logg"],
];

const connectParam = () => new URLSearchParams(window.location.search).get("connect") || "";

function Dashboard({ email }) {
  const [tab, setTab] = useState(() => (connectParam() ? "connections" : "status"));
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
          <button className="r-btn r-btn-ghost r-btn-small" onClick={signOut}>
            Logg ut
          </button>
        </span>
      </header>
      <main className="r-main">
        {tab === "status" && <Status />}
        {tab === "connections" && <Connections focus={connectParam()} />}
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

function Connections({ focus }) {
  const [data, error, reload] = useLoad("/api/connections");
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <p className="r-muted">Henter tilganger…</p>;
  if (!data.enabled) return <section className="r-card"><p>Tilganger er ikke satt opp på serveren ennå.</p></section>;

  const known = new Set(data.connections.map((c) => c.id));
  const focusIsNewBuiltIn = focus && !known.has(focus) && data.platforms.some((p) => p.id === focus);

  async function saveToken(id, token, extra = {}) {
    setNote("");
    try {
      await api("/api/connections", { method: "PUT", body: { id, token, ...extra } });
      setNote("Lagret. Mbot kan bruke tilgangen med en gang.");
      setAdding(false);
      if (focus) window.history.replaceState(null, "", "/admin");
      reload();
    } catch (e) {
      setNote(`Feil: ${e.message}`);
    }
  }

  async function remove(id) {
    if (!confirm(`Fjerne tilgangen til ${id}? Mbot mister tilgangen med en gang.`)) return;
    try {
      await api(`/api/connections?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      reload();
    } catch (e) {
      setNote(`Feil: ${e.message}`);
    }
  }

  return (
    <div className="m-conn">
      <section className="r-card">
        <h2>Tilganger</h2>
        <p className="r-muted">
          Innlogginger Mbot kan bruke når du ber om det i Signal. Tokens lagres kryptert på serveren og kan aldri
          leses ut igjen, bare byttes eller fjernes. Mbot nekter å slette ting eller endre hemmeligheter.
        </p>
      </section>

      {focusIsNewBuiltIn && (
        <ConnectionCard
          conn={{ id: focus, ...data.platforms.find((p) => p.id === focus), ready: false }}
          open
          onSave={saveToken}
        />
      )}
      {data.connections.map((c) => (
        <ConnectionCard key={c.id} conn={c} open={c.id === focus || !c.ready} onSave={saveToken} onRemove={remove} />
      ))}

      {!adding && (
        <button className="r-btn" onClick={() => setAdding(true)}>Legg til plattform</button>
      )}
      {adding && <AddConnection platforms={data.platforms.filter((p) => !known.has(p.id))} onSave={saveToken} onCancel={() => setAdding(false)} />}
      {note && <p className="r-muted">{note}</p>}
      <p className="r-hint">Du kan også legge til nye plattformer fra Signal: skriv f.eks. «koble til Vercel», så sender Mbot deg lenkene.</p>
    </div>
  );
}

function ConnectionCard({ conn, open: startOpen, onSave, onRemove }) {
  const [open, setOpen] = useState(startOpen);
  const [token, setToken] = useState("");
  return (
    <section className={`r-card m-conn-card ${startOpen ? "m-conn-focus" : ""}`}>
      <div className="r-toolbar">
        <div>
          <h3>{conn.label || conn.id}</h3>
          <p className="r-muted m-small">
            {conn.ready ? `Tilkoblet · token ••••${conn.hint ?? ""} · ${fmtTime(conn.updatedAt || conn.createdAt)}` : "Venter på token"}
            {conn.baseUrl ? ` · ${conn.baseUrl}` : ""}
          </p>
        </div>
        <span className="r-actions">
          <button className="r-btn r-btn-small" onClick={() => setOpen(!open)}>{conn.ready ? "Bytt token" : "Legg inn token"}</button>
          {onRemove && <button className="r-btn r-btn-ghost r-btn-small" onClick={() => onRemove(conn.id)}>Fjern</button>}
        </span>
      </div>
      {open && (
        <form
          className="r-form"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(conn.id, token).then(() => setToken(""));
          }}
        >
          {(conn.tokenUrl || conn.help || conn.notes) && (
            <ol className="m-steps">
              <li>
                {conn.tokenUrl ? (
                  <a href={conn.tokenUrl} target="_blank" rel="noopener noreferrer">Åpne {conn.label || conn.id} og logg inn</a>
                ) : (
                  <>Logg inn på {conn.label || conn.id}</>
                )}
                {(conn.help || conn.notes) && <> – {conn.help || conn.notes}</>}
              </li>
              <li>Lim inn tokenet her og lagre.</li>
            </ol>
          )}
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Lim inn token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
          />
          <button className="r-btn r-btn-primary">Lagre</button>
        </form>
      )}
    </section>
  );
}

function AddConnection({ platforms, onSave, onCancel }) {
  const [choice, setChoice] = useState(platforms[0]?.id ?? "other");
  const [id, setId] = useState("");
  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const builtIn = platforms.find((p) => p.id === choice);

  return (
    <section className="r-card">
      <form
        className="r-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (builtIn) onSave(builtIn.id, token);
          else onSave(id.trim().toLowerCase(), token, { label: label.trim() || id.trim(), baseUrl: baseUrl.trim() });
        }}
      >
        <h3>Legg til plattform</h3>
        <label>
          Plattform
          <select value={choice} onChange={(e) => setChoice(e.target.value)}>
            {platforms.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option value="other">Annen (API med token)</option>
          </select>
        </label>
        {builtIn ? (
          <p className="r-muted">
            <a href={builtIn.tokenUrl} target="_blank" rel="noopener noreferrer">Åpne {builtIn.label} og lag et token</a> – {builtIn.help}
          </p>
        ) : (
          <>
            <label>Kortnavn (f.eks. vercel)<input value={id} onChange={(e) => setId(e.target.value)} pattern="[a-z][a-z0-9-]{1,30}" required /></label>
            <label>Navn<input value={label} onChange={(e) => setLabel(e.target.value)} /></label>
            <label>API-adresse (https://…)<input type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} required /></label>
          </>
        )}
        <label>
          Token
          <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} required />
        </label>
        <span className="r-actions">
          <button className="r-btn r-btn-primary">Lagre</button>
          <button type="button" className="r-btn r-btn-ghost" onClick={onCancel}>Avbryt</button>
        </span>
      </form>
    </section>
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
