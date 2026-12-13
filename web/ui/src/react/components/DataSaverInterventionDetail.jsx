import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Database,
  DownloadCloud,
  History,
  Info,
  ShieldAlert,
  ShieldBan,
  Wrench,
} from "lucide-react";
import { Button } from "./ui/button.jsx";
import { isAvailable } from "../../bridge/client.js";
import { normalizeIntervention } from "../../state/interventionModel.js";

/**
 * The single-application intervention page: one Data Saver notice in full,
 * with the evidence behind it, the action to choose, the recommended steps, and
 * the decision timeline.
 *
 * Everything is derived from the native notice and evidence summary. The
 * timeline has no clock times because the notice contract carries none, and the
 * impact tile reports observed traffic rather than a claimed saving.
 */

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

function resolutionMessage(resolution, allowOnceTtlMinutes) {
  if (!resolution || resolution.phase !== "resolved") return "";
  if (resolution.message) return resolution.message;
  if (resolution.action === "always_allow") {
    return "Always allowed. A pinned rule now covers this application.";
  }
  return `Allowed for ${allowOnceTtlMinutes} minutes. This flow is paused; other transfers are still checked.`;
}

function actionTakenText(model, resolution) {
  if (resolution?.phase === "resolved") {
    return resolutionMessage(resolution, model.allowOnceTtlMinutes);
  }
  if (model.action.token === "notify") {
    return "Data Saver applied no limit; this notice is advisory.";
  }
  if (model.action.token === "throttle" && model.enforcement.status === "applied") {
    return "Data Saver applied the throttle. Your files and application settings were not changed.";
  }
  if (model.action.token === "block" && model.enforcement.status === "applied") {
    return "Data Saver blocked this traffic. Your files and application settings were not changed.";
  }
  if (model.enforcement.message) return model.enforcement.message;
  return `Enforcement is ${model.enforcement.label.toLowerCase()}.`;
}

/**
 * Honest phases of this notice. The native summary carries no timestamps, so
 * each entry describes a state rather than inventing a time.
 */
function timelineFor(model, evidenceState, resolution) {
  const items = [
    {
      label: "Notice received",
      detail:
        model.message || "Data Saver requested a decision for this application.",
      tone: "notice",
    },
  ];

  if (evidenceState === "ready") {
    items.push({
      label: `${model.category.label} evidence`,
      detail:
        model.reason ||
        `The native service reported ${model.category.label.toLowerCase()} activity for this application.`,
      tone: "evidence",
    });
  }

  if (model.enforcement.label !== "Not reported") {
    items.push({
      label: `Enforcement: ${model.enforcement.label}`,
      detail: model.enforcement.message || model.enforcement.channels || "",
      tone: model.enforcement.failed ? "warning" : "enforcement",
    });
  }

  items.push(
    resolution?.phase === "resolved"
      ? {
          label: "Decision recorded",
          detail: resolutionMessage(resolution, model.allowOnceTtlMinutes),
          tone: "success",
        }
      : {
          label: "Waiting for your decision",
          detail:
            "Choose a temporary allowance, a pinned rule, or keep the current limit.",
          tone: "pending",
        },
  );

  return items;
}

function DecisionOption({ option, busy, pendingToken, onChoose }) {
  const Icon = option.icon;
  return (
    <button
      type="button"
      className={`intervention-decision${option.primary ? " is-primary" : ""}`}
      disabled={busy}
      onClick={() => onChoose(option.token)}
    >
      <span className="intervention-decision-head">
        <span className={`intervention-decision-icon is-${option.tone}`}>
          <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
        </span>
        <span className="intervention-decision-state">
          {pendingToken === option.token ? "Working…" : option.state}
        </span>
      </span>
      <span className="intervention-decision-title">{option.title}</span>
      <span className="intervention-decision-copy">{option.copy}</span>
    </button>
  );
}

export function DataSaverInterventionDetail({
  notice,
  evidence,
  evidenceState = "ready",
  resolution,
  onAction,
  onDismiss,
  onRetryEvidence,
  onBack,
}) {
  const [pendingToken, setPendingToken] = useState("");
  const [lastToken, setLastToken] = useState("");
  const [confirmingAlwaysAllow, setConfirmingAlwaysAllow] = useState(false);
  const [error, setError] = useState("");
  const [kept, setKept] = useState(false);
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

  const showScenarioPicker =
    Boolean(scenarios) && notice?.key === "preview:spike:code.exe";
  const scenario = showScenarioPicker ? scenarios[scenarioId] : null;
  const effectiveNotice = scenario
    ? { ...notice, message: scenario.message }
    : notice;
  const effectiveEvidence = scenario ? scenario.evidence : evidence;

  const model = normalizeIntervention({
    notice: effectiveNotice,
    evidence: effectiveEvidence,
  });
  if (!model) return null;

  const actionState = resolution?.phase || "";
  const resolved = actionState === "resolved";
  const displayStatus = resolved
    ? resolution.action === "always_allow"
      ? "Allowed · Pinned rule"
      : `Allowed for ${model.allowOnceTtlMinutes} minutes`
    : model.statusLabel;
  const statusTone = resolved ? "active" : model.category.tone;
  const busy = Boolean(pendingToken);
  const evidenceNeedsAttention =
    evidenceState !== "ready" && evidenceState !== "loading";
  const retryToken =
    actionState === "failed" || actionState === "bridge-unavailable"
      ? resolution?.action || lastToken
      : "";

  const run = async (token) => {
    if (token === "keep") {
      setKept(true);
      setError("");
      return;
    }
    if (token === "always_allow" && !confirmingAlwaysAllow) {
      setConfirmingAlwaysAllow(true);
      setError("");
      return;
    }

    setLastToken(token);
    setPendingToken(token);
    setError("");
    try {
      await onAction?.(model.key, token, {
        confirmed: token === "always_allow",
      });
    } catch (actionError) {
      setError(actionError.message || "The action could not be applied.");
    } finally {
      setPendingToken("");
      setConfirmingAlwaysAllow(false);
    }
  };

  const meta = [
    model.action.label !== "Not reported" ? model.action.label : "",
    model.direction.label !== "Not reported" ? model.direction.label : "",
    model.throttle.active ? model.throttle.label : "",
  ].filter(Boolean);

  const decisions = [];
  if (model.actions.includes("always_allow")) {
    decisions.push({
      token: "always_allow",
      icon: DownloadCloud,
      tone: "green",
      state: "Persistent",
      title: "Always allow",
      copy: "Create a pinned rule that survives Data Saver Off.",
    });
  }
  if (model.actions.includes("allow_once")) {
    decisions.push({
      token: "allow_once",
      icon: Clock,
      tone: "blue",
      state: `${model.allowOnceTtlMinutes} minutes`,
      title: `Allow for ${model.allowOnceTtlMinutes} minutes`,
      copy: "Pause this flow only. Other transfers remain checked.",
      primary: true,
    });
  }
  decisions.push({
    token: "keep",
    icon: ShieldBan,
    tone: "amber",
    state: model.throttle.active ? "Enforced" : "Current",
    title: model.throttle.active ? "Keep throttled" : "Keep current limit",
    copy: model.throttle.active
      ? `Maintain the ${model.throttle.label} cap while you investigate.`
      : "Keep the current Data Saver handling for this application.",
  });

  const timeline = timelineFor(model, evidenceState, resolution);

  return (
    <article
      className={`intervention-detail is-${model.category.tone}${
        resolved ? " is-resolved" : ""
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
          <Button type="button" variant="ghost" size="sm" onClick={() => onDismiss(model.key)}>
            Dismiss notice
          </Button>
        ) : null}
      </div>

      <header className="intervention-detail-identity">
        <div className="intervention-detail-app">
          <span className="intervention-detail-mark" aria-hidden="true">
            <ShieldAlert size={24} strokeWidth={1.8} />
          </span>
          <div className="intervention-detail-app-copy">
            <div className="intervention-detail-title-row">
              <h2 id="intervention-detail-title">
                {model.identity.executable || "Unknown application"}
              </h2>
              <span className={`intervention-status is-${statusTone}`}>
                {displayStatus}
              </span>
            </div>
            <p className="intervention-detail-meta">
              {model.identity.identityId
                ? `Identity ${model.identity.identityId}`
                : "Application identity not reported"}
              {model.identity.domain ? (
                <span className="intervention-detail-domain">
                  {model.identity.domain}
                </span>
              ) : null}
            </p>
          </div>
        </div>
        {model.volume.label ? (
          <div className="intervention-detail-impact">
            <span className="intervention-detail-impact-icon" aria-hidden="true">
              <Database size={17} strokeWidth={1.8} />
            </span>
            <div>
              <span className="intervention-detail-impact-label">
                Observed traffic
              </span>
              <strong>{model.volume.label}</strong>
            </div>
          </div>
        ) : null}
      </header>

      <div className="intervention-detail-body">
        <section className="intervention-detail-section" aria-label="Detection evidence">
          <div className="intervention-detail-section-head">
            <div className="intervention-detail-section-title">
              <h3>Detection evidence</h3>
              <span className={`intervention-category is-${model.category.tone}`}>
                {model.category.label}
              </span>
            </div>
            {meta.length > 0 ? (
              <span className="saver-count">{meta.join(" · ")}</span>
            ) : null}
          </div>

          {evidenceState === "loading" ? (
            <p className="intervention-note" role="status">
              Reading the native evidence…
            </p>
          ) : evidenceNeedsAttention ? (
            <>
              <p
                className={`intervention-note${
                  evidenceState === "bridge-unavailable" ? " is-failure" : ""
                }`}
                role="alert"
              >
                {evidenceState === "expired"
                  ? "The native service no longer retains the evidence for this notice."
                  : evidenceState === "bridge-unavailable"
                    ? "The native Data Saver service is unavailable, so the evidence could not be read."
                    : "The native service did not report evidence for this notice."}
              </p>
              <div className="intervention-actions">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => onRetryEvidence?.(model.key)}
                >
                  Check evidence again
                </Button>
              </div>
            </>
          ) : (
            <div className="intervention-pills">
              {model.evidence.map((item) => (
                <div className="intervention-pill" key={item.label}>
                  <span className="intervention-pill-label">{item.label}</span>
                  <strong className="intervention-pill-value">{item.value}</strong>
                </div>
              ))}
            </div>
          )}

          {model.message ? (
            <p className="intervention-detail-summary" role="status">
              <Info size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>{model.message}</span>
            </p>
          ) : null}
        </section>

        <section className="intervention-detail-explanation">
          <span className="intervention-detail-explanation-icon" aria-hidden="true">
            <Info size={19} strokeWidth={1.8} />
          </span>
          <div>
            <h3>Why did Data Saver intervene?</h3>
            <p>
              {model.explanation ||
                "This build does not describe this activity category. Only the values the native service reported are shown."}
            </p>
            {model.identity.domain || model.reason ? (
              <div className="intervention-detail-destination">
                {model.identity.domain ? (
                  <code>{model.identity.domain}</code>
                ) : null}
                {model.reason ? <span>{model.reason}</span> : null}
              </div>
            ) : null}
            <p className="intervention-detail-action">
              <CheckCircle2 size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{actionTakenText(model, resolution)}</span>
            </p>
          </div>
        </section>

        <section className="intervention-detail-decisions" aria-label="Your decision">
          <div className="intervention-detail-section-head">
            <h3>What would you like to do?</h3>
            <span>
              {resolved
                ? "Decision recorded"
                : "Choose how Data Saver should handle this application"}
            </span>
          </div>

          {resolved ? (
            <p className="intervention-result" role="status">
              <CheckCircle2 size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>{resolutionMessage(resolution, model.allowOnceTtlMinutes)}</span>
            </p>
          ) : ACTION_STATES[actionState] ? (
            <div
              className={`intervention-state is-${actionState}`}
              role={actionState === "bridge-unavailable" ? "status" : "alert"}
            >
              <span className="intervention-state-icon" aria-hidden="true">
                {actionState === "expired" ? (
                  <Clock size={16} strokeWidth={1.8} />
                ) : (
                  <AlertTriangle size={16} strokeWidth={1.8} />
                )}
              </span>
              <div className="intervention-state-copy">
                <strong>{ACTION_STATES[actionState].title}</strong>
                <p>{resolution?.message || ACTION_STATES[actionState].message}</p>
                {retryToken ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="intervention-retry"
                    disabled={busy}
                    onClick={() => run(retryToken)}
                  >
                    {busy ? "Trying…" : "Try again"}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : confirmingAlwaysAllow ? (
            <div
              className="intervention-confirm"
              role="group"
              aria-label="Confirm always allow"
            >
              <p>
                Always allow writes a pinned rule that survives Data Saver Off and
                takes precedence over automatic controls.
              </p>
              <div className="intervention-actions">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => run("always_allow")}
                >
                  {pendingToken === "always_allow"
                    ? "Saving…"
                    : "Confirm always allow"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmingAlwaysAllow(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="intervention-decisions">
              {decisions.map((option) => (
                <DecisionOption
                  key={option.token}
                  option={option}
                  busy={busy}
                  pendingToken={pendingToken}
                  onChoose={run}
                />
              ))}
            </div>
          )}

          {kept && !resolved ? (
            <p className="intervention-detail-note" role="status">
              The current Data Saver handling stays in place. You can still
              choose an allowance while this notice is live.
            </p>
          ) : null}

          {busy ? (
            <p className="intervention-note" role="status">
              Applying the action…
            </p>
          ) : null}
          {error && !actionState ? (
            <p className="notice-error" role="alert">
              {error}
            </p>
          ) : null}
        </section>

        <div className="intervention-detail-support">
          {model.nextSteps.length > 0 ? (
            <section className="intervention-detail-support-panel">
              <div className="intervention-detail-support-head">
                <Wrench size={15} strokeWidth={1.8} aria-hidden="true" />
                <h3>Recommended resolution steps</h3>
              </div>
              <ol className="intervention-detail-steps">
                {model.nextSteps.map((step, index) => (
                  <li key={step}>
                    <span className="intervention-detail-step-number">
                      {index + 1}
                    </span>
                    <p>{step}</p>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section className="intervention-detail-support-panel">
            <div className="intervention-detail-support-head">
              <History size={15} strokeWidth={1.8} aria-hidden="true" />
              <h3>Decision timeline</h3>
            </div>
            <ol className="intervention-detail-timeline">
              {timeline.map((item) => (
                <li key={item.label} className={`is-${item.tone}`}>
                  <span className="intervention-detail-timeline-dot" aria-hidden="true" />
                  <div>
                    <strong>{item.label}</strong>
                    {item.detail ? <p>{item.detail}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </article>
  );
}
