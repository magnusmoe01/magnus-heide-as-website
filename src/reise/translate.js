/**
 * Oversettelse av gjestesiden. Teksten på siden byttes ut direkte i DOM-en (også innhold admin har
 * skrevet), og nye tekster fanges opp når React oppdaterer siden. Oversettelser huskes i localStorage.
 *
 * Bruker Google Translate sitt åpne endepunkt (uten nøkkel). Det er ikke et offisielt API og kan
 * begrense eller endre seg; da vises bare norsk.
 */

export const LANGUAGES = { no: "Norsk", en: "English" };
const SOURCE = "no";
const ENDPOINT = "https://translate.googleapis.com/translate_a/single";
const CHUNK_CHARS = 1500;

const cacheKey = (target) => `reise-oversettelse-${target}`;

function loadCache(target) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(target))) || {};
  } catch {
    return {};
  }
}

function saveCache(target, cache) {
  try {
    localStorage.setItem(cacheKey(target), JSON.stringify(cache));
  } catch {
    // Full eller utilgjengelig – oversettes på nytt neste gang.
  }
}

async function request(text, target) {
  const params = new URLSearchParams({ client: "gtx", sl: SOURCE, tl: target, dt: "t", q: text });
  const res = await fetch(`${ENDPOINT}?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data[0].map((segment) => segment[0]).join("");
}

/** Oversetter mange korte tekster med få kall: én tekst per linje. */
async function translateMany(strings, target) {
  const out = {};
  const multiline = strings.filter((s) => s.includes("\n"));
  const lines = strings.filter((s) => !s.includes("\n"));

  const chunks = [];
  let chunk = [];
  let size = 0;
  for (const s of lines) {
    if (chunk.length && size + s.length > CHUNK_CHARS) {
      chunks.push(chunk);
      chunk = [];
      size = 0;
    }
    chunk.push(s);
    size += s.length + 1;
  }
  if (chunk.length) chunks.push(chunk);

  for (const c of chunks) {
    const parts = (await request(c.join("\n"), target)).split("\n");
    if (parts.length === c.length) {
      c.forEach((s, i) => (out[s] = parts[i].trim()));
    } else {
      // Linjene stemte ikke overens – oversett én og én.
      multiline.push(...c);
    }
  }
  for (const s of multiline) out[s] = (await request(s, target)).trim();
  return out;
}

const MONEY = /^[≈~=+\-−\s\d.,\u00a0\u202f]*(?:[A-Z]{3}|kr|ca\.)?[\s\d.,\u00a0\u202f]*(?:[A-Z]{3}|kr)?$/;

const SKIP =
  "textarea, input, select, script, style, code, [contenteditable], [translate='no'], .notranslate, .leaflet-control-attribution";

function eligible(node) {
  const el = node.parentElement;
  if (!el || el.closest(SKIP)) return false;
  if (!el.closest(".g-page, .r-app, .r-center, .r-overlay")) return false;
  const text = node.nodeValue;
  // Bare tekst med bokstaver, og ikke rene beløp som «5 000 KES» eller «≈ 412 kr».
  return /\p{L}/u.test(text) && !MONEY.test(text.trim());
}

/**
 * Starter oversettelse av siden til `target`. `onBusy(true/false)` sier fra mens tekster hentes.
 * Returnerer en funksjon som stopper og setter tilbake norsk tekst.
 */
export function startTranslation(target, onBusy) {
  const cache = loadCache(target);
  const state = new Map(); // tekstnode → { orig, shown }
  const missing = new Set();
  let timer = null;
  let stopped = false;

  function show(node) {
    const st = state.get(node);
    const core = st.orig.trim();
    const translated = cache[core];
    if (translated === undefined) {
      missing.add(core);
      return false;
    }
    st.shown = st.orig.replace(core, translated);
    if (node.nodeValue !== st.shown) node.nodeValue = st.shown;
    return true;
  }

  function track(node) {
    if (!eligible(node)) return;
    const st = state.get(node);
    // Vår egen endring – ingenting å gjøre.
    if (st && node.nodeValue === st.shown) return;
    state.set(node, { orig: node.nodeValue, shown: null });
    if (!show(node)) schedule();
  }

  function walk(root) {
    if (root.nodeType === Node.TEXT_NODE) return track(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) track(n);
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(fetchMissing, 80);
  }

  async function fetchMissing() {
    if (stopped || !missing.size) return;
    const batch = [...missing];
    missing.clear();
    onBusy?.(true);
    try {
      Object.assign(cache, await translateMany(batch, target));
      saveCache(target, cache);
    } catch (err) {
      console.warn("Oversettelse feilet:", err);
    } finally {
      onBusy?.(false);
    }
    if (stopped) return;
    for (const [node, st] of state) {
      if (!node.isConnected) state.delete(node);
      else if (st.shown === null) show(node);
    }
    missing.clear();
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "characterData") track(m.target);
      else m.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  walk(document.body);

  return () => {
    stopped = true;
    clearTimeout(timer);
    observer.disconnect();
    for (const [node, st] of state) {
      if (st.shown !== null && node.nodeValue === st.shown) node.nodeValue = st.orig;
    }
    state.clear();
    onBusy?.(false);
  };
}
