# Oasis: Data Control Plane

**Document type:** Product Requirements Document  
**Status:** Proposed  
**Target platform:** Windows 10 and Windows 11  
**Current implementation baseline:** v1.2.0  
**Last updated:** 2026-12-17

## 1. Product Summary

Oasis will help Windows users understand, control, and reduce laptop data consumption. It will identify which applications are consuming bandwidth; explain the likely reason for that consumption; and apply durable controls that remain effective when a process is restarted, respawned, or replaced by an updater service.

The product combines four capabilities:

1. **Observe:** measure traffic by application, process, direction, connection, and time period.
2. **Explain:** associate traffic with domains, publishers, update systems, synchronization jobs, and foreground activity.
3. **Control:** allow, block, or throttle one application, with an optional one-time expiration.
4. **Recommend:** provide transparent, actionable suggestions, with optional AI assistance for unfamiliar activity.

The central product principle is:

> Control the durable executable path, not only the current PID.

A PID is temporary. A durable network rule targets one application by its executable path and covers all traffic from that application in both inbound and outbound directions. Allow, Block, and Throttle are the only rule actions; a Throttle rule carries one rate, and a rule may have one optional expiration time. PID, publisher, service, package, application-group, port, protocol, direction, and recurring-schedule targets are not part of the durable policy model. Identity and attribution metadata are used for display, explanation, and recommendations, not as broader policy targets.

Data Saver is a separate feature. Its background automation, precedences, temporary controls, and allowances live on the Data Saver page and in its own stores; they do not create durable network policies. Legacy stored records with removed target types, actions, or schedules are preserved internally, but they are hidden from every surface and are never enforced or widened into app-wide rules.

## 2. Problem Statement

Users often see their connection become slow or their data allowance disappear without knowing why. Common causes include:

- Windows Update, Delivery Optimization, or BITS downloads.
- Browser and browser-component updates.
- OneDrive and other cloud synchronization clients.
- Game launchers and game updates.
- IDE, extension, package-manager, and developer-tool updates.
- A foreground application downloading content without an obvious indication.
- A process that is terminated but immediately relaunched by a service, task, launcher, or updater.

Existing tools frequently expose a process list or offer a firewall rule, but users still have to interpret the activity, identify the responsible service, and repeatedly react to replacement processes. Blocking everything is too disruptive; killing a PID is too temporary; and a raw IP address is not an explanation.

## 3. Goals

### 3.1 Primary goals

- Show which applications consume bandwidth in near real time.
- Track upload and download consumption accurately enough for user decisions and historical reporting.
- Identify common update, synchronization, launcher, and system-service activity.
- Apply upload and download limits that survive process restarts and connection churn.
- Apply durable controls to one executable path, never only to a PID.
- Give users a clear reason for each alert and recommendation.
- Keep Data Saver's Off and Enforce modes simple; automatic actions are conservative and explained.
- Preserve user control: every automatic action must be visible, reversible, and logged.
- Operate locally by default and avoid collecting packet payloads.

### 3.2 Secondary goals

- Attribute destinations using passive DNS and TLS SNI metadata when available.
- Explain uncertainty when attribution is inferred rather than confirmed.
- Offer optional AI-generated explanations and recommendations from structured metadata.
- Support an optional one-time expiration for a temporary rule; recurring schedules are not part of the model.
- Show each stored rule's application path, action, throttle rate where relevant, optional expiration, enabled state, and verification state.
- Provide an auditable history of detections, recommendations, actions, and outcomes.

## 4. Non-goals

The following are explicitly outside the first product release of this direction:

- Deep packet inspection of application payloads.
- Decrypting HTTPS, QUIC, VPN, or TLS traffic.
- Guaranteeing attribution for every kernel-owned, encrypted, tunneled, or off-device flow.
- Automatically changing application settings without user approval.
- Automatically terminating processes as the default response.
- Replacing Windows Defender Firewall, Windows Update, or the Windows Task Scheduler.
- Acting as a general antivirus, intrusion-prevention system, or content filter.
- Sending raw packet payloads, browsing content, or complete local histories to a remote AI service.

## 5. Existing Capability Baseline

The current application already provides a substantial foundation:

| Area | Current capability |
| --- | --- |
| Observation | Raw-socket IPv4/IPv6 capture, packet parsing, PID resolution, upload/download direction, per-process tree view |
| Usage | Per-application daily history, JSON persistence, CSV export, session totals |
| Firewall | Windows Firewall COM integration, allow/block rules, lockdown mode, import/export |
| Upload shaping | Windows QoS policy through a worker thread |
| Download shaping | WinDivert-based inbound pacing with per-executable policies |
| Data Saver | Detection threshold, exemptions, process categories, automatic throttling for known candidates |
| Process context | Executable path resolution and multi-service `svchost.exe` display |
| Notifications | Tray notifications, status messages, detection table, action results |
| Runtime | Administrator manifest, persistent settings, Windows-native Qt application |

The current baseline should be preserved while the new identity, attribution, policy, and recommendation layers are introduced.

## 6. Users and Use Cases

### 6.1 Data allowance user

The user wants to know what consumed a large portion of a monthly data allowance and temporarily limit background updates without disabling important applications permanently.

### 6.2 Laptop power user

The user wants a quick explanation when the network becomes busy and wants one-click controls for a browser, sync client, launcher, or updater.

### 6.3 Developer

The user wants to distinguish an IDE update, extension download, package manager, Docker image pull, and source-control operation, then set a temporary limit with an expiration for the applications that perform them.

### 6.4 Gamer or media user

The user wants to limit a launcher or updater during a game or video call, without permanently blocking it, by using throttle rules or a temporary rule with an expiration.

### 6.5 Privacy-conscious user

The user wants local visibility and control without payload inspection or mandatory cloud analytics.

## 7. Product Principles

- **Local first:** observation, policy evaluation, and enforcement work without an internet AI service.
- **Explain before acting:** an automatic action must have a reason, confidence, and reversal path.
- **Durable policy over PID reaction:** target the executable path. Publisher, service, package, and process evidence inform attribution only and are not policy targets.
- **Least disruption:** prefer throttle before block; support a one-time expiration for temporary rules.
- **Honest attribution:** distinguish confirmed, inferred, and unknown information.
- **Fail visible:** partial enforcement, missing WinDivert, permission failures, missing firewall rules, rate mismatches, and stale rules must be surfaced.
- **No silent policy drift:** rules must show their application path, action, rate where relevant, optional expiration, enabled state, and verification state. Legacy stored records must stay hidden and unenforced.
- **Privacy by default:** retain metadata needed for decisions, not payload content.

## 8. Functional Requirements

### FR-1: Traffic observation

The system shall:

- Capture and aggregate traffic by direction, process, executable path, PID, connection, protocol, and time window.
- Continue supporting IPv4 and IPv6.
- Preserve current upload/download shaping and measurement behavior.
- Mark observations that cannot be confidently assigned to a process.
- Avoid treating a missing process mapping as zero traffic.
- Expose sampling intervals, capture limitations, and dropped/unknown traffic to diagnostics.

### FR-2: Durable application identity

The system shall derive a stable identity from available evidence:

- Canonical executable path.
- File version metadata, product name, and original filename.
- Authenticode signer and publisher where available.
- Windows service name and display name.
- Package or AppX identity where available.
- Process parent and child relationships.
- Hash or version fingerprint when path alone is insufficient.

The identity resolver shall record confidence and resolution failures. Durable policy matching shall support only the exact executable-path application target; publisher, service, package, and group identity attributes are display and attribution evidence, never policy targets.

### FR-3: Process lineage and respawn handling

The system shall track parent and child process relationships and detect when a process is replaced or respawned. This evidence explains attribution and helps re-evaluate a path rule when a new process starts at the same executable path.

Process relationships are not policy scopes. There are no user-created application groups, and a rule for one executable path never expands to helper processes or updater services that run at different paths. When a replacement runs from a different path, the UI shall explain that it is not covered by the existing rule and that only a rule for the new application path would cover it.

### FR-4: Domain attribution

The system shall optionally collect metadata from:

- DNS request and response observations.
- TLS ClientHello SNI when visible.
- QUIC Initial metadata when safely parseable.
- Reverse lookup only when explicitly enabled, because reverse DNS is not authoritative attribution.

Each destination record shall include:

- Domain or IP.
- Source of attribution.
- First and last seen times.
- Associated process or application.
- Confidence: confirmed, strong inference, weak inference, or unknown.

The system shall handle encrypted DNS, TLS ECH, direct-IP connections, VPNs, and missing metadata without claiming certainty.

### FR-5: Activity classification

The system shall classify activity using local rules and metadata, including:

- Windows Update and Delivery Optimization.
- BITS and related services.
- Browser updates.
- Cloud synchronization.
- Game launchers and game updates.
- IDE and developer-tool updates.
- Package managers and container image downloads.
- Real-time communication: meetings, voice, and chat clients.
- Remote access sessions.
- Media streaming: music and video playback clients.
- Antivirus and endpoint security definition updates.
- Foreground application downloads.
- Unknown or unclassified activity.

Every classification shall include evidence and confidence. Rules shall be versioned and updateable without changing enforcement code.

#### Bundled catalog coverage

The bundled catalog (`src/attribution/endpointcatalog.cpp`) compares publisher and product strings case-insensitively by substring, executable names case-insensitively by base name, and domains either exactly or by a leading `*.` wildcard that does not match the bare suffix. A rule matches only when every criterion it carries matches; the most specific rule wins, and a process, signer, or service match outranks a destination-only match. The recommendation each category feeds is stated with it: Windows Update, background transfer, browser updates, package managers, and security throttle; cloud sync review; game launchers throttle; developer tools and unknown activity review; browsing, communication, remote access, media, and foreground downloads take no action.

**Windows Update (3 rules).** The `wuauserv` and `dosvc` services plus the known delivery endpoints (`*.windowsupdate.com`, `*.delivery.mp.microsoft.com`, `*.windowsupdate.microsoft.com`). Recommendation: throttle.

**Background transfer (1 rule).** The BITS service. BITS carries downloads for many applications, so a transfer it performs is labelled background transfer whatever queued it. Recommendation: throttle.

**Browser updates (4 rules).** The Google, Microsoft Edge, and Brave updaters by signer and product, plus `update.googleapis.com` as a destination. Recommendation: throttle. A browser update stays an update when its executable is renamed.

**Browser (4 rules).** Chrome, Edge, Brave, and Firefox by executable. Without these rules every page load and download was unattributed, since the earlier browser rules matched only update binaries. Recommendation: no action. The streaming CDN rules rank below this process match, so watching a service in a browser still reads Browser.

**Cloud sync (10 rules).** OneDrive and iCloud by signer and product, with iCloud's four components matched by executable as a fallback for incomplete version metadata; Dropbox and Google Drive by executable; Box by endpoint (`*.box.com`, `*.boxcloud.com`); and Norton's signer, because Norton 360's cloud backup is the bulk transfer that signer produces. Recommendation: review or throttle. Box is matched by endpoint because a publisher substring of "box" would also match "Dropbox, Inc."

**Game launchers (9 rules).** Steam, Epic Games, Battle.net, Origin, the EA app, Ubisoft Connect, and GOG Galaxy by executable, plus the EA background service and GOG Galaxy service executables that do the downloading. Launchers are matched by executable rather than publisher, since the same publishers sign the games themselves, which are not launcher traffic. Recommendation: throttle or block temporarily with an expiration.

**Developer tools (6 rules).** Visual Studio Code, Visual Studio (`devenv.exe`), JetBrains IDEs by signer, Docker registries (`*.docker.io`, `*.docker.com`), and git through both `git.exe` and its `git-remote-https.exe` transport. Docker and git are matched by endpoint or transport because the transfer runs in a helper process. Recommendation: review settings.

**Package managers (4 rules).** The npm registry, PyPI (`pypi.org`, `files.pythonhosted.org`), NuGet, and winget package sources. These match the feed rather than a process because the transfer belongs to a generic runtime — pip's `python.exe`, dotnet's MSBuild, winget's `WindowsPackageManagerServer.exe`. Recommendation: throttle.

**Communication (9 rules).** Microsoft Teams by signer and product, which covers both classic `Teams.exe` and the newer `ms-teams.exe`; Zoom, Slack, WhatsApp, Telegram, and Signal by executable; Discord across its stable, PTB, and Canary channels, each of which installs a different executable. Recommendation: no action, because a call is real time — limiting it drops audio instead of freeing background bandwidth.

**Remote access (5 rules).** The Remote Desktop client (`mstsc.exe`) and the `TermService` service, which carries the bytes of a session hosted on this machine; TeamViewer's client and service executables; AnyDesk. Recommendation: no action. Hosted remote-desktop traffic that reaches the kernel's connection tracking without a user-mode owning process can still land in the system bucket rather than `Remote access`.

**Media (45 rules).** Recommendation: no action, because playback is real time — limiting a stream breaks it instead of reclaiming background bandwidth.

- Streaming clients: Spotify, Netflix, Prime Video, Disney+, Hulu, HBO Max, Apple TV, Twitch, Crunchyroll.
- Music: Amazon Music, TIDAL, Deezer, iTunes, Winamp, foobar2000, MusicBee, Groove Music.
- Local players that also stream from network shares or home servers: VLC, mpv, Kodi, Media Player Classic (HC and BE), PotPlayer, Windows Media Player (legacy and current), Jellyfin, Plex, Plexamp, Plex Media Server.
- Streaming CDNs: Netflix, Twitch, Prime Video, YouTube, Spotify, SoundCloud, Deezer, TIDAL, Vimeo, Hulu, HBO Max, Crunchyroll, Plex remote. Spotify and Prime Video each serve media from two hosts, which one rule covers.

CDN rules are destination-only evidence and rank below a process match. Image hosts inside those CDNs (Spotify artwork, Hulu thumbnails) are named by the same rules, so a media client's artwork fetches carry the streaming label too.

**Security (31 rules).** Recommendation: throttle, since definition and engine updates care about completion rather than latency.

- Microsoft Defender: the `WinDefend` service, the antivirus engine, the definition updater, and the network inspection service.
- Third-party suites by executable: Kaspersky, ESET, Malwarebytes, Avast, AVG, Avira, Bitdefender, McAfee, Norton, Trend Micro, Sophos, ClamAV, CrowdStrike, SentinelOne.
- The same vendors by signer, so engine and update helpers that ship under other names still classify.

Two limits are deliberate. Defender's definition downloads normally ride the Windows Update stack, so those bytes can keep that category instead of Security. Norton's signer is catalogued as cloud sync rather than security, because the bulk transfer it produces is Norton 360 cloud backup; its application executable stays Security.

**Foreground downloads and unknown activity.** Neither is a catalog rule. A foreground session with a sustained rate becomes `Foreground download` as a weak inference only when no rule matches, and it takes no action. Anything still unmatched stays `Unknown`, recommends reviewing settings, and keeps the manual app-path rule target — the executable path — so an unclassified application can still be acted on.

### FR-6: Policy evaluation

The durable policy engine shall evaluate stored app-path rules and their current state:

- Executable path target, action, throttle rate, enabled switch, and optional one-time expiration.
- Current rate and cumulative usage when deciding whether a rule remains useful.
- Foreground/background state, activity classification, and confidence as evidence for recommendations.
- Current network profile and adapter.
- User exemptions and manual overrides.
- Existing firewall and throttle state, including whether required channels are present and attributed.

Durable rule outcomes are Allow, Block, Throttle, or no rule. Data Saver separately evaluates its own automation decisions for temporary allow, notify, notify-then-continue, throttle, or block actions on its own page; those decisions are not durable rules, do not create recurring schedules, and are not Ask rules.

### FR-7: Throttling and blocking

The system shall support:

- Both-direction shaping at one rate per Throttle rule (upload QoS and download WinDivert).
- Temporary limits with one optional expiration.
- Persistent limits when no expiration is set.
- Firewall block, firewall allow, and restore.
- Application-path enforcement for current and future instances at that path.

Recurring schedules, separate upload/download rates on one rule, and selectable direction are not part of the durable policy model.

The UI shall distinguish upload enforcement, download enforcement, and partial enforcement. If one channel fails, the user must see which channel remains active.

### FR-8: Respawn and replacement handling

The system shall detect when a process is replaced or respawned and re-evaluate the app-path rule for that executable. It shall not rely on killing a PID as the primary control mechanism.

When a replacement runs from a different executable path, the UI shall explain that the existing rule does not cover it. There is no publisher, service, or group broadening to inherit; the user can create a rule for the new application path.

### FR-9: Notifications

Notifications shall support:

- Sustained usage alerts.
- New high-consumption application alerts.
- Automatic throttle or block results.
- Partial or failed enforcement.
- Policy expiration.
- Process replacement or respawn at a different path that is no longer covered.
- Attribution changes or low-confidence classification.

Notifications shall be deduplicated and rate-limited. Each notification must provide an action path to inspect, throttle, block, exempt, or dismiss. Data Saver notices stay on the Data Saver page and follow their own contract.

### FR-10: Recommendations and AI assistance

The system shall provide deterministic local recommendations for common cases before optional AI assistance is used.

Recommendations shall include:

- What was observed.
- Why the activity is likely occurring.
- What action is suggested.
- Expected effect.
- Confidence and evidence.
- Reversal instructions.

Optional AI assistance may summarize structured metadata and propose actions, but it shall not silently apply policies. The user must approve an AI-proposed enforcement action. A recommendation can propose only a canonical app-path rule (Allow, Block, or Throttle) with an optional expiration.

### FR-11: Audit and history

The system shall persist an audit event for:

- Detection.
- Classification.
- Recommendation.
- User decision.
- Automatic decision.
- Enforcement request.
- Enforcement result.
- Policy change.
- Process replacement or respawn.

Audit records shall include timestamps, target, action, reason, result, and relevant error information. Payload content shall not be stored.

### FR-12: Import, export, and recovery

Users shall be able to export and import canonical app-path policies as versioned JSON. Import shall accept only canonical version-2 records, normalize paths, refuse legacy or removed forms instead of widening them, and require explicit user action before replacing an existing policy.

At startup, the application shall verify persisted Windows QoS and firewall state and reconcile stale or missing enforcement records for canonical policies only. Legacy stored records are preserved verbatim and never reconciled, shown, or enforced.

## 9. User Experience Requirements

### 9.1 Dashboard

The main dashboard shall show:

- Current download and upload rates.
- Top consumers by current rate and session bytes.
- Active automatic controls.
- Unknown or unresolved traffic.
- A compact notification/action queue.

### 9.2 Application detail

An application detail view shall show:

- Identity and publisher evidence (display and attribution only, not rule targets).
- Current and historical usage.
- Process lineage and respawn evidence.
- Domains and destinations.
- Current app-path rule and enforcement channels.
- Recent audit events.
- Recommended actions.

### 9.3 Policy editor

The policy editor shall target one application by executable path and make that target explicit. It shall show the canonical fields only:

- Executable path.
- Action: Allow, Block, or Throttle.
- Throttle rate when the action is Throttle.
- Optional one-time expiration.
- Enabled switch.
- Effect: all traffic from this application, both inbound and outbound.

Direction, recurring schedules, PID, publisher, service, package, group, port, and protocol are not rule options. Legacy stored records are hidden from the editor and are never broadened into app-wide rules.

### 9.4 Confidence and limitations

The interface shall use plain labels such as `Confirmed`, `Likely`, `Possible`, and `Unknown`. It shall not present a domain or activity classification as fact when only an IP or partial handshake was observed.

### 9.5 Rules page

The React Rules page shall be a read-only view of stored canonical app-path policies. It shall show:

- Application identity, executable name, and full executable path.
- Action (Allow, Block, or Throttle) and the effect; Throttle rules show their rate.
- Optional expiration and the enabled/disabled status.
- Verification state: `Verified`, `Unresolved`, `Failed`, or `Inactive`, with the reason when not verified.

It shall expose no create, edit, enable, disable, or apply control. Changing rules requires the native Oasis policy dialogs. Legacy stored records and Data Saver decisions or allowances shall not appear on this page.

## 10. Technical Architecture

The proposed architecture adds layers around the existing implementation:

```text
Capture sources
  raw sockets | connection tables | DNS metadata | TLS/QUIC metadata | Windows APIs
        |
Observation normalizer
        |
Identity resolver (evidence and display only)
  path | signer | service | process lineage | package metadata
        |
Attribution and classification
  domains | endpoints | local rules | confidence | evidence
        |
Durable policy engine (app-path rules)
  target path | Allow/Block/Throttle | rate | one-time expiration | enabled
        |
Data Saver (separate page and stores)
  its own temporary automation decisions, precedence, and allowances
        |
Enforcement coordinator
  Windows Firewall | Windows QoS | WinDivert | reconciliation/watchdog
        |
UI, notifications, history, audit, optional AI assistant
```

### 10.1 Suggested new modules

- `src/identity/applicationidentity.*`
- `src/identity/processlineage.*`
- `src/identity/publisherresolver.*`
- `src/attribution/dnsobserver.*`
- `src/attribution/tlsobserver.*`
- `src/attribution/endpointcatalog.*`
- `src/network/policy.*` and `src/network/policyscope.*`
- `src/network/policyschedule.*` (one-time expiration only)
- `src/network/enforcementcoordinator.*`
- `src/network/policyreconcile.*` and `src/network/rulesview.*`
- `src/network/auditeventstore.*`
- `src/attribution/recommendationengine.*`
- `src/attribution/aiprovider.*`
- Data Saver modules remain separate under `src/network/datasaver*` and the Data Saver React page.

Existing modules such as `BandwidthGuard`, `ThrottlePolicyManager`, `FirewallManager`, and `NetworkMonitor` should remain reusable enforcement and observation components rather than being replaced wholesale.

## 11. Data Model

### Application identity

```text
ApplicationIdentity
  id
  displayName
  executablePaths[]
  publisher
  signerStatus
  productName
  packageFamilyName
  services[]
  processNames[]
  fingerprints[]
  confidence
```

### Activity observation

```text
ActivityObservation
  timestamp
  identityId
  pid
  direction
  bytes
  protocol
  localEndpoint
  remoteEndpoint
  domain
  attributionSource
  classification
  confidence
```

### Policy (schema version 2)

```text
NetworkPolicy
  id
  targetId            // one executable path; covers all traffic from that app
  action              // Allow | Block | Throttle
  rateBitsPerSecond   // Throttle only; one rate for both directions
  expiration          // optional one-time expiration; no recurring schedule
  source              // restore boundary: user, automatic, system, AI, ...
  enabled
  description
```

A stored record that uses a removed field (`scope`, `direction`, `schedule`), a removed action, or a missing executable path is a legacy record. `PolicyStore` preserves it verbatim, hides it from canonical reads, and never widens or enforces it. The Rules page reports canonical rules only, with verification states derived from the live firewall and throttle channels.

## 12. Privacy and Security Requirements

- Do not capture or persist packet payloads.
- Store only metadata required for attribution, policy, history, and diagnostics.
- Make DNS and TLS metadata collection visible and configurable.
- Make remote AI opt-in and disabled by default.
- Redact or hash sensitive destination data in exported diagnostics unless the user chooses otherwise.
- Validate all imported policies and endpoint catalogs.
- Restrict enforcement operations to the elevated process and validate paths before applying rules.
- Clearly show when the app lacks WinDivert, administrator access, or a required Windows capability.
- Do not weaken Windows Firewall protections outside explicitly requested policies.

## 13. Success Metrics

The first release of this product direction is successful when:

- At least 95% of common test scenarios identify the correct executable path.
- At least 90% of known updater/sync scenarios receive the correct category or a clearly marked likely category.
- An app-path throttle remains effective after the original PID exits and a replacement instance starts at the same path.
- Users can determine the top consumer and take an action in under 30 seconds.
- Automatic actions have a visible explanation and reversible policy record in 100% of tested cases.
- No raw payload data is stored by default.
- Missing attribution never causes the UI to claim certainty.
- Enforcement failures are visible and actionable.

## 14. Rollout Plan

### Phase 1: Durable identity and app-path policy foundation

Add canonical single-executable-path policies, optional one-time expiration, audit events, verification, and reconciliation while preserving Data Saver as a separate feature.

### Phase 2: Better attribution

Add DNS, TLS SNI, endpoint catalogs, confidence scoring, and activity explanations.

### Phase 3: Resilient enforcement and verification

Add temporary one-time expiration, watchdog verification, replacement-process handling, and the read-only Rules page with verified/unresolved/failed/inactive states.

### Phase 4: Recommendations and optional AI

Add deterministic recommendations, structured AI context, user approval, provider settings, and feedback capture.

### Phase 5: Hardening and release

Run Windows 10/11 compatibility testing, VPN and DNS-encryption testing, bandwidth accuracy tests, recovery tests, security review, and documentation updates.

## 15. Risks and Mitigations

| Risk | Mitigation |
| --- | --- |
| Raw sockets cannot observe every flow | Combine capture with Windows connection tables and label unknown traffic honestly |
| TLS SNI or DNS is hidden | Use confidence levels and retain IP/protocol evidence without false attribution |
| VPN or proxy hides the final destination | Attribute to the tunnel process and show the limitation |
| WinDivert is missing or unavailable | Keep upload and firewall controls independent; show partial enforcement |
| Updaters change executable paths | Reconcile the app-path rule and explain when a replacement runs from a different path; there is no publisher/service/group widening |
| Broad policies disrupt important work | Require explicit application-path confirmation, prefer throttle, support one-time expiration and emergency restore |
| Remote AI leaks sensitive metadata | Local recommendations first; explicit opt-in, redaction, and provider controls |
| Policy state diverges from Windows | Startup verification, periodic reconciliation, and audit events |

## 16. Acceptance Criteria for the Product Direction

The product direction is ready for general release when a test machine can demonstrate all of the following:

1. A known updater is detected, identified, and explained.
2. The updater is throttled without terminating it.
3. The updater spawns a replacement process and remains controlled.
4. Data Saver Off mode does not automatically throttle; Data Saver stays separate from durable app-path rules.
5. A user can apply a canonical app-path rule (Allow, Block, or Throttle) with an optional one-time expiration; it covers both inbound and outbound traffic.
6. A user can restore all automatic controls from one place.
6a. The Rules page shows verified, unresolved, failed, and inactive states accurately, and has no edit or apply controls.
7. DNS and visible TLS metadata improve attribution without payload capture.
8. Hidden or unavailable metadata is shown as unknown or inferred.
9. A notification links to the relevant application detail and policy action.
10. Every automatic action and enforcement result is present in the audit history.
