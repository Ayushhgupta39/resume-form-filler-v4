if (!window.__ff) window.__ff = (() => {
  const els = new Map(), ids = new WeakMap();
  let next = 0;
  // What WE wrote into each field, so a later change can be told apart from a real
  // user correction. Without this every autofilled value gets saved back as if the
  // user had confirmed it, and one wrong model answer becomes a permanent
  // "correction" that outranks the profile on every future application.
  const wrote = new WeakMap();
  let suppressUntil = 0; // setValue() fires synthetic input/change bursts
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clean = s => (s || "").replace(/\s+/g, " ").trim().slice(0, 200);
  // A transparent wrapper is the usual collapsed-accordion pattern, so opacity has
  // to be checked up the ancestor chain, not just on the field itself.
  const visible = e => {
    if (!e.getClientRects().length) return false;
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.visibility === "hidden" || s.display === "none") return false;
      if (parseFloat(s.opacity) <= 0.01) return false;
    }
    return true;
  };
  const all = (sel, root = document) => {
    const out = [...root.querySelectorAll(sel)];
    root.querySelectorAll("*").forEach(n => n.shadowRoot && out.push(...all(sel, n.shadowRoot)));
    return out;
  };
  const byIds = (e, attr) => (e.getAttribute(attr) || "").split(" ")
    .map(i => i && e.getRootNode().getElementById(i)?.textContent).filter(Boolean).join(" ");
  // A name/id is only a usable label if it reads like words, not like a UUID or hash.
  const JUNK = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|^[0-9a-f]{16,}$|^[a-z]*\d{6,}/i;
  const wordy = s => { const c = clean(s); return c && !JUNK.test(c) && /[a-z]{3}/i.test(c) ? c : ""; };
  // Nothing is associated with the field, so go looking. Preceding text is right
  // most often, but radios/checkboxes put their label after the input, grid forms
  // put it in a column header, and some layouts only have a nearby heading.
  const hasField = p => p.querySelector("input,select,textarea,[contenteditable=true]");
  const nearbyLabel = e => {
    // 1. preceding siblings, walking up
    for (let n = e, up = 0; n && up < 5; n = n.parentElement, up++) {
      for (let p = n.previousElementSibling; p; p = p.previousElementSibling) {
        if (hasField(p)) break;
        const t = wordy(p.innerText || p.textContent);
        if (t) return t;
      }
    }
    // 2. following siblings — required for radio and checkbox
    if (["radio", "checkbox"].includes(e.type)) {
      for (let n = e, up = 0; n && up < 3; n = n.parentElement, up++) {
        for (let p = n.nextElementSibling; p; p = p.nextElementSibling) {
          if (hasField(p)) break;
          const t = wordy(p.innerText || p.textContent);
          if (t) return t;
        }
      }
    }
    // 3. the parent's own direct text, ignoring text belonging to other fields
    for (let n = e.parentElement, up = 0; n && up < 3; n = n.parentElement, up++) {
      const own = [...n.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join(" ");
      const t = wordy(own);
      if (t) return t;
    }
    // 4. table/grid: row header, then column header at the same cell index
    const td = e.closest("td,[role=gridcell]");
    if (td) {
      const row = td.closest("tr,[role=row]");
      const head = wordy(row?.querySelector("th")?.textContent);
      if (head) return head;
      const cells = row ? [...row.children] : [];
      const i = cells.indexOf(td);
      const table = td.closest("table,[role=grid],[role=table]");
      const cols = table?.querySelectorAll("thead th, [role=columnheader]");
      const col = i >= 0 && cols?.[i] && wordy(cols[i].textContent);
      if (col) return col;
    }
    // 5. nearest preceding heading
    const heads = [...all("h1,h2,h3,h4,h5,legend,[role=heading]")]
      .filter(h => h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING);
    return wordy(heads.pop()?.textContent) || "";
  };
  const label = e => clean([...(e.labels || [])].map(l => l.textContent).join(" ") || byIds(e, "aria-labelledby")
    || e.getAttribute("aria-label") || e.closest("label")?.textContent || nearbyLabel(e)
    || e.placeholder || e.getAttribute("title") || e.getAttribute("aria-description")
    || wordy(e.name) || wordy(e.id));
  const groupLabel = e => {
    const g = e.closest("fieldset,[role=radiogroup],[role=group]");
    return g ? clean(g.querySelector("legend")?.textContent || byIds(g, "aria-labelledby") || g.getAttribute("aria-label")) : "";
  };
  const isCombo = e => e.getAttribute("role") === "combobox" || e.getAttribute("aria-haspopup") === "listbox";

  // Fields inside a collapsed section are not in the DOM at all, so they can never
  // be found, let alone filled. Open the disclosures first.
  //
  // This is the only place the extension clicks something it was not asked to.
  // The denylist is load-bearing: the extension's whole promise is that it never
  // submits, so anything that could advance or send the form is off limits.
  const NEVER_CLICK = /submit|apply now|send|next|continue|back|previous|cancel|delete|remove|sign ?out|log ?out|withdraw|save|finish|complete/i;
  const expanded = new WeakSet();
  function expand() {
    let opened = 0;
    for (const d of all("details:not([open])")) { d.open = true; opened++; } // no click needed
    const toggles = all('[aria-expanded="false"],summary,[role=tab][aria-selected="false"]')
      .filter(visible)
      .filter(b => !expanded.has(b))
      .filter(b => !NEVER_CLICK.test(text(b) || ""))
      .filter(b => !b.matches('[type=submit],[type=button][form],a[href]:not([role=button])'));
    for (const b of toggles.slice(0, 40)) {
      expanded.add(b);              // never toggle the same control twice
      try { b.click(); opened++; } catch {}
    }
    return opened;
  }

  function scan() {
    els.clear();
    const out = [], radios = new Set();
    for (const e of all('input,select,textarea,[contenteditable="true"],[role=combobox],button[aria-haspopup=listbox]')) {
      const type = isCombo(e) && e.tagName !== "SELECT" ? "combobox" : e.isContentEditable ? "richtext" : e.type;
      // "search" stays in: Workday and Greenhouse use type=search for their location
      // and school autocompletes, and isCombo() routes those correctly.
      if (["hidden", "password", "submit", "button", "reset", "image"].includes(type)) continue;
      // File, radio and checkbox inputs are often visually hidden
      if (e.disabled || e.readOnly || (!["file", "radio", "checkbox"].includes(type) && !visible(e))) continue;
      let group = [e];
      if (type === "radio") {
        if (radios.has(e)) continue;
        group = e.name ? all("input[type=radio]").filter(r => r.name === e.name && r.form === e.form) : [e];
        group.forEach(r => radios.add(r));
      }
      if (!ids.has(e)) ids.set(e, "f" + Date.now().toString(36) + next++);
      const id = ids.get(e);
      els.set(id, group);
      const f = { id, type, url: location.href, required: e.required || e.getAttribute("aria-required") === "true",
        // Checkboxes inherit the group question too, so a lone "Spanish" reads as
        // "Which languages do you speak - Spanish" instead of a bare boolean.
        label: type === "radio" ? groupLabel(e) || e.name : clean([groupLabel(e), label(e)].filter(Boolean).join(" - ")) };
      // No usable label: give the user enough context to recognise the field on the
      // page, rather than dropping it silently as if it did not exist.
      if (!f.label) {
        const head = [...all("h1,h2,h3,h4,legend")]
          .filter(h => h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
        const where = clean(head?.textContent);
        f.hint = [where && `under “${where}”`, e.name && `name="${e.name}"`]
          .filter(Boolean).join(", ") || "";
      }
      if (type === "radio") f.options = group.map(label);
      if (e.tagName === "SELECT") f.options = [...e.options].filter(o => o.value).map(o => clean(o.text));
      f.filled = type === "radio" ? group.some(r => r.checked)
        : type === "checkbox" ? e.checked
        : type === "file" ? e.files.length > 0
        : e.tagName === "SELECT" ? !!e.value && e.selectedIndex > 0
        : e.tagName === "BUTTON" ? !/select|choose/i.test(e.textContent)
        : !!(e.isContentEditable ? e.textContent : e.value).trim();
      out.push(f);
    }
    return out;
  }

  const fire = (e, ...types) => types.forEach(t => e.dispatchEvent(new Event(t, { bubbles: true })));
  const setValue = (e, v) => {
    const proto = e.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(e, v);
    wrote.set(e, String(v));
    suppressUntil = Date.now() + 1200;
    fire(e, "input", "keyup", "change");
  };
  const same = (a, b) => clean(a).toLowerCase() === clean(String(b)).toLowerCase();

  async function fill(id, v) {
    const group = els.get(id), e = group?.[0];
    if (!e?.isConnected) return false;
    suppressUntil = Date.now() + 1200; // ignore the events our own writes provoke
    if (e.type === "radio") {
      const r = group.find(r => same(label(r), v));
      if (r) { wrote.set(r, String(v)); group.forEach(x => wrote.set(x, String(v))); r.click(); }
      return !!r;
    }
    if (e.type === "checkbox") {
      wrote.set(e, v === true ? "true" : "false");
      if (e.checked !== (v === true)) e.click();
      return true;
    }
    if (e.type === "file") {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(v.data), c => c.charCodeAt(0))], v.name, { type: v.mime }));
      e.files = dt.files; fire(e, "input", "change"); return true;
    }
    if (e.tagName === "SELECT") {
      const o = [...e.options].find(o => same(o.text, v));
      if (o) { wrote.set(e, clean(o.text)); e.value = o.value; fire(e, "input", "change"); }
      return !!o;
    }
    e.focus();
    if (isCombo(e)) {
      e.click();
      if (e.tagName === "INPUT") setValue(e, String(v));
      const want = clean(String(v)).toLowerCase();
      const read = () => all("[role=option],[role=listbox] li,[role=gridcell]").filter(visible);
      const empty = list => !list.length ||
        (list.length <= 2 && /no (results|matches|options)|not found|nothing/i.test(list.map(o => o.textContent).join(" ")));
      let opts = [], settled = 0, prev = "";
      for (let i = 0; i < 24; i++) {
        await sleep(250);
        opts = read();
        // Prefer an exact match always. A prefix match must end on a word boundary,
        // or "India" happily selects "Indiana".
        const o = opts.find(o => same(o.textContent, v)) || (i > 4 && opts.find(o => {
          const t = clean(o.textContent).toLowerCase();
          return t.startsWith(want) && (t.length === want.length || /[\s,(/-]/.test(t[want.length]));
        }));
        if (o) { wrote.set(e, clean(o.textContent)); o.click(); return true; }
        // Stop as soon as the list stops changing; no point polling a settled dropdown.
        const now = opts.length + "|" + opts.slice(0, 5).map(o => o.textContent).join("|");
        settled = now === prev ? settled + 1 : 0;
        prev = now;
        if (settled >= 2 && i >= 3) break;
        if (i === 4 && e.tagName === "INPUT") e.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true }));
        if (i === 8 && e.tagName === "INPUT") setValue(e, "");
      }
      // Typed text filtered everything out: clear it so the full list is visible.
      if (empty(opts) && e.tagName === "INPUT") {
        setValue(e, "");
        for (let i = 0; i < 8 && empty(opts); i++) { await sleep(250); opts = read(); }
      }
      // An explicit "Other" beats leaving a required field blank -- but only when the
      // list really did load and simply lacks what we wanted. Picking "Other" off a
      // dropdown that was still loading is a wrong answer reported as a success.
      const other = opts.length > 1 &&
        opts.find(o => /^(other|others|not listed|none of the above|prefer not)/i.test(clean(o.textContent)));
      if (other) { wrote.set(e, clean(other.textContent)); other.click(); return "other"; }
      e.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return { options: opts.slice(0, 150).map(o => clean(o.textContent)) };
    }
    if (e.isContentEditable) { wrote.set(e, String(v)); e.textContent = v; fire(e, "input"); }
    else setValue(e, String(v));
    e.blur();
    return e.isContentEditable || e.value !== "";
  }
  // --- Capture answers the user types straight into the page -----------------
  // The panel's question boxes are not the only way people answer a form; most of
  // the time they just type into it. Those answers used to vanish. Now they are
  // observed here and persisted by the service worker (which, unlike the panel,
  // is always alive to receive them).
  const touched = new WeakSet();      // elements a human has actually interacted with
  const timers = new WeakMap();
  const valueOf = el => el.isContentEditable ? clean(el.textContent)
    : el.tagName === "SELECT" ? clean(el.options[el.selectedIndex]?.text)
    : el.type === "checkbox" ? (el.checked ? "Yes" : "No")
    : clean(el.value);

  // Never record a secret, whatever the field claims to be. scan() skips password
  // inputs, but this path is driven by the user typing, so it needs its own guard.
  const SECRET = /password|passcode|\bpin\b|\botp\b|security code|secret|card number|cvv|cvc|ssn|social security|account number|sort code|routing/i;
  const isSecret = el =>
    el.type === "password" || /current-password|new-password|cc-|one-time-code/.test(el.autocomplete || "") ||
    SECRET.test(`${el.name} ${el.id} ${el.getAttribute("aria-label") || ""} ${el.placeholder || ""}`);

  function report(el) {
    if (!el.isConnected || isSecret(el)) return;
    const value = valueOf(el);
    if (!value || value.length > 2000) return;
    if (Date.now() < suppressUntil) return;         // our own write, still settling
    if (wrote.get(el) != null && same(wrote.get(el), value)) return; // unchanged from ours
    const id = ids.get(el);
    const f = { id, type: el.isContentEditable ? "richtext" : (el.type || el.tagName.toLowerCase()),
      label: clean([groupLabel(el), label(el)].filter(Boolean).join(" - ")), value, url: location.href };
    if (!f.label || SECRET.test(f.label)) return;    // nothing safe to key an answer on
    try { chrome.runtime.sendMessage({ type: "ff:observed", field: f }); } catch {}
  }
  const schedule = el => {
    clearTimeout(timers.get(el));
    timers.set(el, setTimeout(() => report(el), 600)); // coalesce fast tabbing
  };
  const isField = el => el instanceof Element &&
    (el.matches("input,select,textarea") || el.isContentEditable);

  function watch() {
    if (window.__ffWatching) return true;
    window.__ffWatching = true;
    // isTrusted is the clean signal, but React/Workday re-dispatch synthetic events
    // during real interaction, so treat it as sufficient evidence of a human rather
    // than necessary — the dirty flag below backs it up.
    const mark = ev => { if (isField(ev.target) && ev.isTrusted) touched.add(ev.target); };
    document.addEventListener("input", mark, true);
    document.addEventListener("keydown", mark, true);
    document.addEventListener("paste", mark, true);
    const maybe = ev => {
      const el = ev.target;
      if (!isField(el)) return;
      if (!touched.has(el) && !ev.isTrusted) return;
      schedule(el);
    };
    document.addEventListener("change", maybe, true);
    document.addEventListener("focusout", maybe, true); // blur does not bubble
    // Don't lose a pending answer when the user navigates or submits.
    const flush = () => { for (const el of document.querySelectorAll("input,select,textarea")) if (touched.has(el)) report(el); };
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => document.hidden && flush());
    return true;
  }

  const text = b => clean(b.innerText || b.getAttribute("aria-label"));
  const buttons = root => all('button,[role=button],a[role=button]', root).filter(visible);
  const addButtons = () => buttons(document).filter(b => /^\+?\s*add\b/i.test(text(b)));
  const adders = () => addButtons().map((b, index) => {
    const box = b.closest("section,fieldset,[role=group],.standard-apply-flow-profile-item") || b.parentElement.parentElement;
    const heading = [...all("h1,h2,h3,h4,legend")].filter(h => h.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
    // clean() caps at 200 chars, too short to show which entries already exist
    const existing = (box.innerText || "").replace(/\s+/g, " ").trim().slice(0, 1200);
    return { index, button: text(b), heading: clean(heading?.textContent), existing };
  });
  const add = index => { const b = addButtons()[index]; if (!b || b.disabled) return false; b.click(); return true; };

  // Save the entry form that contains this field; inline forms have no save button
  async function save(id) {
    let node = els.get(id)?.[0];
    for (let level = 0; node && level < 12; level++, node = node.parentElement) {
      const b = buttons(node).find(b => !/another|cancel/i.test(text(b)) && !b.matches("[class*=new-tile]") &&
        (/^(save|ok|done|add( skill| experience| education| language| license| certification| link)?)$/i.test(text(b)) || b.matches(".save-btn")));
      if (!b) continue;
      for (let i = 0; i < 20 && b.disabled; i++) await sleep(250);
      const field = els.get(id)[0];
      b.click();
      for (let i = 0; i < 120; i++) {
        await sleep(250);
        if (!field.isConnected || !visible(field)) { await sleep(800); return "saved"; }
      }
      return "failed";
    }
    return "inline";
  }
  return { scan, fill, adders, add, save, watch, expand };
})();

// Watch from the moment the script lands, so a multi-page form keeps capturing
// edits after each navigation wipes this script. The extension only injects into
// tabs you have actually run it on, so this does not observe your general
// browsing. watch() is idempotent; the re-injection on each run() is harmless.
window.__ff.watch();
