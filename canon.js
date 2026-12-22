// Canonical field identity: maps however a site words a question to a stable key.
//
// This is what makes a saved answer recall on the next site. Matching is local
// string work only — no tokens are spent deciding what a field is asking.
//
// Shared by panel.js and bg.js. Keep it dependency-free so both can load it.

const norm = s => (s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Each entry: key, positive regex, negative guard, and optional metadata.
// The NEGATIVE GUARD is load-bearing, not decoration. Without it "Expected salary"
// and "Current salary" both match /salary/ and a saved answer lands in the wrong
// field. Every near-miss pair in CONFLICTS below is separated by a guard here.
//
// Order matters: specific patterns must precede general ones (first match wins).
const CANON = [
  // --- Work authorization. The most dangerous cluster in the whole system: these
  // are different questions whose answers invert. "Authorized? Yes" and
  // "Need sponsorship? Yes" are contradictory claims on a legal document.
  ["sponsorship",    /sponsor|visa support|h.?1.?b|require.*visa/, null, { kind: "bool" }],
  ["visa_status",    /visa status|work permit|immigration status|which visa/, /sponsor|require/, { kind: "choice" }],
  ["citizenship",    /citizenship|are you a citizen|national(ity)?/, /sponsor/, { kind: "choice" }],
  ["work_auth",      /authori[sz]ed to work|legally (authori|entitled|able)|right to work|eligible to work/, /sponsor|visa/, { kind: "bool", country: true }],

  // --- Compensation
  ["salary_expected", /salary expectation|expected (salary|compensation|ctc|pay)|desired (salary|compensation|pay)|compensation expectation/, /current|present/, { kind: "text", volatile: true }],
  ["salary_current",  /current (salary|compensation|ctc|pay)|present salary|existing ctc/, /expect|desired/, { kind: "text", volatile: true }],
  ["salary_currency", /currency/, null, { kind: "choice" }],

  // --- Timing
  ["notice_period",  /notice period|period of notice|how much notice/, null, { kind: "text", volatile: true }],
  ["start_date",     /start date|available.*start|earliest.*start|date available|when can you start|availability to start/, /end|notice/, { kind: "date", volatile: true }],

  // --- Logistics
  ["relocate",       /relocat/, null, { kind: "bool" }],
  ["remote_pref",    /remote|hybrid|work from home|on.?site preference/, null, { kind: "choice" }],
  ["travel",         /willing to travel|travel requirement/, null, { kind: "bool" }],
  ["years_exp",      /years? of (relevant |total |professional )?experience|total experience|how many years/, null, { kind: "text", volatile: true }],

  // --- Free text
  ["why_company",    /why (do you (want|wish) to )?(work|join|apply).*(company|us|here|organi[sz]ation)|interests? you about (this )?(company|us|organi[sz]ation)/, /role|position|job/, { kind: "longtext" }],
  ["why_role",       /why (this|the) (role|position|job)|interests? you about (this )?(role|position|job)|why are you (interested|applying)/, /company|organi[sz]ation/, { kind: "longtext" }],
  ["hear_about",     /how did you (hear|find|learn)|referral source|how you heard|where did you (hear|find)/, null, { kind: "choice" }],
  ["cover_letter",   /cover letter/, null, { kind: "longtext" }],
  ["additional_info",/anything else|additional (information|comments)|other information/, null, { kind: "longtext" }],
  ["references",     /references?\b/, /referral/, { kind: "longtext" }],

  // --- Flags
  ["prev_employed",  /previously (been )?employed|worked (here|for us|at this)|former employee/, null, { kind: "bool" }],
  ["related_employee", /related to (an? )?(current )?employee|know anyone.*(work|employed)|family.*employ/, null, { kind: "bool" }],
  ["non_compete",    /non.?compete|restrictive covenant/, null, { kind: "bool" }],
  ["clearance",      /security clearance|clearance level/, null, { kind: "choice" }],
  ["over_18",        /(are you|at least).*(18|eighteen)|age.*18/, null, { kind: "bool" }],

  // --- EEO / demographics. sensitive:true — never auto-filled from a fuzzy match,
  // and excluded from persistence by default (see SENSITIVE_PERSIST).
  ["gender",         /\bgender\b|\bsex\b/, null, { kind: "choice", sensitive: true }],
  ["ethnicity",      /ethnic|\brace\b|hispanic|latino/, null, { kind: "choice", sensitive: true }],
  ["veteran",        /veteran|military service|armed forces/, null, { kind: "choice", sensitive: true }],
  ["disability",     /disabilit|impairment|section 504/, null, { kind: "choice", sensitive: true }],
  ["pronouns",       /pronoun/, null, { kind: "choice", sensitive: true }],
  ["criminal",       /criminal|convicted|felony|background check/, null, { kind: "choice", sensitive: true }],

  // --- Contact and identity. profileKey drives correctProfile() write-back, the
  // mechanism the original DIRECT table's third element provided.
  ["first_name",     /first.*name|given.*name|forename/, /last|family|sur/, { kind: "text", get: p => p.name?.split(" ")[0] }],
  ["last_name",      /last.*name|surname|family.*name/, /first|given|fore/, { kind: "text", get: p => p.name?.split(" ").slice(-1)[0] }],
  ["preferred_name", /preferred name|nickname|what should we call/, null, { kind: "text" }],
  ["name",           /^(full |legal |your )?name$|^your name|applicant name/, /first|last|user|company|file/, { kind: "text", get: p => p.name, profileKey: "name" }],
  ["email",          /e.?mail/, null, { kind: "text", get: p => p.email, profileKey: "email" }],
  ["phone",          /phone|mobile|contact number|telephone/, null, { kind: "text", get: p => p.phone, profileKey: "phone" }],
  ["linkedin",       /linked.?in/, null, { kind: "text", get: p => p.linkedin, profileKey: "linkedin" }],
  ["github",         /git.?hub/, null, { kind: "text", get: p => p.github, profileKey: "github" }],
  ["website",        /portfolio|personal (web)?site|^website|your website/, /linked|git/, { kind: "text", get: p => p.website, profileKey: "website" }],
  ["city",           /^city|current city|^town/, null, { kind: "text", get: p => p.city, profileKey: "city" }],
  ["state",          /^state|province|^region/, null, { kind: "text", get: p => p.state, profileKey: "state" }],
  ["country",        /^country|country of residence/, /citizen|authori/, { kind: "text", get: p => p.country, profileKey: "country" }],
  ["postcode",       /post(al)?.?code|\bzip\b/, null, { kind: "text", get: p => p.postcode, profileKey: "postcode" }],
  ["address",        /street|address line|^address/, /e.?mail/, { kind: "text", get: p => p.address, profileKey: "address" }],
];

const BY_KEY = new Map(CANON.map(([k, , , meta]) => [k, meta || {}]));
const meta = key => BY_KEY.get(key) || {};

// Keys whose answers must never be bridged by fuzzy matching, only by an exact
// regex hit. Each group holds questions that look alike but mean different things.
const CONFLICTS = [
  ["work_auth", "sponsorship", "visa_status", "citizenship"],
  ["salary_expected", "salary_current"],
  ["start_date", "notice_period"],
  ["first_name", "last_name", "preferred_name", "name"],
  ["why_company", "why_role"],
];
const inConflict = key => CONFLICTS.some(g => g.includes(key));

// Work authorization is country-specific: "authorized to work in the US" and
// "...in the UK" are different questions. Qualify the key so they never share
// an answer. Unqualified only when the label names no country.
const COUNTRIES = [
  [/\b(u\.?s\.?a?\.?|united states|america)\b/, "us"],
  [/\b(u\.?k\.?|united kingdom|britain|england)\b/, "uk"],
  [/\b(canada|canadian)\b/, "ca"], [/\b(australia|australian)\b/, "au"],
  [/\b(india|indian)\b/, "in"], [/\b(eu|european union|europe)\b/, "eu"],
  [/\b(germany|german)\b/, "de"], [/\b(ireland|irish)\b/, "ie"],
  [/\b(singapore)\b/, "sg"], [/\b(new zealand)\b/, "nz"],
];
const countryOf = label => COUNTRIES.find(([re]) => re.test(label))?.[1] || "";

// Tier 1: regex. Returns a stable key, or null when nothing matches confidently.
function canonKey(label) {
  const l = norm(label);
  if (!l) return null;
  for (const [key, pos, neg] of CANON) {
    if (pos.test(l) && !(neg && neg.test(l))) {
      if (meta(key).country) { const c = countryOf(l); return c ? `${key}:${c}` : key; }
      return key;
    }
  }
  return null;
}
const baseKey = key => (key || "").split(":")[0];

// Tier 2: token overlap, used ONLY to match two labels that the table could not
// classify. It is deliberately never used to bridge into a canonical key --
// measured on real label pairs, wrong pairs ("Expected salary"/"Current salary")
// score as high as right ones, so there is no safe threshold for that job.
const STOP = new Set(("the a an of to for your you are do does did is in on at we us our this that with " +
  "please if any have has been will would can may provide enter select choose about what which " +
  "field required optional question applicant candidate position role job company").split(" "));
const tokens = s => [...new Set(norm(s).split(" ").filter(t => t.length > 2 && !STOP.has(t)))];

function overlap(a, b) {
  const A = tokens(a), B = new Set(tokens(b));
  if (!A.length || !B.size) return 0;
  let hit = 0;
  for (const t of A) {
    if (B.has(t)) { hit += 1; continue; }
    // Partial credit for shared stems ("authorised"/"authorized"), capped below 1
    // so a real token match always outranks a stem match.
    if (t.length >= 5 && [...B].some(u => u.length >= 5 && (u.startsWith(t.slice(0, 4)) || t.startsWith(u.slice(0, 4))))) hit += 0.6;
  }
  return hit / Math.min(A.length, B.size);
}

const FUZZY_ACCEPT = 0.6, FUZZY_MARGIN = 0.15;

// Find a saved answer for this label. Order: exact label -> canonical key ->
// guarded overlap among other unclassified labels. Returns undefined when unsure;
// the caller turns that into a question rather than a guess.
function recall(label, saved, type) {
  const exact = saved["label:" + norm(label)];
  if (exact) return exact;

  const key = canonKey(label);
  if (key) {
    const hit = saved[key];
    // A bare "work_auth" answer may be reused for a country-qualified question
    // only if the saved one was also unqualified; never across two countries.
    if (hit) return hit;
    if (key.includes(":")) { const b = saved[baseKey(key)]; if (b) return b; }
    return undefined; // classified but unanswered: do not fall through to fuzzy
  }

  // Unclassified label: compare against other unclassified saved answers only.
  const cands = Object.entries(saved)
    .filter(([k, v]) => k.startsWith("label:") && v.label && !canonKey(v.label))
    .map(([, v]) => ({ v, s: overlap(label, v.label) }))
    .sort((a, b) => b.s - a.s);
  if (!cands.length) return undefined;
  const [best, second] = cands;
  if (best.s < FUZZY_ACCEPT) return undefined;                       // too weak
  if (second && best.s - second.s < FUZZY_MARGIN) return undefined;  // ambiguous
  if (meta(canonKey(best.v.label)).sensitive) return undefined;      // never EEO
  if (type && best.v.kind && type !== best.v.kind) return undefined; // type clash
  return best.v;
}

// Where an answer gets stored. Canonical when known, else scoped to the label so
// it still recalls on the same site; uid-scoped when there is no usable label.
const storageKey = (label, uid) => canonKey(label) || (norm(label) ? "label:" + norm(label) : "uid:" + uid);

// Answers that go stale. Recalled into the panel for confirmation, never written
// straight onto the page, so last year's salary isn't silently resubmitted.
const STALE_MS = 90 * 24 * 60 * 60 * 1000;
const isStale = entry => !!meta(baseKey(entry?.key)).volatile &&
  entry.updated && Date.now() - entry.updated > STALE_MS;

// EEO answers are not persisted by default: they are the most sensitive thing a
// user types and live in unencrypted local storage.
const shouldPersist = key => !meta(baseKey(key)).sensitive;

const CANON_API = { norm, CANON, canonKey, baseKey, meta, recall, overlap, tokens,
  storageKey, isStale, shouldPersist, inConflict, countryOf };
if (typeof module !== "undefined") module.exports = CANON_API;       // tests
if (typeof self !== "undefined") Object.assign(self, { CANON_API }); // worker + panel
