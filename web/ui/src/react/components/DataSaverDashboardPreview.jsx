import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Gauge,
  Leaf,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { allowOnceMinutes, formatBytes } from "../../utils/formatters.js";
import { activityCategoryLabel } from "../../state/interventionModel.js";
import { Button } from "./ui/button.jsx";
import { Switch } from "./ui/switch.jsx";
import { TrafficChart } from "./TrafficChart.jsx";

const ACTION_TITLES = {
  throttle: "Throttled",
  block: "Blocked",
  allow: "Allowed",
  notify: "Noticed",
  ask: "Asked",
  schedule: "Scheduled",
  no_action: "Observed",
};

function formatThroughput(bytesPerSecond) {
  const rate = Math.max(0, Number(bytesPerSecond) || 0);
  if (rate >= 1024 * 1024) return `${(rate / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(rate / 1024)} KB/s`;
}

function formatDecisionTime(timestamp) {
  const raw = typeof timestamp === "string" ? timestamp.trim() : "";
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function brandFor(name) {
  const value = String(name || "").toLowerCase();
  if (value.includes("chrome")) return "chrome";
  if (value.includes("code")) return "code";
  if (value.includes("onedrive")) return "cloud";
  if (value.includes("windows") || value.includes("update")) return "windows";
  if (value.includes("store")) return "store";
  return "";
}

function pickIcon(icons, name) {
  const full = String(name || "").trim().toLowerCase();
  if (!full) return "";
  const short = full.replace(/^.*[\\/]/, "").replace(/\.exe$/, "").trim();
  return icons?.[full] || (short ? icons?.[short] : "") || "";
}

function decisionOutcome(decision) {
  const enforcement = decision.enforcement?.status || "";
  if (enforcement === "failed") return { label: "Failed", tone: "danger" };
  if (enforcement === "partial") return { label: "Partial", tone: "danger" };
  if (decision.action === "throttle") return { label: "Throttled", tone: "warning" };
  if (decision.action === "block") return { label: "Blocked", tone: "danger" };
  if (decision.action === "allow") return { label: "Allowed", tone: "active" };
  if (decision.action === "notify") return { label: "Advisory", tone: "accent" };
  if (enforcement === "applied") return { label: "Applied", tone: "active" };
  return { label: "Recorded", tone: "muted" };
}

function Metric({ metric }) {
  const Icon = metric.icon;
  return (
    <article className="card saver-preview-metric">
      <div className="saver-preview-metric-label">
        <Icon size={15} strokeWidth={1.9} aria-hidden="true" />
        <span>{metric.label}</span>
      </div>
      <div className="saver-preview-metric-value">
        {metric.value}
        {metric.unit ? <span>{metric.unit}</span> : null}
      </div>
      <p>{metric.caption}</p>
      <span className={`saver-preview-metric-mark tone-${metric.tone}`} aria-hidden="true" />
    </article>
  );
}

function AppMark({ icon, name }) {
  if (icon) {
    return (
      <img
        className="saver-preview-app-icon"
        src={icon}
        alt=""
        width={30}
        height={30}
        draggable="false"
      />
    );
  }
  const monogram =
    String(name || "?")
      .replace(/\.exe$/i, "")
      .trim()
      .charAt(0)
      .toUpperCase() || "?";
  const brand = brandFor(name);
  return (
    <span
      className={`saver-preview-app-mark${brand ? ` brand-${brand}` : ""}`}
      aria-hidden="true"
    >
      {monogram}
    </span>
  );
}

function SectionHeading({ icon: Icon, title, detail, badge, action }) {
  return (
    <header className="saver-preview-section-heading">
      <div className="saver-preview-section-title">
        <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
        <div>
          <div className="saver-preview-heading-line">
            <h2>{title}</h2>
            {badge ? (
              <span className={`saver-preview-count ${badge.tone}`}>{badge.label}</span>
            ) : null}
          </div>
          {detail ? <p>{detail}</p> : null}
        </div>
      </div>
      {action}
    </header>
  );
}

function EmptyNote({ title, text }) {
  return (
    <div className="saver-preview-empty">
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

export function DataSaverDashboard({
  status,
  rows = [],
  icons = {},
  resolutions = {},
  decisions = [],
  now = Date.now(),
  interventionsToday = 0,
  attentionCount = 0,
  restrictedBytes = 0,
  telemetry,
  disabled = false,
  busy = false,
  onChangeMode,
  onAction,
  onDismiss,
  onOpen,
  onNavigate,
  onOpenResolutionHistory,
}) {
  const history = telemetry?.history ?? [];
  const latest = history.at(-1) || { downBps: 0, upBps: 0 };
  const sessionTotal = formatBytes(telemetry?.summary?.totalBytes ?? 0);
  const restricted = formatBytes(restrictedBytes);

  const [expandedId, setExpandedId] = useState(undefined);
  const [busyId, setBusyId] = useState("");
  const [rowErrors, setRowErrors] = useState({});

  // Active Interventions lists only apps that are throttled right now. A live
  // notice that is resolved or not throttling stays out of this list.
  const activeRows = useMemo(() => rows.filter((row) => row.restricted), [rows]);
  const activeId = expandedId === undefined ? (activeRows[0]?.id ?? "") : expandedId;

  const metrics = [
    {
      label: "Currently throttled",
      value: activeRows.length,
      caption: "Applications restricted now",
      icon: ShieldAlert,
      tone: "warning",
    },
    {
      label: "Interventions today",
      value: interventionsToday,
      caption: "Across all applications",
      icon: Activity,
      tone: "accent",
    },
    {
      label: "Data usage restricted",
      value: restrictedBytes > 0 ? restricted.value : "—",
      unit: restrictedBytes > 0 ? restricted.unit : "",
      caption:
        restrictedBytes > 0
          ? "Measured since the limit began"
          : "No measured usage yet",
      icon: Leaf,
      tone: "active",
    },
    {
      label: "Pending decisions",
      value: attentionCount,
      caption: "Awaiting your attention",
      icon: AlertTriangle,
      tone: attentionCount > 0 ? "danger" : "accent",
    },
  ];

  const pendingRows = useMemo(() => rows.filter((row) => row.attention), [rows]);

  const allowances = useMemo(
    () =>
      Object.entries(resolutions ?? {})
        .map(([key, resolution]) => {
          if (resolution?.phase !== "resolved" || resolution.action !== "allow_once") {
            return null;
          }
          if (!Number.isFinite(resolution.decidedAt)) return null;
          const minutes = allowOnceMinutes(resolution.ttlMinutes);
          const totalMs = minutes * 60 * 1000;
          const leftMs = resolution.decidedAt + totalMs - now;
          if (leftMs <= 0) return null;
          return {
            key,
            name: resolution.label || "Application",
            detail: resolution.message || `Allowed for ${minutes} min`,
            remaining: formatCountdown(leftMs),
            progress: Math.max(0, Math.min(100, (leftMs / totalMs) * 100)),
          };
        })
        .filter(Boolean),
    [resolutions, now],
  );

  const recentDecisions = decisions.slice(0, 3);

  const captureLabel = !status.servicesAvailable
    ? "Service unavailable"
    : status.capture.running
      ? `Traffic capture active${status.capture.adapter ? ` · ${status.capture.adapter}` : ""}`
      : "Traffic capture stopped";

  const run = async (row, token) => {
    if (!row.noticeKey) return;
    setBusyId(row.id);
    setRowErrors((previous) => ({ ...previous, [row.id]: "" }));
    try {
      await onAction?.(row.noticeKey, token, {
        confirmed: token === "always_allow",
      });
    } catch (error) {
      setRowErrors((previous) => ({
        ...previous,
        [row.id]: error?.message || "The action could not be applied.",
      }));
    } finally {
      setBusyId("");
    }
  };

  const keepThrottled = (row) => {
    if (row.noticeKey) onDismiss?.(row.noticeKey);
    setExpandedId(null);
  };

  const activeCount = activeRows.length;
  const enforcing = status.mode === "enforce";
  const statusTitle = !status.servicesAvailable
    ? "Native Data Saver service unavailable"
    : enforcing
      ? "Data Saver is active"
      : "Data Saver is off";
  const statusDetail = !status.servicesAvailable
    ? "Status and controls cannot be read or changed in this window."
    : enforcing
      ? "Monitoring and managing data usage in real time."
      : "Automatic controls are paused. You can turn Data Saver on at any time.";

  return (
    <div className="saver-preview-page">
      <section
        className={`saver-preview-status${enforcing ? "" : " is-off"}`}
        aria-label="Data Saver status"
      >
        <span className="saver-preview-status-icon">
          {enforcing ? (
            <ShieldCheck size={23} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <ShieldAlert size={23} strokeWidth={1.9} aria-hidden="true" />
          )}
        </span>
        <div className="saver-preview-status-copy">
          <div className="saver-preview-heading-line">
            <h2>{statusTitle}</h2>
          </div>
          <p>{statusDetail}</p>
        </div>
        <label
          className={`saver-preview-mode${enforcing ? " is-on" : ""}`}
          title={
            disabled
              ? "The native Data Saver service is unavailable"
              : enforcing
                ? "Turn Data Saver off"
                : "Turn Data Saver on"
          }
        >
          <Switch
            checked={enforcing}
            disabled={disabled || busy}
            onCheckedChange={(checked) => onChangeMode?.(checked ? "enforce" : "off")}
          />
          <span>{enforcing ? "Enforce on" : "Enforce off"}</span>
        </label>
        <div className={`saver-preview-capture${status.capture.running ? "" : " is-off"}`}>
          <span />
          {captureLabel}
        </div>
      </section>

      <section className="saver-preview-metrics" aria-label="Data Saver summary">
        {metrics.map((metric) => (
          <Metric key={metric.label} metric={metric} />
        ))}
      </section>

      <div className="saver-preview-main-grid">
        <div className="saver-preview-primary">
          <div className="saver-preview-chart-layout">
            <TrafficChart
              history={history}
              title="Current Status"
              subtitle="(Past 1 Minute)"
              ariaLabel="Download and upload throughput over the past minute"
            />

            <aside className="card saver-preview-live-stats" aria-label="Live traffic and session data">
              <h2>Live traffic</h2>
              <div className="saver-preview-rate">
                <ArrowDown className="down" size={19} strokeWidth={2} aria-hidden="true" />
                <div>
                  <span>Current Download</span>
                  <strong>{formatThroughput(latest.downBps)}</strong>
                </div>
              </div>
              <div className="saver-preview-rate">
                <ArrowUp className="up" size={19} strokeWidth={2} aria-hidden="true" />
                <div>
                  <span>Current Upload</span>
                  <strong>{formatThroughput(latest.upBps)}</strong>
                </div>
              </div>
              <div className="saver-preview-session">
                <div className="saver-preview-session-label">
                  <CalendarClock size={15} aria-hidden="true" />
                  Session Data
                </div>
                <strong>
                  {sessionTotal.value} {sessionTotal.unit}
                </strong>
                <span>Since monitoring started</span>
              </div>
              <div className="saver-preview-protection-state">
                <span className="saver-preview-state-dot" />
                {activeCount} {activeCount === 1 ? "app" : "apps"} under intervention
              </div>
            </aside>
          </div>

          <section className="card saver-preview-panel saver-preview-interventions">
            <SectionHeading
              icon={Gauge}
              title="Active Interventions"
              detail="Applications currently restricted to protect your data."
              badge={
                activeCount > 0
                  ? { label: `${activeCount} active`, tone: "active" }
                  : { label: "None active", tone: "muted" }
              }
              action={
                <Button variant="ghost" size="sm" onClick={() => onNavigate?.("rules")}>
                  Manage Rules <ChevronRight size={15} />
                </Button>
              }
            />
            <div className="saver-preview-intervention-list">
              {activeRows.length === 0 ? (
                <EmptyNote
                  title="No active interventions"
                  text="Applications that Data Saver throttles right now will appear here."
                />
              ) : (
                activeRows.map((row) => {
                  const expanded = activeId === row.id;
                  const panelId = `intervention-${String(row.id).replace(/[^a-z0-9]+/gi, "-")}`;
                  const icon = pickIcon(icons, row.name);
                  const working = busyId === row.id;
                  const error = rowErrors[row.id] || "";

                  return (
                    <article
                      className={`saver-preview-intervention-row${expanded ? " is-expanded" : ""}`}
                      key={row.id}
                    >
                      <button
                        type="button"
                        className="saver-preview-intervention-summary"
                        aria-expanded={expanded}
                        aria-controls={panelId}
                        onClick={() => setExpandedId(expanded ? null : row.id)}
                      >
                        <AppMark icon={icon} name={row.name} />
                        <div className="saver-preview-app-copy">
                          <strong>{row.name}</strong>
                          <span>{row.secondary || row.category || "Application"}</span>
                        </div>
                        <span className={`saver-preview-state-pill ${row.statusTone}`}>
                          {row.attention ? (
                            <span className="saver-preview-attention" aria-label="Needs attention" />
                          ) : null}
                          {row.statusText}
                        </span>
                        <ChevronDown
                          className="saver-preview-intervention-chevron"
                          size={16}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      </button>

                      {expanded ? (
                        <div className="saver-preview-intervention-details" id={panelId}>
                          <div className="saver-preview-intervention-metrics">
                            <div>
                              <span>Current bandwidth</span>
                              <strong>{row.rateLabel || "—"}</strong>
                            </div>
                            <div>
                              <span>Data consumed</span>
                              <strong>{row.dataLabel || "—"}</strong>
                            </div>
                            {row.sinceLimitLabel ? (
                              <div>
                                <span>Since limit began</span>
                                <strong>{row.sinceLimitLabel}</strong>
                              </div>
                            ) : null}
                          </div>
                          <p className="saver-preview-intervention-reason">
                            <strong>
                              {row.restricted ? "Why was it throttled?" : "Why is it waiting?"}
                            </strong>
                            <span>
                              {row.reason ||
                                row.explanation ||
                                "The native service did not report a reason."}
                            </span>
                          </p>
                          {row.resolved && row.resolution?.message ? (
                            <p className="saver-preview-intervention-result" role="status">
                              <CheckCircle2 size={15} aria-hidden="true" />
                              <span>{row.resolution.message}</span>
                            </p>
                          ) : null}
                          {error ? (
                            <p className="saver-preview-intervention-error" role="alert">
                              {error}
                            </p>
                          ) : null}
                          <Button
                            className="saver-preview-intervention-details-button"
                            variant="default"
                            size="lg"
                            disabled={!row.noticeKey}
                            onClick={() => onOpen?.(row.noticeKey)}
                          >
                            View Intervention details <ChevronRight size={17} />
                          </Button>
                          {row.noticeKey && !row.resolved ? (
                            <div className="saver-preview-intervention-actions">
                              <Button
                                variant="outline"
                                disabled={working}
                                onClick={() => run(row, "allow_once")}
                              >
                                {working ? "Working…" : "Allow temporarily"}
                              </Button>
                              <Button
                                variant="outline"
                                disabled={working}
                                onClick={() => keepThrottled(row)}
                              >
                                Keep throttled
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>

        <aside className="saver-preview-secondary">
          <section className="card saver-preview-panel">
            <SectionHeading
              icon={AlertTriangle}
              title="Pending Decisions"
              detail="Live interventions needing review."
              badge={
                pendingRows.length > 0
                  ? { label: `${pendingRows.length} awaiting`, tone: "warning" }
                  : { label: "None awaiting", tone: "muted" }
              }
            />
            <div className="saver-preview-pending-list">
              {pendingRows.length === 0 ? (
                <EmptyNote
                  title="No decisions waiting"
                  text="New interventions that need your review will appear here."
                />
              ) : (
                pendingRows.map((row) => (
                  <article className="saver-preview-pending-row" key={row.id}>
                    <AppMark icon={pickIcon(icons, row.name)} name={row.name} />
                    <div className="saver-preview-app-copy">
                      <strong>{row.name}</strong>
                      <span>{row.category || row.secondary || "Live intervention"}</span>
                      <small>Latest notice · {row.statusText}</small>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!row.noticeKey}
                      onClick={() => onOpen?.(row.noticeKey)}
                    >
                      Review <ChevronRight size={14} />
                    </Button>
                  </article>
                ))
              )}
            </div>
          </section>

          <section className="card saver-preview-panel">
            <SectionHeading
              icon={Clock3}
              title="Temporary Allowances"
              detail="Allow once, for a limited time."
              badge={
                allowances.length > 0
                  ? { label: `${allowances.length} active`, tone: "accent" }
                  : { label: "None active", tone: "muted" }
              }
            />
            <div className="saver-preview-allowance-list">
              {allowances.length === 0 ? (
                <EmptyNote
                  title="No temporary allowances"
                  text="Time-limited allowances you allow will appear here."
                />
              ) : (
                allowances.map((item) => (
                  <article className="saver-preview-allowance" key={item.key}>
                    <AppMark icon={pickIcon(icons, item.name)} name={item.name} />
                    <div className="saver-preview-allowance-copy">
                      <strong>{item.name}</strong>
                      <span>{item.detail}</span>
                      <div className="saver-preview-progress">
                        <span style={{ width: `${item.progress}%` }} />
                      </div>
                    </div>
                    <strong className="saver-preview-countdown">{item.remaining}</strong>
                  </article>
                ))
              )}
            </div>
          </section>

          <section className="card saver-preview-panel">
            <SectionHeading
              icon={Activity}
              title="Recent Activity"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onOpenResolutionHistory
                      ? onOpenResolutionHistory()
                      : onNavigate?.("datasaver-history")
                  }
                >
                  View All <ArrowRight size={14} />
                </Button>
              }
            />
            <div className="saver-preview-recent-list">
              {recentDecisions.length === 0 ? (
                <EmptyNote
                  title="No recent activity"
                  text="Data Saver decisions will appear here as they happen."
                />
              ) : (
                recentDecisions.map((decision) => {
                  const outcome = decisionOutcome(decision);
                  const Icon =
                    outcome.tone === "active"
                      ? CheckCircle2
                      : outcome.tone === "accent"
                        ? Clock3
                        : outcome.tone === "warning" || outcome.tone === "danger"
                          ? AlertTriangle
                          : Activity;
                  const title = `${ACTION_TITLES[decision.action] || "Recorded"}${
                    decision.executable ? `: ${decision.executable}` : ""
                  }`;
                  const detail = [
                    decision.domain ||
                      decision.reason ||
                      activityCategoryLabel(decision.activityCategory) ||
                      "Data Saver decision",
                    formatDecisionTime(decision.timestamp),
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <article
                      className={`saver-preview-recent-row${decision.noticeKey ? " cursor-pointer" : ""}`}
                      key={decision.key}
                      role={decision.noticeKey ? "button" : undefined}
                      tabIndex={decision.noticeKey ? 0 : undefined}
                      onClick={() => {
                        if (decision.noticeKey) onOpen?.(decision.noticeKey);
                      }}
                      onKeyDown={(event) => {
                        if (decision.noticeKey && (event.key === "Enter" || event.key === " ")) {
                          event.preventDefault();
                          onOpen?.(decision.noticeKey);
                        }
                      }}
                    >
                      <Icon
                        className={`tone-${outcome.tone}`}
                        size={19}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <div>
                        <strong>{title}</strong>
                        <span>{detail}</span>
                      </div>
                      <span className={`saver-preview-state-pill ${outcome.tone}`}>
                        {outcome.label}
                      </span>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
