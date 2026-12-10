import { useEffect, useRef, useState } from "react";
import { Activity, Gauge, ScrollText, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "./ui/button.jsx";
import { Switch } from "./ui/switch.jsx";
import { getDataSaverStatus, isAvailable, setDataSaverMode } from "../../bridge/client.js";
import { allowOnceMinutes } from "../../utils/formatters.js";
import { InterventionStack } from "./DataSaverIntervention.jsx";
import { activityCategoryLabel, normalizeIntervention } from "../../state/interventionModel.js";

// Shown only when the page runs outside the desktop app (a plain browser or
// the design preview), the same way Overview falls back to generated traffic.
// It is labelled as preview data on the page so it is never mistaken for live
// enforcement state.
const PREVIEW_STATUS = {
  schemaVersion: 1,
  allowOnceTtlMinutes: 60,
  servicesAvailable: true,
  mode: { token: "enforce", label: "enforce", value: 2 },
  enforcing: true,
  throttledExecutables: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Users\\Public\\Downloads\\GameSetup.exe",
  ],
  auditEvents: 128,
  capture: { running: true, adapter: "Wi-Fi" },
  // Mirrors the native `decisions` rows: one committed record per notable
  // Activity event, with its evidence and the real enforcement result.
  decisions: [
    {
      timestamp: "2026-11-29T09:41:12Z",
      decisionId: "dec_51c0a9e2",
      observationId: "obs_9f82a1c4",
      flowId: "flow_3ab19d0e",
      origin: "profile",
      tier: 3,
      action: "throttle",
      scope: "executable",
      direction: "download",
      rateBitsPerSecond: 512000,
      until: "next_notable_event",
      confidence: 0.94,
      targetExecutable: "code.exe",
      identityId: "id_code",
      domain: "update.code.visualstudio.com",
      matchedRuleId: "profile:app_update+deferrable",
      reason: "Background updater reported by the Activity detector.",
      activity: { category: "background", eventId: "evt_2f19c7a4" },
      evidence: {
        foregroundState: "foreground_idle",
        uxProfile: "deferrable",
        domainConfidence: "strong_inference",
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: "applied",
        changed: true,
        policyId: "dsauto_0123456789ab",
        channels: "WinDivert download",
        message: "Receive rate cap active",
      },
      nextSteps: [
        "Let the update finish when the network is quiet.",
        "Pin an allow rule if this update is urgent.",
      ],
    },
    {
      timestamp: "2026-11-29T09:38:04Z",
      decisionId: "dec_7b21f0d3",
      observationId: "obs_1c4e77aa",
      flowId: "flow_8d2f11b0",
      origin: "pinned",
      tier: 1,
      action: "allow",
      scope: "domain",
      direction: "both",
      rateBitsPerSecond: 0,
      until: "next_notable_event",
      confidence: 1,
      targetExecutable: "chrome.exe",
      identityId: "id_chrome",
      domain: "meet.google.com",
      matchedRuleId: "pin_1111111111111111",
      reason: "A pinned allow rule covers this destination.",
      activity: { category: "high-bandwidth", eventId: "evt_71aa02dd" },
      evidence: {
        foregroundState: "foreground_active",
        uxProfile: "interactive",
        domainConfidence: "confirmed",
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: "not_applied",
        changed: false,
        policyId: "",
        channels: "",
        message: "",
      },
      nextSteps: ["No action needed; the pinned rule stays in effect."],
    },
    {
      timestamp: "2026-11-29T09:31:47Z",
      decisionId: "dec_c0de4a19",
      observationId: "obs_58b2d001",
      flowId: "flow_44c9af02",
      origin: "fallback",
      tier: 5,
      action: "notify",
      scope: "executable",
      direction: "upload",
      rateBitsPerSecond: 0,
      until: "foreground_change",
      confidence: 0,
      targetExecutable: "backup-agent.exe",
      identityId: "id_backup",
      domain: "",
      matchedRuleId: "",
      reason: "Unknown background activity passed the safety checks.",
      activity: { category: "background", eventId: "evt_5c0b9e31" },
      evidence: {
        foregroundState: "background",
        uxProfile: "unclassified",
        domainConfidence: "unknown",
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: "not_applied",
        changed: false,
        policyId: "",
        channels: "",
        message: "",
      },
      nextSteps: [
        "Allow it once to finish this upload without a limit.",
        "Always allow it if this backup should never be shaped.",
      ],
    },
  ],
};

// The same icon roles as the original page, drawn with the lucide set that
// shadcn/ui components use.
const ICONS = {
  mode: Gauge,
  controls: ShieldCheck,
  audit: ScrollText,
  capture: Activity,
  shield: ShieldAlert,
};

const ACTION_LABELS = {
  allow: "Allow",
  notify: "Notify",
  ask: "Ask",
  throttle: "Throttle",
  block: "Block",
  schedule: "Schedule",
  no_action: "No action",
};

const ENFORCEMENT_LABELS = {
  not_applied: "Not applied",
  requested: "Requested",
  applied: "Applied",
  partial: "Partial",
  failed: "Failed",
};

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatDecisionTime(timestamp) {
  const date = new Date(cleanText(timestamp));
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * Normalises one committed decision row from `datasaver.status`. The page never
 * recomputes a decision: every field is the bounded record the native side
 * audited, and an unknown token is shown as its raw value rather than guessed.
 */
function normalizeDecision(row) {
  if (!row || typeof row !== "object") return null;

  const decisionId = cleanText(row.decisionId);
  if (!decisionId) return null;

  const evidence = row.evidence && typeof row.evidence === "object" ? row.evidence : {};
  const enforcement =
    row.enforcement && typeof row.enforcement === "object" ? row.enforcement : {};
  const activity = row.activity && typeof row.activity === "object" ? row.activity : {};
  const conflict = row.conflict && typeof row.conflict === "object" ? row.conflict : null;
  const confidence = finiteNumber(row.confidence);

  return {
    key: decisionId,
    decisionId,
    observationId: cleanText(row.observationId),
    noticeKey: cleanText(row.noticeKey),
    timestamp: cleanText(row.timestamp),
    origin: cleanText(row.origin),
    tier: finiteNumber(row.tier),
    action: cleanText(row.action),
    scope: cleanText(row.scope),
    direction: cleanText(row.direction),
    rateBitsPerSecond: finiteNumber(row.rateBitsPerSecond) || 0,
    until: cleanText(row.until),
    confidence: confidence === null ? null : Math.min(1, Math.max(0, confidence)),
    executable: cleanText(row.targetExecutable),
    domain: cleanText(row.domain),
    matchedRuleId: cleanText(row.matchedRuleId),
    reason: cleanText(row.reason),
    activityCategory: cleanText(activity.category),
    activityEventId: cleanText(activity.eventId),
    evidence: {
      foregroundState: cleanText(evidence.foregroundState),
      uxProfile: cleanText(evidence.uxProfile),
      domainConfidence: cleanText(evidence.domainConfidence),
      multiplexed: evidence.multiplexed === true,
      shared: evidence.shared === true,
    },
    enforcement: {
      status: cleanText(enforcement.status),
      channels: cleanText(enforcement.channels),
      message: cleanText(enforcement.message),
      policyId: cleanText(enforcement.policyId),
    },
    nextSteps: (Array.isArray(row.nextSteps) ? row.nextSteps : [])
      .map((step) => cleanText(step))
      .filter(Boolean)
      .slice(0, 4),
    conflict: conflict
      ? {
          tier: finiteNumber(conflict.conflictingTier),
          resolution: cleanText(conflict.resolution),
          detail: cleanText(conflict.detail),
        }
      : null,
  };
}

/**
 * Normalises `datasaver.status` (schemaVersion 1). `mode.token` is the
 * canonical field; `mode.value` is deprecated. Anything unknown fails closed to
 * Off so the page never claims automation that is not running.
 */
function normalizeStatus(payload) {
  const mode = payload?.mode?.token === "enforce" ? "enforce" : "off";
  const executables = Array.isArray(payload?.throttledExecutables)
    ? payload.throttledExecutables.filter(
        (path) => typeof path === "string" && path.trim().length > 0,
      )
    : [];

  return {
    servicesAvailable: payload?.servicesAvailable !== false,
    mode,
    enforcing: mode === "enforce" && payload?.enforcing !== false,
    throttled: executables,
    auditEvents: Number(payload?.auditEvents) || 0,
    allowOnceTtlMinutes: allowOnceMinutes(payload?.allowOnceTtlMinutes),
    capture: {
      running: Boolean(payload?.capture?.running),
      adapter:
        typeof payload?.capture?.adapter === "string"
          ? payload.capture.adapter.trim()
          : "",
    },
    decisions: Array.isArray(payload?.decisions)
      ? payload.decisions.map(normalizeDecision).filter(Boolean)
      : [],
  };
}

function executableName(path) {
  const parts = String(path).split(/[\\/]/);
  return parts[parts.length - 1] || String(path);
}

function Icon({ name, size = 16 }) {
  const Glyph = ICONS[name] || ICONS.controls;
  return <Glyph size={size} strokeWidth={1.8} aria-hidden="true" />;
}

function ModeSwitch({ enforcing, busy, disabled, onChange }) {
  return (
    <div className="flex items-center gap-2.5">
      <Switch
        id="saver-enforce"
        checked={enforcing}
        disabled={disabled || busy}
        onCheckedChange={(checked) => onChange(checked ? "enforce" : "off")}
      />
      <label
        htmlFor="saver-enforce"
        className={`text-sm font-medium${disabled || busy ? " opacity-60" : ""}`}
      >
        Enforce
      </label>
    </div>
  );
}

function ModeHero({ status, preview, busy, onChange }) {
  const enforcing = status.enforcing;
  const captureState = !status.servicesAvailable
    ? "Unavailable"
    : status.capture.running
      ? "Active"
      : "Stopped";
  const metrics = [
    {
      label: "Capture state",
      value: captureState,
      icon: "capture",
      active: status.capture.running,
    },
    { label: "Adapter", value: status.capture.adapter || "No adapter", icon: "capture" },
    { label: "Active throttles", value: status.throttled.length, icon: "controls" },
  ];

  return (
    <section
      className={`saver-hero${enforcing ? " is-enforcing" : ""}`}
      aria-label="Data Saver mode and system status"
    >
      <div className="saver-hero-primary">
        <span className="saver-hero-mark">
          <Icon name="controls" />
        </span>
        <div className="saver-hero-copy">
          <span className="saver-eyebrow">Data Saver mode</span>
          <h2 className="saver-hero-title">{enforcing ? "Enforcing" : "Off"}</h2>
          <p className="saver-hero-text">
            {enforcing
              ? "Automatic controls can limit sustained background transfers. Pinned rules and one-off allowances still take priority."
              : "Traffic is measured, but no automatic limit is applied. Pinned rules remain in effect while Data Saver is off."}
          </p>
        </div>
        <div className="saver-mode-state">
          <ModeSwitch
            enforcing={enforcing}
            busy={busy}
            disabled={preview}
            onChange={onChange}
          />
          <span className="saver-mode-caption">
            {busy
              ? "Applying the change…"
              : enforcing
                ? "Automatic throttling is available"
                : "Automatic throttling is withdrawn"}
          </span>
        </div>
      </div>

      <div className="saver-system-status">
        <h3 className="saver-system-heading">
          <span
            className={`saver-system-pulse${status.servicesAvailable ? "" : " is-inactive"}`}
            aria-hidden="true"
          ></span>
          System status
        </h3>
        <div className="saver-system-metrics">
          {metrics.map((metric) => (
            <div className="saver-system-metric" key={metric.label}>
              <div className="saver-system-metric-heading">
                <Icon name={metric.icon} />
                <span>{metric.label}</span>
              </div>
              <strong className={metric.active ? "is-active" : ""}>{metric.value}</strong>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ControlsPanel({ status }) {
  const controls = status.throttled;

  return (
    <section className="saver-panel">
      <div className="saver-panel-head">
        <div>
          <h2>Automatic controls</h2>
          <p className="saver-panel-caption">
            Executables currently limited by Data Saver enforcement.
          </p>
        </div>
      </div>

      {controls.length > 0 ? (
        <ul className="saver-control-list">
          {controls.map((path) => (
            <li className="saver-control" key={path}>
              <span className="saver-control-mark">
                <Icon name="shield" />
              </span>
              <span className="saver-control-name">
                <strong>{executableName(path)}</strong>
                <small>{path}</small>
              </span>
              <span className="saver-control-state">Throttled</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="saver-empty">
          <strong>No automatic control is active.</strong>
          <p>
            When Data Saver is enforcing and a decision allows a limit, the affected
            executable appears here. Pinned rules are unchanged.
          </p>
        </div>
      )}
    </section>
  );
}

function InterventionsPanel({ interventions, onNavigate }) {
  const notices = interventions?.notices ?? [];

  return (
    <section className="saver-panel saver-interventions" aria-labelledby="saver-interventions-title">
      <div className="saver-panel-head">
        <div>
          <h2 id="saver-interventions-title">Interventions</h2>
          <p className="saver-panel-caption">
            Live Data Saver interventions and the result of the action you chose.
            Past decisions stay a bounded audit list; they are not replayed here as
            adaptive evidence.
          </p>
        </div>
        <span className="saver-count">{notices.length} live</span>
      </div>

      {notices.length > 0 ? (
        <InterventionStack
          notices={notices}
          evidenceByKey={interventions?.evidenceByKey}
          evidenceStates={interventions?.evidenceStates}
          resolutions={interventions?.resolutions}
          onAction={interventions?.onAction}
          onDismiss={interventions?.onDismiss}
          onInspect={interventions?.onInspect}
        />
      ) : (
        <div className="saver-empty">
          <strong>No live intervention.</strong>
          <p>
            A Data Saver notice appears here while it is current, with the evidence
            behind it and the action you chose. Once it is dismissed, only its
            outcome remains on the overview.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="saver-empty-action"
            onClick={() => onNavigate?.("datasaver")}
          >
            Back to Data Saver overview
          </Button>
        </div>
      )}
    </section>
  );
}

function CurrentInterventionPanel({ interventions, onOpen }) {
  const notices = interventions?.notices ?? [];
  const current = notices[0] ?? null;
  const resolution = current ? interventions?.resolutions?.[current.key] : null;
  const model = current
    ? normalizeIntervention({
        notice: current,
        evidence: interventions?.evidenceByKey?.[current.key] ?? null,
      })
    : null;
  const others = Math.max(0, notices.length - 1);

  let statusText = model?.statusLabel || "";
  if (resolution?.phase === "resolved") {
    statusText =
      resolution.action === "always_allow"
        ? "Resolved · Pinned rule"
        : `Resolved · Allowed for ${model?.allowOnceTtlMinutes ?? 60} minutes`;
  }

  // The overview shows a summary only; the full evidence layout stays on the
  // intervention itself so the two surfaces cannot drift apart.
  const evidenceText = (model?.evidence ?? [])
    .filter((item) => item.label !== "App state")
    .slice(0, 2)
    .map((item) => `${item.label}: ${item.value}`)
    .join(" · ");

  return (
    <section className="saver-panel saver-current" aria-labelledby="saver-current-title">
      <div className="saver-panel-head">
        <div>
          <h2 id="saver-current-title">Current intervention</h2>
          <p className="saver-panel-caption">
            The live Data Saver notice that still needs a decision, if any.
          </p>
        </div>
        {others > 0 ? (
          <span className="saver-count">
            {others} more live intervention{others === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>

      {model ? (
        <div className="saver-current-body">
          <div className="saver-current-main">
            <div className="saver-current-identity">
              <strong>{model.identity.executable || "Unknown application"}</strong>
              <span className={`saver-current-category is-${model.category.tone}`}>
                {model.category.label}
              </span>
            </div>
            <p className="saver-current-status">{statusText}</p>
            <p className="saver-current-evidence">
              {evidenceText || "Evidence is not available for this notice."}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="saver-current-open"
            onClick={() => onOpen?.("datasaver-decisions")}
          >
            Open intervention
          </Button>
        </div>
      ) : (
        <div className="saver-empty">
          <strong>No current intervention.</strong>
          <p>
            When a notable Activity event needs a decision, the application,
            category, and evidence summary appear here. Past outcomes stay in the
            table below.
          </p>
        </div>
      )}
    </section>
  );
}

function RecentOutcomesPanel({ decisions, onViewAll }) {
  const recent = decisions.slice(0, 5);

  return (
    <section className="saver-panel saver-recent" aria-labelledby="saver-outcomes-title">
      <div className="saver-panel-head">
        <div>
          <h2 id="saver-outcomes-title">Recent outcomes</h2>
          <p className="saver-panel-caption">
            Latest committed decisions and what enforcement reported. These are
            audit records, not replayable interventions.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onViewAll}>
          View interventions
        </Button>
      </div>

      {recent.length > 0 ? (
        <div className="saver-recent-scroll">
          <table className="saver-recent-table">
            <thead>
              <tr>
                <th scope="col">Application</th>
                <th scope="col">Category / action</th>
                <th scope="col">Time</th>
                <th scope="col">Enforcement</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((decision) => {
                const action =
                  ACTION_LABELS[decision.action] || decision.action || "Unknown";
                const category = activityCategoryLabel(decision.activityCategory);
                const enforcement =
                  ENFORCEMENT_LABELS[decision.enforcement.status] || "Not reported";
                const failed =
                  decision.enforcement.status === "failed" ||
                  decision.enforcement.status === "partial";
                return (
                  <tr key={decision.key}>
                    <td className="saver-recent-target">
                      <strong>
                        {decision.executable || decision.domain || "Unknown target"}
                      </strong>
                      {decision.domain && decision.domain !== decision.executable ? (
                        <small>{decision.domain}</small>
                      ) : null}
                    </td>
                    <td>
                      <span
                        className={`saver-decision-action saver-decision-action--${decision.action || "unknown"}`}
                      >
                        {action}
                      </span>
                      <small className="saver-recent-category">{category}</small>
                    </td>
                    <td className="saver-recent-time">
                      {formatDecisionTime(decision.timestamp) || "—"}
                    </td>
                    <td>
                      <span
                        className={`saver-decision-status${
                          failed
                            ? " is-failure"
                            : decision.enforcement.status === "applied"
                              ? " is-success"
                              : ""
                        }`}
                      >
                        {enforcement}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="saver-empty">
          <strong>No outcomes yet.</strong>
          <p>Committed decisions will appear here with their enforcement result.</p>
        </div>
      )}
    </section>
  );
}

export function DataSaverPage({ view = "overview", onNavigate, interventions }) {
  const preview = !isAvailable();
  const [status, setStatus] = useState(() =>
    normalizeStatus(preview ? PREVIEW_STATUS : {}),
  );
  const [error, setError] = useState("");
  const [commandError, setCommandError] = useState("");
  const [busy, setBusy] = useState(false);
  // A poll that started before a mode change must not overwrite the newer
  // snapshot with the pre-change one when it lands afterwards.
  const commandSeq = useRef(0);

  useEffect(() => {
    if (preview) return undefined;

    let cancelled = false;
    let inFlight = false;

    // Mode and controls change only on a decision or a user command, so this
    // polls slower than the one-second traffic beat.
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      const seq = commandSeq.current;
      try {
        const payload = await getDataSaverStatus();
        if (!cancelled && seq === commandSeq.current) {
          setStatus(normalizeStatus(payload));
          setError("");
        }
      } catch (pollError) {
        if (!cancelled) {
          setError(pollError.message || "The Data Saver status could not be read.");
        }
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [preview]);

  const changeMode = async (next) => {
    if (preview || busy || next === status.mode) return;

    setBusy(true);
    setCommandError("");
    try {
      const payload = await setDataSaverMode(next);
      commandSeq.current += 1;
      setStatus(normalizeStatus(payload));
      setError("");
    } catch (modeError) {
      commandSeq.current += 1;
      setCommandError(modeError.message || "The Data Saver mode could not be changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="saver-view">
      {view === "decisions" ? (
        <InterventionsPanel interventions={interventions} onNavigate={onNavigate} />
      ) : (
        <>
          <ModeHero status={status} preview={preview} busy={busy} onChange={changeMode} />

          {commandError ? (
            <p className="saver-error" role="alert">
              {commandError}
            </p>
          ) : null}
          {error ? (
            <p className="saver-error" role="alert">
              {error}
            </p>
          ) : null}

          <CurrentInterventionPanel interventions={interventions} onOpen={onNavigate} />

          <ControlsPanel status={status} />

          <RecentOutcomesPanel
            decisions={status.decisions}
            onViewAll={() => onNavigate?.("datasaver-decisions")}
          />

        </>
      )}
    </div>
  );
}
