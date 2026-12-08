import { formatBytes } from "../../utils/formatters.js";

function DetailField({ label, value }) {
  if (value === undefined || value === null || value === "") return null;
  return (
    <div className="detail-field">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Stat({ label, value, unit = "", detail }) {
  return (
    <article className="detail-stat">
      <span className="detail-stat-label">{label}</span>
      <strong className="detail-stat-value">
        {value}
        <small>{unit}</small>
      </strong>
      {detail ? <span className="detail-stat-detail">{detail}</span> : null}
    </article>
  );
}

function formatTrigger(notice) {
  const labels = {
    spike: "Bandwidth spike",
    "high-bandwidth": "High bandwidth",
    background: "Background usage",
    consumption: "Data consumption",
  };
  const category = labels[notice?.activityCategory] || notice?.activityCategory;
  if (!category) return "Not reported";
  const bytes = Number(notice?.activityVolumeBytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return category;
  const mib = bytes / (1024 * 1024);
  const size = mib >= 10 ? mib.toFixed(0) : mib.toFixed(1);
  return `${category} · ${size} MiB`;
}

function formatInstalled(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * The evidence view behind a Data Saver notice's Inspect action.
 *
 * `application` comes from the native application-details builder (the same
 * metadata the native drawer shows); `notice` is the retained decision. Either
 * may be partial: a process that already exited still has file metadata and a
 * notice summary, so the page renders what exists instead of failing.
 */
export function ApplicationDetail({ view, onBack, backLabel = "Back to Overview" }) {
  const application = view?.application || {};
  const notice = view?.notice || {};

  const name =
    application.displayName ||
    application.name ||
    notice.executable ||
    "Application";
  const identity = [
    application.publisher,
    application.version ? `v${application.version}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const download = formatBytes(application.downloadedBytes || 0);
  const upload = formatBytes(application.uploadedBytes || 0);
  const total = formatBytes(
    (application.downloadedBytes || 0) + (application.uploadedBytes || 0),
  );
  const endpoints = Array.isArray(application.endpoints) ? application.endpoints : [];
  const rate = notice.rateBitsPerSecond ? `${notice.rateBitsPerSecond} bits/s` : "";

  return (
    <div className="detail-view">
      <button className="detail-back" type="button" onClick={onBack}>
        <span aria-hidden="true">←</span> {backLabel}
      </button>

      <header className="detail-header">
        <span className="detail-eyebrow">Application evidence</span>
        <h1 className="detail-title">{name}</h1>
        {application.path ? <p className="detail-path">{application.path}</p> : null}
        {identity ? <p className="detail-identity">{identity}</p> : null}
      </header>

      <section className="detail-stats" aria-label="Session usage">
        <Stat
          label="Session total"
          value={total.value}
          unit={total.unit}
          detail="Across this session"
        />
        <Stat
          label="Downloaded"
          value={download.value}
          unit={download.unit}
          detail="Session received"
        />
        <Stat
          label="Uploaded"
          value={upload.value}
          unit={upload.unit}
          detail="Session sent"
        />
        <Stat
          label="Connections"
          value={application.connectionCount ?? 0}
          detail={`${application.remoteAddressCount ?? 0} remote addresses`}
        />
      </section>

      <div className="detail-columns">
        <section className="detail-panel">
          <h2>Identity</h2>
          <dl>
            <DetailField label="Display name" value={application.displayName} />
            <DetailField label="Publisher" value={application.publisher} />
            <DetailField label="Version" value={application.version} />
            <DetailField label="Rule" value={application.rule} />
            <DetailField label="Installed" value={formatInstalled(application.installedAt)} />
            <DetailField label="Process" value={application.pid ? `PID ${application.pid}` : ""} />
          </dl>
        </section>

        <section className="detail-panel">
          <h2>Notice evidence</h2>
          <dl>
            <DetailField label="Trigger" value={formatTrigger(notice)} />
            <DetailField label="Action" value={notice.action} />
            <DetailField label="Direction" value={notice.direction} />
            <DetailField label="Rate" value={rate} />
            <DetailField label="Enforcement" value={notice.status} />
            <DetailField label="Channels" value={notice.enforcementChannels} />
            <DetailField label="Enforcement detail" value={notice.enforcementMessage} />
            <DetailField label="Reason" value={notice.reason} />
            <DetailField label="Policy" value={notice.policyId} />
            <DetailField label="Decision" value={notice.decisionId} />
            <DetailField label="Observation" value={notice.observationId} />
          </dl>
        </section>
      </div>

      <section className="detail-panel">
        <div className="detail-panel-heading">
          <h2>Observed destinations</h2>
          <span className="detail-count">{endpoints.length} shown</span>
        </div>
        {endpoints.length > 0 ? (
          <ul className="detail-endpoints">
            {endpoints.map((endpoint) => (
              <li key={endpoint}>{endpoint}</li>
            ))}
          </ul>
        ) : (
          <p className="detail-empty">
            No destination is recorded for this application right now. The notice still
            names the Activity trigger, reason, and enforcement result above.
          </p>
        )}
      </section>
    </div>
  );
}
