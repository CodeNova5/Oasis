import { useEffect, useRef, useState } from "react";
import { Activity, Gauge, ScrollText, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "./ui/button.jsx";
import { Switch } from "./ui/switch.jsx";
import {
  getDataSaverStatus,
  isAvailable,
  onEvent,
  performNoticeAction,
  setDataSaverMode,
} from "../../bridge/client.js";
import { allowOnceMinutes } from "../../utils/formatters.js";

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

const ORIGIN_LABELS = {
  pinned: "Pinned rule",
  session: "Session override",
  profile: "Profile match",
  cache: "Cache hit",
  fallback: "Fallback",
};

const TRIGGER_LABELS = {
  spike: "Bandwidth spike",
  "high-bandwidth": "High bandwidth",
  background: "Background usage",
  consumption: "Data consumption",
};

const SCOPE_LABELS = {
  executable: "Executable",
  domain: "Domain",
  flow: "Flow",
  group: "Group",
};

const DIRECTION_LABELS = {
  download: "Download",
  upload: "Upload",
  both: "Both directions",
};

const ENFORCEMENT_LABELS = {
  not_applied: "Not applied",
  requested: "Requested",
  applied: "Applied",
  partial: "Partial",
  failed: "Failed",
};

const FOREGROUND_LABELS = {
  foreground_active: "Foreground active",
  foreground_idle: "Foreground idle",
  background: "Background",
  unknown: "Unknown",
};

const DOMAIN_CONFIDENCE_LABELS = {
  confirmed: "Confirmed",
  strong_inference: "Strong inference",
  weak_inference: "Weak inference",
  unknown: "Unknown",
};

const UNTIL_LABELS = {
  next_notable_event: "Next notable event",
  foreground_change: "Foreground change",
  session_end: "Session end",
  manual_override: "Manual override",
};

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let scaled = value;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || scaled >= 100 ? 0 : 1;
  return `${scaled.toFixed(digits)} ${units[unit]}`;
}

function formatRate(bits) {
  const value = Number(bits) || 0;
  if (value <= 0) return "No limit";
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)} Mbps`;
  if (value >= 1e3) return `${Math.round(value / 1e3)} kbps`;
  return `${Math.round(value)} bps`;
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
    { label: "Audit events", value: status.auditEvents, icon: "audit" },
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
        <div className="saver-panel-actions">
          <span className="saver-count">{controls.length} active</span>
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

function decisionNoticeStateLabel(noticeState, allowOnceTtlMinutes) {
  if (!noticeState) return "";
  const pinned = noticeState.action === "always_allow";
  if (noticeState.phase === "pending") return pinned ? "Pinning…" : "Allowing…";
  if (noticeState.phase === "resolved")
    return pinned ? "Pinned" : `Allowed · ${allowOnceTtlMinutes} min`;
  if (noticeState.phase === "failed") return "Action failed";
  return "";
}

function DecisionRow({ decision, selected, onSelect, noticeState, allowOnceTtlMinutes }) {
  const action = ACTION_LABELS[decision.action] || decision.action || "Decision";
  const origin = ORIGIN_LABELS[decision.origin] || decision.origin;
  const enforcement = ENFORCEMENT_LABELS[decision.enforcement.status] || "Not applied";
  const failing =
    decision.enforcement.status === "failed" ||
    decision.enforcement.status === "partial";
  const flag = decisionNoticeStateLabel(noticeState, allowOnceTtlMinutes);
  const meta = [
    origin,
    decision.tier === null ? "" : `tier ${decision.tier}`,
    decision.domain,
    formatDecisionTime(decision.timestamp),
  ].filter(Boolean);

  return (
    <li>
      <button
        type="button"
        className={`saver-decision${selected ? " is-selected" : ""}`}
        aria-pressed={selected}
        aria-busy={noticeState?.phase === "pending"}
        data-decision-key={decision.key}
        onClick={() => onSelect(decision.key)}
      >
        <span
          className={`saver-decision-action saver-decision-action--${decision.action || "unknown"}`}
        >
          {action}
        </span>
        <span className="saver-decision-main">
          <strong>{decision.executable || decision.domain || "Unknown target"}</strong>
          <small>{meta.join(" · ")}</small>
        </span>
        <span className="saver-decision-flags">
          {flag ? (
            <span className={`saver-decision-flag is-${noticeState.phase}`}>{flag}</span>
          ) : null}
          <span className={`saver-decision-status${failing ? " is-failure" : ""}`}>
            {enforcement}
          </span>
        </span>
      </button>
    </li>
  );
}

function DecisionActions({ decision, noticeState, onApply, allowOnceTtlMinutes }) {
  const [confirming, setConfirming] = useState("");
  const busy = noticeState?.phase === "pending";
  const outcome = noticeState?.phase === "resolved" ? noticeState.action : "";
  const error = noticeState?.phase === "failed" ? noticeState.message : "";

  const labels = {
    allow_once: `Allow for ${allowOnceTtlMinutes} minutes`,
    always_allow: "Always allow",
  };

  const questions = {
    allow_once: `Allow this flow for ${allowOnceTtlMinutes} minutes? The session allowance covers only this flow, expires on its own, and other transfers are still checked.`,
    always_allow:
      "Pin an allow rule for this application? The rule stays until you remove it and takes priority over every automatic decision.",
  };

  const apply = (action) => onApply(decision, action);

  // A resolved or failed action closes the confirmation block, including one
  // applied from the tray while it was open.
  useEffect(() => {
    if (noticeState?.phase === "resolved" || noticeState?.phase === "failed")
      setConfirming("");
  }, [noticeState?.phase]);

  // Nothing left to offer: the notice was evicted and no action was applied
  // here. A recorded outcome stays visible while this decision is selected.
  if (!decision.noticeKey && !outcome && !error) return null;

  return (
    <div className="saver-inspector-block">
      <h4>Decision actions</h4>
      {outcome ? (
        <p className="saver-action-success" role="status">
          {outcome === "always_allow"
            ? "Always Allow saved. The pinned rule applies at the next notable event."
            : `Allowed for ${allowOnceTtlMinutes} minutes. This flow only; the allowance expires on its own.`}
        </p>
      ) : !decision.noticeKey ? null : confirming ? (
        <div
          className="saver-action-confirm"
          role="group"
          aria-label={`Confirm ${labels[confirming].toLowerCase()}`}
        >
          <p>{questions[confirming]}</p>
                        <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => apply(confirming)}
                >
                  {busy ? "Applying…" : `Confirm ${labels[confirming].toLowerCase()}`}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirming("")}
                >
                  Cancel
                </Button>
              </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirming("allow_once")}
          >
            {labels.allow_once}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirming("always_allow")}
          >
            Always allow
          </Button>
        </div>
      )}
      {error ? (
        <p className="saver-error" role="alert">
          {error}
        </p>
      ) : null}
      {decision.noticeKey ? (
        <p className="saver-ai-note">
          These actions appear only while the live notice for this decision is
          still available. Each writes a policy for later decisions; nothing is
          enforced directly from this page.
        </p>
      ) : null}
    </div>
  );
}

function DecisionInspector({ decision, noticeState, onApply, allowOnceTtlMinutes }) {
  if (!decision) {
    return (
      <aside className="saver-inspector" aria-label="Decision inspector">
        <p className="saver-ai-note">Select a decision to inspect its evidence.</p>
      </aside>
    );
  }

  const action = ACTION_LABELS[decision.action] || decision.action || "Unknown action";
  const origin = ORIGIN_LABELS[decision.origin] || decision.origin || "Unknown precedence";
  const enforcement =
    ENFORCEMENT_LABELS[decision.enforcement.status] ||
    decision.enforcement.status ||
    "Not reported";
  const failing =
    decision.enforcement.status === "failed" ||
    decision.enforcement.status === "partial";
  const isThrottle = decision.action === "throttle" && decision.rateBitsPerSecond > 0;
  const precedence = [
    origin,
    decision.tier === null ? "" : `tier ${decision.tier}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <aside className="saver-inspector" aria-label="Decision inspector" aria-live="polite">
      <header className="saver-inspector-head">
        <div>
          <span className="saver-eyebrow">Inspector</span>
          <h3>{decision.executable || decision.domain || "Unknown target"}</h3>
        </div>
        <span className={`saver-decision-status${failing ? " is-failure" : ""}`}>
          {enforcement}
        </span>
      </header>

      <dl className="saver-fields saver-inspector-fields">
        <div className="saver-field">
          <dt>Decision</dt>
          <dd>
            {action} · {SCOPE_LABELS[decision.scope] || decision.scope || "Unknown scope"}
            · {DIRECTION_LABELS[decision.direction] || decision.direction || "Unknown direction"}
          </dd>
        </div>
        <div className="saver-field">
          <dt>Precedence</dt>
          <dd>
            {precedence}
            {decision.matchedRuleId ? ` · ${decision.matchedRuleId}` : ""}
          </dd>
        </div>
        <div className="saver-field">
          <dt>Confidence</dt>
          <dd>
            {decision.confidence === null
              ? "Not reported"
              : `${Math.round(decision.confidence * 100)}%`}
          </dd>
        </div>
        <div className="saver-field">
          <dt>Trigger</dt>
          <dd>
            {TRIGGER_LABELS[decision.activityCategory] || decision.activityCategory || "Not reported"}
          </dd>
        </div>
        {isThrottle ? (
          <div className="saver-field">
            <dt>Limit</dt>
            <dd>
              {formatRate(decision.rateBitsPerSecond)} · until{" "}
              {(UNTIL_LABELS[decision.until] || decision.until || "unknown").toLowerCase()}
            </dd>
          </div>
        ) : null}
        <div className="saver-field">
          <dt>Destination</dt>
          <dd>{decision.domain || "Not named for this decision"}</dd>
        </div>
      </dl>

      <div className="saver-inspector-block">
        <h4>Evidence</h4>
        <dl className="saver-fields saver-inspector-fields">
          <div className="saver-field">
            <dt>Foreground</dt>
            <dd>
              {FOREGROUND_LABELS[decision.evidence.foregroundState] ||
                decision.evidence.foregroundState ||
                "Unknown"}
            </dd>
          </div>
          <div className="saver-field">
            <dt>UX profile</dt>
            <dd>{decision.evidence.uxProfile || "Unclassified"}</dd>
          </div>
          <div className="saver-field">
            <dt>Destination confidence</dt>
            <dd>
              {DOMAIN_CONFIDENCE_LABELS[decision.evidence.domainConfidence] ||
                decision.evidence.domainConfidence ||
                "Unknown"}
            </dd>
          </div>
          <div className="saver-field">
            <dt>Flow shape</dt>
            <dd>{decision.evidence.shared ? "Shared flow" : "Dedicated flow"}</dd>
          </div>
        </dl>
        {decision.evidence.multiplexed ? (
          <p className="saver-ai-note">
            This destination multiplexes several services, so attribution stays
            conservative.
          </p>
        ) : null}
      </div>

      <div className="saver-inspector-block">
        <h4>Enforcement result</h4>
        <dl className="saver-fields saver-inspector-fields">
          <div className="saver-field">
            <dt>Status</dt>
            <dd>{enforcement}</dd>
          </div>
          <div className="saver-field">
            <dt>Channels</dt>
            <dd>{decision.enforcement.channels || "No channel changed a control"}</dd>
          </div>
          {decision.enforcement.policyId ? (
            <div className="saver-field">
              <dt>Policy</dt>
              <dd className="tabular-nums">{decision.enforcement.policyId}</dd>
            </div>
          ) : null}
        </dl>
        {decision.enforcement.message ? (
          <p className="saver-ai-note">{decision.enforcement.message}</p>
        ) : null}
      </div>

      {decision.reason ? (
        <p className="saver-inspector-reason">{decision.reason}</p>
      ) : null}
      {decision.conflict ? (
        <p className="saver-ai-note">
          Tier {decision.conflict.tier} disagreed;{" "}
          {decision.conflict.detail || "the higher-precedence decision was kept"}.
        </p>
      ) : null}

      <div className="saver-inspector-block">
        <h4>Safe next steps</h4>
        {decision.nextSteps.length > 0 ? (
          <ol className="saver-inspector-steps">
            {decision.nextSteps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        ) : (
          <p className="saver-ai-note">No next step was recorded for this decision.</p>
        )}
      </div>

      <DecisionActions
        key={decision.key}
        decision={decision}
        noticeState={noticeState}
        onApply={onApply}
        allowOnceTtlMinutes={allowOnceTtlMinutes}
      />

      <p className="saver-inspector-ids">
        <span>{decision.decisionId}</span>
        {decision.observationId ? <span>{decision.observationId}</span> : null}
        {formatDecisionTime(decision.timestamp) ? (
          <span>{formatDecisionTime(decision.timestamp)}</span>
        ) : null}
      </p>
    </aside>
  );
}

function DecisionFlowPanel({ status }) {
  const decisions = status.decisions;
  const [selectedKey, setSelectedKey] = useState("");
  // Action state is per decision, so a row keeps showing what happened even when
  // its live notice key disappears on the next status poll.
  const [noticeStates, setNoticeStates] = useState({});
  const listRef = useRef(null);

  const markNotice = (decisionKey, state) =>
    setNoticeStates((current) => ({ ...current, [decisionKey]: state }));

  const applyNoticeAction = async (decision, action) => {
    if (!decision.noticeKey) return;
    markNotice(decision.key, { phase: "pending", action });
    try {
      await performNoticeAction(decision.noticeKey, action, { confirmed: true });
      markNotice(decision.key, { phase: "resolved", action });
    } catch (failure) {
      markNotice(decision.key, {
        phase: "failed",
        action,
        message: failure.message || "The action could not be applied.",
      });
    }
  };

  // A tray action resolves the same notice; the push carries the applied token,
  // and the decision is found by the notice key it still advertises.
  useEffect(() => {
    return onEvent((event, payload) => {
      if (event !== "datasaver.notice.resolved" || !payload || !payload.key) return;
      const match = decisions.find((decision) => decision.noticeKey === payload.key);
      if (!match) return;
      markNotice(match.key, {
        phase: "resolved",
        action: payload.action || "allow_once",
      });
    });
  }, [decisions]);

  // The newest decision is shown until the user picks one; a selection that
  // leaves the bounded history falls back to the newest instead of blanking.
  const selected =
    decisions.find((decision) => decision.key === selectedKey) ||
    decisions[0] ||
    null;

  const onKeyDown = (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(
      listRef.current ? listRef.current.querySelectorAll("button[data-decision-key]") : [],
    );
    if (buttons.length === 0) return;

    const current = buttons.indexOf(document.activeElement);
    let next = current;
    if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % buttons.length;
    if (event.key === "ArrowUp") next = current <= 0 ? buttons.length - 1 : current - 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = buttons.length - 1;

    event.preventDefault();
    buttons[next].focus();
  };

  return (
    <section className="saver-panel saver-flow" aria-labelledby="saver-flow-title">
      <div className="saver-panel-head">
        <div>
          <h2 id="saver-flow-title">Recent decisions</h2>
          <p className="saver-panel-caption">
            Each committed decision for a notable Activity event, with the evidence
            that produced it and what enforcement actually did.
          </p>
        </div>
        <span className="saver-count">{decisions.length} recent</span>
      </div>

      {decisions.length > 0 ? (
        <div className="saver-flow-grid">
          <ul
            className="saver-decision-list"
            aria-label="Recent Data Saver decisions"
            ref={listRef}
            onKeyDown={onKeyDown}
          >
            {decisions.map((decision) => (
              <DecisionRow
                key={decision.key}
                decision={decision}
                selected={selected !== null && decision.key === selected.key}
                noticeState={noticeStates[decision.key]}
                allowOnceTtlMinutes={status.allowOnceTtlMinutes}
                onSelect={setSelectedKey}
              />
            ))}
          </ul>
          <DecisionInspector
            decision={selected}
            noticeState={selected ? noticeStates[selected.key] : null}
            onApply={applyNoticeAction}
            allowOnceTtlMinutes={status.allowOnceTtlMinutes}
          />
        </div>
      ) : (
        <div className="saver-empty">
          <strong>No decision has been committed yet.</strong>
          <p>
            The first notable Activity event for an application appears here,
            with the tier that decided it and the enforcement result. Pinned
            rules and one-off allowances always appear as their own decisions.
          </p>
        </div>
      )}
    </section>
  );
}

function RecentDecisionsPanel({ decisions, onViewAll }) {
  const recent = decisions.slice(0, 5);

  return (
    <section className="saver-panel saver-recent" aria-labelledby="saver-recent-title">
      <div className="saver-panel-head">
        <div>
          <h2 id="saver-recent-title">Recent decisions</h2>
          <p className="saver-panel-caption">
            Latest committed outcomes and enforcement results.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onViewAll}>
          View all decisions
        </Button>
      </div>

      {recent.length > 0 ? (
        <div className="saver-recent-scroll">
          <table className="saver-recent-table">
            <thead>
              <tr>
                <th scope="col">Target</th>
                <th scope="col">Action</th>
                <th scope="col">Source</th>
                <th scope="col">Time</th>
                <th scope="col">Enforcement</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((decision) => {
                const action =
                  ACTION_LABELS[decision.action] || decision.action || "Unknown";
                const origin =
                  ORIGIN_LABELS[decision.origin] || decision.origin || "Unknown";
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
                    </td>
                    <td>{origin}</td>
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
          <strong>No decisions yet.</strong>
          <p>Committed decisions will appear here with their enforcement result.</p>
        </div>
      )}
    </section>
  );
}

export function DataSaverPage({ view = "overview", onNavigate }) {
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
        <DecisionFlowPanel status={status} />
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

          <ControlsPanel status={status} />

          <RecentDecisionsPanel
            decisions={status.decisions}
            onViewAll={() => onNavigate?.("datasaver-decisions")}
          />

        </>
      )}
    </div>
  );
}
