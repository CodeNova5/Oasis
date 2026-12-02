import { html } from 'htm/preact';
import { formatBytes } from '../utils/formatters.js';

function DetailField({ label, value }) {
  if (value === undefined || value === null || value === '') return null;
  return html`
    <div class="detail-field">
      <dt>${label}</dt>
      <dd>${value}</dd>
    </div>
  `;
}

function Stat({ label, value, unit = '', detail }) {
  return html`
    <article class="detail-stat">
      <span class="detail-stat-label">${label}</span>
      <strong class="detail-stat-value">${value}<small>${unit}</small></strong>
      ${detail ? html`<span class="detail-stat-detail">${detail}</span>` : null}
    </article>
  `;
}

function formatMilestone(notice) {
  const bucketLabels = {
    below_10MB: 'Below 10 MiB',
    '10_25MB': '10-25 MiB',
    '25_50MB': '25-50 MiB',
    '50_100MB': '50-100 MiB',
    '100MB_plus': '100+ MiB',
  };
  const bucket = bucketLabels[notice?.receiveBucket];
  const bytes = Number(notice?.milestoneBytes);
  const index = Number(notice?.milestoneIndex) || 0;
  const threshold = Number.isFinite(bytes) && bytes > 0
    ? `${bytes / (1024 * 1024)} MiB threshold`
    : '';

  if (bucket) {
    return index > 0 && threshold
      ? `${bucket} range · ${threshold}`
      : `${bucket} range`;
  }
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mib = bytes / (1024 * 1024);
  const size = mib >= 10 ? mib.toFixed(0) : mib.toFixed(1);
  return index > 0 ? `${size} MiB · index ${index}` : `${size} MiB`;
}

function formatInstalled(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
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
export function ApplicationDetail({ view, onBack, backLabel = 'Back to Overview' }) {
  const application = view?.application || {};
  const notice = view?.notice || {};

  const name = application.displayName || application.name || notice.executable
    || 'Application';
  const identity = [application.publisher, application.version ? `v${application.version}` : '']
    .filter(Boolean)
    .join(' · ');

  const download = formatBytes(application.downloadedBytes || 0);
  const upload = formatBytes(application.uploadedBytes || 0);
  const total = formatBytes((application.downloadedBytes || 0) + (application.uploadedBytes || 0));
  const endpoints = Array.isArray(application.endpoints) ? application.endpoints : [];
  const rate = notice.rateBitsPerSecond ? `${notice.rateBitsPerSecond} bits/s` : '';

  return html`
    <div class="detail-view">
      <button class="detail-back" type="button" onClick=${onBack}>
        <span aria-hidden="true">←</span> ${backLabel}
      </button>

      <header class="detail-header">
        <span class="detail-eyebrow">Application evidence</span>
        <h1 class="detail-title">${name}</h1>
        ${application.path ? html`<p class="detail-path">${application.path}</p>` : null}
        ${identity ? html`<p class="detail-identity">${identity}</p>` : null}
      </header>

      <section class="detail-stats" aria-label="Session usage">
        <${Stat}
          label="Session total"
          value=${total.value}
          unit=${total.unit}
          detail="Across this session"
        />
        <${Stat}
          label="Downloaded"
          value=${download.value}
          unit=${download.unit}
          detail="Session received"
        />
        <${Stat}
          label="Uploaded"
          value=${upload.value}
          unit=${upload.unit}
          detail="Session sent"
        />
        <${Stat}
          label="Connections"
          value=${application.connectionCount ?? 0}
          detail=${`${application.remoteAddressCount ?? 0} remote addresses`}
        />
      </section>

      <div class="detail-columns">
        <section class="detail-panel">
          <h2>Identity</h2>
          <dl>
            <${DetailField} label="Display name" value=${application.displayName} />
            <${DetailField} label="Publisher" value=${application.publisher} />
            <${DetailField} label="Version" value=${application.version} />
            <${DetailField} label="Rule" value=${application.rule} />
            <${DetailField} label="Installed" value=${formatInstalled(application.installedAt)} />
            <${DetailField} label="Process" value=${application.pid ? `PID ${application.pid}` : ''} />
          </dl>
        </section>

        <section class="detail-panel">
          <h2>Notice evidence</h2>
          <dl>
            <${DetailField} label="Milestone" value=${formatMilestone(notice)} />
            <${DetailField} label="Action" value=${notice.action} />
            <${DetailField} label="Direction" value=${notice.direction} />
            <${DetailField} label="Rate" value=${rate} />
            <${DetailField} label="Enforcement" value=${notice.status} />
            <${DetailField} label="Channels" value=${notice.enforcementChannels} />
            <${DetailField} label="Enforcement detail" value=${notice.enforcementMessage} />
            <${DetailField} label="Reason" value=${notice.reason} />
            <${DetailField} label="Policy" value=${notice.policyId} />
            <${DetailField} label="Decision" value=${notice.decisionId} />
            <${DetailField} label="Observation" value=${notice.observationId} />
          </dl>
        </section>
      </div>

      <section class="detail-panel">
        <div class="detail-panel-heading">
          <h2>Observed destinations</h2>
          <span class="detail-count">${endpoints.length} shown</span>
        </div>
        ${endpoints.length > 0
          ? html`
              <ul class="detail-endpoints">
                ${endpoints.map((endpoint) => html`<li key=${endpoint}>${endpoint}</li>`)}
              </ul>
            `
          : html`<p class="detail-empty">
              No destination is recorded for this application right now. The notice still
              names the milestone, reason, and enforcement result above.
            </p>`}
      </section>
    </div>
  `;
}
