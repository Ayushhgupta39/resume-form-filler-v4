// Loads canon.js + panel.js, and canon.js + bg.js, in one scope each -- exactly as
// Chrome does via <script> tags and importScripts. `node --check` passes each file
// individually even when two of them declare the same name, so only this test
// catches a collision that would stop the extension from loading at all.

const fs = require("fs");
const path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const stubChrome = () => ({
  sidePanel: { setPanelBehavior: () => {} },
  storage: {
    local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
    onChanged: { addListener() {} },
  },
  runtime: { sendMessage: async () => ({}), onMessage: { addListener() {} } },
  tabs: { query: async () => [{ id: 1 }], onRemoved: { addListener() {} } },
  webNavigation: { onCompleted: { addListener() {} } },
  scripting: { executeScript: async () => [] },
});

const mkEl = () => ({
  value: "", textContent: "", hidden: false, disabled: false, checked: false,
  files: [], children: [], dataset: {}, style: {},
  classList: { add() {}, remove() {} },
  append() {}, add() {}, appendChild() {}, setAttribute() {},
  getAttribute: () => null, addEventListener() {}, remove() {},
  set onclick(f) {}, set onchange(f) {}, set onsubmit(f) {},
});

function loadScope(name, files, extraGlobals) {
  const g = globalThis;
  const saved = {};
  for (const k of Object.keys(extraGlobals)) { saved[k] = g[k]; g[k] = extraGlobals[k]; }
  g.self = g;
  // canon.js's CommonJS export line only exists for these tests; drop it so the
  // file is evaluated the way the browser evaluates it.
  const src = files.map(f => read(f)
    .replace(/^if \(typeof module.*$/m, "")
    .replace(/^importScripts\(.*$/m, "")).join("\n");
  try {
    (0, eval)(src);
    console.log(`  ok   ${name} loaded cleanly`);
    return true;
  } catch (e) {
    console.log(`  FAIL ${name}: ${e.constructor.name}: ${e.message}`);
    return false;
  } finally {
    for (const k of Object.keys(saved)) g[k] = saved[k];
  }
}

console.log("Real-scope load:");
let ok = true;

// The service worker: importScripts("canon.js") then bg.js, one global scope.
ok = loadScope("worker (canon.js + bg.js)", ["canon.js", "bg.js"], {
  chrome: stubChrome(), importScripts: () => {},
}) && ok;

// The side panel: <script src=canon.js> then <script src=panel.js>, one window.
const store = {};
ok = loadScope("panel (canon.js + panel.js)", ["canon.js", "panel.js"], {
  chrome: stubChrome(),
  document: {
    getElementById: id => (store[id] ||= mkEl()),
    createElement: () => mkEl(),
    addEventListener() {},
  },
  addEventListener: () => {},
}) && ok;

console.log(ok ? "\nBoth scopes load." : "\nA scope failed to load — the extension is broken.");
process.exit(ok ? 0 : 1);
