# EME planner: project conventions

## Terminology: always say "obstruction"

Anything that blocks the Moon (trees, buildings, hedges, sheds, hills, masts) is an **obstruction**. Never assume it is a tree.

- In UI text, README, code comments, test names, commit messages and chat replies, use **obstruction(s)**, "obstruction profile", "top edge of the obstructions".
- Do not write "tree", "treeline", "treetop" or "trees" unless quoting a user who used the word, or describing a specific real tree the user has named.
- Seasonal note: foliage changes the profile (deciduous obstructions are lower in winter), so a scan should say when it was taken. That is a property of the obstruction, not a reason to call it a tree.

## Protecting real data

Never test against the user's real data (`data/state.json`, `data/scans/`). Use `?sandbox=1` in the browser (separate storage and `data/sandbox/` on the server). Automated tests use a throwaway data folder. Take `node server/restore.js snapshot` before risky changes. See docs/DEVELOPMENT.md, "Keeping your data safe while testing".

## Servers

The backend the user relies on runs on port 8788 behind Tailscale Serve. Port 8787 may be another process of the user's: do not stop it. Only stop a server you started.

## Keep the data & sources page current (`data.html`)

This tool is being published. `data.html` ("Data & sources") is part of the product: it tells users where every number comes from, how it is calculated, what is assumed and what has not been verified.

**Scope: the page is about where the calculations' data comes from and how they are done.** It is not a place for product or operations settings. Do NOT add things like password rules, sign-in methods, rate limits, email sending, branding, hosting, deploy or UI details to `data.html`; they go in `docs/DEVELOPMENT.md` or `infra/README.md`. Only what concerns the numbers, or what personal data is stored or sent to an outside service, belongs on it.

**Any agent that adds or changes any of the following MUST update `data.html` in the same change**, and bump its "Last reviewed" date:

- a data source or dataset (maps, tables, ephemeris series, external services such as QRZ);
- a constant, default, threshold, or formula (sky scaling, grades, loss model, Sun keep-out, foliage depths, tagger weights or confidence limits);
- an assumption or simplification, or something newly modelled or newly not modelled;
- what is stored, or what leaves the user's device;
- the verification status of anything (what it was checked against, and what it was not).

Rules for the page:

- Label every item **Published data**, **Published method**, **Our assumption** or **Not verified**. Never present a guess as sourced. If you could not open or check a source, say so on the page (as done for ITU-R P.833).
- Cite sources with real links, and link every source at its first mention in each section, not only in the references list (a printed book with no free copy is the only exception: say so). Check each URL opens before adding it. Do not invent a reference, value or number. If you do not know it, search for it or leave it out.
- Numbers on the page should be read live from the code (see `js/data.js`) wherever possible, so they cannot drift.
- `test/data-page-test.js` fingerprints the documented constants. If it fails, review and update `data.html` first, then update `EXPECTED` in the test. Do not just update the hash.
- Use the word "obstruction", per the terminology rule above.

## Verify against more than one source

The link budget leans on the ARRL Handbook, and the Handbook disagreed with its own equations in two places. So:

- Do not rely on a single source for a number that matters. Compare it with at least one independent source, say what agreed and what did not, and record it in the "Cross-checks" table in `data.html` section 4. Add an automatic check to `test/link-test.js` where the source gives numbers.
- Read the primary document when you can: download PDFs with the web-fetch agent (the harness saves them), then extract with `pdftotext` or render a page with `pdftoppm` and view it. Do not rely on a model summary of a binary PDF.
- Never invent an author, year, figure or URL. A figure seen only in a search snippet must be labelled as such on the page ("not read", "unverified").
- A comparison that does not work out (for example a source whose own example does not reproduce) goes on the page as **Not verified**, not quietly dropped.

## Prototype features

The Faraday rotation estimate is a prototype: opt-in, one-ended, thin-shell, and it uses 3-hourly maps plus persistence, which smooth fast changes. The formula reproduced one measured night (Taylor, 2-3 Jan 2015, 144 MHz, with 15-minute UPC maps: `test/faraday-test.js`). Keep it labelled a prototype until it has been checked against more measured rotation. It is the only feature that makes the backend contact an outside service (NOAA, public global maps, nothing about the user); any new outgoing request must be documented in `data.html` section 9 and must not carry the user's location or details.

## Tests: unit, mutation, end-to-end

- Run `npm test` (all unit files), `npm run test:mutation` and `npm run test:e2e` (use `E2E_CHANNEL=msedge` if Chromium is not installed). See docs/DEVELOPMENT.md, "Running everything".
- **Zero surviving mutants** in every module in `tools/mutation-modules.json`. Never lower the Stryker threshold. When you change a module that is listed, rerun `node tools/mutate.js js/<file>.js`. Kill a mutant with a better test (or a small refactor that makes the logic testable); exclude it with `// Stryker disable next-line <mutator>: <why it is equivalent>` only if it truly cannot change behaviour.
- New `js/*.js` files must be added to `modules` (with their tests) or, if not yet done, to `pending`; the list of pending modules only shrinks.
- E2E tests always run in sandbox mode on their own port (8815) with a throwaway data folder. Feature tests import `test` from `test/e2e/helpers.js` and run three ways (projects `local`, `guest`, `signed-in`; the hosted two use a fake backend), so new behaviour must work signed in and not signed in; use `test.skip(mode !== 'local')` only when a test truly applies to one way. `test/e2e/live.spec.js` and the feature tests also run against each pull request's real preview (`E2E_LIVE_URL`). Add an E2E test for any new visible input or readout.
- **Every user flow is listed in `tools/e2e-flows.json` with the sign-in states it must work in (signedOut, signedIn), and each needs a passing E2E test that cites it with `flow('id')`** (a bare id is proved in the state of the project that ran it: `local`/`guest` signed out, `signed-in` signed in; `flow('id@state')` names the state itself). `npm run test:e2e:coverage` (what CI runs) fails when a flow/state, page control, API route or sync status has no test, or page-script coverage drops below `tools/e2e-coverage-baseline.json` (a ratchet: raise it with `node tools/e2e-coverage.js --update`, never lower it). `tools/e2e-ignore.json` may only shrink. See docs/DEVELOPMENT.md, "E2E flow gates".
- **Never lower a coverage baseline, a mutation threshold or a lint baseline to make a check pass.** If `npm run test:e2e:coverage` reports a file below its baseline (including on CI only), find the lines that did not run (`node tools/e2e-coverage.js --gaps`; download the `playwright-results` artifact to see CI's own data) and add or fix a test so they run deterministically (wait for the visible result, not a fixed delay). Timing-dependent lines are a reason to write a better test, not a reason to lower the number.
- GitHub Actions (`.github/workflows/ci.yml`) runs lint, unit, E2E and mutation tests on every PR; `main` is protected by `.github/rulesets/main.json` (PRs only, checks required). Never push directly to `main`. If you rename a CI job, update the ruleset's required check names. Deploys to AWS run from GitHub, signed in by OIDC with no stored AWS keys: every pull request gets its own disposable preview (`.github/workflows/preview.yml`, destroyed when the PR closes) and a merge to `main` deploys prod (`.github/workflows/deploy.yml`). Never add AWS access keys to GitHub or the repo, never loosen the role trust or the preview role's deny of prod in `infra/modules/github-oidc`, and never point the preview workflow at prod. Keep everything runnable headless from `npm` scripts.

## Logic is separate from the page

Every decision, formula, number and piece of wording lives in a **logic module** that does not touch the page; the page scripts only read inputs, call logic, and draw or store the result. That is what lets mutation testing cover the logic.

- Page scripts are listed in `tools/dom-modules.json` (today: app, scan, obstructions, sites, sync, data, backdrop, env). Only they may use `document`, `window`, `localStorage`, `fetch`, canvas, timers, `Image`, `Blob` and the like. `eslint.config.js` bans those globals in every other `js/*.js` file, so `npm run lint` fails if logic reaches for the page.
- **That list may only shrink.** When you touch a page script, move any logic you meet out of it into a logic module (a pure function taking plain values and returning plain values; no reading of inputs, no writing of the page) and leave the page script thinner than you found it. New features put their logic in a logic module from the start and their page code in the page script.
- Logic modules take what they need as arguments (`ctx = { S, dx, iono }` style), not from globals or the page. Output that is HTML text is still logic (wording, numbers); building DOM nodes, reading fields and drawing canvases is page code.
- Every new logic module gets its own test file, goes in `tools/mutation-modules.json` `modules` once it has zero surviving mutants (or in `pending` until then), and a new visible readout also gets an E2E test. Examples: `js/linkcalc.js`, `js/scanview.js`, `js/planview.js` (all at zero survivors).
- `tools/mutate.js` refuses to run if a page script is on the mutation lists or a logic module is on none of the lists.

## Linting and code structure

- `npm run lint` must pass (`tools/lint-ratchet.js`, rules in `eslint.config.js`). Correctness rules are errors. The structure budget is: function complexity 10, nesting depth 4, 6 parameters, 30 statements, 60 lines per function, 400 lines per file, 200 characters per line.
- Existing code over budget is recorded in `tools/lint-baseline.json`. It is a ratchet: the counts may only go down. Any function or file you touch should end under budget; run `node tools/lint-ratchet.js --update` after a cleanup to lower the baseline. Never raise it.
- Refactors must keep behaviour identical: run `npm test`, `npm run test:e2e` and the mutation run for the listed modules before and after.
