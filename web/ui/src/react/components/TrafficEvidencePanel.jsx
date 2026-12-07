import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Badge } from "./ui/badge.jsx";
import { Button } from "./ui/button.jsx";
import { formatBytesString } from "../../utils/formatters.js";

const SEVERITY_LABELS = {
  info: "Notable",
  warning: "Review",
  critical: "Critical",
};

/**
 * Docked evidence inspector for one notable activity event.
 *
 * It stays beside the timeline instead of replacing the page, so a user can
 * compare the explanation with the chart and the application breakdown. The
 * panel is explicit about the tier behind the explanation and what Oasis
 * cannot determine; it never presents an inference as a confirmation.
 */
export function TrafficEvidencePanel({ event, when, interval, onClose }) {
  const panelRef = useRef(null);

  useEffect(() => {
    panelRef.current?.focus();

    const onKeyDown = (keyEvent) => {
      if (keyEvent.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!event) return null;

  const severity = SEVERITY_LABELS[event.severity] || "Notable";

  return (
    <aside
      className="card traffic-inspector"
      aria-labelledby="traffic-inspector-title"
      tabIndex={-1}
      ref={panelRef}
    >
      <header className="traffic-inspector-head">
        <div>
          <span className="traffic-inspector-eyebrow">Evidence inspector</span>
          <h2 id="traffic-inspector-title">{event.title}</h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close evidence inspector"
          onClick={onClose}
        >
          <X />
        </Button>
      </header>

      <div className="traffic-inspector-badges">
        <span className={`traffic-severity is-${event.severity}`}>{severity}</span>
        <span className={`traffic-chip`}>{event.category}</span>
        <Badge variant="outline" className={`traffic-tier is-${event.tier}`}>
          {event.tierLabel}
        </Badge>
      </div>

      <dl className="traffic-inspector-facts">
        <div>
          <dt>When</dt>
          <dd>
            {when}
            <small>{interval}</small>
          </dd>
        </div>
        <div>
          <dt>Application</dt>
          <dd>
            {event.app.name}
            <small>{event.app.kind || "Application"}</small>
          </dd>
        </div>
        <div>
          <dt>Destination</dt>
          <dd>{event.destination || "Not recorded"}</dd>
        </div>
        <div>
          <dt>Recorded state</dt>
          <dd>{event.state || "Not recorded"}</dd>
        </div>
        <div>
          <dt>Associated volume</dt>
          <dd>{formatBytesString(event.volumeBytes)}</dd>
        </div>
        <div>
          <dt>Policy decision</dt>
          <dd>{event.control || "No policy matched"}</dd>
        </div>
      </dl>

      <section className="traffic-inspector-section">
        <h3>What happened</h3>
        <p>{event.evidence}</p>
      </section>

      <section className="traffic-inspector-section is-limitation">
        <h3>What Oasis cannot determine</h3>
        <p>{event.limitation}</p>
      </section>

      <p className="traffic-inspector-note">
        Sample evidence. The native Activity history query is not connected to this page yet.
      </p>
    </aside>
  );
}
