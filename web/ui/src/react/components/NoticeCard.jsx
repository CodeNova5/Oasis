import { useState } from "react";
import { performNoticeAction } from "../../bridge/client.js";
import { allowOnceMinutes } from "../../utils/formatters.js";

// Labels mirror `DataSaverNotifications::actionLabel()`; a token this build does
// not know is not rendered, so the page never shows a dead button. The Allow
// once window comes from the notice payload, which carries the same
// `kAllowOnceTtlSeconds` the native label is built from.
function actionLabel(token, allowOnceTtlMinutes) {
  if (token === "allow_once") return `Allow for ${allowOnceTtlMinutes} minutes`;
  if (token === "always_allow") return "Always allow";
  if (token === "inspect") return "Inspect application";
  return "";
}

const PRIORITY_LABELS = {
  critical: "Enforcement problem",
  warning: "Control applied",
  info: "Notice",
};

function NoticeCard({ notice, onDismiss, onResolved, onInspect }) {
  const [pendingToken, setPendingToken] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  const allowOnceTtlMinutes = allowOnceMinutes(notice.allowOnceTtlMinutes);
  const tokens = (notice.actions || []).filter((token) =>
    actionLabel(token, allowOnceTtlMinutes),
  );

  const run = async (token) => {
    // Inspect applies nothing; the shell opens the application evidence view for
    // this notice instead of expanding evidence inside the card.
    if (token === "inspect") {
      onInspect?.(notice.key);
      return;
    }

    // Always Allow is a permanent rule, so the first click only asks; the
    // native pinned store still refuses an unconfirmed write.
    if (token === "always_allow" && !confirming) {
      setConfirming(true);
      setError("");
      return;
    }

    setPendingToken(token);
    setError("");
    try {
      const result = await performNoticeAction(notice.key, token, {
        confirmed: token === "always_allow",
      });
      onResolved?.(notice.key, token, result);
    } catch (actionError) {
      setError(actionError.message || "The action could not be applied.");
    } finally {
      setPendingToken("");
      setConfirming(false);
    }
  };

  const priority = PRIORITY_LABELS[notice.priority] ? notice.priority : "info";
  const folded =
    notice.suppressedCount > 0
      ? `${notice.suppressedCount} earlier notice${notice.suppressedCount === 1 ? "" : "s"} folded in`
      : "";

  return (
    <article className={`notice-card ${priority}`} role="alert">
      <div className="notice-head">
        <span className={`notice-badge ${priority}`}>{PRIORITY_LABELS[priority]}</span>
        <button
          className="notice-dismiss"
          type="button"
          aria-label="Dismiss notice"
          onClick={() => onDismiss?.(notice.key)}
        >
          ×
        </button>
      </div>

      <h2 className="notice-title">{notice.title}</h2>
      <p className="notice-message">{notice.message}</p>
      {folded ? <p className="notice-folded">{folded}</p> : null}

      {confirming ? (
        <div className="notice-confirm">
          <p>
            Always allow writes a pinned rule that survives Data Saver Off and takes
            precedence over automatic controls.
          </p>
          <div className="notice-actions">
            <button
              className="notice-button primary"
              type="button"
              disabled={Boolean(pendingToken)}
              onClick={() => run("always_allow")}
            >
              {pendingToken === "always_allow" ? "Saving…" : "Confirm always allow"}
            </button>
            <button
              className="notice-button"
              type="button"
              disabled={Boolean(pendingToken)}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {tokens.length > 0 ? (
        <div className="notice-actions">
          {tokens.map((token) => (
            <button
              key={token}
              className={token === "allow_once" ? "notice-button primary" : "notice-button"}
              type="button"
              disabled={Boolean(pendingToken)}
              onClick={() => run(token)}
            >
              {pendingToken === token
                ? "Working…"
                : actionLabel(token, allowOnceTtlMinutes)}
            </button>
          ))}
        </div>
      ) : null}

      {error ? <p className="notice-error">{error}</p> : null}
    </article>
  );
}

export function NoticeStack({ notices, onDismiss, onResolved, onInspect }) {
  if (!notices || notices.length === 0) return null;
  return (
    <section className="notice-stack" aria-label="Data Saver notices">
      {notices.map((notice) => (
        <NoticeCard
          key={notice.key}
          notice={notice}
          onDismiss={onDismiss}
          onResolved={onResolved}
          onInspect={onInspect}
        />
      ))}
    </section>
  );
}
