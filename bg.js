importScripts("canon.js");

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// canon.js is imported into this same worker global scope, so storageKey() and
// shouldPersist() are already in scope. Redeclaring them here -- even by
// destructuring CANON_API -- throws "Identifier has already been declared" and
// stops the worker from loading at all. See test/scope.test.js.

// Host only, never the full URL: which company someone applied to is not ours to keep.
const hostOf = url => { try { return new URL(url).hostname; } catch { return ""; } };

// Answers typed straight into the page arrive here. The worker owns this rather
// than the panel because the panel is usually closed while someone fills a form --
// that is exactly when these corrections happen, and they used to be lost.
async function remember(field) {
  const label = (field.label || "").trim();
  if (!label || !field.value) return;
  const key = storageKey(label, field.id);
  if (!shouldPersist(key)) return; // EEO answers are not retained

  const s = await chrome.storage.local.get(["answers", "answersVersion"]);
  const answers = s.answers || {};
  const prev = answers[key];
  // A value the model produced must never overwrite something a human typed.
  if (prev && prev.source === "page" && prev.answer === field.value) {
    answers[key] = { ...prev, uses: (prev.uses || 1) + 1 };
  } else {
    answers[key] = {
      key, label, answer: field.value, kind: field.type, source: "page",
      origin: hostOf(field.url), updated: Date.now(), uses: (prev?.uses || 0) + 1
    };
  }
  await chrome.storage.local.set({ answers, answersVersion: 2 });
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg?.type === "ff:observed") {
    remember({ ...msg.field, url: msg.field.url || sender.tab?.url })
      .then(() => respond({ ok: true }))
      .catch(e => respond({ ok: false, error: e.message }));
    return true; // keep the port open for the async reply
  }
});
