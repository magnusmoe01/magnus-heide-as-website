import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LANGUAGES, startTranslation } from "./translate";
import {
  GUEST_STATUS, ICONS, PRICE_CURRENCY, formatMoney, formatRange, itemTotal, mapsUrl, placeName, priceBreakdown, tagHue,
} from "./util";

export function Modal({ title, onClose, children, wide }) {
  const overlay = useRef(null);
  useEffect(() => {
    // Med flere dialoger oppå hverandre lukker Escape bare den øverste.
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      const all = document.querySelectorAll(".r-overlay");
      if (all[all.length - 1] === overlay.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Rett i <body>, så dialogen ikke arver stil fra der den åpnes (f.eks. kolonnen i tidslinjen).
  return createPortal(
    <div className="r-overlay" ref={overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`r-modal${wide ? " r-modal-wide" : ""}`} role="dialog" aria-label={title}>
        <div className="r-modal-head">
          <h2>{title}</h2>
          <button type="button" className="r-btn r-btn-ghost" onClick={onClose} aria-label="Lukk">
            ✕
          </button>
        </div>
        <div className="r-modal-body">{children}</div>
      </div>
    </div>,
    document.body
  );
}

/** Stedsnavn som lenker til hele adressen i Google Maps. */
export function PlaceLink({ text, point }) {
  if (!text) return null;
  return (
    <a href={mapsUrl(text, point)} target="_blank" rel="noopener" title={text}>
      {placeName(text, point)}
    </a>
  );
}

/** Feilmelding i en popup. Mangler en kolonne i databasen, forklares hva som må gjøres. */
export function ErrorDialog({ message, onClose }) {
  const missingColumn = /schema cache|does not exist/i.test(message);
  return (
    <Modal title="Noe gikk galt" onClose={onClose}>
      <div className="r-error-dialog">
        <p className="r-error">{message}</p>
        {missingColumn && (
          <p className="r-hint">
            Databasen mangler noe fra en nyere versjon av reiseplaneren. Kjør <code>supabase/schema.sql</code> på
            nytt i Supabase → SQL Editor, og last siden på nytt.
          </p>
        )}
        <div className="r-actions">
          <button className="r-btn r-btn-primary" onClick={onClose} autoFocus>
            OK
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Fast ikon (nøkkel i ICONS), egen emoji eller bilde-URL. */
export function Icon({ value }) {
  if (!value) return null;
  const preset = ICONS[value];
  if (preset) return <span className="r-icon" title={preset[1]}>{preset[0]}</span>;
  if (/^https?:\/\//.test(value)) return <img className="r-icon r-icon-img" src={value} alt="" />;
  return <span className="r-icon">{value}</span>;
}

/** Bilde i en valgmulighet; bildets form (--ratio) brukes til bredden. */
export function OptionImage({ src }) {
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalHeight) img.style.setProperty("--ratio", img.naturalWidth / img.naturalHeight);
      }}
    />
  );
}

/** Pris for et element: enhetspris × antall og sum, eller bare summen. */
export function PriceTag({ item, currency, className }) {
  const total = itemTotal(item);
  const self = item.self_booked && <small className="r-self">Bestilles selv{total > 0 && " · veiledende"}</small>;
  if (total <= 0) return self ? <span className={`r-pricetag ${className || ""}`}>{self}</span> : null;
  const breakdown = priceBreakdown(item);
  return (
    <span className={`r-pricetag${item.self_booked ? " is-self" : ""} ${className || ""}`}>
      {breakdown ? (
        <>
          <span>{breakdown}</span>
          <small>
            = <Money amount={total} currency={currency} />
          </small>
        </>
      ) : (
        <span>
          <Money amount={total} currency={currency} />
        </span>
      )}
      {self}
    </span>
  );
}

export function StatusBadge({ status }) {
  return <span className={`r-badge r-status-${status}`}>{GUEST_STATUS[status]}</span>;
}

export function NotConfigured() {
  return (
    <main className="r-center">
      <h1>Reiseplaner er ikke satt opp</h1>
      <p className="r-muted">
        Sett <code>VITE_SUPABASE_URL</code> og <code>VITE_SUPABASE_ANON_KEY</code> i <code>.env</code>{" "}
        (se README).
      </p>
    </main>
  );
}

export function usePageMeta(title) {
  useEffect(() => {
    document.title = title;
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [title]);
}

export function Tag({ label, onRemove }) {
  return (
    <span className="r-tag" style={{ "--h": tagHue(label) }}>
      {label}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Fjern ${label}`}>
          ✕
        </button>
      )}
    </span>
  );
}

/** Byer/kategorier som en tidslinje over reisens datoer. */
export function LabelTimeline({ runs }) {
  if (!runs.some((r) => r.labels.length)) return null;
  const total = runs.reduce((s, r) => s + r.len, 0);
  return (
    <div className="r-ltl" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
      {runs.map((r) => (
        <div
          key={r.start}
          className="r-ltl-run"
          style={{ gridColumn: `span ${r.len}` }}
          title={`${r.labels.join(" / ") || "Udefinert"}: ${formatRange(r.start, r.end)}`}
        >
          <div className="r-ltl-bar">
            {r.labels.length ? (
              r.labels.map((l) => <span key={l} style={{ "--h": tagHue(l) }} />)
            ) : (
              <span className="r-ltl-none" />
            )}
          </div>
          <span className={`r-ltl-label${r.labels.length ? "" : " r-ltl-undefined"}`}>
            {r.labels.join(" / ") || "Udefinert"}
          </span>
          <span className="r-ltl-dates">
            {formatRange(r.start, r.end)}
            <span className="r-ltl-len"> · {r.len} {r.len === 1 ? "dag" : "dager"}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

const RATE_CACHE_KEY = `reise-rates-${PRICE_CURRENCY}`;

function readCachedRates() {
  try {
    const cached = JSON.parse(localStorage.getItem(RATE_CACHE_KEY));
    return cached && Date.now() - cached.at < 864e5 ? cached.rates : null;
  } catch {
    return null;
  }
}

// Felles henting så mange priser på siden ikke gir mange kall.
let ratesRequest = null;
function loadRates() {
  ratesRequest ??= fetch(`https://open.er-api.com/v6/latest/${PRICE_CURRENCY}`)
    .then((r) => r.json())
    .then((d) => {
      if (d.result !== "success") throw new Error(d.result);
      try {
        localStorage.setItem(RATE_CACHE_KEY, JSON.stringify({ at: Date.now(), rates: d.rates }));
      } catch {
        // Ikke kritisk – kursen hentes på nytt neste gang.
      }
      return d.rates;
    })
    .catch(() => {
      ratesRequest = null;
      return null;
    });
  return ratesRequest;
}

/** Veiledende kurs fra PRICE_CURRENCY til `target`, hentet maks én gang i døgnet. */
export function useRate(target) {
  const [rates, setRates] = useState(readCachedRates);

  useEffect(() => {
    if (rates || !target || target === PRICE_CURRENCY) return;
    let cancelled = false;
    loadRates().then((r) => !cancelled && r && setRates(r));
    return () => {
      cancelled = true;
    };
  }, [target, rates]);

  return rates?.[target] ?? null;
}

/** Beløp i KES med veiledende omregning i lysere farge til høyre. */
export function Money({ amount, currency }) {
  const rate = useRate(currency);
  return (
    <>
      {formatMoney(amount)}
      {rate && currency !== PRICE_CURRENCY && (
        <span className="r-approx" title="Veiledende omregning etter dagens kurs">
          ≈ {formatMoney(Math.round(amount * rate), currency)}
        </span>
      )}
    </>
  );
}

export function ConvertedTotal({ amount, currency }) {
  const rate = useRate(currency);
  if (!rate || currency === PRICE_CURRENCY) return null;
  return (
    <span className="r-converted" title="Veiledende omregning etter dagens kurs">
      ca. {formatMoney(Math.round(amount * rate), currency)}
    </span>
  );
}

/** Språk for siden, oversatt i nettleseren og husket under `storageKey`. */
export function usePageLanguage(storageKey) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return LANGUAGES[saved] ? saved : "no";
    } catch {
      return "no";
    }
  });
  const [translating, setTranslating] = useState(false);
  const setLang = (l) => {
    setLangState(l);
    try {
      localStorage.setItem(storageKey, l);
    } catch {
      // Ikke kritisk.
    }
  };
  useEffect(() => {
    document.documentElement.lang = lang === "no" ? "nb" : lang;
    if (lang === "no") return;
    return startTranslation(lang, setTranslating);
  }, [lang]);
  return [lang, setLang, translating];
}

/** Velg språk for siden. Navnene på språkene oversettes ikke. */
export function LanguageButton({ lang, onChange, busy }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="g-filter" ref={ref} translate="no">
      <button className="g-btn g-btn-small g-filter-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M1.75 8h12.5M8 1.75c1.8 1.9 2.6 4 2.6 6.25S9.8 12.35 8 14.25M8 1.75C6.2 3.65 5.4 5.75 5.4 8s.8 4.35 2.6 6.25" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        {LANGUAGES[lang]}
        {busy && <span className="g-muted"> …</span>}
      </button>
      {open && (
        <div className="g-filter-menu" role="menu">
          {Object.entries(LANGUAGES).map(([code, name]) => (
            <label key={code}>
              <input
                type="radio"
                name="reise-sprak"
                checked={lang === code}
                onChange={() => {
                  onChange(code);
                  setOpen(false);
                }}
              />
              {name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

