# WebView2 + React Layout Handoff

## Current State

- `src/main.cpp` starts `ServiceHost` and `WebUiWindow`; the legacy `MainWindow`
  and its native Overview, Activity, Applications, Connections, Policies, and
  Settings pages have been removed from the application build.
- The frontend is one React application in `web/ui`, built by Vite and styled
  with Tailwind CSS v4 plus shadcn/ui primitives layered over the existing
  Fluent stylesheets. React source lives under `web/ui/src/react`; the
  framework-free modules the port reuses live under `web/ui/src`
  (`navigation.js`, `bridge/client.js`, `state/`, `utils/formatters.js`,
  `data/`).
- Screens served by the React entry today: Overview (KPI cards, traffic chart,
  process table), Data Saver (`datasaver`, plus the single-application
  intervention page opened from the overview; the sidebar has one Data Saver
  item and no list subpage), Applications (list and
  application detail), and Traffic history (period totals and comparison,
  direction/activity filters, interactive timeline, searchable and sortable
  application breakdown with an unattributed row, notable activity, and a
  docked evidence inspector). Traffic history reads the Activity store through
  `traffic.history`; the labelled preview model remains the fallback when the
  bridge is absent or the read fails. The remaining sidebar entries are
  disabled.
- `cd web/ui && npm run build` writes the flat asset set
  `dist/index.html`, `dist/app.js`, `dist/app.css` and mirrors it to
  `bin/web/ui/dist`. qmake also copies `web/ui/dist` to
  `$$DESTDIR/web/ui/dist` after linking, and `WebUiWindow` loads
  `applicationDirPath()/web/ui/dist/index.html`.
- `ActivityService`, owned by `ServiceHost`, samples network summaries, applies
  the Activity detection thresholds, retains the time series, and aggregates
  audit events independently of any page.
- The JSON bridge in `src/ui/webview2/webuibridge.cpp` exposes `app.status`,
  `overview.status`, `overview.icon`, `applications.status`,
  `applications.detail`, `applications.rule`, `traffic.history`,
  `datasaver.status`, `datasaver.mode.set`, and `datasaver.notice.action`, and emits
  `datasaver.notice`, `datasaver.notice.resolved`, and
  `datasaver.notice.inspect` events. `traffic.history` accepts a period token
  (`hour`, `day`, `week`, `month`) and returns buckets, app/service totals, and
  the events mapped onto their bucket. The comparison strip appears only when
  the store has retained the preceding window; the 35-day view intentionally
  keeps no earlier window because daily retention is capped at 35 days.
- There is no native-page fallback. If WebView2 cannot start, the host displays
  an error state while backend services remain independent.

## Build and development

The frontend project is `web/ui` (Node + Vite 6, React 19, Tailwind CSS v4,
shadcn/ui). It is the only web project; the earlier Data Saver-only preview and
the Preact/HTM pipeline are retired.

```bash
cd web/ui
npm install --no-audit --no-fund   # first time on a machine
npm run build                      # production assets into dist/ and bin/web/ui/dist/
npm run dev                        # Vite dev server on http://127.0.0.1:5173
npm test                           # node --test model tests
```

`npm run dev` serves `src/react/index.html` with the normal module entry and hot
reload. There is no native bridge in a browser, so the pages fall back to their
preview data and bridge-backed actions (Data Saver mode/notice actions,
application rules) cannot complete.

### Why the production bundle is an IIFE

The host navigates with `QUrl::fromLocalFile`, and Chromium refuses to load an
ES module from a `file://` origin because that origin is opaque. The production
build therefore uses Vite library mode to emit one IIFE `app.js`, and the
`packagedOutput` plugin in `web/ui/vite.config.js` emits a shell whose script
tag is a classic script:

```html
<script src="./app.js"></script>
<link rel="stylesheet" href="./app.css" />
```

The same plugin copies `dist` to `bin/web/ui/dist` on every build, because
qmake's post-link copy only runs when the executable is relinked and an
incremental `make` after a web-only change does not relink. Vite library mode
also does not replace `process.env.NODE_ENV`, so the config defines it as
`"production"`; without that the bundle ships React's development build.

The generated asset set is not committed (`web/ui/dist/` and
`bin/web/ui/dist/` are in `.gitignore`) and is reproduced by `npm run build` and
by the qmake post-link rule.

## Frontend layout

| Path | Purpose |
| --- | --- |
| `web/ui/src/react/index.html` | Vite dev shell and source for the packaged shell |
| `web/ui/src/react/main.jsx` | Mounts `App` into `#app` |
| `web/ui/src/react/App.jsx` | Shell, sidebar routing, telemetry polling, notice events |
| `web/ui/src/react/components/` | Ported screens and shared React components |
| `web/ui/src/react/components/ui/` | shadcn/ui primitives (button, card, badge, dialog, switch) |
| `web/ui/src/react/index.css` | Tailwind entry, Fluent stylesheet imports, shadcn token mapping |
| `web/ui/src/navigation.js` | Route table and sidebar groups shared by the UI |
| `web/ui/src/bridge/client.js` | `postMessage` request/event transport for the native bridge |
| `web/ui/src/state/` | Overview store and applications model |
| `web/ui/src/data/` | Local preview data used when the bridge is unavailable |
| `web/ui/src/*.css` | Fluent surface styles, imported by `src/react/index.css` |

shadcn/ui is configured in `web/ui/components.json` (`new-york`, JavaScript,
base color `neutral`), with the `@` alias in `web/ui/jsconfig.json` pointing at
`src/react`. New primitives are added with
`npx shadcn@latest add <name> -y`; the generated components import `cn` from
the `cn` package, and their semantic color utilities are mapped onto the
existing Fluent variables in `src/react/index.css` rather than a second palette.
Dark mode follows `prefers-color-scheme` through Tailwind v4's built-in variant.

## Packaging and load path

- `resources.qrc` embeds `web/ui/dist/index.html`, `app.js`, and `app.css`.
- `Oasis.pro` copies the contents of `web/ui/dist` to
  `$$DESTDIR/web/ui/dist` after linking.
- `WebUiWindow` always loads from the executable directory
  (`applicationDirPath()/web/ui/dist/index.html`), never from the source tree.
- `run.sh` rebuilds the web assets when `package.json`, `vite.config.js`, or any
  file under `src/` is newer than `dist/app.js`, then runs qmake and `make`.
  It also refreshes the installed copy under `C:\Program Files\Oasis`.

A release build must run `npm run build` (or use `run.sh`) before qmake runs, so
the assets exist when the post-link rule and `resources.qrc` are processed.

## WebView2 prerequisites

`WebView2Loader.dll` (x64, matching the Qt `mingw_64` kit) must sit next to
`Oasis.exe`. The Evergreen WebView2 Runtime must be installed; it ships with
current Windows 10/11 and Edge. The SDK header is at
`third_party/webview2/include/WebView2.h`. Runtime layout, fallback messages,
and troubleshooting are documented in `docs/WEBVIEW2_RUNTIME_SETUP.md`.

## Validation checklist

1. `cd web/ui && npm test` — model tests pass.
2. `npm run build` — `dist/` and `bin/web/ui/dist/` each contain exactly
   `index.html`, `app.js`, `app.css`; `app.js` is an IIFE with no
   `process.env` or React development references.
3. Launch the packaged `Oasis.exe` and confirm it loads
   `web/ui/dist/index.html` from the executable directory.
4. Exercise the bridge-backed flows: Overview polling and pause, Data Saver
   mode switch, AI settings dialog, notice actions, Applications list/detail and
   rule changes, and Traffic history period switch, comparison, filters, and
   evidence inspector against native history.
5. Resize to the minimum window size and check 125%, 150%, and 200% Windows
   scaling.

## Remaining work

1. Add the remaining Traffic history chart interactions: drag-selection and
   zoom on the timeline.
2. Verify the shipped assets inside a freshly built `Oasis.exe` with the live
   WebView2 bridge, then run a full `bash run.sh` relink.
3. Make Traffic history application rows open the Application Detail page once
   the native history supplies a stable application identity.
4. Continue adopting shadcn/ui primitives as remaining screens are ported.

## History

The application previously shipped a Preact + HTM frontend built with esbuild,
and before that a Data Saver-only WebView2 preview. Both pipelines were retired
when Vite took over the packaged build; their historical notes are available in
this file's git history and in the collapsed section of
`docs/WEBVIEW2_RUNTIME_SETUP.md`.
