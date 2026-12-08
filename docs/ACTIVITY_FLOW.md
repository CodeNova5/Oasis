# Activity Flow and Event Recording Contract

**Status:** Implementation reference  
**Scope:** Activity timeline, notable-event feed, and audit events promoted into that feed

## Purpose

Activity is a user-facing record of meaningful network usage and control outcomes. It is not a packet log and it is not a record of every telemetry sample. Samples update the usage charts continuously; an Activity event is added only when a detector or an approved audit-event mapping says the user has something useful to know.

A usage event is evidence, not a verdict. A spike, large background transfer, or unrecognized flow does not by itself mean the application is malicious. Detector-generated Activity events carry no verdict of their own, but a newly accepted one is the evaluation trigger for Data Saver. Activity never chooses the action and never enforces: Data Saver resolves the application against its own local rules.

## Data Flow

```text
Network capture and process attribution
  -> TopConsumers::Summary (all consumers, rates, foreground state, unresolved bytes)
  -> ActivityService::onDashboardUpdated
      -> Activity::SeriesStore (usage history; persisted to Oasis_ActivitySeries.json)
      -> Activity::Detector::observe (qualifies notable usage events)
      -> bounded Activity event feed (deduplicated, maximum 800 entries)
      -> ActivityService::notableEvent
          -> NetworkWidget::evaluateDataSaverForActivity (app-level evaluation trigger)

AuditEventStore::changed
  -> ActivityService::refreshAuditEvents
      -> selected policy/enforcement/group-membership records mapped into Activity events
```

The Activity service uses all consumers in the dashboard summary, not just the five ranked rows displayed in the dashboard. For each consumer it passes application name/path, PID, upload/download rates, foreground state, and available destination/attribution into the detector. Unresolved traffic is passed as a cumulative byte counter; the detector evaluates its growth.

Usage samples and notable events have different storage lifecycles. The time series is loaded at startup, saved every 30 seconds, and saved again at shutdown. The Activity event list is currently held in memory, capped at 800 entries, and is not restored from disk. Audit-derived events can be reconstructed from the audit store when the service starts; detector-derived usage events cannot.

## What Gets Recorded

| Category | When an event qualifies | Evidence shown / meaning |
| --- | --- | --- |
| **Spike** | Combined upload and download rate reaches both the absolute floor (512 KiB/s) and 3x the application's rolling 60-second median rate, with at least 3 qualifying samples in a rolling 5-sample window. A brief dip is tolerated. | App, timestamp, PID/path when known, destination/attribution when known, transferred volume and peak rate. Foreground spikes are labeled as a foreground surge. This means unusual-for-this-app traffic, not suspicious traffic. |
| **High bandwidth** | Rate stays at or above 2 MiB/s for 10 seconds. | App, volume, peak rate, floor, duration, and foreground state when applicable. This describes steady heavy use even when normal for the app. |
| **Background usage** | At least 16 MiB is transferred in the 5-minute window while the app is not foregrounded, and background bytes exceed foreground bytes in that window. | App, background volume, peak rate, time window, and background share. Legitimate sync or update activity can qualify. |
| **Data consumption** | At least 25 MiB warning or 50 MiB critical within 90 seconds. Checked independently of rate thresholds. There is also a machine-wide event when combined usage crosses the threshold and no individual app already explains it. | Consumed bytes, window, peak rate, warning/critical level; machine-wide events include active-app count and busiest app. Reaching critical escalates the same episode rather than creating a second unrelated warning. |
| **Unrecognized traffic** | Unresolved traffic reaches 8 MiB in a 5-minute window, and its rate rises above its own recent median by at least 128 KiB/s for 3 samples in a 5-sample window. | Unattributed volume, observation window, and up to three busy unmatched contributors. A steady unresolved trickle does not qualify. |
| **Policy action** | An audit record is `PolicyChange` or `AutomaticDecision`; an `EnforcementResult` is promoted only when its result indicates failure, partial enforcement, or stored-only behavior. | Target, outcome, reason/details, policy ID, and error information when available. Not every audit record becomes an Activity event. |
| **Respawn handled** | An audit record reports `ProcessGroupMembershipChange`. | Target and inherited-policy context from the audit reason/details. This records a policy-relevant membership/respawn outcome, not every process start. |

Thresholds above are the single set of detector defaults in `DetectorSettings`; there is no per-profile variant, so a value quoted here is the value the detector uses. The relative spike multiplier, sample sustain, baseline duration, and window lengths are intentionally kept conservative; changes to detector defaults must update this table and its tests.

## Recording Contract

Every Activity event must:

- Have a valid timestamp and a stable, non-empty ID. Duplicate IDs are ignored by `ActivityService`.
- Use one existing category, or add a new category consistently to labels, keys, filters, tones, exports, UI presentation, and tests.
- State what happened in a concise title and explain the qualifying evidence in the description or metadata. Do not infer intent or claim maliciousness from volume/rate alone.
- Include the application identity that is actually known. Keep path, PID, destination, and attribution empty/unknown when unavailable; do not guess an owner or domain.
- Preserve numeric evidence in `volumeBytes` and `peakBytesPerSecond` where applicable. Put category-specific context in `extra` as key/value evidence instead of encoding the only copy in display text.
- Avoid packet payloads and unnecessary sensitive data. Exports redact destinations by default; new metadata must follow the same privacy expectation.
- Be observational unless it is explicitly an audit-derived policy outcome. A detector event does not itself authorize a policy change.

The `Activity::Event` structure carries: ID, timestamp, category, optional severity, badge/title/description, application name/path, PID, destination, attribution, volume, peak rate, metadata, and a debug-only simulated marker. Consumption uses `warning` and `critical` severity; other event categories currently have no escalation ladder.

## Suppression and Episode Rules

The detector aims to report one useful event per episode rather than one card per sample. Current rules include:

- Spikes require 3 qualifying samples in 5 and use a 90-second cooldown; the episode state prevents repeated cards during one continuous spike.
- High bandwidth requires 10 continuous seconds and has a 15-minute category cooldown.
- Background usage has a 10-minute cooldown.
- Spike, high-bandwidth, and background events share a 15-minute cross-category cooldown to reduce duplicate descriptions of the same transfer. Consumption intentionally remains independent because it describes volume rather than rate.
- Consumption warnings are suppressed for 3 minutes, but critical escalation is not delayed. Its level resets after the rolling window falls below the warning threshold.
- Unrecognized traffic has a 5-minute cooldown and resets its qualifying window after it reports or the unresolved counter decreases.

These are detector rules, not guarantees that every underlying network flow will be visible. Sampling gaps, missing process ownership, unavailable foreground state, or absent attribution can limit what can be recorded.

## Adding or Changing an Event

1. Identify the source of truth: telemetry-derived detector evidence or an audit-log outcome. Do not create a second source for an existing fact.
2. Define a user-relevant qualification rule with explicit rate/volume/time requirements and an episode/reset rule. Include false-positive considerations, especially for background and unresolved traffic.
3. Populate the common event identity and evidence fields; retain unknowns as unknown and avoid enforcement claims.
4. Add or update detector/service tests for qualification, non-qualification, deduplication/cooldown, and important boundary cases.
5. Update category mappings, UI labels/filters, search/export behavior, and this document when the event type or visible evidence changes.
6. Decide explicitly whether persistence is required. Today, chart samples persist but detector-generated feed events do not.

## Implementation References

- `src/activity/activityservice.cpp`: telemetry intake, series persistence, audit-event mapping, event deduplication and cap.
- `src/activity/activitydetector.h` and `src/activity/activitydetector.cpp`: detection thresholds (the single source of truth), qualification logic, episode handling, and event construction.
- `src/activity/activityevent.h` and `src/activity/activityevent.cpp`: event schema, category presentation, filtering, and exports.
- `src/activity/activityseries.h`: time-series bucket and retention behavior.
- `tests/ui_tests.cpp`: Activity series and detector behavior tests.
