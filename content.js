if (!window.__ff) window.__ff = (() => {
  const els = new Map(), ids = new WeakMap();
  let next = 0;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clean = s => (s || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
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
  // Nothing is associated with the field: look backwards for the nearest preceding text.
  const nearbyLabel = e => {
    for (let n = e, up = 0; n && up < 5; n = n.parentElement, up++) {
      for (let p = n.previousElementSibling; p; p = p.previousElementSibling) {
        if (p.querySelector("input,select,textarea,[contenteditable=true]")) break;
        const t = wordy(p.innerText || p.textContent);
        if (t) return t;
      }
    }
    return "";
  };
  const label = e => clean([...(e.labels || [])].map(l => l.textContent).join(" ") || byIds(e, "aria-labelledby")
    || e.getAttribute("aria-label") || e.closest("label")?.textContent || nearbyLabel(e)
    || e.placeholder || wordy(e.name) || wordy(e.id));
  const groupLabel = e => {
    const g = e.closest("fieldset,[role=radiogroup],[role=group]");
    return g ? clean(g.querySelector("legend")?.textContent || byIds(g, "aria-labelledby") || g.getAttribute("aria-label")) : "";
  };
  const isCombo = e => e.getAttribute("role") === "combobox" || e.getAttribute("aria-haspopup") === "listbox";

  function scan() {
    els.clear();
    const out = [], radios = new Set();
    for (const e of all('input,select,textarea,[contenteditable="true"],[role=combobox],button[aria-haspopup=listbox]')) {
      const type = isCombo(e) && e.tagName !== "SELECT" ? "combobox" : e.isContentEditable ? "richtext" : e.type;
      if (["hidden", "password", "submit", "button", "reset", "image", "search"].includes(type)) continue;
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
        label: type === "radio" ? groupLabel(e) || e.name : clean([groupLabel(e), label(e)].filter(Boolean).join(" - ")) };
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
    fire(e, "input", "keyup", "change");
  };
  const same = (a, b) => clean(a).toLowerCase() === clean(String(b)).toLowerCase();

  async function fill(id, v) {
    const group = els.get(id), e = group?.[0];
    if (!e?.isConnected) return false;
    if (e.type === "radio") {
      const r = group.find(r => same(label(r), v));
      r?.click();
      return !!r;
    }
    if (e.type === "checkbox") { if (e.checked !== (v === true)) e.click(); return true; }
    if (e.type === "file") {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(v.data), c => c.charCodeAt(0))], v.name, { type: v.mime }));
      e.files = dt.files; fire(e, "input", "change"); return true;
    }
    if (e.tagName === "SELECT") {
      const o = [...e.options].find(o => same(o.text, v));
      if (o) { e.value = o.value; fire(e, "input", "change"); }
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
        const o = opts.find(o => same(o.textContent, v)) || (i > 4 && opts.find(o => clean(o.textContent).toLowerCase().startsWith(want)));
        if (o) { o.click(); return true; }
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
      // An explicit "Other" beats leaving a required field blank.
      const other = opts.find(o => /^(other|others|not listed|none of the above|prefer not)/i.test(clean(o.textContent)));
      if (other) { other.click(); return "other"; }
      e.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return { options: opts.slice(0, 150).map(o => clean(o.textContent)) };
    }
    if (e.isContentEditable) { e.textContent = v; fire(e, "input"); }
    else setValue(e, String(v));
    e.blur();
    return e.isContentEditable || e.value !== "";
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
  return { scan, fill, adders, add, save };
})();
