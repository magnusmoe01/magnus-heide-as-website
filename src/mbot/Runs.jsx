import { useEffect, useRef, useState } from "react";
import { api } from "./api";

/** Kjøringer (chat, jobber og kode): liste og direktevisning. All tekst herfra er ubetrodd og vises som ren tekst. */

const KINDS = { chat: "Chat", job: "Jobb", code: "Kode" };
const STATUSES = { queued: "I kø", running: "Kjører", done: "Ferdig", error: "Feilet", stopped: "Stoppet" };
const TYPES = { input: "Du", text: "Claude", tool: "Steg", output: "Utdata", result: "Resultat", error: "Feil", status: "Status" };
const UNSUPPORTED = "Mbot-serveren viser ikke kjøringer ennå. Oppdater Mbot og prøv igjen.";

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" }) : "–");
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString("nb-NO") : "");
const active = (run) => run?.status === "running" || run?.status === "queued";

/** Kjører `tick` om igjen etter så mange ms som den svarer med (0 = stopp). Pause når siden ikke vises. */
function usePoll(tick, key) {
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    let timer;
    let stopped = false;
    const run = async () => {
      const wait = document.hidden ? 2000 : await latest.current(() => stopped);
      if (!stopped && wait) timer = setTimeout(run, wait);
    };
    run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [key]);
}

export function RunList({ onOpen }) {
  const [runs, setRuns] = useState(null);
  const [error, setError] = useState("");

  usePoll(async () => {
    try {
      const d = await api("/api/runs");
      setRuns(d.runs);
      setError("");
      return 5000;
    } catch (e) {
      setError(e.status === 404 ? UNSUPPORTED : `Kunne ikke nå Mbot: ${e.message}`);
      return e.status === 404 ? 0 : 10000;
    }
  });

  return (
    <section className="r-card m-runs">
      <h2>Kjøringer</h2>
      {error && <p className="m-error">{error}</p>}
      {!error && !runs && <p className="r-muted">Henter kjøringer…</p>}
      {runs?.length === 0 && <p className="r-muted">Ingen kjøringer ennå.</p>}
      {runs?.map((r) => (
        <button key={r.id} className="m-run" onClick={() => onOpen(r.id)}>
          <span className="m-run-title">{r.title || r.id}</span>
          <span className="r-muted m-small">
            <RunStatus status={r.status} /> {KINDS[r.kind] ?? r.kind} · {fmtTime(r.started)}
          </span>
        </button>
      ))}
    </section>
  );
}

function RunStatus({ status }) {
  const color = { running: "r-status-question", done: "r-status-accepted", error: "r-status-declined" }[status] ?? "";
  return <span className={`r-badge ${color}`}>{STATUSES[status] ?? status}</span>;
}

export function RunView({ id, onBack }) {
  const [run, setRun] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState("");
  const [pollKey, setPollKey] = useState(0);
  const seq = useRef(0);
  const follow = useRef(true);

  usePoll(async (stopped) => {
    try {
      const d = await api(`/api/runs/events?id=${encodeURIComponent(id)}&after=${seq.current}`);
      if (stopped()) return 0;
      setRun(d.run);
      setError("");
      if (d.events.length) {
        seq.current = d.events[d.events.length - 1].seq;
        follow.current = window.innerHeight + window.scrollY >= document.body.scrollHeight - 120;
        setEvents((old) => [...old, ...d.events]);
        return 1000; // det kan ligge flere og vente
      }
      return active(d.run) ? 2000 : 6000;
    } catch (e) {
      if (stopped()) return 0;
      if (e.status === 404) {
        setError(e.message === "no such run" ? "Fant ikke kjøringen. Den kan være slettet." : UNSUPPORTED);
        return 0;
      }
      setError(`Mistet kontakten med Mbot: ${e.message}`);
      return 10000;
    }
  }, pollKey);

  useEffect(() => {
    if (follow.current && events.length) window.scrollTo(0, document.body.scrollHeight);
  }, [events]);

  return (
    <div className="m-runview">
      <div className="m-runhead">
        <button className="r-btn r-btn-small" onClick={onBack}>← Alle</button>
        {run && <RunStatus status={run.status} />}
      </div>
      {run && (
        <>
          <h2 className="m-run-title">{run.title || run.id}</h2>
          <p className="r-muted m-small">
            {KINDS[run.kind] ?? run.kind} · startet {fmtTime(run.started)}
            {run.finished ? ` · ferdig ${fmtTime(run.finished)}` : ""}
          </p>
        </>
      )}
      {!run && !error && <p className="r-muted">Henter kjøringen…</p>}
      <div className="m-events">
        {events.map((e) => (
          <RunEvent key={e.seq} event={e} />
        ))}
      </div>
      {active(run) && <p className="r-muted m-small">Mbot jobber…</p>}
      {error && <p className="m-error">{error}</p>}
      {run && <RunInput id={id} onSent={() => setPollKey((k) => k + 1)} />}
    </div>
  );
}

function RunEvent({ event }) {
  const text = String(event.text ?? "");
  const lines = text.split("\n");
  const long = text.length > 600 || lines.length > 8;
  // Utdata fra verktøy og lange steg er lukket; det Claude og du skriver er åpent.
  const collapse = event.type === "output" ? text.length > 80 || lines.length > 1 : event.type === "tool" && long;
  const head = (
    <span className="m-event-head">
      {TYPES[event.type] ?? event.type} · {clock(event.time)}
    </span>
  );
  return (
    <div className={`m-event m-event-${TYPES[event.type] ? event.type : "status"}`}>
      {collapse || long ? (
        <details open={!collapse}>
          <summary>
            {head}
            <span className="m-preview">{lines[0].slice(0, 120)}</span>
          </summary>
          <div className="m-event-text">{text}</div>
        </details>
      ) : (
        <>
          {head}
          <div className="m-event-text">{text}</div>
        </>
      )}
    </div>
  );
}

function RunInput({ id, onSent }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setNote("");
    try {
      const { delivered } = await api("/api/runs/input", { method: "POST", body: { id, text: text.trim() } });
      setText("");
      setNote(delivered === "followup" ? "Sendt som oppfølging." : "Sendt til kjøringen.");
      onSent();
    } catch (err) {
      setNote(err.status === 404 ? "Denne kjøringen kan ikke ta imot meldinger." : `Feil: ${err.message}`);
    }
    setBusy(false);
  }

  return (
    <form className="m-input" onSubmit={submit}>
      <div>
        <textarea
          rows={2}
          maxLength={4000}
          placeholder="Skriv til Mbot…"
          aria-label="Melding til kjøringen"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e);
          }}
        />
        <button className="r-btn r-btn-primary" disabled={busy || !text.trim()}>
          {busy ? "Sender…" : "Send"}
        </button>
      </div>
      <p className="r-muted m-small">{note || "Deploy og e-post godkjennes fortsatt i Signal."}</p>
    </form>
  );
}
