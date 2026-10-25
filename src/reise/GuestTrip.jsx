import { Fragment, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { RichTextView, textToHtml } from "./RichText";
import TripMap from "./TripMap";
import { Icon, LabelTimeline, LanguageButton, Modal, Money, OptionImage, PlaceLink, PriceTag, NotConfigured, Tag, usePageLanguage, usePageMeta, useRate } from "./ui";
import {
  GUEST_STATUS, TRACKS, TRACK_PLURAL, addDays, continuingStays, formatDay, formatMoney, formatNight,
  formatRange, formatShort, formatTime, endsNextDay, labelRuns, nightNumber, inDayProgram, routeText, inTotal, itemTotal, paymentText, selectedOption, showPayment, linkLabel, sortItems, telHref, tripDays,
  addonOptionTotal, hasAddonOptions, hasAlternatives, isExtra, isLocked, optionLetter, routeSource, travelIcon, CONVERT_CURRENCIES, PRICE_CURRENCY,
} from "./util";
import "./reise.css";

export default function GuestTrip({ code }) {
  const [data, setData] = useState(undefined);
  const [tab, setTab] = useState("timeline");
  const tabsRef = useRef(null);
  // Språk for visning (oversettes i nettleseren); huskes mellom besøk.
  const [lang, setLang, translating] = usePageLanguage("reise-sprak");
  usePageMeta(data?.trip.title ?? "Reiseplan");

  useEffect(() => {
    if (!supabase) return;
    supabase.rpc("get_trip_by_code", { p_code: code }).then(({ data }) => setData(data ?? null));
  }, [code]);

  if (!supabase) return <NotConfigured />;
  if (data === undefined) return <main className="r-center r-muted">Laster reiseplan…</main>;
  if (data === null) {
    return (
      <main className="r-center">
        <h1>Fant ikke reisen</h1>
        <p className="r-muted">Sjekk at lenken er riktig, eller ta kontakt med oss.</p>
      </main>
    );
  }

  const { trip, items } = data;
  const editable = trip.status === "shared";
  const updateItem = (id, patch) =>
    setData((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  const setTrip = (patch) => setData((d) => ({ ...d, trip: { ...d.trip, ...patch } }));

  const addonsFor = (item) => items.filter((i) => i.parent_id === item.id).sort(sortItems);
  const itemProps = { code, editable, onChange: updateItem, addonsFor, currency: trip.currency };
  const topLevel = items.filter((i) => !i.parent_id);
  const tabs = [
    ["timeline", "Tidslinje"],
    ["today", "Per dag"],
    ["map", "Reisekart"],
    ["summary", "Oppsummering"],
    ...(trip.info?.length ? [["info", "Generell info"]] : []),
  ];
  // Ved bytte av fane: start øverst i fanen hvis man har scrollet forbi den.
  const selectTab = (k) => {
    setTab(k);
    const nav = tabsRef.current;
    const hero = nav?.previousElementSibling;
    if (!nav || !hero) return;
    const top = hero.getBoundingClientRect().bottom + window.scrollY;
    if (window.scrollY > top) window.scrollTo({ top });
  };

  return (
    <div className="g-page">
      <header className="g-hero">
        <h1>{trip.title}</h1>
        {trip.start_date && <p className="g-dates">{formatRange(trip.start_date, trip.end_date)}</p>}
        {trip.intro && <p className="g-intro">{trip.intro}</p>}
        <LabelTimeline runs={labelRuns(trip, items)} />
        {trip.status === "confirmed" && <p className="g-confirmed">✓ Reisen er bekreftet</p>}
      </header>

      <nav className="g-tabs" role="tablist" ref={tabsRef}>
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" data-tab={k} aria-selected={tab === k} onClick={() => selectTab(k)}>
            {label}
          </button>
        ))}
      </nav>

      <main className="g-main">
          {tab === "timeline" && (
            <Timeline
              trip={trip}
              items={topLevel}
              itemProps={itemProps}
              language={<LanguageButton lang={lang} onChange={setLang} busy={translating} />}
            />
          )}
          {tab === "today" && <PerDay trip={trip} items={topLevel} itemProps={itemProps} />}
          {tab === "map" && <TripMap trip={trip} items={items} />}
          {tab === "summary" && (
            <Summary trip={trip} items={items} code={code} editable={editable} onSubmitted={setTrip} />
          )}
          {tab === "info" && <GeneralInfo sections={trip.info || []} />}
      </main>
    </div>
  );
}

/** Én dag om gangen. Starter på i dag, eller nærmeste dag med noe planlagt. */
function PerDay({ trip, items, itemProps }) {
  const today = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD i lokal tid
  const days = tripDays(trip, items).filter(
    (d) => items.some((i) => i.date === d) || continuingStays(items, d).length > 0
  );
  const [index, setIndex] = useState(() => {
    if (!days.length) return 0;
    const exact = days.indexOf(today);
    if (exact >= 0) return exact;
    // Nærmeste dag; ved lik avstand den som kommer.
    const distance = (d) => Math.abs(Date.parse(d) - Date.parse(today));
    return days.reduce((best, d, n) => (distance(d) < distance(days[best]) ? n : best), 0);
  });
  if (!days.length) return <p className="g-muted">Ingen planer registrert ennå.</p>;
  const i = Math.min(index, days.length - 1);
  const day = days[i];
  return (
    <>
      <nav className="g-map-days g-day-nav" aria-label="Velg dag">
        <button className="g-btn g-btn-small" disabled={i === 0} onClick={() => setIndex(i - 1)}>
          ← Forrige
        </button>
        <span className="g-map-day-label" aria-live="polite">
          {formatDay(day)}
          <small>
            {day === today ? "I dag · " : ""}Dag {i + 1} av {days.length}
          </small>
        </span>
        <button className="g-btn g-btn-small" disabled={i === days.length - 1} onClick={() => setIndex(i + 1)}>
          Neste →
        </button>
        {day !== today && days.includes(today) && (
          <button className="g-linkbtn" onClick={() => setIndex(days.indexOf(today))}>
            I dag
          </button>
        )}
      </nav>
      <Timeline key={day} trip={trip} items={items} itemProps={itemProps} onlyDays={[day]} />
    </>
  );
}

/** For gjesten: «Ikke betalt ennå» først når gjesten har godkjent; «Betalt» vises alltid. */
const showGuestPayment = (item) => showPayment(item) && (item.paid || item.guest_status === "accepted");

const FILTER_TRACKS = ["experience", "stay", "transport"];
const REVIEW_KEY = "reise-gjennomgang";

function Timeline({ trip, items: allItems, itemProps, onlyDays, language }) {
  const days = onlyDays ?? tripDays(trip, allItems);
  // Typer som er filtrert bort.
  const [hidden, setHidden] = useState(() => new Set());
  const filtering = hidden.size > 0;
  const items = filtering ? allItems.filter((i) => !hidden.has(i.track)) : allItems;
  // Gjennomgang: kolonnen med pris og betaling, og (når gjesten kan svare) knapper for å
  // godkjenne/avvise og gi tilbakemelding. På som standard; valget huskes i nettleseren.
  const [review, setReviewState] = useState(() => {
    try {
      return localStorage.getItem(REVIEW_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const setReview = (on) => {
    setReviewState(on);
    try {
      localStorage.setItem(REVIEW_KEY, on ? "1" : "0");
    } catch {
      // Ikke kritisk.
    }
  };
  const canReview = itemProps.editable && !onlyDays;
  const reviewOn = canReview && review;
  const pending = items.filter((i) => i.ask_guest && i.guest_status === "pending").length;
  const undated = onlyDays ? [] : items.filter((i) => !i.date);
  // «Lukk alle dager» er av som standard; enkeltdager kan åpnes/lukkes uansett.
  // I tidslinjen huskes valgene per reise i nettleseren.
  const daysKey = onlyDays ? null : `reise-dager-${itemProps.code}`;
  const [dayState, setDayState] = useState(() => {
    try {
      const saved = daysKey && JSON.parse(localStorage.getItem(daysKey));
      if (saved) return { collapseAll: !!saved.collapseAll, open: saved.open || {} };
    } catch {
      // Ugyldig eller utilgjengelig – bruk standard.
    }
    return { collapseAll: false, open: {} };
  });
  useEffect(() => {
    if (!daysKey) return;
    try {
      localStorage.setItem(daysKey, JSON.stringify(dayState));
    } catch {
      // Ikke kritisk.
    }
  }, [daysKey, dayState]);
  const { collapseAll, open: dayOpen } = dayState;
  const setCollapseAll = (on) => setDayState({ collapseAll: on, open: {} });
  const isOpen = (d) => dayOpen[d] ?? !collapseAll;
  const toggleDay = (d) => setDayState((prev) => ({ ...prev, open: { ...prev.open, [d]: !isOpen(d) } }));
  // Popup med full info når man trykker på en tittel i en lukket dag.
  const [detailId, setDetailId] = useState(null);
  const detail = items.find((i) => i.id === detailId);
  // Kort som henger på den vertikale tidslinjen.
  const entry = (i, extra) => (
    <div className={`g-tl-entry${i.track === "transport" ? " is-transfer" : ""}`} key={i.id}>
      {i.track === "transport" ? (
        <Transfer item={i} onOpen={() => setDetailId(i.id)} />
      ) : (
        <GuestItem item={i} {...itemProps} {...extra} review={reviewOn} sideReview={reviewOn} />
      )}
      {/* Egen kolonne for pris og betaling på brede skjermer. */}
      <aside className="g-tl-side">
        <PriceTag item={i} currency={itemProps.currency} className="g-price" />
        {/* Under gjennomgang står betalingen på samme linje som svaret (f.eks. «Godtatt»). */}
        {reviewOn ? (
          <ResponseControls
            item={i}
            code={itemProps.code}
            onChange={itemProps.onChange}
            compact
            extra={showGuestPayment(i) && <PayBadge item={i} />}
          />
        ) : (
          showGuestPayment(i) && <PayBadge item={i} />
        )}
      </aside>
    </div>
  );
  return (
    <>
      {!onlyDays && (
        <div className="g-switches">
          <label className="g-switch">
            <input
              type="checkbox"
              role="switch"
              checked={collapseAll}
              onChange={(e) => {
                setCollapseAll(e.target.checked);
              }}
            />
            <span className="g-switch-track" aria-hidden="true" />
            Lukk alle dager
          </label>
          <label className="g-switch g-switch-review">
            <input type="checkbox" role="switch" checked={review} onChange={(e) => setReview(e.target.checked)} />
            <span className="g-switch-track" aria-hidden="true" />
            Gjennomgang{canReview && pending > 0 && ` (${pending} venter på svar)`}
          </label>
          <FilterButton hidden={hidden} onChange={setHidden} />
          {language}
        </div>
      )}
      <div className={`g-tl${review ? " has-side" : ""}${reviewOn ? " is-review" : ""}`}>
      {days.map((d) => {
        const dayItems = items.filter((i) => i.date === d).sort(sortItems);
        const experiences = dayItems.filter(inDayProgram);
        const stays = dayItems.filter((i) => i.track === "stay");
        const staying = continuingStays(items, d);
        const open = isOpen(d);
        const allStays = [...stays, ...staying];
        // Med filter vises bare dager som har noe av det som er valgt.
        if (filtering && experiences.length === 0 && allStays.length === 0) return null;
        return (
          <Fragment key={d}>
            <section className="g-tl-group">
              <h2 className="g-tl-node g-tl-day">
                <button className="g-tl-toggle" aria-expanded={open} onClick={() => toggleDay(d)}>
                  <span className="g-tl-chevron" aria-hidden="true" />
                  {formatDay(d)}
                </button>
                {(trip.day_labels?.[d] || []).map((l) => <Tag key={l} label={l} />)}
              </h2>
              {open ? (
                <>
                  {experiences.map((i) => entry(i))}
                  {experiences.length === 0 && !filtering && (
                    <p className="g-muted g-tl-empty">Ingen aktiviteter registrert</p>
                  )}
                </>
              ) : (
                <ul className="g-tl-collapsed">
                  {experiences.map((i) => (
                    <li key={i.id}>
                      {/* Tidskolonnen er med også uten tid, så titlene står på linje. */}
                      <span className="g-tl-collapsed-time">{formatTime(i)}</span>
                      <button className="g-tl-collapsed-link" onClick={() => setDetailId(i.id)}>
                        <Icon value={i.icon} />
                        {i.title}
                      </button>
                    </li>
                  ))}
                  {experiences.length === 0 && !filtering && <li className="g-muted g-tl-empty">Ingen aktiviteter registrert</li>}
                  {allStays.map((s) => (
                    <li key={s.id}>
                      <span className="g-tl-collapsed-time g-muted">Natt</span>
                      <button className="g-tl-collapsed-link" onClick={() => setDetailId(s.id)}>
                        <Icon value={s.icon} />
                        {s.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {open && (stays.length > 0 || staying.length > 0) && (
              <section className="g-tl-group">
                <h3 className="g-tl-node g-tl-night">{formatNight(d)}</h3>
                {stays.map((i) => entry(i))}
                {staying.map((s) => (
                  <div className="g-tl-entry" key={s.id}>
                    <button className="g-staying" onClick={() => setDetailId(s.id)}>
                      {s.image_url && <img src={s.image_url} alt="" loading="lazy" />}
                      <span>
                        <strong>
                          <Icon value={s.icon} />
                          {s.title}
                        </strong>
                        <span className="g-muted">
                          Natt {nightNumber(s, d)} av {s.nights || 1}
                          {s.location && ` · ${s.location}`}
                        </span>
                      </span>
                    </button>
                  </div>
                ))}
              </section>
            )}
          </Fragment>
        );
      })}
      {filtering && items.length === 0 && <p className="g-muted">Ingenting å vise med dette filteret.</p>}
      {undated.length > 0 && (
        <section className="g-tl-group">
          <h2 className="g-tl-node g-tl-day">Uten fast dato</h2>
          {undated.sort(sortItems).map((i) => entry(i, { showTrack: true }))}
        </section>
      )}
    </div>
      {detail && (
        <Modal title={detail.title} onClose={() => setDetailId(null)}>
          <div className="g-detail">
            <GuestItem item={detail} {...itemProps} showDate />
          </div>
        </Modal>
      )}
    </>
  );
}

/** Filter for hvilke typer som vises i tidslinjen. */
function FilterButton({ hidden, onChange }) {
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

  const toggle = (track) => {
    const next = new Set(hidden);
    if (next.has(track)) next.delete(track);
    else next.add(track);
    // Minst én type må være med.
    if (next.size < FILTER_TRACKS.length) onChange(next);
  };

  return (
    <div className="g-filter" ref={ref}>
      <button
        className={`g-btn g-btn-small g-filter-btn${hidden.size ? " is-active" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M2 3h12l-4.5 5.5V13l-3-1.5v-3z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
        Filter{hidden.size > 0 && ` (${FILTER_TRACKS.length - hidden.size} av ${FILTER_TRACKS.length})`}
      </button>
      {open && (
        <div className="g-filter-menu">
          {FILTER_TRACKS.map((t) => (
            <label key={t}>
              <input type="checkbox" checked={!hidden.has(t)} onChange={() => toggle(t)} />
              {TRACK_PLURAL[t]}
            </label>
          ))}
          {hidden.size > 0 && (
            <button className="g-linkbtn" onClick={() => onChange(new Set())}>
              Vis alt
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Sjåfør/transport mellom arrangementene: bil på en stiplet linje med en boks ved siden av. */
function Transfer({ item, onOpen }) {
  const route = routeSource(item);
  const alternatives = hasAlternatives(item);
  const chosen = selectedOption(item);
  return (
    <div className="g-transfer">
      <div className="g-transfer-rail" aria-hidden="true">
        <span className="g-transfer-icon">
          <Icon value={travelIcon(item)} />
        </span>
      </div>
      {/* Hele boksen åpner detaljene, unntatt adresselenkene som åpner kartet. */}
      <div
        className={`g-transfer-box g-st-${item.guest_status}`}
        role="button"
        tabIndex={0}
        onClick={(e) => !e.target.closest("a") && onOpen()}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onOpen();
          }
        }}
      >
        {formatTime(item) && <span className="g-transfer-kicker">{formatTime(item)}</span>}
        <strong>{item.title}</strong>
        {(route.from_place || route.to_place) && (
          <span className="g-transfer-route">
            <span className="g-muted">Rute: </span>
            <PlaceLink text={route.from_place} point={route.geo?.from_place} />
            {route.from_place && route.to_place && " → "}
            <PlaceLink text={route.to_place} point={route.geo?.to_place} />
          </span>
        )}
        {item.contact && <span className="g-muted">{item.contact}</span>}
        {alternatives && (
          <span className={`g-transfer-alts${chosen ? " is-chosen" : ""}`}>
            {chosen
              ? `✓ Valgt: ${chosen.title}`
              : `Velg: ${item.options.map((o, i) => `${optionLetter(i)} ${o.title}`).join(" · ")}`}
          </span>
        )}
        {item.description && <span className="g-transfer-desc">{item.description}</span>}
      </div>
    </div>
  );
}

/** Gjestens svar på ett punkt: godkjenn, avvis, velg eller tilbakemelding. */
function useResponder(item, code, onChange) {
  const [comment, setComment] = useState(item.guest_comment || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Hold kommentaren i takt når den lagres fra et annet sted (kortet eller gjennomgangen).
  useEffect(() => setComment(item.guest_comment || ""), [item.guest_comment]);

  async function respond(status, option = "") {
    if (status === "question" && !comment.trim()) {
      return setError("Skriv tilbakemeldingen din i feltet.");
    }
    setSaving(true);
    setError("");
    const { error } = await supabase.rpc("guest_respond", {
      p_code: code, p_item_id: item.id, p_status: status, p_comment: comment, p_option: option,
    });
    setSaving(false);
    if (error) {
      setError("Kunne ikke lagre. Prøv igjen.");
      return false;
    }
    onChange(item.id, {
      guest_status: status,
      guest_comment: comment,
      guest_option: status === "accepted" ? option : "",
    });
    return true;
  }

  return { comment, setComment, saving, error, respond };
}

function statusText(item) {
  if (hasAddonOptions(item)) {
    const chosen = selectedOption(item);
    if (item.guest_status === "accepted") return chosen ? `✓ Lagt til: ${chosen.title}` : "Godtatt";
    return item.guest_status === "declined" ? "Avvist" : "";
  }
  if (item.optional) {
    if (item.guest_status === "accepted") {
      const chosen = selectedOption(item);
      return `✓ Valgt${chosen ? `: ${chosen.title}` : ""}`;
    }
    return item.guest_status === "declined" ? "Avvist" : "";
  }
  const chosen = hasAlternatives(item) && selectedOption(item);
  if (item.guest_status === "accepted" && chosen) {
    return `✓ Valgt: ${optionLetter(item.options.indexOf(chosen))} ${chosen.title}`;
  }
  return item.guest_status === "pending" ? "" : GUEST_STATUS[item.guest_status];
}

function FeedbackForm({ comment, setComment, saving, error, onCancel, onSave }) {
  return (
    <div className="g-feedback">
      <textarea
        rows={5}
        autoFocus
        placeholder="Tilbakemelding, ønsker eller spørsmål"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      {error && <p className="g-error">{error}</p>}
      <div className="g-feedback-actions">
        <button className="g-btn" onClick={onCancel}>
          Avbryt
        </button>
        <button className="g-btn g-btn-yes" disabled={saving} onClick={onSave}>
          {saving ? "Lagrer…" : "Lagre"}
        </button>
      </div>
    </div>
  );
}

/** Knapper og tilbakemelding – brukes i kortet og i gjennomgangskolonnen. */
function PayBadge({ item }) {
  return <span className={`r-pay${item.paid ? " r-pay-paid" : ""}`}>{paymentText(item)}</span>;
}

function ResponseControls({ item, code, onChange, compact, extra }) {
  const { comment, setComment, saving, error, respond } = useResponder(item, code, onChange);
  const [writing, setWriting] = useState(false);
  const hasOptions = item.options?.length > 0;
  const status = statusText(item);
  const btn = compact ? "g-btn g-btn-small" : "g-btn";
  const locked = isLocked(item);
  const accepted = item.guest_status === "accepted";
  // Et nytt trykk på godkjent/valgt angrer (tilbake til ubesvart), om ikke admin har låst det.
  const accept = (option = "") => (accepted ? respond("pending") : respond("accepted", option));
  return (
    <div className={`g-controls${compact ? " g-controls-compact" : ""} g-st-${item.guest_status}`}>
      {(status || extra) && (
        <div className="g-status-row">
          {status && <p className="g-status">{status}</p>}
          {extra}
        </div>
      )}
      <div className="g-buttons">
        {isExtra(item) ? (
          <>
            {!hasOptions && (
              <button className={`${btn} g-btn-yes`} aria-pressed={accepted} disabled={saving || locked} onClick={() => accept()}>
                Velg
              </button>
            )}
            <button className={`${btn} g-btn-no`} aria-pressed={item.guest_status === "declined"} disabled={saving || locked} onClick={() => respond("declined")}>
              Avvis
            </button>
          </>
        ) : (
          <>
            <button
              className={`${btn} g-btn-yes`}
              aria-pressed={accepted}
              disabled={saving || locked}
              // Med alternativer godkjennes det som er valgt (eller selve elementet om ingenting er valgt).
              onClick={() => accept(selectedOption(item)?.id ?? "")}
            >
              Godkjenn
            </button>
            <button className={`${btn} g-btn-no`} aria-pressed={item.guest_status === "declined"} disabled={saving || locked} onClick={() => respond("declined")}>
              Avvis
            </button>
          </>
        )}
      </div>
      {item.final_on_accept && (
        <p className="g-muted g-small">
          {locked ? "🔒 Godkjent – kan ikke avbestilles." : "Merk: kan ikke angres eller avbestilles etter godkjenning."}
        </p>
      )}
      {/* I kolonnen står valgknappene for tillegg rett under, ved hvert valg. */}
      {hasAlternatives(item) && item.guest_status !== "accepted" && (
        <p className="g-muted g-small">Velg et alternativ i kortet.</p>
      )}
      {item.guest_comment && <p className="g-comment">«{item.guest_comment}»</p>}
      <button className="g-linkbtn" onClick={() => setWriting(true)}>
        {item.guest_comment ? "Endre tilbakemelding" : "+ Legg til tilbakemelding"}
      </button>
      {writing && (
        <Modal
          title={`Tilbakemelding: ${item.title}`}
          onClose={() => {
            setComment(item.guest_comment || "");
            setWriting(false);
          }}
        >
          <FeedbackForm
            comment={comment}
            setComment={setComment}
            saving={saving}
            error={error}
            onCancel={() => {
              setComment(item.guest_comment || "");
              setWriting(false);
            }}
            onSave={async () => {
              // Uten annet svar blir tilbakemeldingen et spørsmål; tom tilbakemelding fjerner det.
              const open = item.guest_status === "pending" || item.guest_status === "question";
              const status = open ? (comment.trim() ? "question" : "pending") : item.guest_status;
              if (await respond(status, item.guest_option)) setWriting(false);
            }}
          />
        </Modal>
      )}
      {error && !writing && <p className="g-error">{error}</p>}
    </div>
  );
}

function GuestItem({
  item, code, editable, onChange, addonsFor, currency, showDate, showTrack, nested,
  review = true, sideReview = false,
}) {
  const addons = nested ? [] : addonsFor(item);
  const { saving, respond } = useResponder(item, code, onChange);
  const hasOptions = item.options?.length > 0;
  const alternatives = hasAlternatives(item);
  const chosen = selectedOption(item);
  const route = routeSource(item);
  const tel = item.contact && telHref(item.contact);
  const booking = item.booking_confirmation && (
    <span className="g-booking">
      <span className="g-muted">Bookingbekreftelse: </span>
      {item.booking_url ? (
        <a href={item.booking_url} target="_blank" rel="noopener" download>
          Last ned
        </a>
      ) : (
        <em className="g-muted">Ikke tilgjengelig ennå</em>
      )}
    </span>
  );
  // Svar vises når gjennomgang er på; i tidslinjen kan de ligge i egen kolonne.
  const canRespond = editable && review;
  const showInlineControls = canRespond && !sideReview && (item.ask_guest || item.optional || review === "all");

  // Datoer vises bare i listene; i tidslinjen gir plasseringen datoen.
  const when = !showDate || !item.date
    ? ""
    : item.track === "stay"
      ? `${formatShort(item.date)} – ${formatShort(addDays(item.date, item.nights || 1))} · ${
          item.nights || 1
        } ${item.nights > 1 ? "netter" : "natt"}`
      : formatShort(item.date);

  return (
    <article
      className={`g-item g-${item.track} g-st-${item.guest_status}${isExtra(item) ? " g-optional" : ""}${
        nested ? " g-nested" : ""
      }${item.guest_status === "declined" ? " g-off" : ""}`}
    >
      {item.image_url && <img className="g-img" src={item.image_url} alt="" loading="lazy" />}
      <div className="g-item-head">
        <div>
          {formatTime(item) && (
            <p className="g-item-time">
              {item.all_day ? "Hele dagen" : item.time}
              {!item.all_day && item.end_time && ` – ${item.end_time}`}
              {endsNextDay(item) && <small> (neste dag)</small>}
            </p>
          )}
          <p className="g-item-kicker">
            {[when, showTrack && TRACKS[item.track]]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h3>
            <Icon value={item.icon} />
            {item.title}
          </h3>
        </div>
        <div className="r-item-right">
          {/* Tillegg i tidslinjen: knappene står i boksen i kolonnen, med betalingen ved svaret. */}
          {nested && sideReview && canRespond ? (
            <>
              <PriceTag item={item} currency={currency} className="g-price" />
              <ResponseControls
                item={item}
                code={code}
                onChange={onChange}
                compact
                extra={showGuestPayment(item) && <PayBadge item={item} />}
              />
            </>
          ) : (
            <>
              {showGuestPayment(item) && <PayBadge item={item} />}
              <PriceTag item={item} currency={currency} className="g-price" />
            </>
          )}
        </div>
      </div>

      {item.self_booked && (
        <p className="g-self">
          Du bestiller selv{item.links?.length > 0 && " – se lenke under"}. Ikke med i totalprisen.
        </p>
      )}

      {item.description && <p className="g-desc">{item.description}</p>}

      {(item.included?.length > 0 || item.excluded?.length > 0) && (
        <ul className="g-incl">
          {(item.included || []).map((t) => (
            <li key={`in-${t}`} className="is-in">
              <svg viewBox="0 0 16 16" width="14" height="14" role="img" aria-label="Inkludert">
                <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {t}
            </li>
          ))}
          {(item.excluded || []).map((t) => (
            <li key={`out-${t}`} className="is-out">
              <svg viewBox="0 0 16 16" width="14" height="14" role="img" aria-label="Ikke inkludert">
                <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              {t}
            </li>
          ))}
        </ul>
      )}

      {(item.location || item.contact || routeText(item) || item.booking_confirmation) && (
        <dl className="g-facts">
          {routeText(item) && (
            <>
              <dt>Rute</dt>
              <dd>
                <PlaceLink text={route.from_place} point={route.geo?.from_place} />
                {route.from_place && route.to_place && " → "}
                <PlaceLink text={route.to_place} point={route.geo?.to_place} />
              </dd>
            </>
          )}
          {item.location && (
            <>
              <dt>{item.track === "transport" ? "Møtested" : "Sted"}</dt>
              <dd>
                <PlaceLink text={item.location} point={item.geo?.location} />
              </dd>
            </>
          )}
          {/* Bookingbekreftelsen rett under stedet, fra venstre kant. */}
          {booking && <dd className="g-facts-full">{booking}</dd>}
          {item.contact && (
            <>
              <dt>Kontakt</dt>
              <dd>{tel ? <a href={tel}>{item.contact}</a> : item.contact}</dd>
            </>
          )}
        </dl>
      )}

      {item.links?.length > 0 && (
        <div className="g-links">
          {item.links.map((l, i) => (
            <a key={i} className="g-link" href={l.url} target="_blank" rel="noopener">
              {linkLabel(l)} ↗
            </a>
          ))}
        </div>
      )}

      {alternatives && (
        <div className="g-alternatives">
          {/* Tom linje beholder avstanden over alternativene. */}
          <p className="g-addons-label" aria-hidden="true">{"\u00a0"}</p>
          <div className="g-options g-options-alt" style={{ "--n": item.options.length }}>
            {item.options.map((o, idx) => {
              const selected = chosen?.id === o.id;
              return (
                <div
                  key={o.id}
                  className={`g-option${selected ? " g-option-selected" : ""}`}
                >
                  {o.image_url && <OptionImage src={o.image_url} />}
                  <div className="g-option-body">
                    <span className="g-option-letter">
                      Alternativ {optionLetter(idx)}
                    </span>
                    <strong>
                      <Icon value={o.icon} />
                      {o.title}
                    </strong>
                    {routeText(o) && (
                      <span className="g-option-route"><span className="g-muted">Rute: </span>{routeText(o)}</span>
                    )}
                    {o.price !== null && o.price !== "" && (
                      <span className="g-price">
                        <Money amount={Number(o.price)} currency={currency} />
                      </span>
                    )}
                    {o.description && <p className="g-desc">{o.description}</p>}
                    {editable && (
                      <button
                        className="g-btn g-btn-yes g-btn-small g-option-choose"
                        aria-pressed={selected}
                        disabled={saving || isLocked(item)}
                        onClick={() => !selected && respond("accepted", o.id)}
                      >
                        {selected ? "✓ Valgt" : "Velg"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(hasOptions && item.optional) || showInlineControls || (!editable && item.guest_comment) ? (
        <div className="g-respond">
          {item.optional && hasOptions && (
            // Samme kort som alternativene A/B (maks to per rad på PC).
            <div className="g-options g-options-alt g-options-addon">
              {item.options.map((o) => {
                const selected = chosen?.id === o.id;
                return (
                  <div key={o.id} className={`g-option${selected ? " g-option-selected" : ""}`}>
                    {o.image_url && <OptionImage src={o.image_url} />}
                    <div className="g-option-body">
                      <span className="g-option-letter">Tilleggsvalg</span>
                      <strong>
                        <Icon value={o.icon} />
                        {o.title}
                      </strong>
                      {routeText(o) && (
                        <span className="g-option-route"><span className="g-muted">Rute: </span>{routeText(o)}</span>
                      )}
                      {o.price !== null && o.price !== "" && (
                        <span className="g-price">
                          <Money amount={Number(o.price)} currency={currency} />
                        </span>
                      )}
                      {o.description && <p className="g-desc">{o.description}</p>}
                      {canRespond && (
                        <div className="g-buttons g-option-choose">
                          {/* Trykk igjen for å ta det bort. */}
                          <button
                            className="g-btn g-btn-yes g-btn-small"
                            aria-pressed={selected}
                            disabled={saving || isLocked(item)}
                            onClick={() => (selected ? respond("pending") : respond("accepted", o.id))}
                          >
                            {selected ? "✓ Lagt til" : "Legg til"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {showInlineControls && (
            <ResponseControls item={item} code={code} onChange={onChange} />
          )}
          {!editable && item.guest_comment && <p className="g-muted">«{item.guest_comment}»</p>}
        </div>
      ) : null}

      {addons.length > 0 && (
        <div className="g-addons">
          <p className="g-addons-label">Tillegg du kan velge</p>
          {addons.map((a) => (
            <GuestItem
              key={a.id}
              item={a}
              code={code}
              editable={editable}
              onChange={onChange}
              addonsFor={addonsFor}
              currency={currency}
              review={review}
              sideReview={sideReview}
              nested
            />
          ))}
        </div>
      )}
    </article>
  );
}

/** Alt som er med i reisen, dato for dato, med kostnad. */
/** Grønt ✓ godtatt/valgt, rødt ✕ avvist, grå ring venter på svar. */
function StatusIcon({ status }) {
  const label = { accepted: "Godtatt", declined: "Avvist" }[status] ?? "Venter på svar";
  return (
    <svg className={`g-status-icon is-${status}`} viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={label}>
      <title>{label}</title>
      {status === "accepted" ? (
        <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      ) : status === "declined" ? (
        <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      )}
    </svg>
  );
}

/** Teller elementet med i totalen (samme regler som summene over tabellen)? */
const counted = (i) =>
  isExtra(i) ? i.guest_status === "accepted" && !i.self_booked : inTotal(i);

function CostTable({ items, all, total, money }) {
  if (items.length === 0) return null;
  // Tillegg får datoen til elementet de hører til.
  const dateOf = (i) => i.date ?? all.find((p) => p.id === i.parent_id)?.date ?? null;
  const rows = [...items].sort(
    (a, b) => (dateOf(a) ?? "9999").localeCompare(dateOf(b) ?? "9999") || sortItems(a, b)
  );
  return (
    <table className="g-cost-table">
      <thead>
        <tr>
          <th>Dato</th>
          <th className="g-cost-status"><span className="r-sr">Status</span></th>
          <th>Hva</th>
          <th className="g-num">Kostnad</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((i, n) => {
          const date = dateOf(i);
          const first = n === 0 || dateOf(rows[n - 1]) !== date;
          const option = selectedOption(i);
          // Tilleggsvalg (f.eks. «Fast-track» til et fly) får egne rader under elementet.
          const addon = hasAddonOptions(i) && option;
          const addonCost = addonOptionTotal(i);
          const cost = itemTotal(i) - addonCost;
          const self = i.self_booked;
          return (
            <Fragment key={i.id}>
            <tr className={`${first ? "is-first" : ""}${!counted(i) && !self ? " is-out" : ""}`}>
              <td className="g-cost-date">
                {first &&
                  (!date
                    ? "Uten dato"
                    : i.track === "stay" && !i.parent_id
                      ? formatRange(date, addDays(date, i.nights || 1))
                      : formatShort(date))}
              </td>
              <td className="g-cost-status">
                <StatusIcon status={i.guest_status === "question" ? "pending" : i.guest_status} />
              </td>
              <td>
                {i.parent_id && <span className="g-muted">Tillegg: </span>}
                {!i.parent_id && isExtra(i) && <span className="g-muted">Tilleggsvalg: </span>}
                {i.title}
                {option && !addon && <span className="g-muted"> · {option.title}</span>}
                {i.paid && <span className="g-cost-paid"> · Betalt</span>}
              </td>
              <td className="g-num">
                {self ? (
                  <span className="g-muted">{cost > 0 && `ca. ${money(cost)} · `}bestiller selv</span>
                ) : cost > 0 ? money(cost) : "–"}
              </td>
            </tr>
            {/* Alle tilleggsvalg vises: grønt når valgt, tom sirkel ellers. */}
            {hasAddonOptions(i) &&
              i.options.map((o) => {
                const chosen = option?.id === o.id;
                const price = o.price === null || o.price === "" ? null : Number(o.price);
                return (
                  <tr
                    key={o.id}
                    className={`g-cost-sub${chosen ? "" : " is-unchosen"}${chosen && !counted(i) && !self ? " is-out" : ""}`}
                  >
                    <td />
                    <td className="g-cost-status">
                      <StatusIcon status={chosen ? "accepted" : "pending"} />
                    </td>
                    <td>
                      <span className="g-muted">Tilleggsvalg: </span>
                      {o.title}
                    </td>
                    <td className="g-num">
                      {chosen ? (addonCost > 0 ? money(addonCost) : "–") : price ? money(price) : "–"}
                    </td>
                  </tr>
                );
              })}
            </Fragment>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={3}>Totalt</td>
          <td className="g-num">{money(total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** Generell info fra admin: overskrifter og rik tekst. */
function GeneralInfo({ sections }) {
  return (
    <section className="g-info">
      {sections.map((s) => (
        <article key={s.id} className="g-info-section">
          {s.title && <h2>{s.title}</h2>}
          <RichTextView html={s.html ?? textToHtml(s.text)} />
        </article>
      ))}
    </section>
  );
}

function Summary({ trip, items, code, editable, onSubmitted }) {
  // Valuta for visning; huskes per reise i nettleseren.
  const storeKey = `reise-valuta-${code}`;
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(storeKey) || trip.currency;
    } catch {
      return trip.currency;
    }
  });
  const rate = useRate(shown);
  const converting = shown !== PRICE_CURRENCY;
  const money = (n) =>
    converting && rate ? formatMoney(Math.round(n * rate), shown) : formatMoney(n);
  function chooseCurrency(c) {
    setShown(c);
    try {
      localStorage.setItem(storeKey, c);
    } catch {
      // Ikke kritisk.
    }
  }
  const [message, setMessage] = useState(trip.guest_message || "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const asked = items.filter((i) => i.ask_guest && !isExtra(i));
  const answered = asked.filter((i) => i.guest_status !== "pending");
  const included = items.filter((i) => inTotal(i) && !isExtra(i));
  const extras = items.filter((i) => isExtra(i) && i.guest_status === "accepted" && !i.self_booked);
  const base = included.reduce((s, i) => s + itemTotal(i), 0);
  const extra = extras.reduce((s, i) => s + itemTotal(i), 0);

  async function submit() {
    setSending(true);
    setError("");
    const { data, error } = await supabase.rpc("guest_submit", { p_code: code, p_message: message });
    setSending(false);
    if (error) return setError("Kunne ikke sende. Prøv igjen.");
    onSubmitted({ guest_message: message, guest_submitted_at: data });
  }

  const payable = items.filter((i) => inTotal(i) && itemTotal(i) > 0);
  const paid = payable.filter((i) => i.paid).reduce((s, i) => s + itemTotal(i), 0);

  return (
    <section className="g-summary">
      <div className="g-summary-head">
        <h2>Oppsummering</h2>
        <label className="g-currency">
          Vis i
          <select value={shown} onChange={(e) => chooseCurrency(e.target.value)}>
            {[PRICE_CURRENCY, ...CONVERT_CURRENCIES].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      {asked.length === 0 && base + extra === 0 && !editable && (
        <p className="g-muted">Ingenting å oppsummere ennå.</p>
      )}
      {asked.length > 0 && (
        <p>
          {answered.length} av {asked.length} punkter besvart
          <progress max={asked.length} value={answered.length} />
        </p>
      )}
      {base + extra > 0 && (
        <dl className="g-totals">
          <dt>Reisen</dt>
          <dd>{money(base)}</dd>
          {extra > 0 && (
            <>
              <dt>Tillegg ({extras.length})</dt>
              <dd>{money(extra)}</dd>
            </>
          )}
          <dt className="g-total">Totalt</dt>
          <dd className="g-total">{money(base + extra)}</dd>
          {paid > 0 && (
            <>
              <dt>Betalt</dt>
              <dd>{money(paid)}</dd>
              <dt>Gjenstår å betale</dt>
              <dd>{money(base + extra - paid)}</dd>
            </>
          )}
        </dl>
      )}
      {base + extra > 0 && converting && (
        <p className="g-muted g-small">
          {rate
            ? `Veiledende omregning fra ${PRICE_CURRENCY} etter dagens kurs. Prisene er satt i ${PRICE_CURRENCY}.`
            : `Henter kurs … viser foreløpig ${PRICE_CURRENCY}.`}
        </p>
      )}
      {/* Alt i reisen vises med status; bare det som er med telles i totalen. */}
      <CostTable items={items} all={items} total={base + extra} money={money} />
      {editable && (
        <>
          <label className="g-label">
            Melding til oss
            <textarea rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <button className="g-btn g-btn-yes g-btn-block" disabled={sending} onClick={submit}>
            {sending ? "Sender…" : trip.guest_submitted_at ? "Send oppdatert svar" : "Send svar"}
          </button>
          {error && <p className="g-error">{error}</p>}
        </>
      )}
      {trip.guest_submitted_at && (
        <p className="g-muted g-small">
          Svar sendt {new Date(trip.guest_submitted_at).toLocaleString("nb-NO")}.
          {editable && " Du kan fortsatt endre og sende på nytt."}
        </p>
      )}
    </section>
  );
}
