import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  ChevronDown,
  ChevronRight,
  Clock,
  History as HistoryIcon,
  Gauge,
  Inbox,
  Info,
  Leaf,
  Lock,
  Radio,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert.jsx";
import { Badge } from "./ui/badge.jsx";
import { Button } from "./ui/button.jsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card.jsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./ui/empty.jsx";
import { Input } from "./ui/input.jsx";
import { Progress } from "./ui/progress.jsx";
import { Switch } from "./ui/switch.jsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs.jsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table.jsx";
import {
  getDataSaverStatus,
  isAvailable,
  request,
  setDataSaverMode,
} from "../../bridge/client.js";
import {
  allowOnceMinutes,
  formatBytes,
  formatBytesString,
  formatRate,
} from "../../utils/formatters.js";
import { DataSaverInterventionDetail } from "./DataSaverInterventionDetail.jsx";
import { ResolutionHistoryPage } from "./ResolutionHistoryPage.jsx";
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
    icon: Gauge,
    tone: "active",
  },
  {
    label: "Background protection",
    detail: "Monitor excessive background usage.",
    icon: Radio,
    tone: "accent",
  },
  {
    label: "Bandwidth spike detection",
    detail: "Detect unusual traffic patterns.",
    icon: Activity,
    tone: "warning",
  },
  {
    label: "Notify on intervention",
    detail: "Notify when an app is restricted.",
    icon: Bell,
    tone: "violet",
  },
];

const FILTERS = [
  { id: "all", label: "All" },
  { id: "throttled", label: "Throttled" },
  { id: "attention", label: "Needs attention" },
];

const HISTORY_FILTERS = [
  { id: "all", label: "All" },
  { id: "throttled", label: "Throttled" },
  { id: "allowed", label: "Allowed" },
  { id: "failed", label: "Warnings" },
];

/** Groups one committed decision by the outcome the audit recorded. */
function matchesHistoryFilter(decision, filter) {
  if (filter === "throttled") {
    return decision.action === "throttle" || decision.action === "block";
  }
  if (filter === "allowed") {
    return decision.action === "allow" || decision.action === "notify";
  }
  if (filter === "failed") {
    return (
      decision.enforcement.status === "failed" ||
      decision.enforcement.status === "partial"
    );
  }
  return true;
}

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
/**
 * Maps an executable key to the friendly display name the overview reports
 * for that application, when a process row supplies one.
 */
function collectProcessNames(processes) {
  const names = {};
  const visit = (rows) => {
    for (const row of rows || []) {
      const key = nameKey(row?.iconKey || row?.name);
      const label = cleanText(row?.name);
      if (key && label && !names[key]) names[key] = label;
      if (Array.isArray(row?.subprocesses)) visit(row.subprocesses);
    }
  };
  visit(processes);
  return names;
}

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

/**
 * Application icons.
 *
 * `overview.icon` answers with a data URI for one executable name, so every
 * name is asked for once and kept for the life of the module. A request in
 * flight is cached as `null`; a failed name is dropped so a later visit can try
 * again. An icon that is not resolved leaves the monogram in place.
 */
const ICON_CACHE = new Map();

function iconNameKeys(value) {
  const full = cleanText(value).toLowerCase();
  const short = nameKey(value);
  if (!full) return short ? [short] : [];
  return short && short !== full ? [full, short] : [full];
}

function indexIcons(icons) {
  const index = {};
  for (const [key, value] of Object.entries(icons ?? {})) {
    if (typeof value !== "string" || !value) continue;
    for (const name of iconNameKeys(key)) {
      if (!index[name]) index[name] = value;
    }
  }
  return index;
}

/** The resolved icon for one application name, or "" when there is none. */
function pickIcon(icons, name) {
  for (const key of iconNameKeys(name)) {
    if (icons?.[key]) return icons[key];
  }
  return "";
}

/**
 * Resolves icons for a set of names. Icons the shell already fetched for the
 * live process list are reused, so a name is never requested twice.
 */
function useApplicationIcons(names, providedIcons) {
  const [loaded, setLoaded] = useState({});
  const provided = useMemo(() => indexIcons(providedIcons), [providedIcons]);

  const wanted = useMemo(() => {
    const set = new Set();
    for (const name of names) {
      const full = cleanText(name).toLowerCase();
      if (full) set.add(full);
    }
    return [...set];
  }, [names]);

  useEffect(() => {
    if (!isAvailable()) return undefined;
    let cancelled = false;

    for (const key of wanted) {
      if (provided[key] || ICON_CACHE.has(key)) continue;
      ICON_CACHE.set(key, null);

      request("overview.icon", { name: key }, { timeoutMs: 5000 })
        .then((result) => {
          const icon = result?.icon;
          if (typeof icon !== "string" || !icon.startsWith("data:image/")) {
            ICON_CACHE.delete(key);
            return;
          }
          ICON_CACHE.set(key, icon);
          if (cancelled) return;
          setLoaded((previous) =>
            previous[key] === icon ? previous : { ...previous, [key]: icon },
          );
        })
        .catch((error) => {
          ICON_CACHE.delete(key);
          console.warn(`overview.icon unavailable for ${key}.`, error);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [wanted, provided]);

  return useMemo(() => {
    const index = { ...provided };
    for (const [key, value] of ICON_CACHE) {
      if (typeof value === "string" && value && !index[key]) index[key] = value;
    }
    return index;
    // `loaded` is the signal that a cached icon just arrived.
  }, [provided, loaded]);
}

const ICON_TONES = {
  active: "bg-[var(--status-active-bg)] text-[var(--status-active)]",
  warning: "bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
  danger: "bg-[var(--status-danger-bg)] text-[var(--status-danger)]",
  accent: "bg-[var(--accent-primary-glow)] text-[var(--accent-primary)]",
  violet: "bg-[var(--status-violet-bg)] text-[var(--status-violet)]",
};

/** The protection state and its switch, as one strip above the metrics. */
function StatusStrip({ status, disabled, busy, onChange }) {
  const captureState = !status.servicesAvailable
    ? "Service unavailable"
    : status.capture.running
      ? `Capture active${status.capture.adapter ? ` · ${status.capture.adapter}` : ""}`
      : "Capture stopped";

  return (
    <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`grid size-10 shrink-0 place-items-center rounded-xl ${
              status.enforcing ? ICON_TONES.active : ICON_TONES.accent
            }`}
            aria-hidden="true"
          >
            <ShieldCheck size={20} strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">
                {status.enforcing ? "Protection active" : "Protection off"}
              </p>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.7rem] font-medium ${
                  status.servicesAvailable
                    ? "border-transparent bg-[var(--status-active-bg)] text-[var(--status-active)]"
                    : "text-muted-foreground"
                }`}
              >
                <span
                  className={`size-1.5 shrink-0 rounded-full ${
                    status.servicesAvailable
                      ? "bg-[var(--status-active)]"
                      : "bg-[var(--text-muted)]"
                  }`}
                  aria-hidden="true"
                />
                {status.servicesAvailable ? "Service online" : "Service offline"}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {status.enforcing
                ? "Automatic intervention enabled. Traffic above your rules is limited."
                : "Traffic is measured; no automatic limit is applied."}
            </p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-4">
          <div className="text-right">
            <span className="block text-[0.65rem] tracking-wide text-muted-foreground uppercase">
              Capture
            </span>
            <span className="block text-xs font-medium">
              {busy ? "Applying…" : captureState}
            </span>
          </div>
          <label
            htmlFor="saver-enforce"
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${
              status.enforcing
                ? "border-transparent bg-[var(--status-active-bg)]"
                : "bg-muted/40"
            }`}
          >
            <Switch
              id="saver-enforce"
              checked={status.enforcing}
              disabled={disabled || busy}
              onCheckedChange={(checked) => onChange(checked ? "enforce" : "off")}
            />
            <span className="text-xs font-medium">Enforce</span>
          </label>
        </div>
      </div>
    </Card>
  );
}

function StatCard({ label, value, unit, caption, icon: Icon, tone = "accent" }) {
  return (
    <Card className="gap-0 rounded-xl py-0 shadow-sm">
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="flex items-center gap-2 pt-1 text-xs font-medium text-muted-foreground">
            {Icon ? <Icon size={14} strokeWidth={1.9} aria-hidden="true" /> : null}
            {label}
          </span>
          {Icon ? (
            <span
              className={`grid size-11 shrink-0 place-items-center rounded-xl ${
                ICON_TONES[tone] ?? ICON_TONES.accent
              }`}
              aria-hidden="true"
            >
              <Icon size={20} strokeWidth={1.9} />
            </span>
          ) : null}
        </div>
        <div className="mt-auto min-w-0">
          <p className="flex items-baseline gap-1.5 text-3xl leading-none font-semibold tracking-tight tabular-nums">
            {value}
            {unit ? (
              <span className="text-sm font-medium text-muted-foreground">{unit}</span>
            ) : null}
          </p>
          <p className="mt-2.5 text-xs text-muted-foreground">{caption}</p>
        </div>
      </div>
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

/** One section header: icon, title, count badge, and an optional action. */
function SectionHead({ icon: Icon, title, description, badge, children }) {
  return (
    <header className="border-b px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon
            size={16}
            strokeWidth={1.9}
            aria-hidden="true"
            className="shrink-0 text-muted-foreground"
          />
          <h2 className="text-sm font-semibold">{title}</h2>
          {badge}
        </div>
        {children}
      </div>
      {description ? (
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
    </header>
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
  processNames,
}) {
  const rows = [];
  const covered = new Set();

  for (const notice of notices) {
    const evidence = evidenceByKey?.[notice.key] ?? null;
    const target = cleanText(evidence?.executable);
    const displayName = processNames?.[nameKey(target)] || "";
    const model = normalizeIntervention({ notice, evidence, displayName });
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
      explanation: model.explanation,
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
      explanation: "",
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

function ActiveInterventionsPanel({ rows, icons, onAction, onDismiss, onOpen }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const counts = useMemo(
    () => ({
      all: rows.length,
      throttled: rows.filter((row) => row.restricted).length,
      attention: rows.filter((row) => row.attention).length,
    }),
    [rows],
  );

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
    <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
      <SectionHead
        icon={ShieldAlert}
        title="Active interventions"
        description="Applications and notices Data Saver is handling right now. Open a row to see what was detected."
        badge={
          <StatusBadge tone={rows.length > 0 ? "warning" : "muted"}>
            {rows.length} active
          </StatusBadge>
        }
      />

      <Tabs value={filter} onValueChange={setFilter} className="mt-0 gap-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-y bg-muted/20 px-5 py-2.5">
          <TabsList variant="line" className="h-8 gap-1 p-0">
            {FILTERS.map((option) => (
              <TabsTrigger
                key={option.id}
                value={option.id}
                className="flex-none px-2 text-xs font-medium"
              >
                {option.label}
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[0.65rem] leading-none font-medium tabular-nums text-muted-foreground">
                  {counts[option.id] ?? 0}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="relative w-full sm:w-60">
            <Search
              size={14}
              strokeWidth={1.9}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search applications…"
              aria-label="Search applications"
              className="h-8 bg-background pl-8 text-xs"
            />
          </div>
        </div>

        <TabsContent value={filter} className="mt-0">
        {visible.length === 0 ? (
          <Empty className="border-0 px-5 py-8 md:px-5 md:py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-sm">No applications match this view</EmptyTitle>
              <EmptyDescription className="text-xs">
                A live notice or an enforced throttle appears here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="divide-y">
          {visible.map((row) => {
            const open = expandedId === row.id;
            const busy = busyId === row.id;
            const icon = pickIcon(icons, row.name);
            return (
              <div
                key={row.id}
                className={open ? "bg-muted/30" : "transition-colors hover:bg-muted/20"}
              >
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-5 py-3 text-left"
                  aria-expanded={open}
                  onClick={() => setExpandedId(open ? "" : row.id)}
                >
                  {icon ? (
                    <img
                      src={icon}
                      alt=""
                      width={36}
                      height={36}
                      draggable="false"
                      className="size-9 shrink-0 rounded-lg object-contain"
                    />
                  ) : (
                    <span
                      className={`grid size-9 shrink-0 place-items-center rounded-lg text-sm font-semibold ${
                        row.resolved
                          ? "bg-[var(--status-active-bg)] text-[var(--status-active)]"
                          : "bg-[var(--bg-surface-hover)] text-foreground"
                      }`}
                      aria-hidden="true"
                    >
                      {(row.name || "?").charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <strong className="truncate text-sm font-semibold">{row.name}</strong>
                      {row.attention ? (
                        <StatusBadge tone="warning">
                          <AlertTriangle size={11} aria-hidden="true" />
                          Needs attention
                        </StatusBadge>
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
                    <span className="block text-[0.65rem] tracking-wide text-muted-foreground uppercase">
                      Current rate
                    </span>
                  </span>
                  {row.sinceLimitLabel ? (
                    <span className="hidden w-24 shrink-0 text-right md:block">
                      <span className="block text-xs font-medium tabular-nums">
                        {row.sinceLimitLabel}
                      </span>
                      <span className="block text-[0.65rem] tracking-wide text-muted-foreground uppercase">
                        Since limit
                      </span>
                    </span>
                  ) : null}
                  <StatusBadge tone={row.statusTone}>{row.statusText}</StatusBadge>
                  <ChevronDown
                    size={16}
                    strokeWidth={1.9}
                    aria-hidden="true"
                    className={`shrink-0 text-muted-foreground transition-transform ${
                      open ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {open ? (
                  <div className="border-t bg-background/60 px-5 pt-4 pb-4">
                    {row.model ? (
                      <>
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
                              className="rounded-lg border bg-background px-3 py-2.5"
                            >
                              <span className="block text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
                                {item.label}
                              </span>
                              <strong className="mt-1 block truncate text-sm font-semibold tabular-nums">
                                {item.value}
                              </strong>
                            </div>
                          ))}
                        </div>

                        {!row.rateLabel ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            The overview status does not list this application on the
                            current beat, so its rate and volume are not reported.
                          </p>
                        ) : null}

                        {row.explanation || row.reason ? (
                          <div className="mt-3 overflow-hidden rounded-lg border bg-muted/30">
                            <div className="flex items-center gap-2 border-b px-3 py-2">
                              <Info
                                size={14}
                                strokeWidth={1.9}
                                aria-hidden="true"
                                className="shrink-0 text-[var(--status-warning)]"
                              />
                              <strong className="text-xs font-semibold">
                                {row.restricted
                                  ? "Why was it throttled?"
                                  : "Why was this noticed?"}
                              </strong>
                            </div>
                            <p className="px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                              {row.explanation || row.reason}
                            </p>
                            {row.explanation &&
                            row.reason &&
                            row.reason !== row.explanation ? (
                              <p className="border-t px-3 py-2 text-[0.68rem] leading-relaxed text-muted-foreground">
                                Recorded reason: {row.reason}
                              </p>
                            ) : null}
                          </div>
                        ) : null}

                        {row.evidenceState !== "ready" ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Reading the native evidence…
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-xs leading-relaxed text-muted-foreground">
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

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {row.model && !row.resolved ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy}
                            onClick={() => run(row, "allow_once")}
                          >
                            {busy
                              ? "Working…"
                              : `Allow for ${allowOnceMinutes(row.model.allowOnceTtlMinutes)} min`}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onDismiss?.(row.noticeKey)}
                          >
                            {row.restricted ? "Keep throttled" : "Keep current limit"}
                          </Button>
                        </>
                      ) : null}
                      {row.model ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="ml-auto"
                          onClick={() => onOpen?.(row.noticeKey)}
                        >
                          View details
                          <ChevronRight size={14} strokeWidth={1.9} aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>

                    {error && busyId === "" && expandedId === row.id ? (
                      <Alert variant="destructive" className="mt-3">
                        <AlertTriangle aria-hidden="true" />
                        <AlertTitle>Action not applied</AlertTitle>
                        <AlertDescription>{error}</AlertDescription>
                      </Alert>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          </div>
        )}
        </TabsContent>
      </Tabs>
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
          total: minutes,
        };
      })
      .filter(Boolean);
  }, [resolutions, now]);

  return (
    <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
      <SectionHead
        icon={Clock}
        title="Temporarily allowed"
        description="Time-limited allowances. A restriction returns when the time is up. This build has no native command to revoke one early."
        badge={
          <StatusBadge tone={rows.length > 0 ? "active" : "muted"}>
            {rows.length} allowed
          </StatusBadge>
        }
      />

      <CardContent className="px-5 py-4">
        {rows.length === 0 ? (
          <Empty className="border-0 px-4 py-6 md:px-4 md:py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Clock aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-sm">No temporary allowance is active</EmptyTitle>
              <EmptyDescription className="text-xs">
                When you allow a live intervention for a limited time, it appears here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="space-y-2">
            {rows.map((row) => {
              const percent = row.total
                ? Math.min(100, Math.max(0, (row.remaining / row.total) * 100))
                : 0;
              return (
                <div
                  key={row.key}
                  className="flex items-start gap-3 rounded-lg border bg-muted/20 p-3"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--status-active-bg)] text-[var(--status-active)]">
                    <Clock size={16} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="truncate text-xs font-semibold">{row.label}</strong>
                      <StatusBadge tone="active">{row.remaining} min left</StatusBadge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {row.message || "Allowed for a limited time."}
                    </p>
                    <Progress
                      value={percent}
                      aria-label={`${row.remaining} of ${row.total} minutes remaining`}
                      className="mt-2 h-1.5 bg-[var(--status-active-bg)] [&>[data-slot=progress-indicator]]:bg-[var(--status-active)]"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function HistoryPanel({ decisions, icons, onOpenResolutionHistory }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const counts = useMemo(
    () => ({
      all: decisions.length,
      throttled: decisions.filter((row) => matchesHistoryFilter(row, "throttled")).length,
      allowed: decisions.filter((row) => matchesHistoryFilter(row, "allowed")).length,
      failed: decisions.filter((row) => matchesHistoryFilter(row, "failed")).length,
    }),
    [decisions],
  );

  const visible = useMemo(() => {
    return decisions.filter((decision) => {
      if (!matchesHistoryFilter(decision, filter)) return false;
      if (!needle) return true;
      return `${decision.executable} ${decision.domain} ${activityCategoryLabel(decision.activityCategory)}`
        .toLowerCase()
        .includes(needle);
    });
  }, [decisions, filter, needle]);

  const recent = visible.slice(0, 6);

  return (
    <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
      <SectionHead
        icon={HistoryIcon}
        title="Recent intervention history"
        description="What Data Saver detected and how it was handled."
        badge={<StatusBadge>{visible.length} shown</StatusBadge>}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {HISTORY_FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filter === option.id
                  ? "bg-[var(--accent-primary)] text-[var(--text-on-accent)]"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {option.label}
              <span className="text-[0.65rem] tabular-nums opacity-80">
                {counts[option.id] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              size={14}
              strokeWidth={1.9}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search applications…"
              aria-label="Search intervention history"
              className="h-8 bg-background pl-8 text-xs"
            />
          </div>
          {onOpenResolutionHistory ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenResolutionHistory}
            >
              <HistoryIcon size={14} strokeWidth={1.9} aria-hidden="true" />
              Resolution history
            </Button>
          ) : null}
        </div>
      </div>

      <CardContent className="px-0 pb-2">
        {recent.length === 0 ? (
          <Empty className="border-0 px-5 py-6 md:px-5 md:py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <HistoryIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-sm">
                {decisions.length === 0 ? "No outcomes yet" : "No decisions match this view"}
              </EmptyTitle>
              <EmptyDescription className="text-xs">
                {decisions.length === 0
                  ? "Committed decisions appear here with their enforcement result."
                  : "Try another search term or switch the history filter."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 px-5 text-[0.65rem] font-medium tracking-wide uppercase">
                    Application
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">
                    Event
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">
                    Action
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[0.65rem] font-medium tracking-wide uppercase">
                    Outcome
                  </TableHead>
                  <TableHead className="h-9 px-5 text-right text-[0.65rem] font-medium tracking-wide uppercase">
                    Time
                  </TableHead>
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
                  const icon = pickIcon(
                    icons,
                    decision.executable || decision.domain,
                  );
                  return (
                    <TableRow key={decision.key} className="hover:bg-muted/20">
                      <TableCell className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          {icon ? (
                            <img
                              src={icon}
                              alt=""
                              width={32}
                              height={32}
                              draggable="false"
                              className="size-8 shrink-0 rounded-lg object-contain"
                            />
                          ) : (
                            <span
                              className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--bg-surface-hover)] text-xs font-semibold"
                              aria-hidden="true"
                            >
                              {(decision.executable || decision.domain || "?")
                                .charAt(0)
                                .toUpperCase()}
                            </span>
                          )}
                          <span className="min-w-0">
                            <strong className="block truncate text-xs font-semibold">
                              {decision.executable || decision.domain || "Unknown target"}
                            </strong>
                            {decision.domain && decision.domain !== decision.executable ? (
                              <span className="block truncate text-[0.68rem] text-muted-foreground">
                                {decision.domain}
                              </span>
                            ) : null}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="px-3 py-3 text-xs">{category}</TableCell>
                      <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                        {action}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        <StatusBadge tone={tone}>{enforcement}</StatusBadge>
                      </TableCell>
                      <TableCell className="px-5 py-3 text-right text-xs tabular-nums text-muted-foreground">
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
    <Card className="gap-0 overflow-hidden rounded-xl py-0 shadow-sm">
      <SectionHead
        icon={Lock}
        title="Data Saver policies"
        description="How Data Saver responds to network activity."
        badge={<StatusBadge>Not configurable yet</StatusBadge>}
      />

      <CardContent className="px-5 py-4">
        <ul className="divide-y rounded-lg border">
          {POLICIES.map((policy) => {
            const Icon = policy.icon;
            return (
              <li
                key={policy.label}
                className="flex items-center justify-between gap-3 px-3 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`grid size-9 shrink-0 place-items-center rounded-lg ${
                      ICON_TONES[policy.tone] ?? ICON_TONES.accent
                    }`}
                    aria-hidden="true"
                  >
                    <Icon size={16} strokeWidth={1.9} />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold">{policy.label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {policy.detail}
                    </span>
                  </div>
                </div>
                <Switch
                  checked={false}
                  disabled
                  aria-label={`${policy.label} (not connected in this build)`}
                />
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          <Info size={14} strokeWidth={1.9} aria-hidden="true" className="mt-0.5 shrink-0" />
          <p>
            These switches are not connected to the native service. Data Saver still
            enforces the rules it already holds.
          </p>
        </div>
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
  onOpenResolutionHistory,
  disabled,
  busy,
  onChangeMode,
  processes = [],
  processIcons = {},
}) {
  const now = useNow();
  const processUsage = useMemo(() => collectProcessUsage(processes), [processes]);
  const processNames = useMemo(() => collectProcessNames(processes), [processes]);

  const rows = useMemo(
    () =>
      buildInterventionRows({
        notices,
        evidenceByKey,
        resolutions,
        status,
        processUsage,
        processNames,
      }),
    [notices, evidenceByKey, resolutions, status, processUsage, processNames],
  );

  // One icon per application the page names: the live intervention rows and
  // the audit history. The shell's process icons cover most of them already.
  const iconNames = useMemo(
    () => [
      ...rows.map((row) => row.name),
      ...status.decisions.map(
        (decision) => decision.executable || decision.domain,
      ),
    ],
    [rows, status.decisions],
  );
  const icons = useApplicationIcons(iconNames, processIcons);

  const attentionCount = notices.filter(
    (notice) => resolutions?.[notice.key]?.phase !== "resolved",
  ).length;

  // DS-016 reports the bytes measured since each limit began. A sum over the
  // rows the bridge sent is the only restricted figure this page can state.
  const restrictedBytes = status.throttleUsage.reduce(
    (total, row) => total + row.bytes,
    0,
  );
  const restricted = formatBytes(restrictedBytes);

  return (
    <>
      <StatusStrip
        status={status}
        disabled={disabled}
        busy={busy}
        onChange={onChangeMode}
      />

      <section
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Data Saver summary"
      >
        <StatCard
          label="Currently throttled"
          icon={ShieldAlert}
          tone="warning"
          value={status.throttled.length}
          caption="Applications restricted now"
        />
        <StatCard
          label="Interventions today"
          icon={Activity}
          tone="accent"
          value={countDecisionsToday(status.decisions)}
          caption="Across all applications"
        />
        <StatCard
          label="Data usage restricted"
          icon={Leaf}
          tone="active"
          value={restrictedBytes > 0 ? restricted.value : "—"}
          unit={restrictedBytes > 0 ? restricted.unit : ""}
          caption={
            restrictedBytes > 0
              ? "Measured since the limit began"
              : "No measured usage yet"
          }
        />
        <StatCard
          label="Pending decisions"
          icon={AlertTriangle}
          tone={attentionCount > 0 ? "danger" : "accent"}
          value={attentionCount}
          caption="Awaiting your attention"
        />
      </section>

      <ActiveInterventionsPanel
        rows={rows}
        icons={icons}
        onAction={onAction}
        onDismiss={onDismiss}
        onOpen={onOpen}
      />

      <TemporaryAllowancesPanel resolutions={resolutions} now={now} />

      <HistoryPanel
        decisions={status.decisions}
        icons={icons}
        onOpenResolutionHistory={onOpenResolutionHistory}
      />

      <PoliciesPanel />
    </>
  );
}


function noticeIdentity(notice, evidence) {
  const executable =
    typeof evidence?.executable === "string"
      ? evidence.executable.trim().toLowerCase()
      : "";
  if (executable) return `exe:${executable}`;
  const evidenceId =
    typeof evidence?.identityId === "string" ? evidence.identityId.trim().toLowerCase() : "";
  const noticeId =
    typeof notice?.identityId === "string" ? notice.identityId.trim().toLowerCase() : "";
  const identityId = evidenceId || noticeId;
  if (identityId) return `id:${identityId}`;
  const key = typeof notice?.key === "string" ? notice.key : "";
  const suffix = key.split(":").pop().trim().toLowerCase();
  return suffix ? `key:${suffix}` : `key:${key}`;
}

function InterventionDetailView({
  interventions,
  interventionKey,
  onNavigate,
  processIcons = {},
}) {
  const notices = interventions?.notices ?? [];
  const notice = notices.find((item) => item.key === interventionKey) ?? null;
  const evidenceByKey = interventions?.evidenceByKey ?? {};

  if (!notice) {
    return (
      <Card
        className="gap-0 overflow-hidden py-0 shadow-sm"
        aria-labelledby="intervention-missing-title"
      >
        <CardHeader className="gap-1 px-5 pt-5">
          <CardTitle
            id="intervention-missing-title"
            className="flex items-center gap-2 text-sm"
          >
            <AlertTriangle
              size={16}
              strokeWidth={1.9}
              aria-hidden="true"
              className="text-muted-foreground"
            />
            Intervention no longer live
          </CardTitle>
          <CardDescription className="text-xs">
            Only the live or retained notice can open in full. Its outcome, if any,
            remains in the recent outcomes audit list.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <Empty className="border py-8 md:py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-sm">
                This intervention is no longer retained
              </EmptyTitle>
              <EmptyDescription className="text-xs">
                It was dismissed or replaced before it opened. Choose another live
                intervention or return to the overview.
              </EmptyDescription>
            </EmptyHeader>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onNavigate?.("datasaver")}
            >
              Back to Data Saver overview
            </Button>
          </Empty>
        </CardContent>
      </Card>
    );
  }

  // Every live notice for this application is shown as its own issue on the
  // page, with the notice that opened the page first.
  const identity = noticeIdentity(notice, evidenceByKey[notice.key]);
  const sameApp = notices.filter(
    (item) => noticeIdentity(item, evidenceByKey[item.key]) === identity,
  );
  const ordered = [
    notice,
    ...sameApp.filter((item) => item.key !== notice.key),
  ];
  const issues = ordered.map((item) => ({
    key: item.key,
    notice: item,
    evidence: evidenceByKey[item.key] ?? null,
    evidenceState: interventions?.evidenceStates?.[item.key] ?? "ready",
    resolution: interventions?.resolutions?.[item.key] ?? null,
  }));

  const executable = evidenceByKey[notice.key]?.executable || "";
  const appIcon = executable
    ? pickIcon(indexIcons(processIcons), executable)
    : "";

  return (
    <DataSaverInterventionDetail
      key={notice.key}
      issues={issues}
      currentKey={notice.key}
      appIcon={appIcon}
      resolutionHistory={interventions?.resolutionHistory ?? []}
      onAction={interventions?.onAction}
      onDismiss={(key) => {
        interventions?.onDismiss?.(key);
        onNavigate?.("datasaver");
      }}
      onInspect={interventions?.onInspect}
      onRetryEvidence={interventions?.onRetryEvidence}
      onMarkResolved={interventions?.onMarkResolved}
      onUndoResolved={interventions?.onUndoResolved}
      onViewHistory={() => onNavigate?.("datasaver-history")}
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
  processIcons = {},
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
        <Alert role="status" className="bg-muted/40">
          <Info aria-hidden="true" />
          <AlertTitle>Native Data Saver service unavailable</AlertTitle>
          <AlertDescription>
            Status and controls cannot be read or changed in this window.
          </AlertDescription>
        </Alert>
      ) : null}

      {view === "intervention" ? (
        <InterventionDetailView
          interventions={interventions}
          interventionKey={interventionKey}
          onNavigate={onNavigate}
          processIcons={processIcons}
        />
      ) : view === "history" ? (
        <ResolutionHistoryPage
          entries={interventions?.resolutionHistory ?? []}
          onBack={() => onNavigate?.("datasaver")}
          onReopen={interventions?.onUndoResolved}
        />
      ) : (
        <>
          {commandError ? (
            <Alert variant="destructive">
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>The mode could not be changed</AlertTitle>
              <AlertDescription>{commandError}</AlertDescription>
            </Alert>
          ) : null}
          {error ? (
            <Alert variant="destructive">
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>Status could not be read</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <OverviewPage
            status={status}
            notices={interventions?.notices ?? []}
            evidenceByKey={interventions?.evidenceByKey}
            resolutions={interventions?.resolutions}
            onAction={interventions?.onAction}
            onDismiss={interventions?.onDismiss}
            onOpen={onOpenIntervention}
            onOpenResolutionHistory={() => onNavigate?.("datasaver-history")}
            disabled={!bridgeAvailable}
            busy={busy}
            onChangeMode={changeMode}
            processes={processes}
            processIcons={processIcons}
          />
        </>
      )}
    </div>
  );
}
