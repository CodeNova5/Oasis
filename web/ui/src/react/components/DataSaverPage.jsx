import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Inbox, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert.jsx";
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
import {
  getDataSaverStatus,
  isAvailable,
  request,
  setDataSaverMode,
} from "../../bridge/client.js";
import { allowOnceMinutes, formatBytesString, formatRate } from "../../utils/formatters.js";
import { normalizeIntervention } from "../../state/interventionModel.js";
import { DataSaverDashboard } from "./DataSaverDashboardPreview.jsx";
import { DataSaverInterventionDetail } from "./DataSaverInterventionDetail.jsx";
import { InterventionHistoryPage } from "./InterventionHistoryPage.jsx";

/**
 * Data Saver surfaces.
 *
 * The overview follows the dashboard design: a status and metric row, the
 * live traffic chart, the interventions with expandable details, the pending
 * decisions, the time-limited allowances and the recent activity.
 *
 * Only fields the native service reports are rendered. A value the bridge does
 * not send stays empty and the surface says so instead of filling a plausible
 * number.
 *
 * Development-only fixtures for the plain-browser design preview are loaded
 * behind `import.meta.env.DEV`, so neither the module nor its strings reach a
 * packaged build.
 */

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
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

function OverviewPage({
  status,
  notices,
  evidenceByKey,
  resolutions,
  onAction,
  onDismiss,
  onOpen,
  onOpenResolutionHistory,
  onNavigate,
  disabled,
  busy,
  onChangeMode,
  processes = [],
  processIcons = {},
  telemetry,
}) {
  const now = useNow(1000);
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

  // One icon per application the ledger names.
  const iconNames = useMemo(() => rows.map((row) => row.name), [rows]);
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

  return (
    <DataSaverDashboard
      status={status}
      rows={rows}
      icons={icons}
      resolutions={resolutions}
      decisions={status.decisions}
      now={now}
      interventionsToday={countDecisionsToday(status.decisions)}
      attentionCount={attentionCount}
      restrictedBytes={restrictedBytes}
      telemetry={telemetry}
      disabled={disabled}
      busy={busy}
      onChangeMode={onChangeMode}
      onAction={onAction}
      onDismiss={onDismiss}
      onOpen={onOpen}
      onNavigate={onNavigate}
      onOpenResolutionHistory={onOpenResolutionHistory}
    />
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
  decisions = [],
  onNavigate,
  processIcons = {},
}) {
  const notices = interventions?.notices ?? [];
  const evidenceByKey = interventions?.evidenceByKey ?? {};
  const notice = notices.find((item) => item.key === interventionKey) ?? null;
  const decision =
    notice || !interventionKey
      ? null
      : (Array.isArray(decisions) ? decisions : []).find(
          (item) =>
            (item.noticeKey && item.noticeKey === interventionKey) ||
            item.key === interventionKey,
        ) || null;

  if (!notice && !decision) {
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
  // page, with the notice that opened the page first. A history row whose
  // notice is no longer live still opens the application page from its
  // recorded decision, together with any live notices for the same app.
  let issues;
  let currentKey;
  let executable;

  if (notice) {
    const identity = noticeIdentity(notice, evidenceByKey[notice.key]);
    const sameApp = notices.filter(
      (item) => noticeIdentity(item, evidenceByKey[item.key]) === identity,
    );
    const ordered = [
      notice,
      ...sameApp.filter((item) => item.key !== notice.key),
    ];
    issues = ordered.map((item) => ({
      key: item.key,
      notice: item,
      evidence: evidenceByKey[item.key] ?? null,
      evidenceState: interventions?.evidenceStates?.[item.key] ?? "ready",
      resolution: interventions?.resolutions?.[item.key] ?? null,
    }));
    currentKey = notice.key;
    executable = evidenceByKey[notice.key]?.executable || "";
  } else {
    const key = decision.noticeKey || decision.key;
    const decisionExe = nameKey(decision.executable);
    const sameAppLive = decisionExe
      ? notices.filter(
          (item) =>
            nameKey(evidenceByKey[item.key]?.executable || "") === decisionExe,
        )
      : [];
    issues = [
      ...sameAppLive.map((item) => ({
        key: item.key,
        notice: item,
        evidence: evidenceByKey[item.key] ?? null,
        evidenceState: interventions?.evidenceStates?.[item.key] ?? "ready",
        resolution: interventions?.resolutions?.[item.key] ?? null,
      })),
      {
        key,
        notice: {
          key,
          title: decision.reason || "",
          message: decision.reason || "",
          identityId: "",
          actions: [],
        },
        evidence: {
          executable: decision.executable,
          domain: decision.domain,
          activityCategory: decision.activityCategory,
          action: decision.action,
          direction: decision.direction,
          status: decision.enforcement?.status || "",
          enforcementMessage: decision.enforcement?.message || "",
          rateBitsPerSecond: decision.rateBitsPerSecond,
          reason: decision.reason,
        },
        evidenceState: "ready",
        resolution: null,
      },
    ];
    currentKey = key;
    executable = decision.executable || "";
  }

  const appIcon = executable
    ? pickIcon(indexIcons(processIcons), executable)
    : "";

  return (
    <DataSaverInterventionDetail
      key={currentKey}
      issues={issues}
      currentKey={currentKey}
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
  telemetry,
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
          decisions={status.decisions}
          onNavigate={onNavigate}
          processIcons={processIcons}
        />
      ) : view === "history" ? (
        <InterventionHistoryPage
          decisions={status.decisions}
          notices={interventions?.notices ?? []}
          evidenceByKey={interventions?.evidenceByKey ?? {}}
          onBack={() => onNavigate?.("datasaver")}
          onOpen={onOpenIntervention}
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
            onNavigate={onNavigate}
            disabled={!bridgeAvailable}
            busy={busy}
            onChangeMode={changeMode}
            processes={processes}
            processIcons={processIcons}
            telemetry={telemetry}
          />
        </>
      )}
    </div>
  );
}
