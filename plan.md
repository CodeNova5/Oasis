## Plan: Integrate Data Saver Intervention UI

Recommended approach: make the live Fluent intervention screen the primary in-app Data Saver decision experience. The Data Saver section has two screens: the overview and the single-application intervention page. The overview holds the live intervention list itself, so there is no separate interventions list page and no `datasaver-decisions` route. Rich evidence stays limited to a live notice; historical decisions remain a bounded audit list, not an adaptive evidence surface, until a later phase adds full episode/history mapping.

**Steps**
1. Establish one reusable intervention model and component:
   - Add `DataSaverIntervention.jsx` under `web/ui/src/react/components/`.
   - Normalize the pushed/live notice or retained notice evidence into a single view model: identity, category, message, reason, action, direction, throttle rate, enforcement status, volume, peak, foreground state, domain, and TTL.
   - Map only Spike, High Bandwidth, Background Usage, and Data Consumption. Unknown categories show neutral evidence and no unsupported conclusion.
   - Format volume in MiB, peak/rate in MiB/s or KiB/s, and state the canonical gentle throttle as 50 KiB/s.
   - Do not show a Spike baseline multiplier or qualifying-sample count until the native Activity event contract exposes those values.
   - Reuse the existing Fluent variables, icons, shadcn primitives, dialog/confirmation patterns, and responsive conventions.

2. Replace compact live notice cards with the intervention experience:
   - Change `NoticeCard.jsx` or retire it after `NoticeStack` adopts the reusable intervention component.
   - On `datasaver.notice`, resolve the native evidence immediately by key, following the existing read-only Inspect action path if needed, and open/focus the rich live intervention in the app shell.
   - Preserve the notice key, suppression count, pending action, confirmation state, errors, dismissal, resolution, and tray/shell synchronization.
   - Keep Allow Once flow-scoped for the existing TTL and require confirmation for Always Allow, a persistent pinned rule.
   - Retain a small notice status result after dismissal/resolution instead of recreating a mock notice in the history.

3. Fold the old Decisions UI into the overview and one detail page:
   - Remove the two-column decision list, the generic inspector, and the separate interventions list page.
   - Remove the `datasaver-decisions` route and its sidebar child. The sidebar keeps one Data Saver item.
   - The overview lists live interventions with filters, search, and inline actions; the single-application intervention page opens from a row and is the only rich evidence screen.
   - If no live retained intervention exists, show an honest empty state rather than prototype fixture data.
   - Leave `datasaver.status.decisions` available to the overview history table and to a later audit-history release; do not infer that each audit decision is still actionable.

4. Reorganize the Data Saver overview around the prototype layout:
   - First row: a Data Saver status card with the Enforce switch and capture state, then `Currently throttled`, `Interventions today`, and `Needs attention` metric cards.
   - `Active interventions`: filter chips (All / Throttled / Needs attention), application search, and expandable rows. A row shows the application, category, current bandwidth, status, and inline actions `Allow for 60 min`, `Keep throttled`, and `View details`.
   - `Temporarily allowed`: a running allow-once allowance with the minutes left.
   - Bottom grid: a `Recent intervention history` table from the bounded audit decisions, beside display-only `Protection policies` switches.
   - `View details` opens the single-application intervention page. No list subpage and no duplicate inspector on the overview.

5. Wire live evidence through the existing native boundary:
   - The native push currently provides notice identity, title, message, priority, actions, TTL, and key, but not enough adaptive evidence for a rich in-app screen.
   - Extend `eventPayload()` in `src/network/datasavernotification.cpp` to include the existing evidence summary fields, or reuse `performNoticeAction(..., "inspect")` for a read-only native lookup if latency and event ordering are acceptable.
   - If payload evidence is chosen, reuse `evidenceSummary()` so the bridge does not recompute category, volume, peak, foreground, or domain confidence.
   - Add the fields to the frontend bridge normalization and keep unknown/missing values explicit.
   - Version the bridge shape only if keys are added or renamed; preserve unknown-key compatibility.

6. Preserve live, resolution, and failure behavior:
   - Listen for `datasaver.notice`, `datasaver.notice.inspect`, and `datasaver.notice.resolved` in `App.jsx`.
   - Deduplicate by notice key and fold repeated evidence as the native ledger does.
   - Remove resolved actions, show a success/result state, and keep that state until the key is dismissed or replaced.
   - Tray-applied actions must update the rich screen through `datasaver.notice.resolved`.
   - Pending, failed, expired, missing evidence, and bridge-unavailable states must be distinct and recoverable.

7. Keep scope boundaries explicit:
   - No consumption warning/critical episode merge in phase one; only the currently emitted live notice is shown.
   - No Spike baseline ratio or three-of-five sample copy until the engine schema supports it.
   - No live placeholders or fixtures in production. Existing prototype fixtures stay in the standalone HTML or development-only code.
   - Do not change `datasaveraudit.cpp`, Activity thresholds, or policy rules unless live evidence is found to be absent.

8. Add verification coverage:
   - Unit-test all four category view models, unknown/missing evidence, and MiB/ MiB/s/50 KiB/s formatting.
   - Test live notices for allow/notify/throttle/block, critical enforcement failures, allow-once, always-allow confirmation, dismissal, resolution, and tray parity.
   - Test empty, preview, bridge unavailable, stale notice, expired action, and pending/failure states.
   - Browser-test 320px, 390px, 768px, 1024px, and 1440px widths, plus 125%, 150%, and 200% Windows scaling.
   - Verify keyboard focus, Escape/Cancel behavior, screen-reader labels, no horizontal overflow, and no mock live telemetry in the built app.

**Relevant files**
- `web/ui/docs/netguard_intervention_fluent.html` - visual reference; not a runtime data source.
- `web/ui/src/react/components/NoticeCard.jsx` - replace or retire compact notice rendering.
- `web/ui/src/react/components/DataSaverPage.jsx` - overview, live intervention entry, and old decision UI removal.
- `web/ui/src/react/components/ApplicationDetail.jsx` - currently-backed Inspect implementation; may remain for application-detail routes.
- `web/ui/src/react/App.jsx` - notice events, page routing, and retained in-app view state.
- `web/ui/src/navigation.js` - one Data Saver sidebar item and the `datasaver-intervention` detail route; no list subpage route.
- `web/ui/src/bridge/client.js` - read-only inspect and mutating notice actions.
- `src/ui/webview2/webuibridge.cpp` - status, decision audit, and application evidence bridge.
- `src/network/datasavernotification.cpp` - live notice payload, evidence summary, and ledger lookup.
- `src/network/datasaveraudit.cpp` - existing committed evidence and enforcement fields.
- `src/activity/activityevent.h` and `src/activity/activitydetector.cpp` - category source and threshold definitions.

**Verification**
1. Unit-test live evidence normalization and category-specific copy.
2. Run `cd web/ui && npm test` and `npm run build`.
3. Run the existing native Data Saver test targets before/after bridge changes.
4. Test all live notice actions and tray-resolved updates in the packaged app.
5. Validate desktop/mobile layouts and Windows scaling against the Fluent prototype.
6. Confirm no prototype fixture, fabricated metric, unsupported Spike claim, or `MB` copy reaches production.

**Decisions**
- The rich Fluent UI replaces the compact in-app notice cards for live interventions.
- The Decisions list page is removed. The overview owns the intervention list, and the single-application intervention page owns the rich evidence.
- The sidebar has one Data Saver item; `datasaver-decisions` no longer exists.
- Live/retained notice evidence owns the rich detail; committed audit history is informational only in phase one.
- The overview follows the prototype: status and metrics, active interventions, temporary allowances, history and policies.
- The standalone HTML remains a visual reference and is not converted into a second React implementation.