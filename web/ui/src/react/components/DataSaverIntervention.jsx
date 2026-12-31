import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Info,
  ShieldAlert,
} from "lucide-react";
import { Button } from "./ui/button.jsx";
import { normalizeIntervention } from "../../state/interventionModel.js";

/**
 * The rich, live Data Saver intervention. One component renders every category
 * and every state (pending evidence, ready, missing, expired, resolved, failed,
 * bridge-unavailable) so the shell has a single place where a notice is
 * explained and answered.
 *
 * It applies nothing itself: `onAction` receives the native action token and the
 * caller owns the bridge call, mirroring how the tray and the page stay in sync.
 */
function actionLabel(token, allowOnceTtlMinutes) {
  if (token === "throttle") return "Throttle now";
  if (token === "allow_once") return `Allow for ${allowOnceTtlMinutes} minutes`;
  if (token === "always_allow") return "Always allow";
  if (token === "inspect") return "Inspect application";
  return "";
}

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

const EVIDENCE_MESSAGES = {
  missing:
    "The native service did not report evidence for this notice. The notice and its actions are still current.",
  expired:
    "The evidence for this notice is no longer retained by the native service, so it cannot be shown.",
  "bridge-unavailable":
    "The native Data Saver service is unavailable, so the evidence could not be read.",
  unavailable:
    "The native service did not report evidence for this notice. The notice and its actions are still current.",
};

const ACTION_STATES = {
  failed: {
    title: "The action was not applied.",
    message: "Nothing changed. You can try again or dismiss this notice.",
  },
  expired: {
    title: "This notice has expired.",
    message:
      "The native service no longer holds this notice, so it cannot be acted on. Dismiss it to clear the card.",
  },
  "bridge-unavailable": {
    title: "The native service is unavailable.",
    message:
      "The action never reached Data Saver. Try again once the service is running.",
  },
};

export function DataSaverIntervention({
  notice,
  evidence,
  evidenceState = "ready",
  resolution,
  onAction,
  onDismiss,
  onInspect,
  onRetryEvidence,
  onOpen,
}) {
  const [pendingToken, setPendingToken] = useState("");
  const [lastToken, setLastToken] = useState("");
  const [confirmingAlwaysAllow, setConfirmingAlwaysAllow] = useState(false);
  const [error, setError] = useState("");

  const model = normalizeIntervention({ notice, evidence });
  if (!model) return null;

  const actionState = resolution?.phase || "";
  const resolved = actionState === "resolved";
  const expired = actionState === "expired";
  const busy = Boolean(pendingToken);
  const tokens = model.actions.filter((token) => actionLabel(token, model.allowOnceTtlMinutes));
  const evidenceNeedsAttention =
    evidenceState !== "ready" && evidenceState !== "loading";
  const retryToken =
    actionState === "failed" || actionState === "bridge-unavailable"
      ? resolution?.action || lastToken
      : "";

  const run = async (token) => {
    // Inspect is a read-only lookup; the shell opens the application evidence
    // view instead of expanding it inside the intervention.
    if (token === "inspect") {
      onInspect?.(model.key);
      return;
    }

    // Always Allow writes a permanent rule, so the first click only asks.
    if (token === "always_allow" && !confirmingAlwaysAllow) {
      setConfirmingAlwaysAllow(true);
      setError("");
      return;
    }

    setLastToken(token);
    setPendingToken(token);
    setError("");
    try {
      await onAction?.(model.key, token, { confirmed: token === "always_allow" });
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

  return (
    <article
      className={`intervention-card is-${model.category.tone}${
        resolved ? " is-resolved" : ""
      }${expired ? " is-expired" : ""}`}
      role={model.priority === "critical" ? "alert" : "group"}
      aria-label="Data Saver intervention"
      aria-busy={busy}
      data-notice-key={model.key}
    >
      <header className="intervention-head">
        <div className="intervention-identity">
          <span className="intervention-mark" aria-hidden="true">
            <ShieldAlert size={20} strokeWidth={1.8} />
          </span>
          <div className="intervention-identity-copy">
            <div className="intervention-title-row">
              <h2 className="intervention-title">
                {model.identity.executable || "Data Saver intervention"}
              </h2>
              <span className={`intervention-status is-${model.category.tone}`}>
                {model.statusLabel}
              </span>
            </div>
            <p className="intervention-subtitle">
              <span className={`intervention-category is-${model.category.tone}`}>
                {model.category.label}
              </span>
              {model.identity.domain ? (
                <span className="intervention-domain">{model.identity.domain}</span>
              ) : null}
            </p>
          </div>
        </div>
        <button
          className="notice-dismiss"
          type="button"
          aria-label="Dismiss intervention"
          onClick={() => onDismiss?.(model.key)}
        >
          ×
        </button>
      </header>

      {model.message ? <p className="intervention-message">{model.message}</p> : null}

      <section className="intervention-evidence" aria-label="Detection evidence">
        <div className="intervention-section-head">
          <h3>Detection evidence</h3>
          {meta.length > 0 ? <span className="saver-count">{meta.join(" · ")}</span> : null}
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
              role={evidenceState === "missing" ? "status" : "alert"}
            >
              {EVIDENCE_MESSAGES[evidenceState] || EVIDENCE_MESSAGES.missing}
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
        ) : model.evidence.length > 0 ? (
          <div className="intervention-pills">
            {model.evidence.map((item) => (
              <div className="intervention-pill" key={item.label}>
                <span className="intervention-pill-label">{item.label}</span>
                <strong className="intervention-pill-value">{item.value}</strong>
              </div>
            ))}
          </div>
        ) : (
          <p className="intervention-note">No evidence was reported for this notice.</p>
        )}

        {evidenceState === "ready" ? (
          model.explanation ? (
            <p className="intervention-explanation">
              <Info size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>{model.explanation}</span>
            </p>
          ) : (
            <p className="intervention-explanation is-neutral">
              <Info size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>
                This build does not describe this activity category. Only the
                values the native service reported are shown.
              </span>
            </p>
          )
        ) : null}

        {model.reason ? <p className="intervention-reason">{model.reason}</p> : null}
        {model.enforcement.message ? (
          <p className={`intervention-note${model.enforcement.failed ? " is-failure" : ""}`}>
            {model.enforcement.message}
          </p>
        ) : null}
        {model.suppressedCount > 0 ? (
          <p className="intervention-note">
            {model.suppressedCount} earlier notice
            {model.suppressedCount === 1 ? "" : "s"} folded into this one.
          </p>
        ) : null}
      </section>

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
        <div className="intervention-confirm" role="group" aria-label="Confirm always allow">
          <p>
            Always allow writes a pinned rule that survives Data Saver Off and takes
            precedence over automatic controls.
          </p>
          <div className="intervention-actions">
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => run("always_allow")}
            >
              {pendingToken === "always_allow" ? "Saving…" : "Confirm always allow"}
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
      ) : tokens.length > 0 ? (
        <div className="intervention-actions">
          {tokens.map((token) => (
            <Button
              key={token}
              type="button"
              size="sm"
              variant={token === "allow_once" ? "default" : "outline"}
              disabled={busy}
              onClick={() => run(token)}
            >
              {pendingToken === token
                ? "Working…"
                : actionLabel(token, model.allowOnceTtlMinutes)}
            </Button>
          ))}
        </div>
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

      {onOpen ? (
        <div className="intervention-footer">
          <button
            type="button"
            className="intervention-open"
            onClick={() => onOpen(model.key)}
          >
            Open full intervention
            <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </article>
  );
}

export function InterventionStack({
  notices,
  evidenceByKey,
  evidenceStates,
  resolutions,
  onAction,
  onDismiss,
  onInspect,
  onRetryEvidence,
  onOpen,
}) {
  if (!notices || notices.length === 0) return null;
  return (
    <section className="notice-stack" aria-label="Data Saver interventions">
      {notices.map((notice) => (
        <DataSaverIntervention
          key={notice.key}
          notice={notice}
          evidence={evidenceByKey?.[notice.key] ?? null}
          evidenceState={evidenceStates?.[notice.key] ?? "ready"}
          resolution={resolutions?.[notice.key] ?? null}
          onAction={onAction}
          onDismiss={onDismiss}
          onInspect={onInspect}
          onRetryEvidence={onRetryEvidence}
          onOpen={onOpen}
        />
      ))}
    </section>
  );
}
