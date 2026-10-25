import { useEffect, useRef } from "react";

/** Tagger som er lov i rik tekst. Alt annet pakkes ut (teksten beholdes) eller fjernes. */
const ALLOWED = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "UL", "OL", "LI", "A", "H3", "H4", "BLOCKQUOTE"]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "META", "LINK"]);
const RENAME = { DIV: "P", H1: "H3", H2: "H3", H5: "H4", H6: "H4" };

/** Renser HTML fra editoren (og innlimt tekst) til et trygt utvalg av tagger. */
export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ""}</body>`, "text/html");
  const clean = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE || DROP.has(child.tagName)) {
        child.remove();
        continue;
      }
      clean(child);
      let el = child;
      if (RENAME[el.tagName]) {
        const renamed = doc.createElement(RENAME[el.tagName]);
        renamed.append(...el.childNodes);
        el.replaceWith(renamed);
        el = renamed;
      }
      if (!ALLOWED.has(el.tagName)) {
        el.replaceWith(...el.childNodes);
        continue;
      }
      for (const attr of [...el.attributes]) if (!(el.tagName === "A" && attr.name === "href")) el.removeAttribute(attr.name);
      if (el.tagName === "A") {
        if (/^(https?:|mailto:|tel:)/i.test(el.getAttribute("href") || "")) {
          el.setAttribute("target", "_blank");
          el.setAttribute("rel", "noopener");
        } else {
          el.removeAttribute("href");
        }
      }
    }
  };
  clean(doc.body);
  return doc.body.innerHTML.trim();
}

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Ren tekst (eldre seksjoner) som HTML: tom linje gir nytt avsnitt. */
export function textToHtml(text) {
  return (text || "")
    .split(/\n\s*\n/)
    .filter((p) => p.trim())
    .map((p) => `<p>${escape(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export function RichTextView({ html, className = "" }) {
  return <div className={`g-rich ${className}`} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}

const TOOLS = [
  ["bold", "F", "Fet"],
  ["italic", "K", "Kursiv"],
  ["underline", "U", "Understreket"],
  ["h3", "Overskrift", "Underoverskrift"],
  ["insertUnorderedList", "• Liste", "Punktliste"],
  ["insertOrderedList", "1. Liste", "Nummerert liste"],
  ["link", "Lenke", "Legg til lenke"],
  ["removeFormat", "Fjern formatering", "Fjern formatering"],
];

/** Enkel rik tekst-editor (contenteditable) med verktøylinje. `onChange` får HTML. */
export function RichTextEditor({ value, onChange }) {
  const box = useRef(null);

  // Innholdet settes bare når editoren åpnes; deretter eier nettleseren det.
  useEffect(() => {
    box.current.innerHTML = value || "";
  }, []);

  const emit = () => onChange(box.current.innerHTML);

  function run(cmd) {
    box.current.focus();
    if (cmd === "h3") {
      // Av/på: står markøren allerede i en overskrift, blir det vanlig avsnitt.
      const inHeading = document.queryCommandValue("formatBlock").toLowerCase() === "h3";
      document.execCommand("formatBlock", false, inHeading ? "p" : "h3");
    } else if (cmd === "link") {
      const url = prompt("Lenke (https://…)");
      if (url) document.execCommand("createLink", false, /^[a-z]+:/i.test(url) ? url : `https://${url}`);
    } else if (cmd === "removeFormat") {
      document.execCommand("removeFormat");
      document.execCommand("unlink");
      document.execCommand("formatBlock", false, "p");
    } else {
      document.execCommand(cmd);
    }
    emit();
  }

  return (
    <div className="r-rich">
      <div className="r-rich-tools" role="toolbar" aria-label="Formatering">
        {TOOLS.map(([cmd, label, title]) => (
          <button
            key={cmd}
            type="button"
            className={`r-btn r-btn-small r-rich-${cmd}`}
            title={title}
            // mousedown så markeringen i teksten ikke forsvinner.
            onMouseDown={(e) => {
              e.preventDefault();
              run(cmd);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        ref={box}
        className="r-rich-box g-rich"
        contentEditable
        suppressContentEditableWarning
        onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
        onInput={emit}
        onPaste={(e) => {
          // Innlimt tekst renses, så formatering fra Word/nettsider ikke følger med.
          e.preventDefault();
          const html = e.clipboardData.getData("text/html");
          const text = e.clipboardData.getData("text/plain");
          document.execCommand("insertHTML", false, html ? sanitizeHtml(html) : textToHtml(text));
          emit();
        }}
      />
    </div>
  );
}
