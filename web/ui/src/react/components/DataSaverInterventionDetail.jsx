import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Blocks,
  CheckCircle2,
  ChevronDown,
  Clock,
  Database,
  Gauge,
  Package,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Button } from "./ui/button.jsx";
import { isAvailable } from "../../bridge/client.js";
import { domainIssueFor } from "../../data/domainLibrary.js";
import { normalizeIntervention } from "../../state/interventionModel.js";

/**
 * The single-application intervention page.
 *
 * It follows the focused "application investigation" layout: one application,
 * its live issues, an application-level handling choice, recommended steps per
 * issue, and a resolution history. Every value comes from the native notice
 * and evidence summary; nothing is inferred.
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

function formatTime(time) {
  try {
    return new Date(time).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function DataSaverInterventionDetail({
  issues = [],
  currentKey = "",
  onAction,
  onDismiss,
  onRetryEvidence,
  onBack,
}) {
  const [collapsed, setCollapsed] = useState({});
  const [markedResolved, setMarkedResolved] = useState({});
  const [pendingResolve, setPendingResolve] = useState(null);
  const [confirmAllow, setConfirmAllow] = useState(false);
  const [pendingToken, setPendingToken] = useState("");
  const [selectedPolicy, setSelectedPolicy] = useState("keep");
  const [kept, setKept] = useState(false);
  const [error, setError] = useState("");
  const [scenarios, setScenarios] = useState(null);
  const [scenarioId, setScenarioId] = useState("spike");

  // The scenario picker is a development aid that mirrors the visual reference.
  // It is loaded only when no bridge exists and never ships.
  useEffect(() => {
    if (isAvailable() || !import.meta.env.DEV) return undefined;
    let cancelled = false;
    import("../../data/dataSaverPreview.js")
      .then((fixture) => {
        if (!cancelled) setScenarios(fixture.PREVIEW_SCENARIOS || null);
      })
      .catch(() => {
        // Without the fixture the page still renders the live notice.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!pendingResolve && !confirmAllow) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setPendingResolve(null);
        setConfirmAllow(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingResolve, confirmAllow]);

  const primaryIssue =
    issues.find((issue) => issue.key === currentKey) || issues[0] || null;
  const showScenarioPicker =
    Boolean(scenarios) && primaryIssue?.notice?.key === "preview:spike:code.exe";

  const items = [];
  for (const issue of issues) {
    const isPrimary = issue.key === primaryIssue?.key;
    const scenario = showScenarioPicker && isPrimary ? scenarios[scenarioId] : null;
    const notice = scenario
      ? { ...issue.notice, message: scenario.message }
      : issue.notice;
    const evidence = scenario ? scenario.evidence : issue.evidence;
    const model = normalizeIntervention({ notice, evidence });
    if (!model) continue;

    const resolution = issue.resolution || null;
    const actionState = resolution?.phase || "";
    const actionResolved = actionState === "resolved";
    const marked = markedResolved[model.key] || null;
    const resolved = Boolean(marked) || actionResolved;
    const meta = [
      model.action.label !== "Not reported" ? model.action.label : "",
      model.direction.label !== "Not reported" ? model.direction.label : "",
      model.throttle.active ? model.throttle.label : "",
    ].filter(Boolean);
    const entry = domainIssueFor(model.identity.domain);
    const domain = model.identity.domain;

    items.push({
      key: model.key,
      model,
      evidenceState: issue.evidenceState || "ready",
      resolution,
      actionState,
      actionResolved,
      marked,
      resolved,
      title:
        entry?.title || model.title || `${model.category.label} activity`,
      domain: domain || model.identity.executable || "Domain not reported",
      summary:
        entry?.summary ||
        model.explanation ||
        model.message ||
        "The native service did not describe this activity.",
      comingFrom:
        entry?.whereItComesFrom ||
        (domain
          ? [
              model.explanation,
              `Data Saver does not have details for ${domain} yet.`,
            ]
              .filter(Boolean)
              .join(" ")
          : model.explanation ||
            "The native service did not report the source of this activity."),
      recommended:
        entry?.recommendedApproach ||
        model.reason ||
        (model.nextSteps.length > 0
          ? "Review the recommended steps below and decide whether the activity is expected."
          : "Data Saver does not have a recommendation for this domain yet."),
      steps: entry?.steps?.length ? [...entry.steps] : model.nextSteps,
      note:
        entry?.note ||
        "Marking this issue as resolved records your review. It does not change the Data Saver policy.",
      meta,
      icon:
        (entry?.icon && LIBRARY_ICONS[entry.icon]) ||
        CATEGORY_ICONS[model.category.token] ||
        ShieldAlert,
    });
  }

  if (items.length === 0) return null;

  const primaryItem = items.find((item) => item.key === primaryIssue?.key) || items[0];
  const executable = primaryItem.model.identity.executable;
  const appName = applicationName(executable);
  const appMeta = executable ? `${executable} · Application` : "Application";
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

  const historyItems = items
    .filter((item) => item.resolved)
    .map((item) => ({
      key: item.key,
      title: item.title,
      detail: item.marked
        ? `Marked resolved at ${formatTime(item.marked.time)}`
        : resolutionMessage(item.resolution, item.model.allowOnceTtlMinutes),
    }));

  const applyToken = async (token) => {
    const targets = items.filter(
      (item) => !item.marked && item.model.actions.includes(token),
    );
    if (targets.length === 0) return;
    setPendingToken(token);
    setSelectedPolicy(token);
    setError("");
    try {
      for (const target of targets) {
        await onAction?.(target.key, token, {
          confirmed: token === "always_allow",
        });
      }
      setKept(false);
    } catch (actionError) {
      setError(actionError.message || "The action could not be applied.");
    } finally {
      setPendingToken("");
    }
  };

  const choosePolicy = (token) => {
    if (token === "keep") {
      setSelectedPolicy("keep");
      setKept(true);
      setError("");
      return;
    }
    if (token === "always_allow") {
      if (!canAlwaysAllow || busy) return;
      setError("");
      setConfirmAllow(true);
      return;
    }
    if (token === "allow_once" && canAllowOnce && !busy) {
      applyToken("allow_once");
    }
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

  const confirmResolve = () => {
    if (!pendingResolve) return;
    const { key, title } = pendingResolve;
    setMarkedResolved((previous) => ({
      ...previous,
      [key]: { title, time: Date.now() },
    }));
    setPendingResolve(null);
  };

  const confirmAlwaysAllowAction = () => {
    setConfirmAllow(false);
    applyToken("always_allow");
  };

  const closeModal = () => {
    setPendingResolve(null);
    setConfirmAllow(false);
  };

  return (
    <>
      <article
        className={`intervention-detail is-${primaryItem.model.category.tone}${
          openCount === 0 ? " is-resolved" : ""
        }`}
        aria-labelledby="intervention-detail-title"
      >
        <div className="intervention-detail-toolbar">
          <Button type="button" variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
            Data Saver overview
          </Button>
          {import.meta.env.DEV && showScenarioPicker ? (
            <label className="intervention-scenario">
              Preview scenario
              <select
                value={scenarioId}
                onChange={(event) => setScenarioId(event.target.value)}
              >
                {Object.entries(scenarios).map(([id, item]) => (
                  <option key={id} value={id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          ) : onDismiss ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onDismiss(primaryItem.key)}
            >
              Dismiss notice
            </Button>
          ) : null}
        </div>

        <section className="intervention-app-card" aria-label="Application intervention">
          <header className="intervention-app-head">
            <div className="intervention-app-identity">
              <span className="intervention-app-icon" aria-hidden="true">
                <ShieldAlert size={26} strokeWidth={1.8} />
              </span>
              <div>
                <h2 id="intervention-detail-title" className="intervention-app-name">
                  {appName}
                </h2>
                <p className="intervention-app-meta">{appMeta}</p>
              </div>
            </div>
            <div
              className={`intervention-app-state${openCount === 0 ? " is-done" : ""}`}
            >
              <span className="intervention-app-dot" aria-hidden="true" />
              <span>
                {openCount > 0
                  ? `${openCount} issue${openCount === 1 ? "" : "s"} ${
                      openCount === 1 ? "needs" : "need"
                    } attention`
                  : "All identified issues resolved"}
              </span>
            </div>
          </header>

          <div className="intervention-app-body">
            <div className="intervention-overview">
              <div>
                <h3>Issues identified for this application</h3>
                <p>
                  Review where the activity is coming from and follow the
                  recommended steps. Marking an issue resolved records your
                  review; it does not change the Data Saver policy.
                </p>
              </div>
              <div className="intervention-counts">
                <div className="intervention-count is-warn">
                  <b>{openCount}</b>Open
                </div>
                <div className="intervention-count is-done">
                  <b>{resolvedCount}</b>Resolved
                </div>
              </div>
            </div>

            <section className="intervention-handling" aria-label="Application policy">
              <div className="intervention-handling-head">
                <div>
                  <h3>What would you like to do?</h3>
                  <p>
                    Choose how Data Saver should handle this application. This
                    setting applies at the app level, not to individual domains.
                  </p>
                </div>
                <span className="intervention-scope">Application-level policy</span>
              </div>

              <div className="intervention-choices">
                <button
                  type="button"
                  className={`intervention-choice${
                    selectedPolicy === "allow" ? " is-selected" : ""
                  }`}
                  disabled={!canAlwaysAllow || busy}
                  onClick={() => choosePolicy("always_allow")}
                >
                  <span className="intervention-choice-top">
                    <span className="intervention-choice-icon" aria-hidden="true">
                      <ShieldCheck size={15} strokeWidth={1.8} />
                    </span>
                    <span className="intervention-choice-tag">
                      {selectedPolicy === "allow" ? "Selected" : "Persistent"}
                    </span>
                  </span>
                  <b>Allow</b>
                  <small>
                    Always allow this application. Data Saver continues to
                    monitor its activity.
                  </small>
                </button>

                <button
                  type="button"
                  className={`intervention-choice${
                    selectedPolicy === "allow_once" ? " is-selected" : ""
                  }`}
                  disabled={!canAllowOnce || busy}
                  onClick={() => choosePolicy("allow_once")}
                >
                  <span className="intervention-choice-top">
                    <span className="intervention-choice-icon" aria-hidden="true">
                      <Clock size={15} strokeWidth={1.8} />
                    </span>
                    <span className="intervention-choice-tag">
                      {selectedPolicy === "allow_once"
                        ? "Selected"
                        : `${allowOnceTtlMinutes} minutes`}
                    </span>
                  </span>
                  <b>Allow for {allowOnceTtlMinutes} minutes</b>
                  <small>
                    Temporarily pause this app-level restriction, then resume
                    monitoring.
                  </small>
                </button>

                <button
                  type="button"
                  className={`intervention-choice${
                    selectedPolicy === "keep" ? " is-selected" : ""
                  }`}
                  disabled={busy}
                  onClick={() => choosePolicy("keep")}
                >
                  <span className="intervention-choice-top">
                    <span className="intervention-choice-icon" aria-hidden="true">
                      <Gauge size={15} strokeWidth={1.8} />
                    </span>
                    <span className="intervention-choice-tag">
                      {selectedPolicy === "keep"
                        ? throttleActive
                          ? "Current policy"
                          : "Current"
                        : ""}
                    </span>
                  </span>
                  <b>{throttleActive ? "Keep throttled" : "Keep current limit"}</b>
                  <small>
                    {throttleActive
                      ? `Maintain the ${throttleLabel} cap while you investigate.`
                      : "Keep the current Data Saver handling for this application."}
                  </small>
                </button>
              </div>

              {busy ? (
                <p className="intervention-note" role="status">
                  Applying the action…
                </p>
              ) : null}
              {kept && selectedPolicy === "keep" && !busy ? (
                <p className="intervention-note" role="status">
                  The current Data Saver handling stays in place. You can still
                  choose an allowance while this issue is open.
                </p>
              ) : null}
              {error ? (
                <p className="notice-error" role="alert">
                  {error}
                </p>
              ) : null}
            </section>

            <div className="intervention-section-label">
              <h3>Identified issues</h3>
              <span>
                {items.length} item{items.length === 1 ? "" : "s"} · {appName}
              </span>
            </div>

            <section className="intervention-issues" aria-label="Identified issues">
              {items.map((item) => {
                const IssueIcon = item.icon;
                const isCollapsed = Boolean(collapsed[item.key]);
                const evidenceNeedsAttention =
                  item.evidenceState !== "ready" &&
                  item.evidenceState !== "loading";
                const retryToken =
                  item.actionState === "failed" ||
                  item.actionState === "bridge-unavailable"
                    ? item.resolution?.action || ""
                    : "";
                const actionState = ACTION_STATES[item.actionState];

                return (
                  <article
                    key={item.key}
                    className={`intervention-issue${
                      item.resolved ? " is-resolved" : ""
                    }${isCollapsed ? " is-collapsed" : ""}`}
                    data-issue={item.key}
                  >
                    <div className="intervention-issue-top">
                      <span
                        className={`intervention-issue-icon${
                          item.resolved ? " is-green" : ""
                        }`}
                        aria-hidden="true"
                      >
                        <IssueIcon size={18} strokeWidth={1.8} />
                      </span>
                      <div className="intervention-issue-main">
                        <div className="intervention-issue-title-row">
                          <span className="intervention-issue-title">{item.title}</span>
                          <span
                            className={`intervention-issue-status${
                              item.resolved ? " is-done" : ""
                            }`}
                          >
                            {item.resolved ? "Resolved" : "Needs attention"}
                          </span>
                        </div>
                        <div className="intervention-issue-domain">{item.domain}</div>
                        <p className="intervention-issue-summary">{item.summary}</p>
                      </div>
                      <button
                        type="button"
                        className="intervention-issue-toggle"
                        aria-label={isCollapsed ? "Expand issue" : "Collapse issue"}
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsed((previous) => ({
                            ...previous,
                            [item.key]: !previous[item.key],
                          }))
                        }
                      >
                        <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </div>

                    <div className="intervention-issue-content">
                      <div className="intervention-detail-grid">
                        <div className="intervention-detail-card">
                          <h4>Where this is coming from</h4>
                          <p>{item.comingFrom}</p>
                        </div>
                        <div className="intervention-detail-card">
                          <h4>Recommended approach</h4>
                          <p>{item.recommended}</p>
                        </div>
                      </div>

                      {item.meta.length > 0 ? (
                        <p className="intervention-issue-meta">
                          {item.meta.join(" · ")}
                        </p>
                      ) : null}

                      {item.evidenceState === "loading" ? (
                        <p className="intervention-note" role="status">
                          Reading the native evidence…
                        </p>
                      ) : evidenceNeedsAttention ? (
                        <>
                          <p
                            className={`intervention-note${
                              item.evidenceState === "bridge-unavailable"
                                ? " is-failure"
                                : ""
                            }`}
                            role="alert"
                          >
                            {EVIDENCE_MESSAGES[item.evidenceState] ||
                              EVIDENCE_MESSAGES.missing}
                          </p>
                          <div className="intervention-actions">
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
                        </>
                      ) : item.model.evidence.length > 0 ? (
                        <div className="intervention-pills">
                          {item.model.evidence.map((evidenceItem) => (
                            <div
                              className="intervention-pill"
                              key={evidenceItem.label}
                            >
                              <span className="intervention-pill-label">
                                {evidenceItem.label}
                              </span>
                              <strong className="intervention-pill-value">
                                {evidenceItem.value}
                              </strong>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="intervention-note">
                          No evidence was reported for this issue.
                        </p>
                      )}

                      {item.steps.length > 0 ? (
                        <ol className="intervention-steps">
                          {item.steps.map((step, index) => (
                            <li key={step}>
                              <span className="intervention-step-num">
                                {index + 1}
                              </span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="intervention-note">
                          The native service did not report resolution steps for
                          this issue.
                        </p>
                      )}

                      {item.model.enforcement.message ? (
                        <p
                          className={`intervention-note${
                            item.model.enforcement.failed ? " is-failure" : ""
                          }`}
                        >
                          {item.model.enforcement.message}
                        </p>
                      ) : null}
                      {item.model.suppressedCount > 0 ? (
                        <p className="intervention-note">
                          {item.model.suppressedCount} earlier notice
                          {item.model.suppressedCount === 1 ? "" : "s"} folded into
                          this one.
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
                        <p className="intervention-result" role="status">
                          <CheckCircle2 size={16} strokeWidth={1.8} aria-hidden="true" />
                          <span>
                            {resolutionMessage(
                              item.resolution,
                              item.model.allowOnceTtlMinutes,
                            )}
                          </span>
                        </p>
                      ) : null}

                      <div className="intervention-issue-footer">
                        <span className="intervention-issue-note">
                          {item.marked
                            ? "Marked resolved by you."
                            : item.actionResolved
                              ? resolutionMessage(
                                  item.resolution,
                                  item.model.allowOnceTtlMinutes,
                                )
                              : item.note}
                        </span>
                        <button
                          type="button"
                          className="intervention-resolve-btn"
                          disabled={item.resolved || busy}
                          onClick={() =>
                            setPendingResolve({
                              key: item.key,
                              title: item.title,
                            })
                          }
                        >
                          <CheckCircle2 size={14} strokeWidth={1.8} aria-hidden="true" />
                          {item.resolved ? "Resolved" : "Mark as resolved"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>

            <div className="intervention-divider" />

            <section className="intervention-history" aria-label="Resolution history">
              <div className="intervention-history-head">
                <h3>Resolution history</h3>
                <span>
                  {resolvedCount > 0
                    ? `${resolvedCount} completed`
                    : "No completed issues yet"}
                </span>
              </div>
              <div className="intervention-history-list">
                {historyItems.length > 0 ? (
                  historyItems.map((historyItem) => (
                    <div className="intervention-history-item" key={historyItem.key}>
                      <CheckCircle2 size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>
                        {historyItem.title} · {historyItem.detail}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="intervention-history-empty">
                    Issues you mark as resolved will appear here.
                  </div>
                )}
              </div>
            </section>
          </div>
        </section>
      </article>

      {pendingResolve || confirmAllow ? (
        <div
          className="intervention-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div
            className="intervention-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="intervention-modal-title"
          >
            <h3 id="intervention-modal-title">
              {pendingResolve
                ? "Mark issue as resolved?"
                : "Always allow this application?"}
            </h3>
            <p>
              {pendingResolve
                ? `Confirm that you've completed the recommended steps for “${pendingResolve.title}”. This records the issue as resolved; it does not create an allow rule or change domain access.`
                : "Always allow writes a pinned rule that survives Data Saver Off and takes precedence over automatic controls for every open issue on this application."}
            </p>
            <div className="intervention-modal-actions">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={pendingResolve ? confirmResolve : confirmAlwaysAllowAction}
                disabled={pendingToken === "always_allow"}
              >
                {pendingResolve
                  ? "Mark as resolved"
                  : pendingToken === "always_allow"
                    ? "Saving…"
                    : "Confirm always allow"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
