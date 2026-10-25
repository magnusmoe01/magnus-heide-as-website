import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./ui";
import { suggestPlaces } from "./maps";
import {
  ICONS, addDays, routeSource, selectedOption, formatDay, formatTime, inDayProgram, mapsUrl, placeName, routeText, sortItems, travelIcon, tripDays,
} from "./util";

/** Felt med adressesøk. `onChange(tekst, punkt)`; punktet er null til et forslag er valgt. */
export function PlaceInput({ value, point, onChange, placeholder }) {
  const [list, setList] = useState([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");
  const timer = useRef(null);
  const request = useRef(null);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      request.current?.abort();
    },
    []
  );

  function type(text) {
    onChange(text, null);
    clearTimeout(timer.current);
    request.current?.abort();
    if (text.trim().length < 3) return setList([]);
    timer.current = setTimeout(async () => {
      const ctrl = new AbortController();
      request.current = ctrl;
      try {
        const found = await suggestPlaces(text, ctrl.signal);
        setList(found);
        setActive(0);
        setError("");
      } catch (err) {
        if (err.name !== "AbortError") setError(`Adressesøk feilet: ${err.message}`);
      }
    }, 300);
  }

  function choose(suggestion) {
    clearTimeout(timer.current);
    request.current?.abort();
    setList([]);
    onChange(suggestion.text, suggestion.point);
  }

  function onKeyDown(e) {
    if (!list.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a + step + list.length) % list.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(list[active]);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setList([]);
    }
  }

  return (
    <div className="r-place">
      <input
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={list.length > 0}
        onChange={(e) => type(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => setList([])}
      />
      {list.length > 0 && (
        <ul className="r-place-list" role="listbox">
          {list.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              // mousedown så feltet ikke mister fokus og lukker listen før valget registreres.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
            >
              <strong>{p.main}</strong>
              {p.secondary && <span className="r-muted"> {p.secondary}</span>}
            </li>
          ))}
        </ul>
      )}
      {value && (
        <span className={`r-place-status${point ? " is-ok" : ""}`}>
          {point ? "📍 Plassert på kartet" : "Ikke på kartet – velg et forslag"}
        </span>
      )}
      {error && <span className="r-error">{error}</span>}
    </div>
  );
}

const placeKey = (p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

/**
 * Reiseruten i rekkefølge: besøk (opplevelser og overnattinger med sted) og etapper (transport fra → til).
 * Like steder slås sammen og nummereres etter første besøk.
 */
export function buildRoute(trip, items) {
  const places = new Map();
  const steps = [];
  const placeFor = (point, name) => {
    const key = placeKey(point);
    if (!places.has(key)) {
      places.set(key, { key, point, name: placeName(name, point), address: name, number: places.size + 1, steps: [] });
    }
    return places.get(key);
  };
  for (const day of tripDays(trip, items)) {
    const dayItems = items
      .filter((i) => i.date === day && !i.parent_id && i.guest_status !== "declined")
      .sort(sortItems);
    // Dagens program først, så natten; tillegg rett etter elementet de hører til.
    const withAddons = (list) =>
      list.flatMap((i) => [
        i,
        ...items.filter((a) => a.parent_id === i.id && a.guest_status !== "declined").sort(sortItems),
      ]);
    for (const item of withAddons([...dayItems.filter(inDayProgram), ...dayItems.filter((i) => i.track === "stay")])) {
      const geo = item.geo || {};
      // Valgt alternativ med egen rute erstatter elementets fra/til.
      const src = routeSource(item);
      const route = src.geo || {};
      let step = null;
      // Transport, aktiviteter, tillegg og valg med fra/til blir etapper.
      if ((item.track !== "stay" || item.parent_id || src !== item) && (route.from_place || route.to_place)) {
        step = {
          item, day, kind: "leg",
          from: route.from_place && placeFor(route.from_place, src.from_place),
          to: route.to_place && placeFor(route.to_place, src.to_place),
        };
        step.from?.steps.push(step);
        step.to?.steps.push(step);
      } else if (geo.location) {
        step = { item, day, kind: "visit", place: placeFor(geo.location, item.location) };
        step.place.steps.push(step);
      }
      if (step) steps.push(step);
    }
  }
  // Der hver dag starter: overnattingen natten før (brukes når man ser én dag om gangen).
  const mornings = {};
  for (const day of new Set(steps.map((s) => s.day))) {
    const stay = items.find(
      (i) =>
        i.track === "stay" && !i.parent_id && i.geo?.location && i.guest_status !== "declined" &&
        i.date < day && addDays(i.date, i.nights || 1) >= day
    );
    if (stay) {
      mornings[day] = { item: stay, day, kind: "visit", start: true, place: placeFor(stay.geo.location, stay.location) };
    }
  }
  return { places: [...places.values()], steps, mornings };
}

/** Ruten for én dag: start fra natten før og dagens steder og etapper. */
function dayRoute(route, day) {
  const steps = [route.mornings[day], ...route.steps.filter((s) => s.day === day)].filter(Boolean);
  const keys = new Set(steps.flatMap((s) => (s.kind === "leg" ? [s.from?.key, s.to?.key] : [s.place.key])));
  return { places: route.places.filter((p) => keys.has(p.key)), steps };
}

/** Elementer med adresse som ikke er plassert på kartet. */
function missingGeo(items) {
  return items.filter((i) => {
    const geo = i.geo || {};
    if (i.location && !geo.location) return true;
    return (i.track !== "stay" || i.parent_id) && ((i.from_place && !geo.from_place) || (i.to_place && !geo.to_place));
  });
}

const TRAVEL_MODES = { car: "driving", driver: "driving", bus: "driving", train: "transit", hike: "walking" };
const FLYING = new Set(["plane", "helicopter"]);

function directionsUrl(step) {
  const mode = TRAVEL_MODES[travelIcon(step.item)];
  if (!mode || !step.from || !step.to) return null;
  const at = (p) => `${p.point.lat},${p.point.lng}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${at(step.from)}&destination=${at(step.to)}&travelmode=${mode}`;
}

function modeLabel(item) {
  const option = selectedOption(item);
  const icon = travelIcon(item);
  return option?.title || ICONS[icon]?.[1] || "";
}

/** Kart over reisen med nummererte steder og etapper, og ruten som liste ved siden av. */
export default function TripMap({ trip, items, onEdit }) {
  const route = useMemo(() => buildRoute(trip, items), [trip, items]);
  const missing = onEdit ? missingGeo(items) : [];
  const mapApi = useRef(null);
  // Indeks i dagene som har steder; -1 = hele reisen. Starter på dag 1.
  const days = useMemo(() => [...new Set(route.steps.map((s) => s.day))], [route]);
  const [dayIndex, setDayIndex] = useState(0);
  const index = Math.min(dayIndex, days.length - 1);
  const shown = useMemo(() => (index < 0 ? route : dayRoute(route, days[index])), [route, days, index]);

  return (
    <div className="g-map-wrap">
      {missing.length > 0 && (
        <p className="r-hint">
          Mangler kartposisjon (åpne og velg adressen fra forslagene):{" "}
          {missing.map((i, n) => (
            <Fragment key={i.id}>
              {n > 0 && ", "}
              <button className="r-linkbtn" onClick={() => onEdit(i)}>{i.title}</button>
            </Fragment>
          ))}
        </p>
      )}

      {days.length > 0 && (
        <nav className="g-map-days" aria-label="Velg dag">
          {/* Knappene blar bare mellom dagene; fra hele reisen går de til første eller siste dag. */}
          <button
            className="g-btn g-btn-small"
            disabled={index === 0}
            onClick={() => setDayIndex(index < 0 ? days.length - 1 : index - 1)}
          >
            ← Forrige
          </button>
          <span className="g-map-day-label" aria-live="polite">
            {index < 0 ? "Hele reisen" : formatDay(days[index])}
            <small>{index < 0 ? `${days.length} ${days.length === 1 ? "dag" : "dager"}` : `Dag ${index + 1} av ${days.length}`}</small>
          </span>
          <button
            className="g-btn g-btn-small"
            disabled={index >= days.length - 1}
            onClick={() => setDayIndex(index + 1)}
          >
            Neste →
          </button>
          <button className="g-linkbtn" aria-pressed={index < 0} onClick={() => setDayIndex(index < 0 ? 0 : -1)}>
            {index < 0 ? "Vis dag for dag" : "Hele reisen"}
          </button>
        </nav>
      )}

      {shown.places.length > 0 ? (
        <RouteMap route={shown} apiRef={mapApi} />
      ) : (
        <p className="g-muted g-map-empty">Ingen steder er plassert på kartet ennå.</p>
      )}

      {shown.steps.length > 0 && <RouteList steps={shown.steps} onFocus={(s) => mapApi.current?.focus(s)} />}
    </div>
  );
}

function RouteList({ steps, onFocus }) {
  const days = [...new Set(steps.map((s) => s.day))];
  return (
    <ol className="g-route">
      {days.map((day) => (
        <li key={day} className="g-route-day">
          <h3>{formatDay(day)}</h3>
          <ol>
            {steps
              .filter((s) => s.day === day)
              .map((s) => {
                const { item } = s;
                const leg = s.kind === "leg";
                const directions = leg && directionsUrl(s);
                const mode = leg && modeLabel(item);
                return (
                  <li key={`${item.id}${s.start ? "-start" : ""}`} className={`g-route-step${leg ? " is-leg" : ""}`}>
                    {leg ? (
                      <span className="g-route-mode" aria-hidden="true"><Icon value={travelIcon(item) || "activity"} /></span>
                    ) : (
                      <span className={`g-map-pin${item.track === "stay" && !item.parent_id ? " is-stay" : ""}`}>{s.place.number}</span>
                    )}
                    <span className="g-route-time">{!s.start && formatTime(item)}</span>
                    <button className="g-route-main" onClick={() => onFocus(s)}>
                      <span className="g-route-title">{item.title}</span>
                      <span className="g-muted">
                        {leg
                          ? [routeText(item), mode].filter(Boolean).join(" · ")
                          : [
                              s.start ? "Start fra overnattingen" : item.parent_id ? "Tillegg" : item.track === "stay" && "Overnatting",
                              s.place.name,
                            ].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                    {directions ? (
                      <a className="g-route-link" href={directions} target="_blank" rel="noopener">Veibeskrivelse ↗</a>
                    ) : (
                      !leg && (
                        <a className="g-route-link" href={mapsUrl(item.location, s.place.point)} target="_blank" rel="noopener">
                          Kart ↗
                        </a>
                      )
                    )}
                  </li>
                );
              })}
          </ol>
        </li>
      ))}
    </ol>
  );
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function iconText(value) {
  return ICONS[value]?.[0] ?? (value && !/^https?:\/\//.test(value) ? value : "🚐");
}

/** Bue for flyreiser, så de skiller seg fra kjøring. */
function arc(a, b, steps = 24) {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  return Array.from({ length: steps + 1 }, (_, n) => {
    const t = n / steps;
    const lift = 4 * t * (1 - t) * 0.15;
    return [a.lat + dy * t + dx * lift, a.lng + dx * t - dy * lift];
  });
}

function RouteMap({ route, apiRef }) {
  const box = useRef(null);
  const state = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  // Leaflet lastes først når kartet vises, og kartet lages én gang.
  useEffect(() => {
    let cancelled = false;
    Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")])
      .then(([{ default: L }]) => {
        if (cancelled) return;
        const map = L.map(box.current, { zoomSnap: 0.5 });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);
        state.current = { L, map, layer: L.layerGroup().addTo(map), markers: {} };
        setReady(true);
      })
      .catch((err) => !cancelled && setError(`Kunne ikke laste kartet: ${err.message}`));
    return () => {
      cancelled = true;
      state.current?.map.remove();
      state.current = null;
    };
  }, []);

  // Steder og etapper tegnes på nytt når ruten endres.
  useEffect(() => {
    const s = state.current;
    if (!ready || !s) return;
    const { L, map, layer } = s;
    layer.clearLayers();
    s.markers = {};
    map.invalidateSize();

    const css = getComputedStyle(box.current);
    const accent = css.getPropertyValue("--accent").trim() || "#6b4f32";
    const muted = css.getPropertyValue("--muted").trim() || "#888";
    const ll = (p) => [p.lat, p.lng];

    function placePopup(place) {
      const content = el("div", "g-map-info");
      content.append(el("strong", "", place.name || "Sted"));
      if (place.address && place.address !== place.name) content.append(el("span", "g-map-address", place.address));
      const ul = el("ul");
      for (const step of place.steps) {
        const when = [formatDay(step.day), formatTime(step.item)].filter(Boolean).join(" ");
        ul.append(el("li", "", `${when} · ${step.kind === "leg" ? routeText(step.item) || step.item.title : step.item.title}`));
      }
      content.append(ul);
      return content;
    }

    for (const place of route.places) {
      const isStay = place.steps.some((st) => st.kind === "visit" && st.item.track === "stay" && !st.item.parent_id);
      const pin = el("span", `g-map-pin g-map-pin-lg${isStay ? " is-stay" : ""}`, String(place.number));
      const marker = L.marker(ll(place.point), {
        title: place.name,
        icon: L.divIcon({ className: "g-map-icon", html: pin, iconSize: [28, 28], iconAnchor: [14, 14] }),
        zIndexOffset: 1000,
      })
        .bindPopup(placePopup(place))
        .addTo(layer);
      s.markers[place.key] = marker;
    }

    // Stiplet linje mellom stedene i rekkefølge; heltrukket for etapper, med bue for fly.
    let prev = null;
    const line = (from, to, leg) => {
      if (!from || !to || from.key === to.key) return;
      if (!leg) {
        L.polyline([ll(from.point), ll(to.point)], { color: muted, weight: 2, opacity: 0.7, dashArray: "4 7" }).addTo(layer);
        return;
      }
      const flying = FLYING.has(travelIcon(leg.item));
      const path = flying ? arc(from.point, to.point) : [ll(from.point), ll(to.point)];
      L.polyline(path, { color: accent, weight: 3, opacity: 0.9, dashArray: flying ? "1 7" : null, lineCap: "round" }).addTo(layer);
      const badge = el("span", "g-map-mode", iconText(travelIcon(leg.item) || "activity"));
      badge.title = [modeLabel(leg.item), routeText(leg.item)].filter(Boolean).join(" · ");
      L.marker(path[Math.floor(path.length / 2)], {
        icon: L.divIcon({ className: "g-map-icon", html: badge, iconSize: [30, 30], iconAnchor: [15, 15] }),
        interactive: false,
        keyboard: false,
      }).addTo(layer);
    };
    for (const step of route.steps) {
      if (step.kind === "leg") {
        line(prev, step.from ?? step.to);
        line(step.from, step.to, step);
        prev = step.to ?? step.from;
      } else {
        line(prev, step.place);
        prev = step.place;
      }
    }

    if (route.places.length === 1) {
      map.setView(ll(route.places[0].point), 12);
    } else {
      map.fitBounds(L.latLngBounds(route.places.map((p) => ll(p.point))), { padding: [40, 40], maxZoom: 13 });
    }

    apiRef.current = {
      focus(step) {
        box.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
        if (step.kind === "visit") {
          map.setView(ll(step.place.point), Math.max(map.getZoom(), 11));
          s.markers[step.place.key]?.openPopup();
        } else {
          const points = [step.from, step.to].filter(Boolean).map((p) => ll(p.point));
          map.closePopup();
          map.fitBounds(L.latLngBounds(points), { padding: [60, 60], maxZoom: 12 });
        }
      },
    };
  }, [ready, route, apiRef]);

  if (error) return <p className="g-error">{error}</p>;
  return <div className="g-map" ref={box} />;
}
