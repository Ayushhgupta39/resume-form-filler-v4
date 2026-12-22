# Resume Form Filler

A Chrome side-panel extension that fills job application forms from your resume,
using your own Anthropic API key. It handles single and multi-page forms.

**It never submits a form.** Filling is all it does; you review and submit.

## Install

1. `chrome://extensions` → enable **Developer mode** → **Load unpacked** → pick this folder.
2. Click the extension icon to open the side panel.
3. Paste an [Anthropic API key](https://console.anthropic.com/settings/keys) and pick your resume (PDF or DOCX).
4. Open a job application and press **Fill this page**.

Add anything the resume doesn't say — notice period, expected salary, work
authorization — to **Details not in your resume**. Those answers get used directly
and cost nothing.

## How it keeps costs down

Most fields never reach the model:

- Your resume is read **once** and cached as a compact profile. After that the raw
  file is never sent again — only the small profile.
- Contact fields come straight from the profile. Zero tokens.
- Saved answers are matched locally by a rule table. Zero tokens.
- Only genuinely unknown fields are sent, with long option lists trimmed first.
- The profile is cached server-side across the calls a multi-page form makes.

A typical page costs well under a cent. The panel shows session and lifetime spend.
There is no hard cap — watch the counter.

## How it remembers your answers

Answers are stored under a **canonical key**, not the page's wording, so an answer
you give once recalls on the next site even when the question is worded
differently ("Notice period" → "What is your notice period?").

Two things are deliberately conservative:

- **Questions that merely look alike never share an answer.** Expected vs current
  salary, work authorization vs visa sponsorship, first vs last name are held
  apart. Work authorization is stored per country, so a US answer never fills a UK
  question. When matching isn't certain, you get asked instead of guessed at.
- **Answers that go stale** (salary, notice period, years of experience) are
  offered for confirmation after 90 days rather than written straight onto the page.

Answers you type **directly into the page** are captured too, not just the ones you
enter in the panel. That watcher is only active on tabs you've actually run the
extension on — it does not observe your general browsing — and it never records
anything that looks like a password, PIN, card number, or SSN, whatever the field
is labelled.

EEO/demographic answers (gender, ethnicity, veteran, disability, criminal record)
are **never saved**, and the model is told not to answer them unless your extra
details do.

## Privacy

Everything lives in this browser profile's local storage. Sent to Anthropic: your
resume once, then the compact profile, your extra details, saved answers, and the
**labels and options** of the fields on the page. Never sent: page content
wholesale, which company you applied to, or anything to any other server.

**Your API key is stored unencrypted**, like all extension storage — readable by
anyone with access to this computer's Chrome profile. Use a key with a spend limit,
and **Delete API key** when you're done. The key only ever goes to
`api.anthropic.com`.

Three separate clear buttons: **Forget saved answers**, **Clear cached resume**
(the next run re-reads it, one API call), and **Delete API key**.

## Permissions

`<all_urls>` is required: application forms are frequently embedded in
cross-origin iframes (Greenhouse, Lever), and the extension cannot read fields it
cannot inject into. Narrowing this breaks exactly the forms it most needs to fill.
There is no declarative content script — nothing runs on a page until you press
**Fill this page** on that tab.

`webNavigation` lets a multi-page application keep capturing your edits after it
moves to the next page, on those tabs only.

## Limitations

- Always re-read what it filled. It can be wrong, and a wrong answer on a job
  application is your problem, not the model's.
- Custom dropdowns that only load on scroll may not find a match; you'll be asked.
- Fields it can't label are surfaced for you to fill rather than guessed at.
- Hidden fields, CAPTCHAs, and anything behind a verification step are left alone.

## Development

```sh
sh test/run.sh                 # syntax, scope, load, and wrong-fill tests
open test/fixture.html         # a form reproducing every case the scanner used to miss
```

`test/canon.test.js` is the guard that matters: it asserts that questions which
look alike never share an answer. Add a case there before adding a field to the
table in `canon.js`.

Note that `canon.js` shares one global scope with both `panel.js` and `bg.js`, so a
name declared in two of them stops the extension loading. `test/load.test.js`
catches that; `node --check` does not.

| File | Role |
|---|---|
| `canon.js` | Canonical field keys and saved-answer recall. Shared by panel and worker. |
| `content.js` | Injected: finds fields, fills them, watches for your edits. |
| `panel.js` | Side panel UI and run orchestration. |
| `bg.js` | Service worker: persists answers observed on the page. |
