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
  Play,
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
  GENTLE_THROTTLE_LABEL,
  deriveRuleState,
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
  play: Play,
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
  if (resolution.action === "throttle") {
    return "Throttled to 50 KiB/s while you resolve this issue.";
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
  const [confirmAlwaysAllow, setConfirmAlwaysAllow] = useState(false);
  const [pendingToken, setPendingToken] = useState("");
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
  const canThrottle = items.some(
    (item) => !item.marked && item.model.actions.includes("throttle"),
  );
  const canAlwaysAllow = items.some(
    (item) => !item.marked && item.model.actions.includes("always_allow"),
  );
  const canAllowOnce = items.some(
    (item) => !item.marked && item.model.actions.includes("allow_once"),
  );
  const throttleLabel = primaryItem.model.throttle.label || GENTLE_THROTTLE_LABEL;
  const busy = Boolean(pendingToken);
  const activeState = deriveRuleState(items);
  const alwaysAllowed = activeState === "always_allow";

  const stateMeta = {
    advisory: {
      title: "Advisory notice",
      sub: "Does not change traffic",
      hero: "Advisory notice only",
      heading: "Advisory only",
    },
    throttle: {
      title: "Throttled",
      sub: `Held to ${throttleLabel} while you resolve the issue`,
      hero: "Throttled by NetGuard",
      heading: "Throttled",
    },
    allow_once: {
      title: `Allowed for ${allowOnceTtlMinutes} minutes`,
      sub: "Temporary allowance, then checked again",
      hero: `Allowed for ${allowOnceTtlMinutes} minutes`,
      heading: `Allowed · ${allowOnceTtlMinutes} min`,
    },
    always_allow: {
      title: "Always allow",
      sub: "A pinned rule covers this application",
      hero: "Always allowed by NetGuard",
      heading: "Always allowed",
    },
  };
  const currentState = stateMeta[activeState] || {
    title: "No active state",
    sub: "Review the issues below",
    hero: "No state reported",
    heading: "No active state",
  };

  const ruleCards = [
    {
      id: "advisory",
      title: "Advisory notice",
      desc: "Does nothing to traffic. NetGuard only tells you about this activity.",
      icon: Info,
      actionLabel: "",
    },
    {
      id: "throttle",
      title: "Throttle",
      desc: `Hold traffic to ${throttleLabel} while you resolve this issue.`,
      icon: Gauge,
      actionLabel: "Throttle now",
    },
    {
      id: "allow_once",
      title: `Allow for ${allowOnceTtlMinutes} minutes`,
      desc: `Let traffic through for ${allowOnceTtlMinutes} minutes, then check again.`,
      icon: Clock,
      actionLabel: `Allow for ${allowOnceTtlMinutes} minutes`,
    },
    {
      id: "always_allow",
      title: "Always allow",
      desc: "Write a pinned allow rule for this application.",
      icon: ShieldCheck,
      actionLabel: "Always allow",
    },
  ];
  const activeCard = ruleCards.find((card) => card.id === activeState) || null;
  const ActiveRuleIcon = activeCard ? activeCard.icon : null;
  const otherCards = ruleCards.filter((card) => card.id !== activeState);
  const canChooseRule = (id) => {
    if (busy || alwaysAllowed) return false;
    if (id === "throttle") return canThrottle;
    if (id === "allow_once") return canAllowOnce;
    if (id === "always_allow") return canAlwaysAllow;
    return false;
  };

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
      const stateTitles = {
        throttle: "Throttle",
        allow_once: `Allow for ${allowOnceTtlMinutes} minutes`,
        always_allow: "Always allow",
      };
      setToast(`Application state set to "${stateTitles[token] || token}"`);
      return true;
    } catch (actionError) {
      setError(actionError.message || "The action could not be applied.");
      return false;
    } finally {
      setPendingToken("");
    }
  };

  const chooseRuleState = (id) => {
    if (busy) return;
    if (id === "always_allow") {
      setError("");
      setConfirmAlwaysAllow(true);
      return;
    }
    if ((id === "throttle" && !canThrottle) || (id === "allow_once" && !canAllowOnce))
      return;
    applyToken(id);
  };

  const retryIssue = async (item, token) => {
    setPendingToken(token);
    setError("");
    try {
      await onAction?.(item.key, token, {
        confirmed: token === "always_allow",
      });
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

  const confirmAlwaysAllowAction = async () => {
    if (busy || !canAlwaysAllow) return;
    const applied = await applyToken("always_allow");
    if (applied) setConfirmAlwaysAllow(false);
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
                <span
                  className={`int-hero-badge${
                    activeState ? ` is-${activeState}` : ""
                  }`}
                >
                  {currentState.hero}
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
              <div
                className={`int-stat-heading${
                  activeState ? ` is-${activeState}` : ""
                }`}
              >
                <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                <span>{currentState.title}</span>
              </div>
              <div className="int-stat-label">Current state</div>
              <div className="int-stat-sub">{currentState.sub}</div>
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
            <section className="int-rules" aria-label="Application rule state">
              <div className="int-rules-head">
                <div>
                  <h3 className="int-main-title">Application rule state</h3>
                  <p className="int-main-sub">
                    Choose how Data Saver handles this application.
                  </p>
                </div>
                {busy ? (
                  <span className="int-rules-busy" role="status">
                    Applying…
                  </span>
                ) : null}
              </div>

              {activeCard ? (
                <div className={`int-rule-active is-${activeCard.id}`}>
                  <span className="int-rule-active-icon" aria-hidden="true">
                    {ActiveRuleIcon ? (
                      <ActiveRuleIcon size={24} strokeWidth={1.8} />
                    ) : null}
                  </span>
                  <div className="int-rule-active-copy">
                    <span className="int-rule-eyebrow">Current state</span>
                    <span className="int-rule-active-title">
                      {activeCard.title}
                    </span>
                    <span className="int-rule-active-desc">
                      {activeCard.desc}
                    </span>
                  </div>
                  <span className="int-rule-current-badge">
                    <CheckCircle2
                      size={13}
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                    Active
                  </span>
                </div>
              ) : null}

              <div className="int-rule-options">
                {otherCards.map((card) => {
                  const RuleIcon = card.icon;
                  if (card.id === "advisory") {
                    return (
                      <div
                        className="int-rule-card is-advisory is-static"
                        key={card.id}
                      >
                        <span
                          className="int-rule-card-icon"
                          aria-hidden="true"
                        >
                          <RuleIcon size={17} strokeWidth={1.8} />
                        </span>
                        <span className="int-rule-card-copy">
                          <span className="int-rule-card-title">
                            {card.title}
                          </span>
                          <span className="int-rule-card-desc">
                            {card.desc}
                          </span>
                        </span>
                      </div>
                    );
                  }
                  return (
                    <button
                      type="button"
                      key={card.id}
                      className={`int-rule-card is-${card.id}`}
                      disabled={!canChooseRule(card.id)}
                      aria-label={`${card.title}: ${card.actionLabel}`}
                      onClick={() => chooseRuleState(card.id)}
                    >
                      <span
                        className="int-rule-card-icon"
                        aria-hidden="true"
                      >
                        <RuleIcon size={17} strokeWidth={1.8} />
                      </span>
                      <span className="int-rule-card-copy">
                        <span className="int-rule-card-title">
                          {card.title}
                        </span>
                        <span className="int-rule-card-desc">
                          {card.desc}
                        </span>
                      </span>
                      <span className="int-rule-card-action">
                        {pendingToken === card.id
                          ? "Applying…"
                          : card.actionLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {alwaysAllowed ? (
                <p className="int-note">
                  A pinned allow rule covers this application. Remove it in
                  Rules to change this state.
                </p>
              ) : null}
              {error ? (
                <p className="int-error" role="alert">
                  {error}
                </p>
              ) : null}
            </section>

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
        open={confirmAlwaysAllow}
        onOpenChange={(open) => {
          setConfirmAlwaysAllow(open);
          if (!open) setError("");
        }}
      >
        <DialogContent className="int-policy-dialog">
          <DialogHeader>
            <DialogTitle>Always allow this application?</DialogTitle>
            <DialogDescription>
              This writes a pinned allow rule that remains active when Data
              Saver is off and takes precedence over automatic controls.
            </DialogDescription>
          </DialogHeader>

          <div className="int-info-note">
            <Info size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>This change is persistent and can be removed from Rules.</span>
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

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setConfirmAlwaysAllow(false);
                setError("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={confirmAlwaysAllowAction}
              disabled={busy || !canAlwaysAllow}
            >
              {busy ? "Saving…" : "Confirm always allow"}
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
