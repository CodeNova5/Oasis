import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "./ui/badge.jsx";
import { Button } from "./ui/button.jsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.jsx";
import { Input } from "./ui/input.jsx";
import { Switch } from "./ui/switch.jsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table.jsx";
import { getDataSaverStatus, isAvailable, setDataSaverMode } from "../../bridge/client.js";
import {
  allowOnceMinutes,
  formatBytesString,
  formatRate,
} from "../../utils/formatters.js";
import { DataSaverInterventionDetail } from "./DataSaverInterventionDetail.jsx";
import {
  activityCategoryLabel,
  normalizeIntervention,
} from "../../state/interventionModel.js";

/**
 * Data Saver surfaces.
 *
 * The overview follows the design prototype: a status and metric row, the live
 * interventions with filters and search, the time-limited allowances, then the
 * recent audit history beside the protection policies.
 *
 * Only fields the native service reports are rendered. A value the bridge does
 * not send stays empty and the surface says so instead of filling a plausible
 * number. The protection policy switches are display-only in this build: they
 * are not connected to a native setting yet.
 *
 * Development-only fixtures for the plain-browser design preview are loaded
 * behind `import.meta.env.DEV`, so neither the module nor its strings reach a
 * packaged build.
 */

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

const POLICIES = [
  {
    label: "Automatic throttling",
    detail: "Restrict apps that meet your rules.",
  },
  {
    label: "Background protection",
    detail: "Monitor excessive background usage.",
  },
  {
    label: "Bandwidth spike detection",
    detail: "Detect unusual traffic patterns.",
  },
  {
    label: "Notify on intervention",
    detail: "Notify when an app is restricted.",
  },
];

const FILTERS = [
  { id: "all", label: "All" },
  { id: "throttled", label: "Throttled" },
  { id: "attention", label: "Needs attention" },
];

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
    // DS-016: measured traffic per throttled executable since its limit began.
    // A path without a reading is omitted, so the page never shows a guess.
    throttleUsage: Array.isArray(payload?.throttleUsage)
      ? payload.throttleUsage
          .map((row) => ({
            path: cleanText(row?.path),
            bytes: Math.max(0, Number(row?.bytesSinceLimit) || 0),
          }))
          .filter((row) => row.path)
      : [],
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

/** A comparable application name: no path, no `.exe`, lower case. */
function nameKey(value) {
  return executableName(cleanText(value))
    .toLowerCase()
    .replace(/\.exe$/, "")
    .trim();
}

/**
 * Flattens the overview telemetry into name-keyed usage totals. A process can
 * appear several times (one row per pid), so a match sums every row with that
 * name, children included.
 */
function collectProcessUsage(processes) {
  const entries = [];
  const visit = (rows) => {
    for (const row of rows || []) {
      const key = nameKey(row?.name);
      if (key) {
        entries.push({
          key,
          rate: (Number(row?.downBps) || 0) + (Number(row?.upBps) || 0),
          bytes: Number(row?.totalBytes) || 0,
        });
      }
      if (Array.isArray(row?.subprocesses)) visit(row.subprocesses);
    }
  };
  visit(processes);
  return entries;
}

/**
 * Finds the usage for one Data Saver target. An exact name wins; otherwise a
 * unique containment match is used, because the overview may report a display
 * name ("Google Chrome") where the throttle reports the executable.
 */
/** The measured bytes since one executable's limit began, or null. */
function bytesSinceLimit(rows, target) {
  const key = nameKey(target);
  if (!key) return null;
  const match = (rows || []).find((row) => nameKey(row.path) === key);
  return match ? match.bytes : null;
}

function usageForTarget(entries, target) {
  const key = nameKey(target);
  if (!key) return null;

  let matches = entries.filter((entry) => entry.key === key);
  if (matches.length === 0) {
    matches = entries.filter(
      (entry) =>
        (key.length >= 3 && entry.key.includes(key)) ||
        (entry.key.length >= 3 && key.includes(entry.key)),
    );
  }
  if (matches.length === 0) return null;

  return matches.reduce(
    (total, entry) => ({
      rate: total.rate + entry.rate,
      bytes: total.bytes + entry.bytes,
    }),
    { rate: 0, bytes: 0 },
  );
}

function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function countDecisionsToday(decisions) {
  const start = startOfToday();
  const end = start + 24 * 60 * 60 * 1000;
  return decisions.filter((decision) => {
    const time = new Date(decision.timestamp).getTime();
    return Number.isFinite(time) && time >= start && time < end;
  }).length;
}

/** Re-renders on an interval so an allowance countdown stays current. */
function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function StatusCard({ status, disabled, busy, onChange }) {
  const captureState = !status.servicesAvailable
    ? "Service unavailable"
    : status.capture.running
      ? `Capture active${status.capture.adapter ? ` · ${status.capture.adapter}` : ""}`
      : "Capture stopped";

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span
            className={`size-2 shrink-0 rounded-full ${
              status.servicesAvailable
                ? "bg-[var(--status-active)]"
                : "bg-[var(--text-muted)]"
            }`}
            aria-hidden="true"
          />
          Data Saver status
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        <p className="text-base font-semibold">
          {status.enforcing ? "Protecting your data" : "Off"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {status.enforcing
            ? "Automatic intervention enabled"
            : "Traffic is measured; no automatic limit is applied"}
        </p>
      </CardContent>
      <CardContent className="mt-auto flex items-center justify-between gap-3 border-t px-4 pt-3">
        <div className="flex items-center gap-2">
          <Switch
            id="saver-enforce"
            checked={status.enforcing}
            disabled={disabled || busy}
            onCheckedChange={(checked) => onChange(checked ? "enforce" : "off")}
          />
          <label htmlFor="saver-enforce" className="text-xs font-medium">
            Enforce
          </label>
        </div>
        <span className="text-right text-xs text-muted-foreground">
          {busy ? "Applying…" : captureState}
        </span>
      </CardContent>
    </Card>
  );
}

function StatCard({ label, value, caption, icon: Icon }) {
  return (
    <Card className="gap-2 py-4">
      <CardContent className="px-4">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{label}</span>
          {Icon ? <Icon size={15} strokeWidth={1.8} aria-hidden="true" /> : null}
        </div>
        <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{caption}</p>
      </CardContent>
    </Card>
  );
}

function StatusBadge({ children, tone = "muted" }) {
  const tones = {
    warning:
      "border-transparent bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
    active: "border-transparent bg-[var(--status-active-bg)] text-[var(--status-active)]",
    danger: "border-transparent bg-[var(--status-danger-bg)] text-[var(--status-danger)]",
    muted: "text-muted-foreground",
  };
  return (
    <Badge variant={tone === "muted" ? "outline" : "default"} className={tones[tone]}>
      {children}
    </Badge>
  );
}

/**
 * Folds live notices and the native throttled list into one row model. A live
 * notice always wins, because it carries the decision, the evidence and the
 * actions; a throttled executable without a live notice is still listed so the
 * page does not hide an active limit.
 */
function buildInterventionRows({
  notices,
  evidenceByKey,
  resolutions,
  status,
  processUsage,
}) {
  const rows = [];
  const covered = new Set();

  for (const notice of notices) {
    const evidence = evidenceByKey?.[notice.key] ?? null;
    const model = normalizeIntervention({ notice, evidence });
    if (!model) continue;

    const executable = model.identity.executable;
    if (executable) covered.add(executable.toLowerCase());

    const resolution = resolutions?.[notice.key] ?? null;
    const resolved = resolution?.phase === "resolved";
    const allowedFor = allowOnceMinutes(model.allowOnceTtlMinutes);
    const statusText = resolved
      ? resolution.action === "always_allow"
        ? "Pinned allow rule"
        : `Allowed · ${allowedFor} min`
      : model.statusLabel;

    const usage = usageForTarget(processUsage, executable || model.title);
    const sinceLimit = bytesSinceLimit(status.throttleUsage, executable || model.title);
    rows.push({
      id: notice.key,
      noticeKey: notice.key,
      name: executable || model.title || "Unknown application",
      secondary: model.identity.domain || model.title,
      statusText,
      statusTone: resolved ? "active" : "warning",
      attention: !resolved,
      restricted: !resolved && model.throttle.active,
      category: model.category.label,
      evidence: model.evidence,
      evidenceState: evidence ? "ready" : "loading",
      reason: model.reason,
      model,
      resolution,
      resolved,
      rateLabel: usage ? formatRate(usage.rate) : "",
      dataLabel: usage ? formatBytesString(usage.bytes) : "",
      sinceLimitLabel: sinceLimit === null ? "" : formatBytesString(sinceLimit),
    });
  }

  for (const path of status.throttled) {
    const name = executableName(path);
    if (covered.has(name.toLowerCase())) continue;
    const usage = usageForTarget(processUsage, name);
    const sinceLimit = bytesSinceLimit(status.throttleUsage, name);
    rows.push({
      id: `throttled:${path}`,
      noticeKey: "",
      name,
      secondary: path,
      statusText: "Throttled",
      statusTone: "warning",
      attention: false,
      restricted: true,
      category: "",
      evidence: [],
      evidenceState: "ready",
      reason: "",
      model: null,
      resolution: null,
      resolved: false,
      rateLabel: usage ? formatRate(usage.rate) : "",
      dataLabel: usage ? formatBytesString(usage.bytes) : "",
      sinceLimitLabel: sinceLimit === null ? "" : formatBytesString(sinceLimit),
    });
  }

  return rows;
}

function ActiveInterventionsPanel({ rows, onAction, onDismiss, onOpen }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "attention" && !row.attention) return false;
      if (filter === "throttled" && !row.restricted) return false;
      if (!needle) return true;
      return `${row.name} ${row.secondary} ${row.category}`
        .toLowerCase()
        .includes(needle);
    });
  }, [rows, filter, query]);

  const run = async (row, token) => {
    if (!row.noticeKey) return;
    setBusyId(row.id);
    setError("");
    try {
      await onAction?.(row.noticeKey, token, { confirmed: false });
    } catch (actionError) {
      setError(actionError.message || "The action could not be applied.");
    } finally {
      setBusyId("");
    }
  };

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="gap-3 px-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-sm">Active interventions</CardTitle>
            <CardDescription className="mt-1 text-xs">
              Applications currently restricted by Data Saver.
            </CardDescription>
          </div>
          <StatusBadge>
            {rows.length} active
          </StatusBadge>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            size={15}
            strokeWidth={1.8}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search applications…"
            aria-label="Search applications"
            className="h-8 pl-8 text-xs"
          />
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter interventions">
          {FILTERS.map((option) => (
            <Button
              key={option.id}
              type="button"
              size="xs"
              variant={filter === option.id ? "secondary" : "ghost"}
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={
                filter === option.id
                  ? "border border-border font-semibold"
                  : "border border-transparent text-muted-foreground"
              }
            >
              {option.label}
            </Button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="space-y-2 px-4">
        {visible.length === 0 ? (
          <div className="rounded-md border border-dashed px-4 py-6 text-center">
            <p className="text-sm font-medium">No applications match this view.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              A live notice or an enforced throttle appears here.
            </p>
          </div>
        ) : (
          visible.map((row) => {
            const open = expandedId === row.id;
            const busy = busyId === row.id;
            return (
              <div
                key={row.id}
                className={`overflow-hidden rounded-lg border bg-[var(--bg-surface-subtle)] ${
                  open ? "border-[var(--border-accent)]" : ""
                }`}
              >
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
                  aria-expanded={open}
                  onClick={() => setExpandedId(open ? "" : row.id)}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[var(--bg-surface-hover)] text-sm font-semibold">
                    {(row.name || "?").charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <strong className="truncate text-xs font-semibold">{row.name}</strong>
                      {row.attention ? (
                        <StatusBadge tone="warning">Needs attention</StatusBadge>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {row.category ? `${row.category} · ` : ""}
                      {row.secondary || "No target details reported"}
                    </span>
                  </span>
                  <span className="hidden w-24 shrink-0 text-right sm:block">
                    <span className="block text-xs font-medium tabular-nums">
                      {row.rateLabel || "—"}
                    </span>
                    <span className="block text-[0.68rem] text-muted-foreground">
                      Current bandwidth
                    </span>
                  </span>
                  {row.sinceLimitLabel ? (
                    <span className="hidden w-24 shrink-0 text-right md:block">
                      <span className="block text-xs font-medium tabular-nums">
                        {row.sinceLimitLabel}
                      </span>
                      <span className="block text-[0.68rem] text-muted-foreground">
                        Since limit
                      </span>
                    </span>
                  ) : null}
                  <StatusBadge tone={row.statusTone}>{row.statusText}</StatusBadge>
                  <ChevronDown
                    size={16}
                    strokeWidth={1.8}
                    aria-hidden="true"
                    className={`shrink-0 text-muted-foreground transition-transform ${
                      open ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {open ? (
                  <div className="border-t px-3 pt-3 pb-3">
                    {row.model ? (
                      <>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {[
                            {
                              label: "Current bandwidth",
                              value: row.rateLabel || "Not reported",
                            },
                            {
                              label: "Data used since limit",
                              value: row.sinceLimitLabel || "Not reported",
                            },
                            {
                              label: "Data consumed this session",
                              value: row.dataLabel || "Not reported",
                            },
                            row.evidence.length > 0
                              ? row.evidence[0]
                              : {
                                  label: "Category",
                                  value: row.category || "Not reported",
                                },
                          ].map((item) => (
                            <div
                              key={item.label}
                              className="rounded-md border bg-[var(--bg-surface)] px-2.5 py-2"
                            >
                              <span className="block text-[0.68rem] text-muted-foreground">
                                {item.label}
                              </span>
                              <strong className="text-xs font-semibold">{item.value}</strong>
                            </div>
                          ))}
                        </div>

                        {!row.rateLabel ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            The overview status does not list this application on the
                            current beat, so its rate and volume are not reported.
                          </p>
                        ) : null}

                        {row.reason ? (
                          <p className="mt-2 rounded-md border bg-[var(--bg-surface-subtle)] px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                            <strong className="text-foreground">Why: </strong>
                            {row.reason}
                          </p>
                        ) : null}

                        {row.evidenceState !== "ready" ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Reading the native evidence…
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        The native service reports this executable as throttled. The
                        decision behind it is not a live notice, so it cannot be
                        changed from this row.
                      </p>
                    )}

                    {row.resolution?.phase === "resolved" ? (
                      <p className="mt-2 text-xs text-[var(--status-active)]">
                        {row.resolution.message ||
                          (row.resolution.action === "always_allow"
                            ? "Always allowed. A pinned rule now covers this application."
                            : "Allowed. This flow is paused; other transfers are still checked.")}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap gap-2">
                      {row.model && !row.resolved ? (
                        <>
                          <Button
                            type="button"
                            size="xs"
                            disabled={busy}
                            onClick={() => run(row, "allow_once")}
                          >
                            {busy
                              ? "Working…"
                              : `Allow for ${allowOnceMinutes(row.model.allowOnceTtlMinutes)} min`}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onDismiss?.(row.noticeKey)}
                          >
                            Keep throttled
                          </Button>
                        </>
                      ) : null}
                      {row.model ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => onOpen?.(row.noticeKey)}
                        >
                          View details
                        </Button>
                      ) : null}
                    </div>

                    {error && busyId === "" && expandedId === row.id ? (
                      <p className="mt-2 text-xs text-[var(--status-danger)]" role="alert">
                        {error}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}

function TemporaryAllowancesPanel({ resolutions, now }) {
  const rows = useMemo(() => {
    return Object.entries(resolutions ?? {})
      .map(([key, resolution]) => {
        if (resolution?.phase !== "resolved" || resolution.action !== "allow_once") {
          return null;
        }
        if (!Number.isFinite(resolution.decidedAt)) return null;
        const minutes = allowOnceMinutes(resolution.ttlMinutes);
        const expiresAt = resolution.decidedAt + minutes * 60 * 1000;
        if (expiresAt <= now) return null;
        return {
          key,
          label: resolution.label || "Application",
          message: resolution.message || "",
          remaining: Math.max(1, Math.ceil((expiresAt - now) / 60000)),
        };
      })
      .filter(Boolean);
  }, [resolutions, now]);

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-sm">Temporarily allowed</CardTitle>
            <CardDescription className="mt-1 text-xs">
              Time-limited allowances. A restriction returns when the time is up. This
              build has no native command to revoke one early.
            </CardDescription>
          </div>
          <StatusBadge>{rows.length} allowed</StatusBadge>
        </div>
      </CardHeader>

      <CardContent className="space-y-2 px-4">
        {rows.length === 0 ? (
          <div className="rounded-md border border-dashed px-4 py-5 text-center">
            <p className="text-sm font-medium">No temporary allowance is active.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              When you allow a live intervention for a limited time, it appears here.
            </p>
          </div>
        ) : (
          rows.map((row) => (
            <div
              key={row.key}
              className="flex items-center gap-3 rounded-lg border bg-[var(--bg-surface-subtle)] px-3 py-2.5"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[var(--bg-surface-hover)] text-muted-foreground">
                <Clock size={16} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-xs font-semibold">{row.label}</strong>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {row.message || "Allowed for a limited time."}
                </p>
              </div>
              <StatusBadge tone="active">{row.remaining} min left</StatusBadge>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function HistoryPanel({ decisions }) {
  const recent = decisions.slice(0, 6);

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-sm">Recent intervention history</CardTitle>
            <CardDescription className="mt-1 text-xs">
              What Data Saver detected and how it was handled.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="px-4">
        {recent.length === 0 ? (
          <div className="rounded-md border border-dashed px-4 py-5 text-center">
            <p className="text-sm font-medium">No outcomes yet.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Committed decisions appear here with their enforcement result.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 px-2 text-[0.68rem]">Application</TableHead>
                  <TableHead className="h-8 px-2 text-[0.68rem]">Event</TableHead>
                  <TableHead className="h-8 px-2 text-[0.68rem]">Outcome</TableHead>
                  <TableHead className="h-8 px-2 text-right text-[0.68rem]">Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((decision) => {
                  const action = ACTION_LABELS[decision.action] || decision.action || "Unknown";
                  const category = activityCategoryLabel(decision.activityCategory);
                  const enforcement =
                    ENFORCEMENT_LABELS[decision.enforcement.status] || "Not reported";
                  const failed =
                    decision.enforcement.status === "failed" ||
                    decision.enforcement.status === "partial";
                  const tone = failed
                    ? "danger"
                    : decision.enforcement.status === "applied"
                      ? "active"
                      : "muted";
                  return (
                    <TableRow key={decision.key}>
                      <TableCell className="px-2 py-2">
                        <strong className="block text-xs font-semibold">
                          {decision.executable || decision.domain || "Unknown target"}
                        </strong>
                        {decision.domain && decision.domain !== decision.executable ? (
                          <span className="block truncate text-[0.68rem] text-muted-foreground">
                            {decision.domain}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-2 py-2">
                        <span className="block text-xs">{category}</span>
                        <span className="block text-[0.68rem] text-muted-foreground">
                          {action}
                        </span>
                      </TableCell>
                      <TableCell className="px-2 py-2">
                        <StatusBadge tone={tone}>{enforcement}</StatusBadge>
                      </TableCell>
                      <TableCell className="px-2 py-2 text-right text-xs tabular-nums text-muted-foreground">
                        {formatDecisionTime(decision.timestamp) || "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PoliciesPanel() {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-sm">Protection policies</CardTitle>
            <CardDescription className="mt-1 text-xs">
              How Data Saver responds to network activity.
            </CardDescription>
          </div>
          <StatusBadge>Not configurable yet</StatusBadge>
        </div>
      </CardHeader>

      <CardContent className="px-4">
        <ul className="divide-y">
          {POLICIES.map((policy) => (
            <li key={policy.label} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <span className="block text-xs font-semibold">{policy.label}</span>
                <span className="block text-xs text-muted-foreground">{policy.detail}</span>
              </div>
              <Switch
                checked={false}
                disabled
                aria-label={`${policy.label} (not connected in this build)`}
              />
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          These switches are not connected to the native service. Data Saver still
          enforces the rules it already holds.
        </p>
      </CardContent>
    </Card>
  );
}

function OverviewPage({
  status,
  notices,
  evidenceByKey,
  resolutions,
  onAction,
  onDismiss,
  onOpen,
  disabled,
  busy,
  onChangeMode,
  processes = [],
}) {
  const now = useNow();
  const processUsage = useMemo(() => collectProcessUsage(processes), [processes]);

  const rows = useMemo(
    () =>
      buildInterventionRows({
        notices,
        evidenceByKey,
        resolutions,
        status,
        processUsage,
      }),
    [notices, evidenceByKey, resolutions, status, processUsage],
  );

  const attentionCount = notices.filter(
    (notice) => resolutions?.[notice.key]?.phase !== "resolved",
  ).length;

  return (
    <>
      <section
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr_1fr]"
        aria-label="Data Saver summary"
      >
        <StatusCard
          status={status}
          disabled={disabled}
          busy={busy}
          onChange={onChangeMode}
        />
        <StatCard
          label="Currently throttled"
          icon={ShieldAlert}
          value={status.throttled.length}
          caption="Applications restricted now"
        />
        <StatCard
          label="Interventions today"
          icon={ShieldCheck}
          value={countDecisionsToday(status.decisions)}
          caption="Across all applications"
        />
        <StatCard
          label="Needs attention"
          icon={AlertTriangle}
          value={attentionCount}
          caption="Waiting for a decision"
        />
      </section>

      <ActiveInterventionsPanel
        rows={rows}
        onAction={onAction}
        onDismiss={onDismiss}
        onOpen={onOpen}
      />

      <TemporaryAllowancesPanel resolutions={resolutions} now={now} />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.4fr_1fr]">
        <HistoryPanel decisions={status.decisions} />
        <PoliciesPanel />
      </div>
    </>
  );
}


function InterventionDetailView({ interventions, interventionKey, onNavigate }) {
  const notices = interventions?.notices ?? [];
  const notice = notices.find((item) => item.key === interventionKey) ?? null;

  if (!notice) {
    return (
      <section className="saver-panel" aria-labelledby="intervention-missing-title">
        <div className="saver-panel-head">
          <div>
            <h2 id="intervention-missing-title">Intervention no longer live</h2>
            <p className="saver-panel-caption">
              Only the live or retained notice can open in full. Its outcome, if
              any, remains in the recent outcomes audit list.
            </p>
          </div>
        </div>
        <div className="saver-empty">
          <strong>This intervention is no longer retained.</strong>
          <p>
            It was dismissed or replaced before it opened. Choose another live
            intervention or return to the overview.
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
      </section>
    );
  }

  return (
    <DataSaverInterventionDetail
      notice={notice}
      evidence={interventions?.evidenceByKey?.[notice.key] ?? null}
      evidenceState={interventions?.evidenceStates?.[notice.key] ?? "ready"}
      resolution={interventions?.resolutions?.[notice.key] ?? null}
      onAction={interventions?.onAction}
      onDismiss={(key) => {
        interventions?.onDismiss?.(key);
        onNavigate?.("datasaver");
      }}
      onRetryEvidence={interventions?.onRetryEvidence}
      onBack={() => onNavigate?.("datasaver")}
    />
  );
}

export function DataSaverPage({
  view = "overview",
  onNavigate,
  onOpenIntervention,
  interventionKey = "",
  interventions,
  processes = [],
}) {
  const bridgeAvailable = isAvailable();
  const [status, setStatus] = useState(() => normalizeStatus({}));
  const [error, setError] = useState("");
  const [commandError, setCommandError] = useState("");
  const [busy, setBusy] = useState(false);
  // A poll that started before a mode change must not overwrite the newer
  // snapshot with the pre-change one when it lands afterwards.
  const commandSeq = useRef(0);

  // Development-only fixtures for the plain-browser design preview. The import
  // sits behind `import.meta.env.DEV`, which Vite replaces with false in a
  // production build, so the fixture module is not even emitted as a chunk.
  // Without a bridge in production the page keeps its honest empty state.
  useEffect(() => {
    if (bridgeAvailable || !import.meta.env.DEV) return undefined;

    let cancelled = false;
    import("../../data/dataSaverPreview.js")
      .then(({ PREVIEW_STATUS }) => {
        if (!cancelled) setStatus(normalizeStatus(PREVIEW_STATUS));
      })
      .catch(() => {
        // A failed preview load leaves the empty state, never a fabricated one.
      });

    return () => {
      cancelled = true;
    };
  }, [bridgeAvailable]);

  useEffect(() => {
    if (!bridgeAvailable) return undefined;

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
  }, [bridgeAvailable]);

  const changeMode = async (next) => {
    if (!bridgeAvailable || busy || next === status.mode) return;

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
      {!bridgeAvailable && !import.meta.env.DEV ? (
        <p className="saver-bridge-note" role="status">
          The native Data Saver service is unavailable in this window. Status and
          controls cannot be read or changed here.
        </p>
      ) : null}

      {view === "intervention" ? (
        <InterventionDetailView
          interventions={interventions}
          interventionKey={interventionKey}
          onNavigate={onNavigate}
        />
      ) : (
        <>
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

          <OverviewPage
            status={status}
            notices={interventions?.notices ?? []}
            evidenceByKey={interventions?.evidenceByKey}
            resolutions={interventions?.resolutions}
            onAction={interventions?.onAction}
            onDismiss={interventions?.onDismiss}
            onOpen={onOpenIntervention}
            disabled={!bridgeAvailable}
            busy={busy}
            onChangeMode={changeMode}
            processes={processes}
          />
        </>
      )}
    </div>
  );
}
