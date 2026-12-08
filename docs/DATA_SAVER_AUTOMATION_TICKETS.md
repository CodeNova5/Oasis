# Oasis: Data Saver Automation Tickets

This backlog implements [DATA_SAVER_AUTOMATION_PRD.md](DATA_SAVER_AUTOMATION_PRD.md). Tickets are ordered by dependency within each phase. `P0` is required for the first enforceable release; `P1` is an important follow-up or broader validation. All tickets are **Not started** until their acceptance criteria are implemented and verified.

## Ticket conventions

- **Type:** feature, refactor, bug, test, documentation, or security.
- **Status:** `Done`, `Partial`, or `Not started`.
- **Dependencies:** tickets that should land first.
- **Acceptance criteria:** observable completion conditions.
- Reuse existing identity, attribution, Activity, policy, enforcement, audit, notification, and AI-provider modules. Do not create parallel versions of those systems.

## Phase 0: Contracts and mode safety

### DS-001 Resolve automation contracts and measurement units

- **Status:** Done
- **Type:** documentation
- **Priority:** P0
- **Dependencies:** None
- **Goal:** Resolve contract-level ambiguities before flow accounting or enforcement depends on them.
- **Acceptance criteria:**
  - Define versioned `FlowObservation` and `PolicyDecision` schemas, stable identifier rules, required versus optional fields, and forward-version rejection behavior.
  - Choose canonical units for byte thresholds and rates. In particular, reconcile the 50 KiB/s default with the example `rx_kbps: 64`, and state whether each 10/25/50/100 MB threshold uses decimal MB or MiB.
  - Define how `notify_then_continue` maps to the existing policy/action model and how AI/profile decisions are distinguished from user-pinned policy origins.
  - Document the migration mapping for the existing three-state Data Saver setting to the required `Off` and `Enforce` modes.
- **Validation:** Recorded in [DATA_SAVER_CONTRACT.md](DATA_SAVER_CONTRACT.md); reviewed against `NetworkPolicy`, `ActivityObservation`, `EnforcementResult`, the 409,600 bit/s throttle default, and the stored mode values.

### DS-002 Migrate Data Saver to safe Off/Enforce modes

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-001
- **Goal:** Expose only the two PRD modes while preserving user-created policies.
- **Acceptance criteria:**
  - Persist and report only `Off` or `Enforce` for the automation feature.
  - Existing legacy `Monitor` values migrate conservatively to `Off`; migration is idempotent and does not enable enforcement after restart.
  - `Off` stops Data Saver evaluation and withdraws only Data Saver-owned automatic controls; user-pinned policies remain active.
  - `Enforce` starts evaluation without changing or bypassing higher-priority user policies.
  - Invalid or newer stored values fail closed to `Off` and produce a diagnosable result.
- **Validation:** `tests/main.cpp` `testDataSaverModeContract` covers legacy 0/1/2 values, malformed and newer stored values, idempotent migration, and Off/Enforce persistence across reloads. `Off` withdraws automatic controls through `restoreAllDataSaverPolicies`; user-policy preservation on that path is covered by `testEmergencyRestorePlan`.

## Phase 1: Observation and notable events

### DS-003 Produce canonical, non-blocking flow observations

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-001
- **Goal:** Build bounded flow observations from existing capture, identity, attribution, process-lineage, and foreground evidence.
- **Acceptance criteria:**
  - Observations include stable flow/process identity, timestamp, protocol and endpoints, metadata attribution/confidence, cumulative RX/TX bytes, duration/rate, executable version/role where available, foreground state, and UX/detector signals.
  - Missing, weak, encrypted, shared, or multiplexed evidence is represented explicitly as unknown/weak; it is never promoted to a confident owner or hostname.
  - Packet hooks do not wait on disk, HTTP, AI, policy UI, or other blocking work; aggregation is bounded and thread-safe.
  - Raw payloads and local browsing history are neither persisted nor sent to classification providers.
- **Validation:** `src/network/flowobservation.{h,cpp}` implements the v1 contract and bounded aggregation; `tests/main.cpp` `testFlowObservationContract`/`testFlowObservationBuilder` cover round-trip, forward-version rejection, malformed payloads, IPv4/IPv6, PID reuse, missing process evidence, shared flows, and DNS/SNI confidence. Built and ran `tests/oasis_tests.exe` on Windows with MinGW; the run completed with `checks: 1503 failures: 0` (fixtures: 22 passed, 0 failed).

### DS-004 Evaluate on notable Activity events

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-003
- **Goal:** Schedule Data Saver evaluation from a newly accepted notable Activity event instead of running a second volume ladder.
- **Acceptance criteria:**
  - `Activity::DetectorSettings` is the only threshold source; Data Saver keeps no milestone table, evaluator, or dedupe window of its own.
  - `ActivityService::notableEvent` hands one app-level event to `NetworkWidget::evaluateDataSaverForActivity`; the decision scope is always executable.
  - Policy/Respawn cards (audit echoes) and Unresolved events (no application) never schedule an evaluation.
  - Activity's own episode dedupe and cooldowns are the only repeat protection; crossing a threshold alone never implies a block.
- **Validation:** `src/network/volumemilestone.{h,cpp}` and the milestone fields on `FlowObservation`, `PolicyDecision`, notices, audit rows and the cache key were removed. The cache key is schema 2 and keys on the Activity category. `tests/datasaver_tests.cpp` covers the observation contract, trigger propagation into decisions, notices and audit, and event-keyed notice dedupe. The harness passes with 1907 checks, 0 failures.

## Phase 2: Deterministic policy engine

### DS-005 Store pinned rules and session overrides

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-001, DS-002
- **Goal:** Add durable user-pinned precedence and bounded session choices using the existing policy persistence conventions.
- **Acceptance criteria:**
  - Pinned rules support executable plus domain or wildcard and remain the highest-precedence tier.
  - Session overrides support flow or executable/domain scope and expire on session end or app restart as specified.
  - Versioned persistence validates scope, action, target, expiry, and origin; malformed or newer-schema data is rejected safely.
  - Conflicts are reported when lower tiers disagree, without mutating the pinned rule.
  - Always Allow requires explicit confirmation before creating a persistent pinned rule.
- **Validation:** `src/network/datasaverrules.{h,cpp}` implements versioned pins, in-memory session overrides, precedence/conflict resolution, and the Always Allow gate; `tests/main.cpp` `testDataSaverRules` covers round-trip persistence, wildcard/exact precedence, expiry, restart, conflict reporting, schema rejection, and confirmation gating. Verified by the harness (1503 checks, 0 failures).

### DS-006 Add local signatures and profile rules

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-001, DS-003
- **Goal:** Resolve known traffic locally and distinguish foreground-active, foreground-idle, and background cases.
- **Acceptance criteria:**
  - Local signatures run without network access and return classification, confidence, matched evidence, detector tags, and recommended action/scope.
  - Profile rules can vary behavior by detector tag and foreground state without changing capture or attribution behavior.
  - Protected executables, interactive package installs, latency-sensitive activity, and unknown activity receive conservative outcomes.
  - Foreground-idle is based on fresh process/foreground evidence, not window-title inference; stale evidence becomes unknown.
  - A rule match is explainable and never enforces by itself outside the policy resolver.
- **Validation:** `src/network/datasaverprofiles.{h,cpp}` implements `LocalSignatureEngine`, ordered `ProfileRule` matching by detector tag and foreground state, conservative guards, and explainable recommendations without an enforcement channel; it reuses `EndpointCatalog`, `ActivityClassifier`, and `BandwidthGuard`. `tests/main.cpp` `testLocalSignatures` covers known/unknown signatures, foreground-active/idle/unknown transitions, stale samples, protected services, latency-sensitive activity, interactive/background package installs, profile changes, invalid-profile rejection, and block downgrades. Verified on Windows with MinGW on 2026-11-28: `qmake tests/oasis_tests.pro && mingw32-make -j4 && ./oasis_tests.exe` reports `checks: 1857 failures: 0` (`fixtures: 22 passed, 0 failed`).

### DS-007 Implement evidence fingerprint cache

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-001, DS-003, DS-005
- **Goal:** Reuse decisions only while the evidence that justified them remains valid.
- **Acceptance criteria:**
  - Cache keys include normalized executable/version, domain or fallback identity, process role, foreground state, byte/duration buckets, and Data Saver source.
  - Entries retain schema version, source observation, fingerprint, result, timestamps/expiry, and audit linkage; no payload bytes or credentials are stored.
  - TTL follows the PRD by decision source/confidence, and entries invalidate on version, evidence bucket, source, or catalog changes.
  - Cache failure or invalidation falls back to local resolution and cannot create a hard block.
- **Validation:** `src/network/datasavercache.{h,cpp}` implements the §8 seven-input key and `fp_` + SHA-256 fingerprint, a bounded 512-entry cache, per-source TTL (30 days for the only cacheable origin shipped today, the local profile), and invalidation by any key change plus the catalog version. Entries persist schema version, key, observation/decision ids, the full decision, timestamps, audit link, and catalog version; a newer root store is rejected whole, a malformed or newer entry is skipped, and saving over a newer store is refused. Lookup revalidates the decision and discards hard blocks, so every cache failure is a miss that falls back to local resolution. `tests/datasaver_tests.cpp` `testDataSaverDecisionCache` covers key stability, each invalidation dimension, TTL boundaries, malformed/newer persistence, tampered blocks, eviction, and metadata-only entries. Verified: `qmake tests/oasis_tests.pro && mingw32-make -j4 && ./oasis_tests.exe` reports 1794 checks, 0 failures (2026-11-27).

### DS-008 Resolve decisions with fixed precedence and safe fallback

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-002, DS-004, DS-005, DS-006, DS-007
- **Goal:** Produce one validated decision from pinned rules, session overrides, profile rules, cache, or fallback.
- **Acceptance criteria:**
  - Resolver applies the PRD tier order deterministically and records the winning tier plus any conflict.
  - Global mode never overrides a pinned user rule; `Off` suppresses automation evaluation without disabling user policy enforcement.
  - Foreground unknown activity immediately receives a safe allow/notify outcome; background fallback uses the approved gentle throttle only when all safety checks pass.
  - Low-confidence decisions cannot exceed notify/notify-then-continue; shared or multiplexed flows and weak/ECH-only attribution cannot produce an automatic hard block.
  - AI or automatic policy origins are validated locally; malformed enums, missing fields, invalid scope/rate, and unknown versions are rejected.
- **Validation:** `src/network/datasaverdecision.{h,cpp}` implements the `PolicyDecision` v1 contract (`toJson`, `fromJson`, local `validate`) and `DecisionResolver`, which applies pinned → session → profile → cache → fallback. The DS-006 `LocalSignatureEngine` is the tier-3 candidate and supplies the lower-tier conflict vote for pinned/session winners; a DS-007 cache candidate is accepted only as a validated tier-4 decision for the same executable and domain; the tier-5 fallback is notify-only unless channel ownership was confirmed and all background safety checks pass. `tests/datasaver_tests.cpp` `testDataSaverDecisionResolver` covers profile-to-decision conversion, contract round-trip, newer-schema/unknown-action/missing-target rejection, pinned and session precedence with conflict reporting, Off suppression while preserving pins, foreground downgrade, cache reuse/mismatch, cache-block rejection, and the notify-only fallback. `DecisionResolver` now consumes and populates the DS-007 store: `ResolverInput.cache` supplies the tier-4 lookup (an explicit `cachedDecision` remains the injection seam) and a fresh profile decision is stored back, with catalog-version invalidation. `NetworkWidget` loads the cache at start, evaluates each notable Activity event through the resolver with the stored pins, and emits `dataSaverDecisionResolved` for DS-009; a failed load or write is only a miss. `testDataSaverCacheResolution` covers populate, reuse, bucket miss, Off suppression, and catalog invalidation. DS-009 now supplies `gentleThrottleAvailable` from `DataSaverEnforcer::canThrottle()` and applies the resolved control, so the capture path is no longer notify-only when the channels are available. The harness build and `testDataSaverDecisionResolver` pass: 1794 checks, 0 failures (2026-11-27).

## Phase 3: Enforcement, audit, and user actions

### DS-009 Apply and withdraw automation-owned enforcement

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-002, DS-008
- **Goal:** Route approved decisions through existing policy, scheduler, and enforcement ownership paths.
- **Acceptance criteria:**
  - Throttle decisions request the canonical download rate and direction from DS-001 through existing enforcement managers; all channel outcomes are represented.
  - Automatic controls have explicit ownership and expiry so disable, policy change, app exit, or emergency restore withdraws only the relevant automatic control.
  - Pinned/user policies are never removed by Data Saver disable or emergency restore.
  - Unavailable or failed enforcement produces `NotApplied`/`Failed`, an audit entry, and a user-visible explanation; it never reports success optimistically.
  - Resolver and enforcement work never blocks packet capture; slow reconciliation remains asynchronous.
- **Validation:** `src/network/datasaverenforcement.{h,cpp}` implements the ownership layer: `DataSaverEnforcer` records one `dsauto_`-keyed control per executable path, caps automatic rates at 409600 bits/s, refuses a lower rate instead of treating it as a block, applies throttle through the throttle manager and block through the firewall manager (via the `DataSaverEnforcementBackend` seam), and withdraws by exact policy id. `withdraw`, `withdrawUntil`, `expire`, and `withdrawAll` touch only controls the enforcer owns; a user-origin decision withdraws the automatic control for that path instead of creating one. The shipped adapter (`datasaverenforcementbackend.{h,cpp}`) checks throttle attribution and firewall rule descriptions before removing anything, and reports `Partial` when the download shaper is unavailable. `NetworkWidget` applies each resolved decision, writes the DS-010 decision record with its enforcement result, routes a failed apply through the DS-011 critical notice while withdrawal failures still emit `enforcementFailed`, withdraws foreground-change leases, and withdraws all Data Saver controls on Off, emergency restore, and app exit. `tests/datasaver_tests.cpp` `testDataSaverEnforcement` uses a mocked backend to cover allow, throttle, block, partial/failure, idempotent reapply, capped and refused rates, expiry, foreground leases, failed withdrawals, disable, and preserving controls the user owns. Verification: the harness passes with `checks: 1857 failures: 0` (2026-11-28), covering the enforcer unit path, and the `Oasis.pro` application build on Windows/MinGW (2026-11-28) compiled and linked the `NetworkWidget`/adapter wiring. Live Windows enforcement remains the scope of DS-018.

### DS-010 Audit every committed decision

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-001, DS-009
- **Goal:** Make every policy commit traceable and reversible using `AuditEvent`/`AuditEventStore`.
- **Acceptance criteria:**
  - Each committed decision records timestamp, observation/flow IDs, Activity trigger, action/scope, precedence tier, matched rule or cache key, bounded evidence summary, policy ID, and enforcement result.
  - Audit records contain metadata only: no payload bytes, API keys, raw local IPs, or unredacted provider request bodies.
  - Failed and partial outcomes are recorded as such; audit-write failure does not turn a failed enforcement into success.
  - The audit view/export can distinguish Data Saver automatic/AI actions from user-pinned actions and report the reason.
- **Validation:** `src/network/datasaveraudit.{h,cpp}` builds one `AuditEvent` per evaluated decision. `DecisionResolution` now exposes the winning `matchedRuleId` (pinned, session, or profile) or `matchedCacheKey` (the DS-007 fingerprint of a store hit), and `NetworkWidget` writes the record after enforcement so the event carries the real `EnforcementResult::Status`, including `failed` and `partial`. The event is typed `UserDecision` for pins/sessions and `AutomaticDecision` for profile/cache/fallback, while the compact JSON in `details` records the decision/observation/flow ids, Activity trigger, origin, tier, action, scope, direction, rate, throttle horizon, target base name, identity, attributed domain, matched rule/cache key, policy id, bounded evidence summary, conflict, resolver diagnostic, reason, and enforcement result. The builder accepts only a base-name executable and never reads observation endpoints, so no local/remote address, executable path, payload, API key, or provider body can enter the record; `reason`, messages, and diagnostics are length-bounded. Writing the audit record cannot change the enforcement outcome, and a failed outcome remains `failed` in both the event result and `errorInfo`. `tests/datasaver_tests.cpp` `testDataSaverDecisionAudit` covers every required field, automatic vs pinned attribution, cache-key attribution, failed/partial status, endpoint/path/payload exclusion, and the JSON export envelope. `testDataSaverCacheResolution` and `testDataSaverDecisionResolver` assert the new resolution attribution. Verification: the harness passes with `checks: 1857 failures: 0` (2026-11-28), covering the record builder and JSON export envelope, and the `Oasis.pro` application build (2026-11-28) compiled the `NetworkWidget` write path. `AuditLogModel` now adds a Decision column plus `DecisionIdRole` and `NoticeActionRole`, so an applied notice action shows its token in Result, the decision it reversed in Decision, and the written rule in Policy, with the tooltip naming all three. The details also carry the decision's own bounded `nextSteps` (at most four entries, each length-capped) so the DS-015 inspector can show the recorded advice instead of inventing it; `testDataSaverDecisionAudit` asserts the value and the cap. Live enforcement behaviour on Windows remains the scope of DS-018.

### DS-011 Deliver actionable restriction notifications

- **Status:** Done
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-005, DS-009, DS-010
- **Goal:** Reuse `NotificationCoordinator` for deduplicated notice and provide explicit user reversal actions.
- **Acceptance criteria:**
  - Every successful throttle/block transition produces one deduplicated notice with application, domain when safe, Activity trigger, reason, direction/rate, and enforcement outcome.
  - Allow Once creates a 60-minute, flow-scoped tier-2 session override (executable/domain when no usable flow id exists) that expires on its own, leaves other flows evaluated, and is labelled **Allow for 60 minutes**; Always Allow requires confirmation and creates a pinned rule.
  - Notifications link to evidence/details and never claim an action that enforcement did not confirm.
  - Critical enforcement failures bypass ordinary rate limits; repeated notices fold counts according to coordinator policy.
- **Validation:** `src/network/datasavernotification.{h,cpp}` shapes one `AppNotification` per committed throttle, block, or advisory notice and reuses the shared `NotificationCoordinator` from `ServiceHost` for dedupe, cooldown folding, the rolling delivery cap, and the critical bypass. The key follows contract §6 (`datasaver:<action>:<executableKey>:<domainKey or flowId>:<activityEventId>`), the route is `TrayAndApp`, and the copy names the application by base name, the attributed domain only when evidence confidence is confirmed/strong, the Activity trigger, direction/rate, reason, next step, and the real enforcement status; a `requested` control is never described as applied and a failure is critical with the channel message. Notices carry stable `allow_once`/`always_allow`/`inspect` action tokens plus the decision, observation, identity, and policy links, and the event payload carries `allowOnceTtlMinutes` so the page labels the action from the same window as the tray. `allowOnce` adds an expiring tier-2 `SessionOverride` (60 minutes, flow-scoped when the flow id is usable, otherwise the executable/domain pair), `alwaysAllow` adds a tier-1 `PinnedRule` only through the DS-005 confirmation gate, and `NetworkWidget` now feeds the active session overrides to the resolver before applying a decision. `NetworkWidget` emits `dataSaverNotification` after enforcement and the DS-010 audit write, and `ServiceHost` submits it to the process-wide coordinator; a failed apply is covered by that critical notice instead of a duplicate generic alert. `tests/datasaver_tests.cpp` `testDataSaverNotifications` covers key mapping, priority selection, applied/requested/failed copy, weak-domain anonymity, path/endpoint exclusion, dedupe fold and cooldown, the critical bypass over a full delivery window, Allow Once flow isolation (a second flow is not silenced), the executable/domain fallback scope, expiry (the flow returns to the ordinary tiers and the next notable event carries a fresh notice key), and tier-2 resolution, and unconfirmed vs confirmed Always Allow with tier-1 resolution. The actions are now bound to two surfaces. `WebUiBridge` pushes each delivered notice to the page as a `datasaver.notice` event built from `DataSaverNotifications::eventPayload` (key, copy, priority token, action tokens, folded count, identity/policy links), and `datasaver.notice.action` applies one token: `inspect` returns `evidenceSummary` (application, domain only when it may be named, Activity trigger, action/direction/rate, reason, real enforcement status, policy/decision/observation ids) plus the application detail from `NetworkWidget::applicationDetails` (identity, publisher, version, local path, session usage, observed destinations), while `allow_once` and `always_allow` call `NetworkWidget::allowOnceForNotice` / `alwaysAllowForNotice`; the latter is refused without `confirmed: true`. `NetworkWidget` keeps the decision behind each delivered notice in a bounded key-indexed store (24 entries, oldest evicted) so an action still works after the balloon is gone (`src/network/networkwidgetnotices.cpp`). The WebView Overview page renders a notice card with the action buttons and a two-step confirmation for Always Allow (`web/ui/src/components/NoticeCard.js`); Inspect opens a full application detail view built from that payload (`web/ui/src/components/ApplicationDetail.js`), and the tray's Inspect asks the page to open the same view through `ServiceHost::noticeInspectionRequested` and the `datasaver.notice.inspect` event. The tray shows the notice as a balloon and lists the latest notice's actions in its context menu, because a Windows tray balloon has no buttons, with a native confirmation for Always Allow (`src/taskbar/systemtrayicon.{h,cpp}`, `src/main.cpp`). A successful action emits `NetworkWidget::dataSaverNoticeResolved`, which the bridge pushes back to the page as `datasaver.notice.resolved`, so a card the tray acted on is retired instead of offered again. `testDataSaverNotifications` additionally covers the event payload, action labels, and the evidence summary, including weak-domain anonymity and path/endpoint exclusion. The page bundle was rebuilt with `npm run build`; the harness passes with `checks: 1857 failures: 0` (2026-11-28), and the `Oasis.pro` application build (2026-11-28) compiled and linked this wiring. An applied Allow Once or Always Allow now writes one `UserDecision` audit record through `DataSaverAudit::eventForNoticeAction`: the result is the action token, the details name the decision and observation it reversed, and `relatedPolicyId` is the session-override or pinned-rule id the action wrote, so a later audit reader can tell a reversal from an ordinary decision.

## Phase 4: Optional AI explanations

### DS-012 Add privacy-safe, opt-in provider settings

- **Status:** Done
- **Type:** feature
- **Priority:** P1
- **Dependencies:** DS-001
- **Goal:** Configure Groq through the existing OpenAI-compatible provider layer without exposing credentials or sensitive telemetry.
- **Acceptance criteria:**
  - AI is disabled by default; provider, HTTPS endpoint, user-selected model, and 5–60 second timeout are validated.
  - The API key is read only from `GROQ_API_KEY` and is never persisted, logged, cached, or included in errors; reconcile this variable with any existing provider key convention.
  - Users can inspect the exact bounded, redacted request before enabling/sending it.
  - Payload excludes executable paths, local IPs, policy IDs, raw packet data, complete process history, and unredacted user-specific domains.
- **Validation:** `src/attribution/aiprovider.{h,cpp}` now carries the provider choice (`provider`, preset token `groq`, `providerProblem()`, `defaultEndpoint()`, display name) and refuses an unrecognised token even when the endpoint and model look valid. The credential variable is `GROQ_API_KEY`, replacing the earlier `OASIS_AI_API_KEY`; `AiProviderSettings::apiKeyEnvironmentVariable()` owns the name, and `OpenAiCompatibleProvider` delegates to it, so the adapter, the review copy and the docs name one variable. A new `AiProviderRequest` + `buildAiProviderRequest()` + `aiProviderRequestPreview()` pair assembles the exact request body once, and both the shipped adapter and the review surface use that builder, so the preview cannot drift from what is posted; the preview names the environment variable but never reads or shows its value, and the body is refused with `AiFailure::RequestTooLarge` above 8 KiB instead of being trimmed. The approval dialog's preview now renders the whole request (instructions plus redacted context) once the provider is usable. `tests/ai_tests.cpp` `testAiProvider` covers the default provider, preset endpoint, unknown-provider rejection, preset fallback for a stored configuration without a provider field, the shared variable name, an enabled preset being usable, byte-for-byte equality between the request payload and the bounded context, absence of an absolute path, the masked destination surviving, the request body and preview containing no key while `GROQ_API_KEY` is set, the preview naming the endpoint/model/variable and showing the exact body, refusal of an oversized request in both the builder and the adapter, and a persisted settings payload with no credential. Harness verification passes: `qmake ./oasis_tests.pro && mingw32-make -j4 && ./oasis_tests.exe` on 2026-11-28 reports `fixtures: 22 passed, 0 failed` and `checks: 1880 failures: 0`, up from 1857 before the provider checks were added. The visible opt-in and payload preview inside the WebView shell remain DS-015 work; this ticket covers the settings model, credential boundary, and the review surface that precedes a send.

### DS-013 (withdrawn) optional AI classification

- **Status:** Withdrawn
- **Type:** feature
- **Priority:** P1
- **Dependencies:** DS-008, DS-012
- **Goal:** None; replaced by explanation-only AI.
- **Decision:** A provider never produces a `PolicyDecision`. `DecisionOrigin::Ai`, `src/network/datasaverai.{h,cpp}`, the `datasaver.ai.*` bridge methods and the page's classification opt-in were removed. The remaining AI surface is the approval dialog's prose explanation (`AiAssistant::explain`), which has no tier, cache entry, or enforcement path.
- **Validation:** the harness no longer compiles or runs the classifier tests; the application and harness build clean and the suite passes with 1907 checks, 0 failures.

## Phase 5: WebView bridge and Preact experience

### DS-014 Expose a versioned Data Saver bridge contract

- **Status:** Partial
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-002, DS-008, DS-009, DS-010
- **Goal:** Give the new frontend a bounded, typed interface to service snapshots and user-approved commands.
- **Acceptance criteria:**
  - Read methods expose mode, capture/service state, active controls, recent decisions, rule conflicts, and audit summaries using a versioned JSON contract.
  - Commands are limited to validated mode changes, session/pinned overrides, restore, and supported rule operations; the page cannot submit arbitrary policy objects or raw enforcement instructions.
  - Invalid, oversized, unknown-version, stale, and unauthorized commands return structured errors without changing backend state.
  - Existing `app.status` and `datasaver.status` reads remain compatible or have an explicit versioned migration.
- **Validation:** Bridge tests cover snapshots, each command, malformed/oversized requests, replay/repeat behavior, unavailable services, and compatibility methods. Implemented so far in `src/ui/webview2/webuibridge.cpp`: versioned `datasaver.status` (mode, enforcing controls, audit events, capture state), `datasaver.notice` / `datasaver.notice.resolved` events, `datasaver.notice.action`, the validated `datasaver.mode.set` command, and nothing else. `datasaver.status` also returns a bounded, newest-first `decisions` array (20 rows) built from the audited decision records, so the page renders committed decisions without a second history in the widget; another `AutomaticDecision` event that is not a DecisionAudit payload is skipped. No bridge test target exists yet. The `Oasis.pro` application build on 2026-11-28 compiles and links `webuibridge.cpp` with the mode command, but the switch has not been clicked against a live service, so this ticket stays Partial.

### DS-015 Build the Preact Data Saver workflow

- **Status:** Partial
- **Type:** feature
- **Priority:** P0
- **Dependencies:** DS-011, DS-014
- **Goal:** Replace the static preview with a real, accessible Data Saver screen backed by the bridge.
- **Acceptance criteria:**
  - UI offers only Off/Enforce and renders actual backend status rather than mock flow, cache, throttle, or audit values.
  - A flow/decision list and inspector show classification confidence, evidence, Activity trigger, precedence, action, enforcement result, and safe next steps.
  - Allow Once, Always Allow, and Emergency Restore use explicit confirmation/pending/success/failure states and preserve pinned policies; the Allow Once confirmation states the 60-minute, this-flow-only window, and its labels are formatted from `allowOnceTtlMinutes` rather than hardcoded.
  - Loading, empty, stale, bridge-error, and unavailable-WebView states are usable at desktop and mobile-like viewport sizes; keyboard navigation and accessible labels are provided.
- **Validation:** Test against mocked bridge responses for all states, then verify the packaged page against live service snapshots and commands. Implemented so far: the Data Saver page renders live `datasaver.status`, polls it every 2 s, and carries the Off/Enforce switch wired to `datasaver.mode.set` with busy/error states and stale-poll protection. The flow/decision list and inspector are now part of the page: it renders the bounded `decisions` array from `datasaver.status` as a newest-first list with the action, precedence origin and tier, and enforcement result per row, beside an inspector that shows confidence, the Activity trigger, the labelled evidence summary, enforcement channels and message, any lower-tier conflict, and the decision's own safe next steps (now recorded in the audit payload). Rows are native buttons with `aria-pressed` selection and `aria-label` groups, Arrow/Home/End move focus through the list, and narrow viewports stack the inspector under the list. Empty and unavailable states reuse the existing panel copy. While the live notice behind a decision is still retained, the inspector also offers Allow once and Always allow: each opens an inline confirmation (Always Allow pins a rule), shows Applying… while the existing `datasaver.notice.action` command runs, and reports success or the bridge error; a resolution from the tray is pushed back and shown the same way. The state is held per decision, so the list row itself shows Allowing…/Pinning… while the command is pending, `Allowed · <minutes> min` (from `allowOnceTtlMinutes`) or Pinned after success, and Action failed on error, even after the live notice key disappears on the next poll. The native side now forgets a notice's retained evidence once its action succeeds, so no surface offers the same reversal twice and the status read stops advertising it. The retention map and both action wrappers now live in `DataSaverNotifications` (`NoticeLedger`, `applyAllowOnce`, `applyAlwaysAllow`) so the headless harness can exercise them without a widget: `testDataSaverNoticeLedger` covers repeat replacement, newest-key lookup, oldest-first eviction at the cap, Allow Once forgetting the evidence after writing its session override, an unconfirmed Always Allow refusal that keeps the evidence, a confirmed one that forgets it, and an action against an evicted key. Applying either action also writes a `UserDecision` audit record carrying the action token, the decision and observation ids, the executable base name, and the written `ses_`/`pin_` rule id; `DataSaverAudit::eventForNoticeAction` is a pure builder and the test covers its event type, result, policy link, and path-free details. The remaining acceptance gap is verification of the packaged page against a live service snapshot, so this ticket stays Partial.

## Phase 6: Verification and rollout

### DS-016 Add deterministic policy-engine test coverage

- **Status:** Not started
- **Type:** test
- **Priority:** P0
- **Dependencies:** DS-003, DS-004, DS-005, DS-006, DS-007, DS-008, DS-009, DS-010
- **Goal:** Exercise policy behavior without requiring network access, elevation, WebView2, or a live provider.
- **Acceptance criteria:**
  - Harness covers contract parsing/schema rejection, Activity event boundaries/dedupe, all scopes, precedence/conflicts, cache keys/expiry, profile and foreground transitions, and pinned/session behavior.
  - Tests cover multiplexed CDN, shared flow, ECH/weak attribution, protected processes, PID reuse, and hard-block prevention.
  - Tests assert audit immutability/required metadata, metadata-only exports, automatic withdrawal, and preservation of user-owned rules.
  - The harness runs deterministically with no network or elevated permissions and returns nonzero on failure.
- **Validation:** Run the documented test target on Windows 10 and Windows 11; record platform coverage and results.

### DS-017 (withdrawn) provider and asynchronous classification tests

- **Status:** Withdrawn
- **Type:** test
- **Priority:** P1
- **Dependencies:** DS-013
- **Goal:** None; the classification pipeline this covered was removed.
- **Decision:** The provider and classifier tests are no longer compiled. The remaining AI checks (missing key, unsafe endpoint, bounded explanation payload) live in `tests/ai_tests.cpp` against `AiAssistant`.

### DS-018 Validate live Windows enforcement and rollback

- **Status:** Not started
- **Type:** test
- **Priority:** P0
- **Dependencies:** DS-009, DS-010, DS-011, DS-015, DS-016
- **Goal:** Confirm real capture, policy ownership, notification, and rollback behavior on supported Windows versions.
- **Acceptance criteria:**
  - Elevated tests cover background qualifying traffic, foreground interactive traffic, foreground-idle transition, package install protection, a known updater signature, unknown traffic, shared/CDN flows, and unavailable enforcement channels.
  - Measurements confirm the configured throttle rate and direction; every result matches the audit and user-facing notice.
  - Disable, expiry, Allow Once (including the 60-minute flow-scoped window and its expiry), Always Allow, and Emergency Restore are exercised; no user-pinned rule is removed unexpectedly.
  - Test fixtures and rollback instructions prevent accidental changes to unrelated firewall/QoS state.
- **Validation:** Record Windows 10/11 versions, required elevation/driver availability, observed rates, audit outcomes, and rollback results.

## PRD coverage map

| PRD area | Tickets |
| --- | --- |
| Contracts, modes, and migration | DS-001, DS-002 |
| Flow evidence, privacy, and notable events | DS-003, DS-004 |
| Precedence, profiles, cache, fallback | DS-005 through DS-008 |
| Enforcement, rollback, audit, notifications | DS-009 through DS-011 |
| Groq opt-in and asynchronous validation | DS-012, DS-013, DS-017 |
| Web bridge and Preact screen | DS-014, DS-015 |
| Automated and live verification | DS-016 through DS-018 |
