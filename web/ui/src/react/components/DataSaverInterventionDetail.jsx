import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Blocks,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  Gauge,
  Globe,
  Info,
  MoreHorizontal,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Tag,
} from "lucide-react";
import { Button } from "./ui/button.jsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.jsx";
import { domainIssueFor } from "../../data/domainLibrary.js";
import {
  formatFirstDetected,
  normalizeIntervention,
} from "../../state/interventionModel.js";

/**
 * The single-application intervention page.
 *
 * One application owns the screen: a summary header, its live issues as
 * accordion cards with recommended steps, an application-level policy choice,
 * and the context reported by the native service. Every value comes from the
 * native notice and evidence summary; nothing is inferred.
 */

const CATEGORY_ICONS = {
  spike: Activity,
  "high-bandwidth": Activity,
  background: Clock,
  consumption: Database,
};

const LIBRARY_ICONS = {
  package: Package,
  blocks: Blocks,
};

const CATEGORY_TONES = {
  spike: "amber",
  "high-bandwidth": "amber",
  consumption: "amber",
  background: "violet",
};

const ACTION_STATES = {
  failed: {
    title: "The action was not applied.",
    message: "Nothing changed. You can try again or dismiss this notice.",
  },
  expired: {
    title: "This notice has expired.",
    message:
      "The native service no longer holds this notice, so it cannot be acted on. Dismiss it to clear the page.",
  },
  "bridge-unavailable": {
    title: "The native service is unavailable.",
    message:
      "The action never reached Data Saver. Try again once the service is running.",
  },
};

// Well-known ports shown next to the remote address, matching the native
// packet service names. An unlisted port shows the transport protocol instead.
const SERVICE_NAMES = {
  80: "HTTP",
  443: "HTTPS",
  53: "DNS",
  22: "SSH",
  25: "SMTP",
  587: "SMTP",
  110: "POP3",
  143: "IMAP",
  993: "IMAP",
  995: "POP3",
  3306: "MySQL",
  5432: "Postgres",
  3389: "RDP",
  445: "SMB",
  8080: "HTTP-Alt",
  8443: "HTTPS-Alt",
};

function destinationChipFor(destination) {
  if (!destination) return "";
  const port = destination.port || 0;
  if (!port) return destination.protocol || "";
  const service = SERVICE_NAMES[port] || destination.protocol || "Port";
  return `${service} ${port}`;
}

const EVIDENCE_MESSAGES = {
  missing:
    "The native service did not report evidence for this issue. The notice and its actions are still current.",
  expired:
    "The evidence for this issue is no longer retained by the native service, so it cannot be shown.",
  "bridge-unavailable":
    "The native Data Saver service is unavailable, so the evidence could not be read.",
  unavailable:
    "The native service did not report evidence for this issue. The notice and its actions are still current.",
};

function resolutionMessage(resolution, allowOnceTtlMinutes) {
  if (!resolution || resolution.phase !== "resolved") return "";
  if (resolution.message) return resolution.message;
  if (resolution.action === "always_allow") {
    return "Always allowed. A pinned rule now covers this application.";
  }
  return `Allowed for ${allowOnceTtlMinutes} minutes. This flow is paused; other transfers are still checked.`;
}

function applicationName(executable) {
  const raw = typeof executable === "string" ? executable.trim() : "";
  if (!raw) return "Application";
  const base = raw.split(/[\\/]/).pop().replace(/\.exe$/i, "").trim();
  if (!base) return "Application";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function initialPolicyFor(issues) {
  for (const issue of issues || []) {
    const resolution = issue?.resolution;
    if (
      resolution?.phase === "resolved" &&
      (resolution.action === "allow_once" || resolution.action === "always_allow")
    ) {
      return resolution.action;
    }
  }
  return "keep";
}

export function DataSaverInterventionDetail({
  issues = [],
  currentKey = "",
  appIcon = "",
  resolutionHistory = [],
  onAction,
  onDismiss,
  onInspect,
  onRetryEvidence,
  onMarkResolved,
  onUndoResolved,
  onViewHistory,
  onBack,
}) {
  const [expanded, setExpanded] = useState({});
  const [doneSteps, setDoneSteps] = useState({});
  const [markedResolved, setMarkedResolved] = useState(() => {
    const initial = {};
    for (const entry of resolutionHistory || []) {
      if (entry?.key) {
        initial[entry.key] = {
          title: entry.title,
          time: entry.resolvedAt,
        };
      }
    }
    return initial;
  });
  const [resolvingKey, setResolvingKey] = useState("");
  const [policyDialogOpen, setPolicyDialogOpen] = useState(false);
  const [confirmAllow, setConfirmAllow] = useState(false);
  const [pendingToken, setPendingToken] = useState("");
  const [selectedPolicy, setSelectedPolicy] = useState(() =>
    initialPolicyFor(issues),
  );
  const [pendingPolicy, setPendingPolicy] = useState(() =>
    initialPolicyFor(issues),
  );
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!Array.isArray(resolutionHistory) || resolutionHistory.length === 0) return;
    setMarkedResolved((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const entry of resolutionHistory) {
        if (entry?.key && !next[entry.key]) {
          next[entry.key] = {
            title: entry.title,
            time: entry.resolvedAt,
          };
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [resolutionHistory]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const primaryIssue =
    issues.find((issue) => issue.key === currentKey) || issues[0] || null;

  const items = [];
  for (const issue of issues) {
    const model = normalizeIntervention({
      notice: issue.notice,
      evidence: issue.evidence,
    });
    if (!model) continue;

    const resolution = issue.resolution || null;
    const actionState = resolution?.phase || "";
    const actionResolved = actionState === "resolved";
    const marked = markedResolved[model.key] || null;
    const resolved = Boolean(marked) || actionResolved;
    const entry = domainIssueFor(model.identity.domain);
    const domain = model.identity.domain;
    const tone = CATEGORY_TONES[model.category.token] || "neutral";

    const impactLabel = model.throttle.active
      ? `Limited to ${model.throttle.label}`
      : model.statusLabel && model.statusLabel !== "Status not reported"
        ? model.statusLabel
        : "Reported by NetGuard";

    items.push({
      key: model.key,
      model,
      tone,
      evidenceState: issue.evidenceState || "ready",
      resolution,
      actionState,
      actionResolved,
      marked,
      resolved,
      title:
        entry?.title || model.title || `${model.category.label} activity`,
      domain: domain || model.identity.executable || "Destination not reported",
      executable: model.identity.executable,
      firstDetectedAt: model.firstDetectedAt,
      destination: model.destination,
      summary:
        entry?.summary ||
        model.explanation ||
        model.message ||
        "The native service did not describe this activity.",
      purpose:
        entry?.title ||
        (model.category.known ? model.category.label : "Not reported"),
      whyItMatters:
        entry?.whyItMatters ||
        model.explanation ||
        entry?.whereItComesFrom ||
        "The native service did not describe why this activity matters.",
      impactLabel,
      steps: entry?.steps?.length ? [...entry.steps] : model.nextSteps,
      note:
        entry?.note ||
        "Marking this issue as resolved records your review. It does not change the Data Saver policy.",
      icon:
        (entry?.icon && LIBRARY_ICONS[entry.icon]) ||
        CATEGORY_ICONS[model.category.token] ||
        ShieldAlert,
    });
  }

  if (items.length === 0) return null;

  const primaryItem =
    items.find((item) => item.key === primaryIssue?.key) || items[0];
  const executable = primaryItem.model.identity.executable;
  const appName = applicationName(executable);
  const firstDetected = formatFirstDetected(primaryItem.firstDetectedAt);
  const resolvedCount = items.filter((item) => item.resolved).length;
  const openCount = items.length - resolvedCount;
  const allowOnceTtlMinutes =
    items.find((item) => item.model.actions.includes("allow_once"))?.model
      .allowOnceTtlMinutes ||
    primaryItem.model.allowOnceTtlMinutes ||
    60;
  const canAlwaysAllow = items.some(
    (item) => !item.marked && item.model.actions.includes("always_allow"),
  );
  const canAllowOnce = items.some(
    (item) => !item.marked && item.model.actions.includes("allow_once"),
  );
  const throttleActive = primaryItem.model.throttle.active;
  const throttleLabel = primaryItem.model.throttle.label;
  const busy = Boolean(pendingToken);

  const policyMeta = {
    keep: {
      title: throttleActive ? "Keep throttled" : "Keep current policy",
      sub: throttleActive
        ? `Automatic restriction is active (${throttleLabel})`
        : "Current handling stays in place",
      hero: throttleActive
        ? "Currently throttled by NetGuard"
        : "Kept under the current policy",
    },
    allow_once: {
      title: "Temporarily allow",
      sub: `Allowed for the next ${allowOnceTtlMinutes} minutes`,
      hero: "Temporarily allowed by NetGuard",
    },
    always_allow: {
      title: "Always allow",
      sub: "Excluded from throttling",
      hero: "Allowed by NetGuard policy",
    },
  };
  const currentPolicy = policyMeta[selectedPolicy] || policyMeta.keep;

  const contextItems = [
    {
      label: "Detected by",
      value: `Data Saver · ${
        primaryItem.model.category.known
          ? `${primaryItem.model.category.label} detection`
          : "Activity notice"
      }`,
    },
  ];

  const isExpanded = (item, index) =>
    expanded[item.key] !== undefined ? expanded[item.key] : index === 0;
  const allExpanded = items.every((item, index) => isExpanded(item, index));

  const toggleIssue = (key) => {
    const index = items.findIndex((item) => item.key === key);
    setExpanded((previous) => ({
      ...previous,
      [key]: !(previous[key] !== undefined ? previous[key] : index === 0),
    }));
  };

  const toggleExpandAll = () => {
    const next = !allExpanded;
    setExpanded(
      Object.fromEntries(items.map((item) => [item.key, next])),
    );
  };

  const toggleStep = (key, stepIndex) => {
    setDoneSteps((previous) => {
      const current = previous[key] || {};
      return {
        ...previous,
        [key]: { ...current, [stepIndex]: !current[stepIndex] },
      };
    });
  };

  const applyToken = async (token) => {
    const targets = items.filter(
      (item) => !item.marked && item.model.actions.includes(token),
    );
    if (targets.length === 0) {
      setError("The native service did not offer this action for this issue.");
      return false;
    }
    setPendingToken(token);
    setError("");
    try {
      for (const target of targets) {
        await onAction?.(target.key, token, {
          confirmed: token === "always_allow",
        });
      }
      setSelectedPolicy(token);
      setToast(
        token === "always_allow"
          ? 'Application policy updated to "Always allow"'
          : 'Application policy updated to "Temporarily allow"',
      );
      return true;
    } catch (actionError) {
      setError(actionError.message || "The action could not be applied.");
      return false;
    } finally {
      setPendingToken("");
    }
  };

  const openPolicyDialog = () => {
    setPendingPolicy(selectedPolicy);
    setConfirmAllow(false);
    setError("");
    setPolicyDialogOpen(true);
  };

  const applyPolicySelection = async () => {
    if (busy) return;
    if (pendingPolicy === "keep") {
      setPolicyDialogOpen(false);
      setConfirmAllow(false);
      setToast("Current policy unchanged");
      return;
    }
    if (pendingPolicy === "always_allow" && !confirmAllow) {
      setConfirmAllow(true);
      return;
    }
    if (pendingPolicy === "always_allow" && !canAlwaysAllow) return;
    if (pendingPolicy === "allow_once" && !canAllowOnce) return;

    const applied = await applyToken(pendingPolicy);
    if (applied) {
      setPolicyDialogOpen(false);
      setConfirmAllow(false);
    }
  };

  const retryIssue = async (item, token) => {
    setPendingToken(token);
    setError("");
    try {
      await onAction?.(item.key, token, {
        confirmed: token === "always_allow",
      });
      setSelectedPolicy(token);
    } catch (actionError) {
      setError(actionError.message || "The action could not be applied.");
    } finally {
      setPendingToken("");
    }
  };

  const toggleResolved = async (item) => {
    if (item.actionResolved || resolvingKey) return;
    setError("");
    setResolvingKey(item.key);
    try {
      if (item.marked) {
        await onUndoResolved?.(item.key);
        setMarkedResolved((previous) => {
          const next = { ...previous };
          delete next[item.key];
          return next;
        });
        setToast("Issue reopened");
      } else {
        const stored = await onMarkResolved?.({
          key: item.key,
          identityId: item.model.identity.identityId || "",
          executable: item.model.identity.executable || "",
          domain: item.domain || "",
          title: item.title,
          detail:
            resolutionMessage(item.resolution, item.model.allowOnceTtlMinutes) ||
            "Marked resolved by you.",
        });
        setMarkedResolved((previous) => ({
          ...previous,
          [item.key]: {
            title: item.title,
            time: stored?.resolvedAt || new Date().toISOString(),
          },
        }));
        setToast(`"${item.title}" marked as resolved`);
      }
    } catch (resolveError) {
      setError(
        resolveError?.message || "The resolution could not be saved.",
      );
    } finally {
      setResolvingKey("");
    }
  };

  const refreshStatus = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setError("");
    try {
      await Promise.all(
        items.map((item) => Promise.resolve(onRetryEvidence?.(item.key))),
      );
      setToast("NetGuard status refreshed");
    } catch (refreshError) {
      setError(refreshError?.message || "The status could not be refreshed.");
    } finally {
      setTimeout(() => setRefreshing(false), 650);
    }
  };

  const confirmAlwaysAllowAction = () => {
    applyPolicySelection();
  };

  return (
    <>
      <article
        className={`intervention-detail${openCount === 0 ? " is-resolved" : ""}`}
        aria-labelledby="intervention-detail-title"
      >
        <div className="int-topbar">
          <div className="int-topbar-left">
            <Button type="button" variant="ghost" size="sm" onClick={onBack}>
              <ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
              Data Saver overview
            </Button>
          </div>
          <div className="int-topbar-actions">
            <button
              type="button"
              className="int-action-btn"
              onClick={refreshStatus}
              disabled={refreshing}
            >
              <RefreshCw
                size={14}
                strokeWidth={2}
                aria-hidden="true"
                className={refreshing ? "is-spinning" : ""}
              />
              <span>Refresh status</span>
            </button>
            <div className="int-menu-wrap">
              <button
                type="button"
                className="int-icon-btn"
                aria-label="More options"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <MoreHorizontal size={16} aria-hidden="true" />
              </button>
              {menuOpen ? (
                <div className="int-menu" role="menu">
                  {onInspect ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onInspect(primaryItem.key);
                      }}
                    >
                      Open application details
                    </button>
                  ) : null}
                  {onDismiss ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onDismiss(primaryItem.key);
                      }}
                    >
                      Dismiss notice
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <section className="int-hero" aria-label="Application summary">
          <div className="int-hero-main">
            <span className="int-app-icon" aria-hidden="true">
              {appIcon ? (
                <img src={appIcon} alt="" />
              ) : (
                <ShieldAlert size={36} strokeWidth={1.7} />
              )}
            </span>
            <div className="int-hero-copy">
              <h2 id="intervention-detail-title" className="int-app-name">
                {appName}
              </h2>
              <div className="int-hero-badge-row">
                <span className={`int-hero-badge is-${selectedPolicy}`}>
                  {currentPolicy.hero}
                  <Info size={13} strokeWidth={2} aria-hidden="true" />
                </span>
              </div>
              <p className="int-hero-text">
                {openCount > 0
                  ? "NetGuard has detected network activity that requires your attention. Investigate the issues below and take action."
                  : "All identified issues for this application are resolved."}
              </p>
            </div>
          </div>

          <div className="int-stat-grid">
            <div
              className={`int-stat is-issues${openCount === 0 ? " is-clear" : ""}`}
            >
              <div className="int-stat-value">{openCount}</div>
              <div className="int-stat-title">
                {openCount === 0 ? "All clear" : "Outstanding issues"}
              </div>
              <div className="int-stat-sub">
                {openCount === 0 ? "No issues pending" : "Require attention"}
              </div>
            </div>

            <div className="int-stat">
              <div className={`int-stat-heading is-${selectedPolicy}`}>
                <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                <span>{currentPolicy.title}</span>
              </div>
              <div className="int-stat-label">Current policy</div>
              <div className="int-stat-sub">{currentPolicy.sub}</div>
            </div>

            <div className="int-stat">
              <div className="int-stat-heading">
                <CalendarDays size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>
                  {firstDetected ? firstDetected.since : "Not reported"}
                </span>
              </div>
              <div className="int-stat-label">First detected</div>
              <div className="int-stat-sub">
                {firstDetected ? firstDetected.relative : "No record yet"}
              </div>
            </div>

          </div>
        </section>

        <section className="int-layout">
          <div className="int-main-card">
            <div className="int-main-head">
              <div>
                <div className="int-main-title-row">
                  <h3 className="int-main-title">Issues requiring attention</h3>
                  <span
                    className={`int-count-badge${
                      openCount === 0 ? " is-clear" : ""
                    }`}
                  >
                    {openCount}
                  </span>
                </div>
                <p className="int-main-sub">
                  Investigate each issue and complete the recommended steps.
                </p>
              </div>
              <button
                type="button"
                className="int-expand-btn"
                onClick={toggleExpandAll}
              >
                <span>{allExpanded ? "Collapse all" : "Expand all"}</span>
                <span className="int-expand-glyph" aria-hidden="true">
                  <ChevronDown
                    size={12}
                    strokeWidth={2}
                    style={{
                      transform: allExpanded ? "rotate(180deg)" : undefined,
                    }}
                  />
                </span>
              </button>
            </div>

            <div className="int-issues">
              {items.map((item, index) => {
                const IssueIcon = item.icon;
                const open = isExpanded(item, index);
                const evidenceNeedsAttention =
                  item.evidenceState !== "ready" &&
                  item.evidenceState !== "loading";
                const retryToken =
                  item.actionState === "failed" ||
                  item.actionState === "bridge-unavailable"
                    ? item.resolution?.action || ""
                    : "";
                const actionState = ACTION_STATES[item.actionState];
                const doneForIssue = doneSteps[item.key] || {};
                const doneCount = Object.values(doneForIssue).filter(Boolean).length;
                const pendingCount = Math.max(0, item.steps.length - doneCount);
                const stepsLabel =
                  item.steps.length === 0
                    ? ""
                    : pendingCount === 0
                      ? "All steps done"
                      : `${pendingCount} of ${item.steps.length} pending`;
                const toneClass =
                  item.tone === "neutral" ? "" : ` is-${item.tone}`;

                return (
                  <article
                    key={item.key}
                    className={`int-issue is-${item.tone}${
                      item.resolved ? " is-resolved" : ""
                    }`}
                    data-issue={item.key}
                  >
                    <button
                      type="button"
                      className="int-issue-head"
                      aria-expanded={open}
                      onClick={() => toggleIssue(item.key)}
                    >
                      <span className="int-issue-head-left">
                        <span
                          className={`int-issue-icon${toneClass}${
                            item.resolved ? " is-done" : ""
                          }`}
                          aria-hidden="true"
                        >
                          <IssueIcon size={19} strokeWidth={1.8} />
                        </span>
                        <span className="int-issue-heading-copy">
                          <span className="int-issue-title">{item.title}</span>
                          <span className="int-issue-summary">{item.summary}</span>
                        </span>
                      </span>
                      <span className="int-issue-head-right">
                        <span
                          className={`int-status-badge${toneClass}${
                            item.resolved ? " is-done" : ""
                          }`}
                        >
                          {item.resolved ? "Resolved" : "Needs attention"}
                        </span>
                        <ChevronDown
                          size={16}
                          strokeWidth={2}
                          aria-hidden="true"
                          className={`int-chevron${open ? " is-open" : ""}`}
                        />
                      </span>
                    </button>

                    {open ? (
                      <div className="int-issue-body">
                        <div className="int-col">
                          <h4 className="int-col-title">What's happening?</h4>
                          <p className="int-col-text">{item.summary}</p>
                          <div className="int-impact">
                            <div className="int-impact-label">Impact</div>
                            <span className="int-impact-badge">
                              {item.impactLabel}
                            </span>
                          </div>
                        </div>

                        <div className="int-col">
                          <h4 className="int-col-title">What NetGuard found</h4>
                          <div className="int-found-list">
                            <div className="int-found-card">
                              <Globe size={15} strokeWidth={1.7} aria-hidden="true" />
                              <div>
                                <div className="int-found-title">{item.domain}</div>
                                {item.destination?.address ? (
                                  <div className="int-found-text">
                                    {item.destination.address}
                                  </div>
                                ) : null}
                                {destinationChipFor(item.destination) ? (
                                  <span className="int-chip">
                                    {destinationChipFor(item.destination)}
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div className="int-found-card">
                              <Tag size={15} strokeWidth={1.7} aria-hidden="true" />
                              <div>
                                <div className="int-found-title">Purpose</div>
                                <div className="int-found-text">{item.purpose}</div>
                              </div>
                            </div>

                            <div className="int-found-card">
                              <ShieldCheck
                                size={15}
                                strokeWidth={1.7}
                                aria-hidden="true"
                              />
                              <div>
                                <div className="int-found-title">
                                  Why it matters
                                </div>
                                <div className="int-found-text">
                                  {item.whyItMatters}
                                </div>
                              </div>
                            </div>
                          </div>

                          {item.evidenceState === "loading" ? (
                            <p className="int-note" role="status">
                              Reading the native evidence…
                            </p>
                          ) : evidenceNeedsAttention ? (
                            <div className="int-evidence-alert">
                              <p
                                className={`int-note${
                                  item.evidenceState === "bridge-unavailable"
                                    ? " is-failure"
                                    : ""
                                }`}
                                role="alert"
                              >
                                {EVIDENCE_MESSAGES[item.evidenceState] ||
                                  EVIDENCE_MESSAGES.missing}
                              </p>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => onRetryEvidence?.(item.key)}
                              >
                                Check evidence again
                              </Button>
                            </div>
                          ) : null}
                        </div>

                        <div className="int-col int-steps-col">
                          <div className="int-col-head">
                            <h4 className="int-col-title">Recommended steps</h4>
                            {stepsLabel ? (
                              <span
                                className={`int-steps-count is-${item.tone}${
                                  pendingCount === 0 ? " is-done" : ""
                                }`}
                              >
                                {stepsLabel}
                              </span>
                            ) : null}
                          </div>

                          {item.steps.length > 0 ? (
                            <div className="int-steps">
                              {item.steps.map((step, stepIndex) => {
                                const done = Boolean(doneForIssue[stepIndex]);
                                const stepTitle =
                                  typeof step === "string" ? "" : step.title;
                                const stepDetail =
                                  typeof step === "string" ? step : step.detail;
                                return (
                                  <div
                                    className={`int-step is-${item.tone}${
                                      done ? " is-done" : ""
                                    }`}
                                    key={`${item.key}-${stepIndex}`}
                                  >
                                    <div className="int-step-left">
                                      <span
                                        className="int-step-circle"
                                        aria-hidden="true"
                                      >
                                        {done ? (
                                          <Check size={12} strokeWidth={3} />
                                        ) : (
                                          stepIndex + 1
                                        )}
                                      </span>
                                      <span className="int-step-text">
                                        {stepTitle ? (
                                          <span className="int-step-title">
                                            {stepTitle}
                                          </span>
                                        ) : null}
                                        {stepDetail ? (
                                          <span className="int-step-detail">
                                            {stepDetail}
                                          </span>
                                        ) : null}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      className={`int-step-btn${
                                        done ? " is-done" : ""
                                      }`}
                                      onClick={() =>
                                        toggleStep(item.key, stepIndex)
                                      }
                                    >
                                      {done ? "Done" : "Pending"}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="int-note">
                              The native service did not report resolution steps
                              for this issue.
                            </p>
                          )}

                          {item.note ? (
                            <p className="int-note">{item.note}</p>
                          ) : null}
                          {item.model.enforcement.message ? (
                            <p
                              className={`int-note${
                                item.model.enforcement.failed
                                  ? " is-failure"
                                  : ""
                              }`}
                            >
                              {item.model.enforcement.message}
                            </p>
                          ) : null}
                          {item.model.suppressedCount > 0 ? (
                            <p className="int-note">
                              {item.model.suppressedCount} earlier notice
                              {item.model.suppressedCount === 1 ? "" : "s"} folded
                              into this one.
                            </p>
                          ) : null}

                          {actionState ? (
                            <div
                              className={`intervention-state is-${item.actionState}`}
                              role={
                                item.actionState === "bridge-unavailable"
                                  ? "status"
                                  : "alert"
                              }
                            >
                              <span
                                className="intervention-state-icon"
                                aria-hidden="true"
                              >
                                {item.actionState === "expired" ? (
                                  <Clock size={16} strokeWidth={1.8} />
                                ) : (
                                  <AlertTriangle size={16} strokeWidth={1.8} />
                                )}
                              </span>
                              <div className="intervention-state-copy">
                                <strong>{actionState.title}</strong>
                                <p>
                                  {item.resolution?.message || actionState.message}
                                </p>
                                {retryToken ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="intervention-retry"
                                    disabled={busy}
                                    onClick={() => retryIssue(item, retryToken)}
                                  >
                                    {pendingToken === retryToken
                                      ? "Trying…"
                                      : "Try again"}
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          ) : item.actionResolved ? (
                            <p className="int-result" role="status">
                              <CheckCircle2
                                size={15}
                                strokeWidth={1.8}
                                aria-hidden="true"
                              />
                              <span>
                                {resolutionMessage(
                                  item.resolution,
                                  item.model.allowOnceTtlMinutes,
                                )}
                              </span>
                            </p>
                          ) : null}

                          <div className="int-action-box">
                            <div>
                              <div className="int-action-title">
                                {item.resolved
                                  ? "This issue is resolved"
                                  : "Have you completed these steps?"}
                              </div>
                              <div className="int-action-text">
                                {item.resolved
                                  ? "You can reopen it if the activity needs another look."
                                  : "Mark this issue as resolved when you have addressed the recommended actions."}
                              </div>
                            </div>
                            <button
                              type="button"
                              className={`int-resolve-btn${
                                item.resolved ? " is-undo" : ""
                              }`}
                              disabled={
                                busy || item.actionResolved || resolvingKey === item.key
                              }
                              onClick={() => toggleResolved(item)}
                            >
                              {item.resolved ? (
                                <span>Undo resolved</span>
                              ) : (
                                <>
                                  <Check
                                    size={14}
                                    strokeWidth={2.5}
                                    aria-hidden="true"
                                  />
                                  <span>Mark as resolved</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>

            <div className="int-card-footer">
              <Info size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Review decisions and notices from Data Saver.</span>
              <button
                type="button"
                className="int-link-btn"
                onClick={onViewHistory}
              >
                <span>View intervention history</span>
                <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>

          <aside className="int-side">
            <section className="int-side-card" aria-label="Application policy">
              <h3>Application policy</h3>
              <p className="int-side-intro">
                <span>
                  Choose how NetGuard handles network access for this application.
                </span>
                <Info size={14} strokeWidth={2} aria-hidden="true" />
              </p>

              <div className="int-policy-list">
                <button
                  type="button"
                  className={`int-policy-option ${
                    selectedPolicy === "allow_once" ? "is-blue" : "is-green"
                  } is-selected`}
                  aria-haspopup="dialog"
                  aria-label={`Current policy: ${currentPolicy.title}. Change policy`}
                  disabled={busy}
                  onClick={openPolicyDialog}
                >
                  <span className="int-policy-top">
                    <span>
                      <span className="int-policy-title">{currentPolicy.title}</span>
                      <span className="int-policy-desc">{currentPolicy.sub}</span>
                    </span>
                    <span className="int-policy-icon" aria-hidden="true">
                      <CheckCircle2 size={20} strokeWidth={2} />
                    </span>
                  </span>
                  <span className="int-policy-badge">Change policy</span>
                </button>
              </div>

              {busy ? (
                <p className="int-note" role="status">
                  Applying the action…
                </p>
              ) : null}
              {error ? (
                <p className="int-error" role="alert">
                  {error}
                </p>
              ) : null}

              <div className="int-info-note">
                <Info size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>
                  Policy changes apply to the entire application, not individual
                  destinations.
                </span>
              </div>
            </section>

            <section className="int-side-card" aria-label="Context">
              <h3>Context</h3>
              <div className="int-context-list">
                {contextItems.map((contextItem) => (
                  <div className="int-context-item" key={contextItem.label}>
                    <Clock size={15} strokeWidth={1.8} aria-hidden="true" />
                    <div>
                      <div className="int-context-label">{contextItem.label}</div>
                      <div className="int-context-value">{contextItem.value}</div>
                    </div>
                  </div>
                ))}
              </div>

              {onInspect ? (
                <div className="int-context-link">
                  <button
                    type="button"
                    className="int-link-row"
                    onClick={() => onInspect(primaryItem.key)}
                  >
                    <span>View activity</span>
                    <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </section>
          </aside>
        </section>
      </article>

      <Dialog
        open={policyDialogOpen}
        onOpenChange={(open) => {
          setPolicyDialogOpen(open);
          if (!open) setConfirmAllow(false);
        }}
      >
        <DialogContent className="int-policy-dialog">
          <DialogHeader>
            <DialogTitle>
              {confirmAllow ? "Always allow this application?" : "Application policy"}
            </DialogTitle>
            <DialogDescription>
              {confirmAllow
                ? "This writes a pinned allow rule that remains active when Data Saver is off and takes precedence over automatic controls."
                : "Choose how Data Saver handles this application. Temporary access applies to this flow; Always allow writes a persistent application rule."}
            </DialogDescription>
          </DialogHeader>

          {confirmAllow ? (
            <div className="int-info-note">
              <Info size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>This change is persistent and can be removed from Rules.</span>
            </div>
          ) : (
            <div className="int-policy-list">
              <button
                type="button"
                className={`int-policy-option is-green${
                  pendingPolicy === "keep" ? " is-selected" : ""
                }`}
                aria-pressed={pendingPolicy === "keep"}
                disabled={busy}
                onClick={() => {
                  setPendingPolicy("keep");
                  setConfirmAllow(false);
                }}
              >
                <span className="int-policy-top">
                  <span>
                    <span className="int-policy-title">
                      {throttleActive ? "Keep throttling" : "Keep current handling"}
                    </span>
                    <span className="int-policy-desc">
                      Leave the current Data Saver policy unchanged.
                    </span>
                  </span>
                  <span className="int-policy-icon" aria-hidden="true">
                    {pendingPolicy === "keep" ? (
                      <CheckCircle2 size={20} strokeWidth={2} />
                    ) : (
                      <Gauge size={20} strokeWidth={1.8} />
                    )}
                  </span>
                </span>
                {selectedPolicy === "keep" ? (
                  <span className="int-policy-badge">Current policy</span>
                ) : null}
              </button>

              <button
                type="button"
                className={`int-policy-option is-blue${
                  pendingPolicy === "allow_once" ? " is-selected" : ""
                }`}
                aria-pressed={pendingPolicy === "allow_once"}
                disabled={!canAllowOnce || busy}
                onClick={() => {
                  setPendingPolicy("allow_once");
                  setConfirmAllow(false);
                }}
              >
                <span className="int-policy-top">
                  <span>
                    <span className="int-policy-title">Temporarily allow</span>
                    <span className="int-policy-desc">
                      Allow this flow for {allowOnceTtlMinutes} minutes. Other
                      transfers remain checked.
                    </span>
                  </span>
                  <span className="int-policy-icon" aria-hidden="true">
                    {pendingPolicy === "allow_once" ? (
                      <CheckCircle2 size={20} strokeWidth={2} />
                    ) : (
                      <Clock size={20} strokeWidth={1.8} />
                    )}
                  </span>
                </span>
                {selectedPolicy === "allow_once" ? (
                  <span className="int-policy-badge">Current policy</span>
                ) : null}
              </button>

              <button
                type="button"
                className={`int-policy-option is-green${
                  pendingPolicy === "always_allow" ? " is-selected" : ""
                }`}
                aria-pressed={pendingPolicy === "always_allow"}
                disabled={!canAlwaysAllow || busy}
                onClick={() => {
                  setPendingPolicy("always_allow");
                  setConfirmAllow(false);
                }}
              >
                <span className="int-policy-top">
                  <span>
                    <span className="int-policy-title">Always allow</span>
                    <span className="int-policy-desc">
                      Write a pinned allow rule for this application.
                    </span>
                  </span>
                  <span className="int-policy-icon" aria-hidden="true">
                    {pendingPolicy === "always_allow" ? (
                      <CheckCircle2 size={20} strokeWidth={2} />
                    ) : (
                      <ShieldCheck size={20} strokeWidth={1.8} />
                    )}
                  </span>
                </span>
                {selectedPolicy === "always_allow" ? (
                  <span className="int-policy-badge">Current policy</span>
                ) : null}
              </button>
            </div>
          )}

          {busy ? (
            <p className="int-note" role="status">
              Applying the action…
            </p>
          ) : null}
          {error ? (
            <p className="int-error" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPolicyDialogOpen(false);
                setConfirmAllow(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={confirmAlwaysAllowAction}
              disabled={
                busy ||
                (pendingPolicy === "allow_once" && !canAllowOnce) ||
                (pendingPolicy === "always_allow" && !canAlwaysAllow)
              }
            >
              {busy
                ? "Saving…"
                : confirmAllow
                  ? "Confirm always allow"
                  : pendingPolicy === "keep"
                    ? "Keep current policy"
                    : pendingPolicy === "allow_once"
                      ? `Allow for ${allowOnceTtlMinutes} minutes`
                      : "Continue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {toast ? (
        <div className="int-toast" role="status">
          <span className="int-toast-dot" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      ) : null}
    </>
  );
}
