import { useMemo, useState } from 'preact/hooks';
import { html } from 'htm/preact';
import { TrafficHistoryChart } from './TrafficHistoryChart.js';
import {
  DEFAULT_TRAFFIC_PERIOD,
  TRAFFIC_PERIODS,
  focusBreakdown,
  getTrafficHistory,
} from '../data/trafficHistoryPreview.js';
import { formatBytes, formatBytesString } from '../utils/formatters.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const ATTRIBUTION = {
  exact: { label: 'Observed', tone: 'exact' },
  estimated: { label: 'Estimated', tone: 'estimated' },
  unknown: { label: 'Unattributed', tone: 'unknown' },
};

const SEVERITY_LABELS = {
  info: 'Notable',
  warning: 'Review',
  critical: 'Critical',
};

const ICONS = {
  total: html`
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.9 19a9 9 0 1 1 14.2 0" />
      <path d="M12 13l4-4" />
    </svg>
  `,
  down: html`
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 4v16" /><path d="M6 14l6 6 6-6" />
    </svg>
  `,
  up: html`
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 20V4" /><path d="M6 10l6-6 6 6" />
    </svg>
  `,
  peak: html`
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 17l5-6 4 3 6-8" /><path d="M17 6h4v4" />
    </svg>
  `,
};

function pad(value) {
  return String(value).padStart(2, '0');
}

function clock(timestamp) {
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function monthDay(timestamp) {
  const date = new Date(timestamp);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function intervalLabel(period) {
  const start = new Date(period.start);
  const end = new Date(period.end);

  if (period.id === 'week' || period.id === 'month') {
    return `${monthDay(period.start)} – ${monthDay(period.end)}, ${end.getFullYear()}`;
  }

  if (start.toDateString() === end.toDateString()) {
    return `${monthDay(period.start)}, ${clock(period.start)} – ${clock(period.end)}`;
  }

  return `${monthDay(period.start)} ${clock(period.start)} – ${monthDay(period.end)} ${clock(period.end)}`;
}

function eventTime(period, timestamp) {
  const date = new Date(timestamp);
  if (period.id === 'hour') return clock(timestamp);
  if (period.id === 'day') return `${WEEKDAYS[date.getDay()]} ${clock(timestamp)}`;
  if (period.id === 'week') return `${WEEKDAYS[date.getDay()]} ${date.getDate()}, ${clock(timestamp)}`;
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${clock(timestamp)}`;
}

function focusRange(period, bucket) {
  if (period.id === 'month') return monthDay(bucket.start);
  if (period.id === 'week') {
    return `${WEEKDAYS[new Date(bucket.start).getDay()]} ${clock(bucket.start)} – ${clock(bucket.end)}`;
  }
  return `${clock(bucket.start)} – ${clock(bucket.end)}`;
}

function peakTime(period, bucket) {
  if (period.id === 'month') return monthDay(bucket.start);
  if (period.id === 'week') {
    return `${WEEKDAYS[new Date(bucket.start).getDay()]} ${clock(bucket.start)}`;
  }
  return clock(bucket.start);
}

function HistoryStat({ label, value, unit, caption, tone, icon, tint }) {
  return html`
    <article class=${`card traffic-stat${tone ? ` is-${tone}` : ''}`}>
      <header class="traffic-stat-head">
        <span class="traffic-stat-label">${label}</span>
        <span
          class="traffic-stat-icon"
          style=${{
            color: tint,
            backgroundColor: `color-mix(in srgb, ${tint} 12%, transparent)`,
          }}
        >${ICONS[icon]}</span>
      </header>
      <div class="traffic-stat-value tabular-nums">
        <span>${value}</span>
        ${unit ? html`<small>${unit}</small>` : null}
      </div>
      <span class="traffic-stat-caption">${caption}</span>
    </article>
  `;
}

function AppRow({ app, totalBytes }) {
  const share = totalBytes > 0 ? (app.totalBytes / totalBytes) * 100 : 0;
  const attribution = ATTRIBUTION[app.attribution] || ATTRIBUTION.unknown;

  return html`
    <li class=${`traffic-app${app.attribution === 'unknown' ? ' is-unknown' : ''}`}>
      <span
        class="traffic-app-avatar"
        style=${{
          color: app.tint,
          backgroundColor: `color-mix(in srgb, ${app.tint} 14%, transparent)`,
        }}
        aria-hidden="true"
      >${app.initials}</span>
      <div class="traffic-app-body">
        <div class="traffic-app-line">
          <strong>${app.name}</strong>
          <span class=${`traffic-attr is-${attribution.tone}`}>${attribution.label}</span>
        </div>
        <span class="traffic-app-meta">${app.executable} · ${app.kind}</span>
        <span
          class="traffic-app-meter"
          role="img"
          aria-label=${`${share.toFixed(1)} percent of the displayed interval`}
        >
          <span style=${{ width: `${Math.max(share, app.totalBytes > 0 ? 1.5 : 0)}%` }}></span>
        </span>
      </div>
      <div class="traffic-app-values">
        <strong>${formatBytesString(app.totalBytes)}</strong>
        <span>${share.toFixed(1)}%</span>
        <small>${formatBytesString(app.downBytes)} down · ${formatBytesString(app.upBytes)} up</small>
      </div>
    </li>
  `;
}

function EventItem({ event, period, selected, onSelect }) {
  return html`
    <li>
      <button
        type="button"
        class=${`traffic-event is-${event.severity}${selected ? ' is-selected' : ''}`}
        aria-pressed=${selected}
        onClick=${() => onSelect(event.bucketIndex)}
      >
        <span class="traffic-event-time">${eventTime(period, event.at)}</span>
        <span class="traffic-event-dot" aria-hidden="true"></span>
        <span class="traffic-event-body">
          <span class="traffic-event-top">
            <strong>${event.title}</strong>
            <span class="traffic-chip">${event.category}</span>
            <span class=${`traffic-severity is-${event.severity}`}>
              ${SEVERITY_LABELS[event.severity] || 'Notable'}
            </span>
          </span>
          <span class="traffic-event-detail">${event.evidence}</span>
          <span class="traffic-event-meta">
            <span>${event.app.name}</span>
            <span>${formatBytesString(event.volumeBytes)}</span>
            <span>${event.confidenceLabel}</span>
            <span>${event.control}</span>
          </span>
        </span>
      </button>
    </li>
  `;
}

/**
 * Traffic history preview.
 *
 * Everything here is generated sample data. The page still follows the
 * analytics-first contract from plan.md: period totals, a receive/send history,
 * a ranked app/service breakdown with an explicit unattributed row, and notable
 * events that explain spikes. Selecting a bucket focuses the breakdown and the
 * event list; native Activity queries are not connected yet.
 */
export function TrafficHistoryPage() {
  const [periodId, setPeriodId] = useState(DEFAULT_TRAFFIC_PERIOD);
  const [focusIndex, setFocusIndex] = useState(null);
  const period = useMemo(() => getTrafficHistory(periodId), [periodId]);
  const focused = focusIndex === null ? null : focusBreakdown(period, focusIndex);
  const activeApps = focused ? focused.apps : period.apps;
  const activeTotals = focused ? focused.totals : period.totals;
  const visibleEvents = focused
    ? period.events.filter((event) => event.bucketIndex === focusIndex)
    : period.events;

  const total = formatBytes(period.totals.totalBytes);
  const down = formatBytes(period.totals.downBytes);
  const up = formatBytes(period.totals.upBytes);
  const peakBucket = period.buckets[period.peakIndex];
  const peak = formatBytes(peakBucket.totalBytes);
  const downShare = period.totals.totalBytes > 0
    ? Math.round((period.totals.downBytes / period.totals.totalBytes) * 100)
    : 0;
  const upShare = 100 - downShare;

  const choosePeriod = (nextPeriodId) => {
    setPeriodId(nextPeriodId);
    setFocusIndex(null);
  };

  const selectEventBucket = (bucketIndex) => {
    setFocusIndex((current) => (current === bucketIndex ? null : bucketIndex));
  };

  const focusTotals = focused
    ? {
      total: formatBytes(focused.totals.totalBytes),
      down: formatBytes(focused.totals.downBytes),
      up: formatBytes(focused.totals.upBytes),
    }
    : null;

  return html`
    <div class="traffic-view">
      <div class="traffic-preview-note" role="note">
        <span class="traffic-preview-badge">Preview</span>
        <p>
          <strong>Design preview.</strong> These figures are generated sample data,
          not measured traffic. The native Activity history query is not connected
          to this page yet.
        </p>
      </div>

      <div class="traffic-toolbar">
        <div class="traffic-periods" role="group" aria-label="History period">
          ${TRAFFIC_PERIODS.map((option) => html`
            <button
              key=${option.id}
              type="button"
              class=${`traffic-period${periodId === option.id ? ' is-active' : ''}`}
              aria-pressed=${periodId === option.id}
              title=${`Show the past ${option.label} (${option.resolution})`}
              onClick=${() => choosePeriod(option.id)}
            >
              ${option.label}
            </button>
          `)}
        </div>

        <div class="traffic-interval">
          <span class="traffic-interval-label">Selected interval</span>
          <strong class="traffic-interval-value">${intervalLabel(period)}</strong>
          <span class="traffic-interval-meta">
            ${period.resolution} · Local time · History retained for up to 35 days
          </span>
        </div>
      </div>

      <section class="traffic-stats" aria-label="Traffic totals">
        <${HistoryStat}
          label="Total data"
          value=${total.value}
          unit=${total.unit}
          caption=${`Received + sent · ${period.label}`}
          icon="total"
          tint="var(--accent-primary)"
        />
        <${HistoryStat}
          label="Received"
          value=${down.value}
          unit=${down.unit}
          caption=${`Download · ${downShare}% of transfer`}
          tone="down"
          icon="down"
          tint="var(--accent-primary)"
        />
        <${HistoryStat}
          label="Sent"
          value=${up.value}
          unit=${up.unit}
          caption=${`Upload · ${upShare}% of transfer`}
          tone="up"
          icon="up"
          tint="var(--accent-secondary)"
        />
        <${HistoryStat}
          label="Busiest interval"
          value=${peak.value}
          unit=${peak.unit}
          caption=${`${peakTime(period, peakBucket)} · ${period.bucketLabel}`}
          icon="peak"
          tint="var(--status-warning)"
        />
      </section>

      <${TrafficHistoryChart}
        period=${period}
        focusIndex=${focusIndex}
        onFocus=${setFocusIndex}
      />

      ${focused && focusTotals && html`
        <div class="traffic-focus-bar" role="status">
          <div class="traffic-focus-item">
            <span>Focused interval</span>
            <strong>${focusRange(period, focused.bucket)}</strong>
          </div>
          <div class="traffic-focus-item">
            <span>Received</span>
            <strong>${focusTotals.down.value} ${focusTotals.down.unit}</strong>
          </div>
          <div class="traffic-focus-item">
            <span>Sent</span>
            <strong>${focusTotals.up.value} ${focusTotals.up.unit}</strong>
          </div>
          <div class="traffic-focus-item">
            <span>Total</span>
            <strong>${focusTotals.total.value} ${focusTotals.total.unit}</strong>
          </div>
          <button type="button" class="traffic-focus-clear" onClick=${() => setFocusIndex(null)}>
            Clear focus
          </button>
        </div>
      `}

      <div class="traffic-columns">
        <section class="card traffic-card" aria-labelledby="traffic-apps-title">
          <header class="traffic-card-head">
            <div>
              <h2 id="traffic-apps-title">Applications & services</h2>
              <p>
                ${focused
                  ? `Estimated share within ${focusRange(period, focused.bucket)}`
                  : `Combined transfer · ${period.label}`}
              </p>
            </div>
            <span class="traffic-count">${activeApps.length} rows</span>
          </header>

          <ul class="traffic-apps">
            ${activeApps.map((app) => html`
              <${AppRow} key=${app.id} app=${app} totalBytes=${activeTotals.totalBytes} />
            `)}
          </ul>

          <p class="traffic-card-note">
            ${focused
              ? 'Row values are estimated by this period’s app mix; the received, sent, and total figures above are the measured bucket totals.'
              : 'Attributed applications plus the Unattributed row reconcile with the received and sent totals. Unknown traffic is shown, not dropped.'}
          </p>
        </section>

        <section class="card traffic-card" aria-labelledby="traffic-events-title">
          <header class="traffic-card-head">
            <div>
              <h2 id="traffic-events-title">Notable activity</h2>
              <p>Context for spikes and controls — not a connection log.</p>
            </div>
            <span class="traffic-count">${visibleEvents.length} events</span>
          </header>

          ${visibleEvents.length > 0
            ? html`
                <ul class="traffic-events">
                  ${visibleEvents.map((event) => html`
                    <${EventItem}
                      key=${event.id}
                      event=${event}
                      period=${period}
                      selected=${focusIndex === event.bucketIndex}
                      onSelect=${selectEventBucket}
                    />
                  `)}
                </ul>
              `
            : html`
                <div class="traffic-empty">
                  <strong>No notable activity in this interval.</strong>
                  <p>The selected interval moved data without a recorded event, so nothing is being inferred.</p>
                  <button type="button" onClick=${() => setFocusIndex(null)}>
                    Show the full period
                  </button>
                </div>
              `}
        </section>
      </div>

      <p class="traffic-footnote">
        Traffic history aggregates transfer and notable event metadata. It does not
        include packet contents, a complete per-connection ledger, or reliable
        domain-level attribution.
      </p>
    </div>
  `;
}
