## Discovery: Traffic History

Read-only findings for the Traffic History page. No repository files changed.

### Product intent
- Oasis is a Windows local-first tool to understand, control, and reduce laptop data consumption; observe traffic by app/process/service/connection/time, explain likely cause, control activity, and optionally recommend actions.
- Intended audiences in `docs/PRD.md`: metered-connection users, laptop power users, developers, gamers/media users, and privacy-conscious users.

### Existing capability and boundary
- `web/ui/src/navigation.js` includes Network > Traffic history without a route. `web/ui/src/components/Sidebar.js` marks items without a route disabled/Soon. `web/ui/src/App.js` renders Overview/Applications/Data Saver, not Traffic history.
- Overview uses `TrafficChart` and `overviewStore.js`: rolling 60 one-second throughput points; local synthetic preview can be used without native data. `overview.status` bridge is not a historical query.
- `Activity::SeriesStore` in `src/activity/activityseries.h/.cpp` retains/persists total and per-application RX/TX buckets: 5-minute live, 1-hour, 24-hour, and 35 daily buckets (7-day range presentation). `ActivityService` exposes series/totals/calendar queries and stores the series JSON.
- `Activity::Event` in `src/activity/activityevent.h/.cpp` models notable metadata, not packets: timestamp/category/severity/badge/title/description, app name/path/PID, destination/attribution, volume/peak rate, extra evidence and simulated flag. It supports filtering, category counts, and redacted JSON/CSV export. `ActivityService` holds at most 800 in-memory events and composes detector events with selected audit records.
- `web/ui/src/components/ApplicationsPage.js` plus native `applications.status` support current rates, historical byte totals and date windows (up to 35 days); application detail exposes current connections (host/address/port/protocol/rates/bytes), policies, and up to 20 recent audit events. This is adjacent reusable UI, not a general traffic-history screen.
- `src/ui/webview2/webuibridge.cpp` currently dispatches overview and application queries but no Activity series/events query. `docs/WEBVIEW2_PREACT_LAYOUT_HANDOFF.md` states active Preact pages do not yet consume Activity data.

### Likely page questions
1. How much data was uploaded/downloaded in the selected window, and when did it peak?
2. Which application or service accounted for the usage, including background/unresolved traffic?
3. When did spikes or sustained/background consumption occur, and what evidence/classification explains them?
4. Which destinations/connections were involved, and how confident is attribution?
5. Were policies or automatic controls applied, and what was their outcome?

### Remaining implementation questions
- Confirm which source is canonical for app/service breakdown and how stable app identity is across process restarts; preserve an unknown/unattributed bucket.
- Confirm exact date-boundary semantics and which longer daily ranges the native history query can return.
- Decide later whether export, destination-level history, or direct policy actions from historical rows belong in scope; these are not required for the initial page definition.

## Plan: Traffic History Page

Make Traffic History the place to answer “where did my data go, and when?” Usage analytics is the primary experience; notable events add context to spikes. Optimize first for explaining data consumption, not for packet-level security investigation.

**Goal and audience**
- Help laptop and metered-connection users understand total transfer, timing, and the apps/services responsible, so they can decide what to investigate or limit.
- Keep the page local-first and candid about attribution uncertainty and what the app actually records.

**Questions it should answer**
1. How much data was downloaded and uploaded in the selected period?
2. When did usage peak, and was it a short burst or sustained consumption?
3. Which apps/services accounted for the most data, and how much is unknown or unattributed?
4. What notable activity coincided with a spike, and what evidence/classification supports that explanation?
5. Did a policy or automatic control affect the activity, and what happened?

**Recommended page contents**
1. A compact period selector aligned to supported history (1 hour, 24 hours, 7 days, and longer daily history up to 35 days where available); show the exact selected interval.
2. Headline received, sent, and combined byte totals for that interval.
3. A time-series chart with receive/send distinction, peak indication, and event markers where event timestamps overlap the selected range. Selecting a time interval should focus the breakdown and related events.
4. A ranked app/service usage breakdown with byte totals and share, including an explicit unknown/unattributed row instead of silently dropping traffic. Selecting an app should lead into its existing detail view.
5. A concise notable-activity list for the selected period, with timestamp, app, category/severity, transfer volume if available, attribution confidence, and a short evidence summary. Keep routine connections out of this feed; it is for notable events, not a raw connection log.
6. Clear empty, loading, unavailable, and simulated/preview states. Label estimated or incomplete attribution rather than implying precision.

**Scope boundaries**
- Include aggregate transfer history, app/service attribution, and notable event context.
- Do not promise packet contents, a complete per-connection ledger, or reliable domain-level attribution: the available event model is metadata and current connection details are not historical flow records.
- Keep detailed live connection inspection in Application detail. Treat export, destination-level history, and direct policy actions from historical rows as follow-up decisions, not prerequisites for the first page definition.

**Steps**
1. Confirm this page contract: analytics-first, with event context, aimed at finding data-usage causes. This matches the user’s selected preferences.
2. Define the query contract for selected interval, totals, time buckets, app/service breakdown, and filtered events; resolve whether the existing activity series can supply all required breakdowns or whether applications history is the canonical source.
3. Add the native bridge query surface for historical series/events, reusing `ActivityService` and existing application-history semantics rather than deriving history from the Overview’s rolling samples.
4. Implement the page using the existing navigation entry and established Preact component patterns; connect chart selection, app drill-down, and event context.
5. Validate interval boundaries, totals and direction labels, unknown attribution, empty/unavailable states, and preview/simulated labeling against native data and focused tests.

**Relevant files**
- `web/ui/src/navigation.js` — existing Traffic history navigation entry; currently lacks a route.
- `web/ui/src/App.js` and `web/ui/src/components/Sidebar.js` — route rendering and enabled navigation behavior.
- `src/activity/activityseries.h` and `src/activity/activityseries.cpp` — persisted aggregate history and supported buckets/ranges.
- `src/activity/activityevent.h` and `src/activity/activityevent.cpp` — notable-event fields and filtering/export semantics.
- `src/activity/activityservice.h` and `src/activity/activityservice.cpp` — history/event query ownership.
- `src/ui/webview2/webuibridge.cpp` — native-to-UI query dispatch; currently has no Activity-history query.
- `web/ui/src/components/TrafficChart.js` and `web/ui/src/stores/overviewStore.js` — visual reference only; rolling overview data is not the historical source.
- `web/ui/src/components/ApplicationsPage.js` — nearby app usage and drill-down conventions.
- `docs/PRD.md` — product intent and audience.

**Verification**
1. For a selected interval, displayed receive/send totals reconcile with the source totals, and changing the interval updates chart, breakdown, and events together.
2. App rows plus unknown/unattributed usage account for the available total (or the UI explicitly discloses why they do not).
3. A spike with a matching event is explainable from the event summary; no event is fabricated when evidence is absent.
4. Supported boundaries, no-data periods, partial attribution, preview data, and unavailable native history render with unambiguous labels.
5. Run the focused activity/bridge/UI tests and the repository’s relevant test target once the implementation is underway.

**Decisions**
- Primary experience: usage analytics, with notable events as supporting context.
- Primary job: find the causes of data usage.
- Prefer a period selector bounded by available retention; make any unsupported range unavailable instead of implying data exists.
- Keep packet inspection and historical per-connection claims out of scope unless the data model is expanded.

Discovery and alignment are complete; this is a proposed product/implementation plan for review. No repository files changed.