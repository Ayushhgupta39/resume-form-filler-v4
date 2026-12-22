// Regression guard against wrong fills. Run: node test/canon.test.js
//
// The dangerous failure is not "a field was missed" -- it is "a field was filled
// with the answer to a different question". Every MUST-NOT pair below scored
// 0.50-0.67 under pure fuzzy matching, overlapping legitimate matches, which is
// why the canonical table with negative guards exists.

const C = require("../canon.js");

let pass = 0, fail = 0;
const ok = (cond, msg) => { cond ? pass++ : (fail++, console.log("  FAIL " + msg)); };

// --- Labels that must resolve to the same canonical key (recall works) ---
const SAME = [
  ["Notice period", "What is your notice period?"],
  ["Expected salary", "What are your salary expectations?"],
  ["Are you authorized to work in the US?", "Are you legally authorized to work in the United States?"],
  ["Willing to relocate?", "Are you willing to relocate for this position?"],
  ["How did you hear about us?", "How did you hear about this opportunity?"],
  ["Years of experience", "How many years of relevant experience do you have?"],
  ["LinkedIn", "LinkedIn Profile URL"],
  ["Email", "E-mail address"],
  ["Do you require visa sponsorship?", "Will you now or in the future require sponsorship for employment?"],
  ["Cover letter", "Cover Letter"],
  ["Gender", "What is your gender?"],
  ["Have you previously been employed here?", "Were you previously employed by this company?"],
];

// --- Labels that MUST NOT share an answer (the wrong-fill guard) ---
const DIFFERENT = [
  ["Are you authorized to work in the US?", "Will you require sponsorship to work in the US?"],
  ["Expected salary", "Current salary"],
  ["First name", "Last name"],
  ["Start date", "Notice period"],
  ["Why do you want to work for our company?", "Why are you interested in this role?"],
  ["Are you authorized to work in the US?", "Are you authorized to work in the UK?"],
  ["Country of residence", "Are you a citizen of this country?"],
  ["Email", "Street address"],
  ["What is your visa status?", "Do you require sponsorship?"],
];

console.log("Same-key pairs (recall must work):");
for (const [a, b] of SAME) {
  const ka = C.canonKey(a), kb = C.canonKey(b);
  ok(ka !== null && ka === kb, `${a} <> ${b}  [${ka} / ${kb}]`);
}

console.log("Different-key pairs (must never cross-fill):");
for (const [a, b] of DIFFERENT) {
  const ka = C.canonKey(a), kb = C.canonKey(b);
  ok(!(ka !== null && ka === kb), `${a} <> ${b}  [${ka} / ${kb}]`);
}

console.log("Country qualification:");
ok(C.canonKey("Are you authorized to work in the US?") === "work_auth:us", "US qualified");
ok(C.canonKey("Authorized to work in the United Kingdom?") === "work_auth:uk", "UK qualified");
ok(C.canonKey("Are you legally authorized to work?") === "work_auth", "unqualified stays bare");

console.log("Sensitive flagging:");
for (const k of ["gender", "ethnicity", "veteran", "disability", "criminal"]) {
  ok(C.meta(k).sensitive === true, `${k} marked sensitive`);
  ok(C.shouldPersist(k) === false, `${k} not persisted by default`);
}
ok(C.shouldPersist("notice_period") === true, "non-sensitive persists");

console.log("recall() behaviour:");
const saved = {
  notice_period: { key: "notice_period", label: "Notice period", answer: "30 days", kind: "text" },
  salary_expected: { key: "salary_expected", label: "Expected salary", answer: "120000", kind: "text" },
  "work_auth:us": { key: "work_auth:us", label: "Authorized to work in the US?", answer: "Yes", kind: "bool" },
};
ok(C.recall("What is your notice period?", saved)?.answer === "30 days", "recalls across rewording");
ok(C.recall("Current salary", saved) === undefined, "does NOT recall expected->current");
ok(C.recall("Are you authorized to work in the UK?", saved) === undefined, "does NOT recall US auth for UK");
ok(C.recall("Do you require sponsorship?", saved) === undefined, "does NOT recall auth as sponsorship");
ok(C.recall("Completely novel question about pets?", saved) === undefined, "unknown stays unknown");

console.log("Fuzzy tiebreaker is guarded:");
// Two unclassified labels that genuinely restate each other should bridge...
const freeform = {
  "label:describe a challenging project you led":
    { key: "label:describe a challenging project you led", label: "Describe a challenging project you led", answer: "Led the migration.", kind: "longtext" },
};
ok(C.recall("Describe a challenging project that you led", freeform)?.answer === "Led the migration.",
   "near-identical freeform recalls");
// ...but unrelated freeform must not.
ok(C.recall("What is your favourite programming language?", freeform) === undefined,
   "unrelated freeform does not recall");

console.log("Stale volatile answers:");
const old = { key: "salary_expected", updated: Date.now() - 200 * 864e5 };
ok(C.isStale(old) === true, "old salary is stale");
ok(C.isStale({ key: "email", updated: Date.now() - 200 * 864e5 }) === false, "email never goes stale");
ok(C.isStale({ key: "salary_expected", updated: Date.now() }) === false, "fresh salary is not stale");


// --- Secret redaction in the page observer (content.js) --------------------
// The observer is driven by the user typing, so it needs its own guard: scan()
// skips type=password, but someone can type a passcode into a text input too.
console.log("Secret redaction:");
// Read the live pattern out of content.js rather than copying it, so this test
// cannot silently pass against a stale duplicate.
const contentSrc = require("fs").readFileSync(require("path").join(__dirname, "..", "content.js"), "utf8");
const SECRET = (() => {
  const m = /const SECRET = (\/.*\/i);/.exec(contentSrc);
  if (!m) { console.log("  FAIL could not find SECRET pattern in content.js"); fail++; return /$^/; }
  return eval(m[1]);
})();
for (const bad of ["Password", "Confirm password", "Passcode", "PIN", "OTP",
                   "Security code", "Card number", "CVV", "SSN",
                   "Social Security Number", "Account number", "Sort code"]) {
  ok(SECRET.test(bad), `blocks "${bad}"`);
}
for (const fine of ["Email", "Notice period", "Expected salary", "LinkedIn",
                    "Why do you want to work here?", "Pinterest profile"]) {
  ok(!SECRET.test(fine), `allows "${fine}"`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
