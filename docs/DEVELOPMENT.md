# EME Planner: technical and developer notes

This is the detailed reference: how it is built, every feature in depth, the backend, the tests and how to keep your data safe. For a friendly overview, see the [README](../README.md).

Paths such as `js/astro.js` or `data.html` are relative to the project root.

Plan when you can work EME from a compromised location (a small garden with obstructions around it), accounting for the Sun and the Milky Way as noise sources, and find sked windows with other stations.

## Run it

Needs no install. Either double-click `index.html`, or serve the folder:

```
python -m http.server 8765      # then open http://localhost:8765
```

Settings, your obstruction profile and DX stations are stored in the browser (localStorage).

## What it does

- **Ephemeris** (`js/astro.js`): Sun and Moon positions, full topocentric parallax, Doppler (two-way), path-loss variation, phase, galactic coordinates. No dependencies, works offline.
- **Obstructions** (`js/model.js`): an elevation-per-azimuth profile. Draw it directly on the sky chart, add "obstruction from az A to B, height H" blocks.
- **Live scan** (`scan.html`, `js/orient.js`, `js/scanner.js`, `js/fovcal.js`): includes a "Measure FOV" button that works out the camera's real field of view from the gyro and image motion; on a phone, use the camera plus the motion sensors to build the skyline as you turn on the spot. Needs **HTTPS** (Safari blocks camera and sensors on plain http). Compass can be calibrated on the Sun, Moon or a landmark. Tested with simulated sensors (`node test/scan-test.js`); not yet tried on a real iPhone.
- **Noise**: Milky Way sky temperature at the Moon from the Haslam 408 MHz map (scaled to your band, optionally averaged over your antenna beamwidth) and a Sun keep-out radius worked out from NOAA's measured solar radio flux, your beamwidth and the band's typical system noise (the radius at which the Sun would add 0.5 dB; main lobe only; you can override it).
- **Windows**: Moon above your obstruction + margin, Sun clear, graded good / ok / poor by sky noise.
- **Sky chart labels** (`js/skyfeatures.js`): named hot sources (Cassiopeia A, Crab, Vela, North Polar Spur) and the unnamed coldest patches, plus a dotted Loop I outline. Cygnus A, Virgo A and Centaurus A are labelled with an open circle because the source map had extragalactic sources removed, so their noise is not in the heat map. Positions and sources are on the data page.
- **Antennas and link budget** (`js/link.js`): enter gain, power, feed losses and receiver noise figure per band ("My antenna & radio"; beamwidth or dish size is in My station). The Link budget card then says whether you can hear your own echo, and whether a QSO with a typical or custom partner is possible, in JT65A (the default), CW or a custom mode. Method and tables are from the ARRL Handbook 2010 chapter 30, cross-checked against other sources (see the data page, section 4).
- **Bands:** 6 m, 4 m, 2 m, 1.25 m, 70 cm, 33 cm, 23 cm, 13 cm (2304 and 2320), 9 cm, 6 cm, 3 cm, 1.2 cm, 6 mm and 4 mm: every amateur band with EME contacts or echoes except 10 m. Frequencies and typical stations for bands not in the Handbook come from W5LUA's 2021 NTMS talk. Above 1 GHz the link card includes oxygen and water-vapour absorption at the Moon's elevation (`js/atmos.js`, ITU-R P.676-8 Annex 2). The link card also models the rough, rotating Moon (`js/echo.js`): the part of the echo a beam narrower than the Moon misses, and the libration spread of the echo against your mode's bandwidth (brightness profile from Taylor 2010 after Hagfors 1970; Moon spin from the IAU). The Moon's brightness temperature follows its phase (fit to measured whole-disk data, 21 cm to 4 mm). Above 10 GHz the margins are still rough (rain and dish accuracy are not modelled); see `data.html`.
- **Spatial polarisation offset** (`Link.spatialOffsetDeg`): with a DX station selected, the link card shows the polarisation angle difference between the two ends and its loss for linear antennas.
- **Faraday rotation (prototype, opt-in)** (`js/faraday.js`, `js/wmm.js`, `server/iono.js`): press "Estimate Faraday rotation" on the link card. Your backend downloads NOAA's public global ionosphere maps (GloTEC); nothing about you is sent. Uses WMM2025 for the magnetic field. One-ended, thin-shell, not verified against measurements: see data page, section 5.
- **Guided tour** (`js/tour.js`, wiring in `js/app.js`, pop-ups by the bundled [Driver.js](https://driverjs.com) in `js/vendor/`, MIT): offered once to a new user, with a "Skip, I've used this before" button. Someone with saved planner settings is not interrupted. The "❓ Tour" button in the header starts it again at any time. The obstruction page has its own tour, which points first to the phone scan and is remembered separately (`eme-tour-obstructions`). Only done/skipped is remembered, in the browser (`eme-tour`). Tests and the sandbox pre-mark it as seen (`openSandbox` in `test/e2e/helpers.js`, `{ tour: true }` to see it).
- **DX / sked planner**: add any Maidenhead locator or lat, lon; shows when you both can see the Moon.
- **QSO map** (own page, `qsomap.html`, linked from the planner header; `js/qsomap.js`): a colour key sits under the map. A world map shaded by how many of your usable Moon hours a station in each 5° cell would share (flat horizon at the DX min elevation; geometry only, not the link budget). Hover for the hours; click a spot and it becomes the sked planner's DX station (named by its locator, replacing the previous map pick), with its mutual windows listed. Coastlines are Natural Earth's 1:110m land outlines (public domain), stored in `js/worldmap-data.js` (rebuild with `node tools/build-worldmap.js <ne_110m_land.geojson>`). See the data page, section 10.
- **Shared sked page** (`share.html` + `js/share-page.js` for the signed-in owner, `index.html?c=<code>` (`joinShared` in `js/app.js`, `SkedShare.addShared` and `withPartner`) is what the link opens, and `sked.html` + `js/sked-page.js` is the simpler quick page; logic in `js/skedshare.js` and `js/skedview.js`, what a link may show in `server/share.js`): the owner's link is one row per dataset (`shares` table, or `share.json` beside the state for the local server): the label, the bands and a random 22-character code. `GET /api/share`, `PUT /api/share` ({ label, bands }, keeps the code) and `DELETE /api/share` need sign-in; `GET /api/shared/<code>` does not, and answers with `publicView()` built from the owner's saved settings each time (an allowlist; the location is the centre of the 6-character locator square; the sandbox is looked at only when its folder exists). The page works out both stations' usable Moon (the planner's own `Model.analyze`), keeps runs of at least 30 minutes, ranks them by the two ends' average modelled loss (`SkedLoss`) and shows the link margins from `LinkCalc.budget`. A visitor who is signed in uses their saved settings (`Sync.ready()`); anyone else types them into the form, kept in this browser (`eme-sked-you`). Method, assumptions and what is shared: data page, section 11. Tests: `test/skedshare-test.js`, `test/skedview-test.js`, `test/share-test.js`, the store contract (`test/store-contract.js`) and `test/e2e/share.spec.js`. `js/skedshare.js` and `js/skedview.js` are on the mutation `pending` list until their last mutants are killed.

## Backend (saving your data)

```
npm start                     # same as: node server/server.js (no npm install needed to run it, Node 18+; PORT=8788 to change the port)
```

It serves the app and keeps your settings, obstruction profile, DX stations and every saved scan as plain JSON in `data/` (backups of the last 30 versions of your state are kept in `data/backups/`). On first run it prints a sign-in link containing your access token; open it once per device. The token is also in `data/token.txt`.

- **Sync:** the browser keeps working offline and syncs when it can. If two devices change things, you are asked which version wins rather than one silently overwriting the other.
- **Sites:** save several locations, each with its own obstruction profile (live scans can go into a "new site"), and use "⚖ Compare sites" to rank them by usable Moon hours, good-sky hours, longest window, and mutual hours with a chosen DX station.
- **Saved profiles:** "🗂 Saved profiles…" keeps named snapshots of your obstructions (live scans are saved automatically).
- **Settings:** `PORT` (8787), `HOST` (0.0.0.0), `EME_DATA`, `EME_TOKEN`. `EME_IONO_BASE` overrides the NOAA address (used by the tests).
- **Ionosphere maps:** `GET /api/ionosphere` (token required) returns a compact copy of NOAA GloTEC: eight global maps three hours apart, refreshed at most every six hours and cached in `data/ionosphere-cache.json`. This file is public data, not yours; it is shared with the sandbox and is not part of your state or snapshots. The server downloads about 20 MB on a refresh, and only when you have pressed the Faraday button.
- **HTTPS (needed for the phone camera and sensors):** set `EME_TLS_CERT` and `EME_TLS_KEY` to a certificate and key, or put the server behind an HTTPS tunnel or reverse proxy. Without HTTPS the planner works but `scan.html` will not be allowed to use the camera.
- **PC + Tailscale (recommended for home use):** install Tailscale on the PC and the iPhone and sign in to the same account, run `./start-server.ps1`, then in another terminal `tailscale serve --bg 8788`. It gives you a private `https://<pc-name>.<tailnet>.ts.net` address with a real certificate that only your own devices can reach. Open it on the phone with `#token=...` appended once. `start-server.ps1` listens on this PC only and trusts the tunnel's forwarded client address.
- **Security:** everything under `/api` needs the token, failed attempts are rate-limited, only the app's own files are served, and request bodies are size-limited. This is built for one person's data; do not expose it to the internet without HTTPS.

## Hosting on AWS (built, not deployed yet)

A public, multi-user version on AWS (eu-west-1): CloudFront and S3 for the app, Lambda for the API and sign-in, Aurora Serverless v2 PostgreSQL, Cognito sign-in with HttpOnly cookies, and guest use without an account (guests keep everything in their own browser; an account saves it). Each user brings their own QRZ login. All of it is Terraform in `infra/`; see [infra/README.md](../infra/README.md). Everything is tested against fakes and a local database only: nothing has been deployed or run on real AWS yet. `npm run lint:infra` checks the Terraform; `node tools/build-lambda.js` builds the Lambda bundles into `dist/lambda/`.

Lambdas (`server/lambda-*.js`): `api` (/api/*), `auth` (/auth/*, the Cognito sign-in), `iono` (ionosphere refresh every 3 h), `migrate` (run by the deploy script) and `purge` (daily; removes scans and photos deleted more than 30 days ago). `server/aws.js` holds the small S3, KMS, Cognito and Secrets Manager adaptors (tested with fake clients). The running app connects to the database as a restricted `eme_app` role (migration `0001_app_role.sql`; only the migrate Lambda uses the owner login). Every page that uses `js/sync.js` must load `js/authflow.js` first (`test/infra-test.js` checks it), and the files that make up the app are found by one rule in `server/site-files.js` (top-level `*.html` and `*.css`, and every `js/*.js`), used by both the local server and the deploy: a new page or script needs nothing added to any list.

Database (hosted version only; the local server still uses plain JSON files): `server/db/schema.js` is the PostgreSQL schema, written with Drizzle ORM. After changing it run `npm run db:generate`, then review and commit the new file in `server/db/migrations/`; migrations are applied by `migrate()` in `server/db/client.js`, never by `drizzle-kit push`. All values travel as bound parameters: lint bans `sql.raw`, `db.execute('...')` and loading a database driver anywhere except `server/db/client.js`, and `test/db-guard-test.js` checks the same. `server/store-sql.js` is the SQL store and `server/lambda.js` turns API Gateway events into requests for `server/routes.js`.

`npm test` runs the SQL store on PGlite (PostgreSQL inside Node, nothing to install). To run it on a real PostgreSQL as well: `docker run -d --rm --name eme-test-pg -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=eme_test -p 54329:5432 postgres:17`, then `$env:EME_TEST_PG_URL="postgres://postgres:pw@127.0.0.1:54329/eme_test"; node test/store-sql-test.js`. The database name must contain "test": its tables are dropped first.

## Accuracy notes

- Moon: Astronomical Almanac low-precision series, about 0.1-0.3 deg (checked in `test/test.js` against Meeus worked examples).
- Sky noise now comes from the real 2014 reprocessed Haslam 408 MHz map (Remazeilles et al. 2015), averaged to a 1° grid in `js/skymap-data.js` (rebuild with `node tools/build-skymap.js <fits>`; the 12.6 MB FITS itself is not kept in the project). Other bands are scaled with an assumed power law (index 2.6) after removing 2.73 K of CMB, and the sky can be averaged over your antenna beamwidth (My station). Absolute temperatures have not been checked against a published table. Full sources, assumptions and verification status are on the in-app **Data & sources** page (`data.html`), which must be kept up to date (see `CLAUDE.md`).

## Tests

```
node test/test.js            # astronomy, model (Meeus worked examples)
node test/scan-test.js       # live scan geometry
node test/fov-test.js        # camera field-of-view calibration
node test/tagger-test.js     # obstruction type suggester and foliage loss
node test/pano-test.js       # panorama stitching
node test/sky-test.js        # Haslam map, scaling, beam smoothing
node test/skyfeatures-test.js  # sky chart label positions against catalogue values and the map
node test/link-test.js       # link budget: Handbook tables, other sources, measured echoes, spatial offset, new bands, ITU atmosphere vs Handbook, Sun above 15 GHz
node test/echo-test.js       # Moon echo: brightness profile vs Taylor 2010, libration spread vs his table and Fig. 4, w50/w10 vs measured, W5LUA stations
node test/prop-test.js       # ground gain vs OZ1RH, rain vs ITU P.838 Table 5, cloud, refraction vs P.834 Table 1, Q65 modes vs WSJT-X, polarisation
node test/linkcalc-test.js  # the link-budget numbers (logic moved out of app.js), band table, Faraday wiring, site statistics
node test/datatables-test.js  # the numbers and tables on data.html, built from the models
node test/obstructview-test.js  # wording and painting rules behind the obstruction page
node test/scanview-test.js  # the scanner page's wording and how a scan is merged into the planner state
node test/planview-test.js  # formatting, colours, verdict text and sky-feature positions for the planner page
node test/pageview-test.js  # the planner page's tables, hints, site comparison and link-budget card wording
node test/qsomap-test.js    # QSO map: every cell against the Moon calculation, drawing, click to DX station, wording
node test/appstate-test.js  # saved settings, time formatting, DX station and site lists, input cleaning
node test/draw-test.js       # sky chart, day-detail chart and timeline drawing (against a recording canvas)
node test/<module>-snapshot-test.js  # one per logic module: its exact output for many inputs (boundaries, fake models) against a stored fingerprint in test/snapshots.json (see test/snap.js)
#   to accept a deliberate change:  SNAP_UPDATE=1 node test/<module>-snapshot-test.js   (review data.html first if a documented number moved)
node test/horizons-test.js   # Moon position, distance and Doppler against JPL Horizons
node test/wmm-test.js        # magnetic model against NOAA's official test values
node test/faraday-test.js    # Faraday rotation physics, geometry, real-map plausibility, K1JT's measured night (2-3 Jan 2015)
node test/data-page-test.js  # data.html is complete, and its documented constants have not changed unreviewed
node test/server-test.js     # backend (uses mock QRZ and mock NOAA servers; never touches the network or your data)
```

### Running everything (needs `npm install` once)

```
npm test                   # every unit test file in test/, one pass/fail line each (tools/run-tests.js)
npm run test:coverage      # the unit tests again under c8, with a line-coverage summary of js/ (feeds the README coverage badge)
npm run test:mutation      # mutation testing with Stryker: every listed module must have ZERO surviving mutants
node tools/mutate.js --force           # same, but rerun modules even if nothing they depend on changed
node tools/mutate.js js/wmm.js         # one module
node tools/mutate.js --command js/wmm.js   # one module with Stryker's plain command runner (slow cross-check of the fast runner)
npm run lint               # ESLint: correctness errors, plus a ratchet on file/function size and complexity (tools/lint-baseline.json)
npm run test:e2e           # front-end tests in a real browser (Playwright), against a throwaway server on port 8815, sandbox mode
```

- **README badges.** CI status is GitHub's own badge. Coverage and mutation score are shields.io endpoint badges: on every push to `main` (and the nightly run) the `Update badges` job runs `tools/badges.js` on the c8 summary and the Stryker reports and writes `coverage.json` and `mutation.json` to a public gist (no workflow may write to the repository). **One-time setup:** create a public gist containing files `coverage.json` and `mutation.json` (any content), make a token with only the `gist` scope, add it as the repository secret `BADGES_GIST_TOKEN` and the gist's id as the repository variable `BADGES_GIST_ID`, and the README badge URLs already point at the gist (id `dce82fbbfb4cddcf425f2ec0c7c14e0e`). Until then the job is skipped and those two badges show an error. The score is detected / (detected + undetected) over the listed modules, so it is 100 % by construction while the zero-survivor rule holds; coverage is line coverage of the files the unit tests load (page scripts, which only the end-to-end tests run, are not counted).
- **Mutation testing** (`tools/mutate.js`, list in `tools/mutation-modules.json`) changes the code in small ways (flips a `+`, drops a condition) and requires the module's tests to fail every time. A surviving mutant means a behaviour no test pins down. The threshold is 100 % and must not be lowered. `js/wmm.js` is at zero; the other modules are on the `pending` list, which may only shrink, and the tool refuses to run if a new `js/*.js` file is on neither list. **How it is made fast.** `tools/stryker-snap-runner.mjs` is a Stryker test runner for these plain-script tests: it runs them inside the Stryker worker (no new process per mutant), records which snapshot or test file reaches each mutant (per-test coverage) so a mutant only runs the tests that cover it, and stops runaway loops with Stryker's hit limit. `tools/mutate.js` mutates up to four modules at once (`--jobs=N`), and skips a module whose files, tests, files they require, `test/data`, snapshots, runner and Stryker settings are unchanged since its last clean run (kept in `reports/mutation/passed.json`; `--force` ignores it). Use `--force` before a release. The `js/skymap.js` run (real-map smoothing under instrumentation) is the slowest and sets the length of a full run. A mutant that truly cannot change behaviour (an "equivalent" mutant) is excluded in the source with `// Stryker disable next-line <mutator>: <reason>`, and the reason is reviewed like any other change.
- **E2E** (`test/e2e/*.spec.js`) opens the real pages in sandbox mode (`?sandbox=1`) with a throwaway data folder, so your data and your running servers are never touched. It uses Playwright's Chromium (`npx playwright install chromium`); set `E2E_CHANNEL=msedge` or `chrome` to use a browser you already have.
- **E2E flow gates** (what makes sure no flow, signed out or signed in, is left untested; both run in CI inside the "End-to-end tests" check):
  - `tools/e2e-coverage.js` records, for passing tests only, which lines of the page scripts (`tools/dom-modules.json`) the E2E tests really run (Chromium V8 coverage, collected by `test/e2e/coverage-fixture.js`) and fails if any file falls below `tools/e2e-coverage-baseline.json` (0.5 points of slack). It is a ratchet: after adding tests, run `node tools/e2e-coverage.js --update` to raise it; it refuses to lower a number. `--gaps` lists the lines no test ran.
  - `tools/check-flows.js` reads Playwright's JSON report. Every flow in `tools/e2e-flows.json` needs a passing test (a skipped test does not count) for each sign-in state it lists (`signedOut`, `signedIn`). A test says what it proves with `flow('planner.settings')` (import `test`, `expect` and `flow` from `./helpers`). A bare id is proved in the state of the Playwright project that ran the test (`local` and `guest`: signedOut, `signed-in`: signedIn), so a feature test that runs in all three projects proves both states; `flow('auth.signOut@signedIn')` names the state itself, for tests that fake the backend on their own. It also fails when a test cites an unlisted flow, when a button, input, select or form in a page is named by no spec, when an API route in `server/routes.js` is named by no test, or when a sync status in `js/authflow.js` was never reached. `tools/e2e-ignore.json` lists the controls that predate the check; it may only shrink (an entry that is now tested must be removed).
  - Signed in uses `hosted()` in `test/e2e/helpers.js`, a fake of the hosted backend (cookie sign-in) so no AWS is needed (the `signed-in` project); the local server's access-token sign-in is tested against the real throwaway server in `token.spec.js`, which gets a server of its own (the `token` project in `playwright.config.js`) because the server locks an address out after 10 refused requests.
  - To add a feature: add its flow(s) to `tools/e2e-flows.json` with the states it must work in, write the tests, and run `npm run test:e2e:coverage`.
- Neither needs a display or anything beyond Node and a browser, so both run unchanged on a GitHub runner.

### GitHub: deploying to AWS

`.github/workflows/preview.yml` builds a disposable copy of the whole app for every pull request (`https://pr-<number>.preview.emeplanner.com`, link commented on the pull request, destroyed when the pull request closes), and `.github/workflows/deploy.yml` deploys the real site (emeplanner.com) after a merge to `main`. Both sign in to AWS by OpenID Connect (no stored keys). Setup and the safety rules are in [infra/README.md](../infra/README.md#deploying-from-github). CI also has an **Infrastructure checks** job (Terraform format/validate and the Lambda build).

### GitHub: CI and protected main

- `.github/workflows/ci.yml` runs on every pull request and on pushes to `main`, as three checks: **Unit tests and lint** (`npm run lint`, `npm test`), **End-to-end tests** (`npm run test:e2e`, Playwright Chromium) and **Mutation tests**. Mutation runs as one parallel job per module in `tools/mutation-modules.json` (the list is read at run time), and the "Mutation tests" check passes only when all of them do. On pull requests each job restores the last clean result from the Actions cache, so `tools/mutate.js` skips a module whose inputs are unchanged. Pushes to `main`, a nightly run (03:17 UTC) and manual runs use `--force` and refresh the cache.
- `.github/rulesets/main.json` is a branch ruleset for `main`: changes must come through a pull request, the three jobs above must pass (the branch does not have to be up to date with `main`, so PRs need no manual updating; GitHub merge queues are not available on a personally owned repository), review threads must be resolved, and `main` cannot be deleted or force-pushed. It does not apply itself. In GitHub: Settings > Rules > Rulesets > New ruleset > Import a ruleset, and choose the file. Required check names must match the job names in `ci.yml`.
- Approvals required is 0, so a sole developer can merge their own PR once CI is green. Raise `required_approving_review_count` when there are other reviewers.
- `.github/pull_request_template.md` pre-fills the PR description with this project's checklist.

The tests never touch your real data (`data/`) or the network. `test/data/` holds NOAA's published WMM2025 test values, two real GloTEC maps (public data, saved 2026-12-12), a regional extract of the UPC-IonSAT ionosphere maps for 2-3 Jan 2015 and 25 JPL Horizons rows, used as fixtures. `node tools/persistence-check.js` re-measures how well "same time yesterday" predicts the ionosphere (it downloads about 75 MB of public NOAA maps).

## Usage monitoring (hosted app)

Anonymous counts, no cookies, no third party. The page sends `POST /api/event` with only an event name (`js/analytics.js` has the list and the rules for when to send: never in the sandbox, on localhost, in an automated browser or with Do Not Track). `server/events.js` turns each one into a CloudWatch metric (embedded metric format on stdout, namespace `EmePlanner/Usage`: `Events` by `Event`, and `Visitors`) and keeps a daily HMAC hash of address and browser in `visitor_days` to tell a new visitor from a repeat; the daily purge Lambda deletes hashes after two days and publishes the number of accounts (`Users`, counted from the `users` table). CloudFront forwards `CloudFront-Viewer-Address` to `/api/event` only (`infra/modules/edge`). The `<prefix>-usage` dashboard in CloudWatch (`infra/modules/monitoring`) shows visitors, events, traffic, errors and database load. Previews have no monitoring, so no dashboard.

To count a new action: add its name to `EVENTS` in `js/analytics.js` (and its test), call `window.EME_ENV.track('name')` where it happens, add the name to `local.events` in the monitoring module and to `data.html` section 9. Locally the route accepts and discards counts.

## Site manager

`bands.html` ("📡 All bands table…" under My antenna & radio) shows the antenna and radio settings for every band in one table (beamwidth, dish, gain, power, feed losses, noise figure, height, polarisation, pointing error). It edits the same saved settings as the planner.

`sites.html` ("📍 Manage sites…" in the planner) lists every site with its name, locator/lat-lon and an obstruction preview. You can add a site (flat horizon, a copy of the working profile, or a saved scan), rename it, change its location, duplicate it, apply a saved scan to it, make it active, or delete it.

## Keeping your data safe while testing

- **Sandbox:** open any page with `?sandbox=1` (for example `http://localhost:8788/?sandbox=1`). A red banner appears and the app uses separate browser storage and a separate server dataset (`data/sandbox/`). Your real planner state, sync settings and scans are never read or written. `?sandbox=0` returns to real data; "Reset sandbox" wipes only the test data. The server enforces this: requests with the sandbox header cannot touch real files.
- **Snapshots:** the server copies everything to `data/snapshots/` at start-up and every 6 hours (last 30 kept). `node server/restore.js list` shows them, `node server/restore.js snapshot` takes one now, `node server/restore.js <name>` restores one (after first taking a safety snapshot of the current data).
- **Trash:** deleting a scan moves it to `data/trash/` (last 100 kept) instead of erasing it. `data/backups/` keeps the previous 30 versions of the planner state.
- **Automated tests** use a throwaway data folder and never open `data/`.

## Obstructions page

The obstruction tools live on `obstructions.html` ("🌳 Configure obstructions…" under the sky chart in the planner): a paintable profile chart, add-a-block, bin size, saved profiles and the live-scan link. It edits the active site (or the working profile if no site is active). The planner's sky chart is now read-only.

## QRZ callsign lookup

Type a callsign in the sked planner's DX box and the locator box fills in from QRZ. The box stays editable: anything you type there is never replaced, and the stored station remembers whether its position came from QRZ or from you. QRZ's own `location source` is shown, and approximate ones (country, state or zip centre) are flagged so you can overwrite them.

The lookup runs on the backend, so your QRZ password never reaches a browser. Set it up once, on the PC that runs the server, by creating `data/qrz.json` (it is inside `data/`, which is never served, snapshotted or committed):

    { "username": "YOUR_QRZ_CALLSIGN", "password": "YOUR_QRZ_PASSWORD" }

or set the environment variables `EME_QRZ_USER` and `EME_QRZ_PASS` before starting the server. Restart is not needed after editing the file. QRZ only returns a grid / lat-lon to accounts with an XML subscription, and applies its own daily lookup limits. Results are cached for 24 hours and only the callsign is sent to QRZ. Requires the backend: it does nothing on a static copy of the app.

### How a user's QRZ login is protected (hosted app)

Anyone may ask, so this is the full picture (code: `server/routes.js`, `server/store-sql.js`, `server/aws.js`, `server/qrz.js`):

- **Why a password:** QRZ's callsign lookup signs in with a username and password. We have not found a lookup API key (QRZ's logbook API key is a different service); the QRZ spec page could not be fetched when this was checked, so that is **not verified**. If QRZ offers a lookup key, switch to it.
- **Checked before it is kept:** `PUT /api/qrz/credentials` logs in to QRZ first and stores nothing if QRZ refuses it.
- **Encrypted at rest:** the username and password are encrypted with an AWS KMS key before they reach the database (`qrz_creds.ciphertext`). The user's id is the KMS encryption context, so a login stored for one user cannot be decrypted for another. The KMS key has automatic rotation on (`infra/modules/storage`).
- **Never returned:** the API only says whether a login is saved (`GET /api/qrz` returns `configured`). The password is never sent back to a browser, and the panel clears the password box after saving.
- **Only used on the server, only over https:** the server decrypts it per lookup and sends it to QRZ, which takes it in the request URL, so `createQrz` refuses any QRZ address that is not https (loopback is allowed for tests). Only the callsign typed is sent to QRZ with it.
- **Not logged:** the Lambda logs errors but never the request (`server/lambda.js`).
- **Removable:** "Remove login" deletes the row; deleting the account deletes everything for that user.
- **Local server:** one person's own machine; the login is in `data/qrz.json` or environment variables, never served.

## Obstruction types, foliage loss and the tag suggester

Not every obstruction blocks the Moon equally. Each direction (bin) of the obstruction profile can carry a **type**:

| Type | Behaviour |
|---|---|
| Building / solid (default for anything untagged, also hills, walls, sheds) | blocks completely |
| Deciduous foliage | passable at a small loss when bare, a larger loss in leaf |
| Evergreen foliage | passable only at a larger loss, all year |

- **Layers (a solid base under foliage):** a direction can have a solid base (a wall, building or hill) up to one height, with its type (for example deciduous foliage) above it up to the top of the obstruction. On the obstructions page choose "Paint the: Solid base under it" and drag, or give "Solid base up to °" when adding a block. The Moon below the base (plus your margin) is blocked completely; above it the foliage loss applies. The base is the dashed line on the chart. One base and one upper type per direction; live scans replace the profile and do not create bases, and saved scans do not store them yet.
- **Loss budget:** the planner's "Max loss through foliage (dB)" (default 3; at 70 cm the ITU-based figure for 10 m of foliage is only about 1 dB, so most foliage counts as passable, check this against what you actually see) decides how much loss still counts as usable. Set 0 to treat everything as solid, the original behaviour. "Foliage season" is automatic by date and hemisphere (northern leaf season is roughly 25 April to 15 October), or fixed to in leaf / bare. Windows through foliage show their loss, and Compare sites shows hours that depend on foliage.
- **Where the dB come from:** ITU-R Recommendation P.833, woodland row: specific attenuation γ and a maximum loss Am at 105.9, 466.475, 949, 1852.2 and 2117.5 MHz (about 0.04 dB/m at 2 m, 0.12 dB/m at 70 cm, 0.22 dB/m at 23 cm), interpolated for your band, with loss = Am·(1 − e^(−depth·γ/Am)). Every band therefore gets a figure. Caveats, stated plainly: (1) I read the table from a search extraction because the ITU PDF would not open for me, so please check it against P.833; (2) it is for terrestrial paths through woodland, not a slant path to the Moon, and vertical polarisation loses more below 1 GHz; (3) bands above 2.1 GHz are extrapolated; (4) the **depth** of foliage the Moon path crosses (a menu on the obstructions page: hedge 2 m, single garden tree 4 m (default), small group 8 m, dense belt 15 m, woodland 30 m, or your own number; these are guesses, and the default applies unless you paint or add foliage with its own depth, which is stored per direction) and the multipliers (0.9 bare, 1.1 in leaf, evergreen = in leaf) are **my assumptions**, built only on P.833's remark that leafy trees lose roughly 20% more than leafless near 1 GHz; (5) foliage also adds noise, which is not modelled. No amateur EME measurement of tree loss turned up in my searches. If you have one, enter your own depth and multipliers on the obstructions page.
- **Tagging:** on the live scan page, tap a type while sweeping over it. Or paint types on the obstructions page. 
- **Suggestions (`js/tagger.js`):** the live scan guesses the type of each direction on the phone, with no download and nothing uploaded. It is a small classifier over 8 image features measured just below the skyline (greenness, darkness, texture, sky showing through gaps, warm colour, skyline roughness, straight edges). It starts from hand-set weights and **learns from your own tags** (the learned weights are stored with your planner data, so they sync). Guesses below 60% confidence for foliage, or 50% for solid, are saved as solid. You can turn suggestions off at save time. **The starting weights were only checked on synthetic images, so real-world accuracy is unproven**; always glance at the result on the obstructions page. Bare winter branches are also hard for the skyline detector, so their height may be underestimated.

### Panorama picture and reviewing suggestions on the PC

- **Panorama:** while you scan, the phone also paints the camera frames into a small stitched picture (`js/pano.js`: 4 pixels per degree, 1440 × 320 pixels covering elevation −10° to 70°, JPEG at quality 0.7). It is saved to your server (`data/photos/`) when you press Save, if the "Also save a small panorama picture" box is ticked. Nothing else from the camera is stored. Photos are **not** included in `data/snapshots/`; deleting one moves it to `data/trash/`. Frames are not blended or exposure-matched: it is a reference picture to compare with the profile, not a photograph.
- **Where it shows:** behind the profile chart on the obstructions page (tick "Show the scan's panorama picture"), and on the planner's sky chart (tick "Show the scan photo"). Each site keeps its own picture.
- **Reviewing guesses later:** each direction remembers whether you tagged it (shown green along the chart bottom) or the suggester guessed it (pale = confident, amber = unsure), saved as `tq` (−1 not assessed, 0–100 confidence %, 101 yours). The obstructions page lists the least sure guesses; click one to highlight it, repaint with the type menu (painting a type marks it as yours), or "Confirm all as shown".
- **Tests:** `node test/pano-test.js` stitches frames of a synthetic world through the project's own camera geometry. The server tests cover upload, JPEG-only, size cap, path safety, sandbox isolation and trash.

## Scanning on a phone: the sensor check and the QR code

- `scan.html` checks for a camera and motion sensors before it lets you start (`js/qrlogin.js` decides, `js/scan.js` probes: iOS asks permission so it is taken to have them; elsewhere it waits 1.5 s for a `deviceorientation` reading with real numbers). A computer fails, Start stays disabled, and the page points to a phone or tablet. E2E tests that start the scanner give the page a stand-in sensor (`fakeSensors` in `test/e2e/scan.spec.js`); the "computer" test removes the sensors explicitly, because some test machines report real ones.
- A signed-in browser can show a QR code that signs a phone in (hosted app). Steps: `POST /auth/handoff/seal` (auth Lambda, `server/auth.js`) seals the refresh token for 120 s; `POST /api/handoff` stores that sealed value under the SHA-256 of a random 22-character code (`handoffs` table, one row per user, migration `0003_handoffs.sql`) and returns the code; the QR holds `scan.html#handoff=<code>` (a `#` part is never sent to a server). The phone asks "Sign this phone in?", then `POST /api/handoff/take` (the one public write route: deletes the row as it reads it, so the code works once) and `POST /auth/handoff/redeem` (opens the sealed value, asks Cognito for tokens and sets this phone's own cookies). The sealed value is too long for a QR code, which is why the database holds it. The sealed value itself is not single-use (anyone holding it within 120 s could redeem it); the code is. On the local server the QR holds `#token=` instead.
- The QR grid comes from `qrcode-generator` (pinned in `package.json`; `js/qrcode-lib.js` is an unmodified copy of `dist/qrcode.js`, because the site serves only `js/*.js`; it is excluded from lint and mutation testing). To update it, change the pinned version and copy the file again.

## Finding unused code and dependencies

- `npm run lint:unused` runs [knip](https://knip.dev) (config: `knip.json`) over `server/`, `tools/` and `test/`. It fails on unused files, unused `dependencies`/`devDependencies`, and imports missing from `package.json`. CI runs it after `npm run lint`.
- Unreachable code and unused variables are caught by ESLint (`no-unreachable`, `no-unused-vars`); and `npm run lint` fails on both everywhere (including `tools/` and `test/`).
- `js/*.js` are browser scripts that share globals through `<script>` tags, so knip cannot trace them and they are not scanned. Unused exports are not checked either, because the CommonJS `module.exports` objects are read as `A.makeBlobs(...)`, which knip reports as unused.
- Packages knip cannot see are listed under `ignoreDependencies` with the reason: `qrcode-generator` is vendored into `js/qrcode-lib.js`, `@aws-sdk/*` comes with the Lambda runtime, and `@stryker-mutator/api` and `espree` arrive through `@stryker-mutator/core`.
