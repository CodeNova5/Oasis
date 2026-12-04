import { useMemo, useState } from 'preact/hooks';
import { html } from 'htm/preact';
import { TrafficChart } from './TrafficChart.js';
import { PREVIEW_APPLICATIONS } from '../data/applicationsPreview.js';
import { formatBytes, formatBytesString, formatRate } from '../utils/formatters.js';

/**
 * Read-only Applications preview.
 *
 * The population is the union of applications observed this session and
 * applications covered by a policy, which is what the native snapshot path can
 * supply without enumerating every installed program. Nothing here talks to the
 * bridge yet: the rows come from the preview fixture and rule controls are
 * deliberately disabled. The dedicated detail subpage shows what was paid in
 * data and what the application is moving right now.
 */

const SESSION_TOTAL_BYTES = PREVIEW_APPLICATIONS.reduce(
  (total, application) => total + application.totalBytes,
  0,
);

const RULE_LABELS = {
  allow: 'Allow',
  ask: 'Ask',
  block: 'Block',
  none: 'No rule',
};

const STATE_LABELS = {
  active: 'Active',
  idle: 'Idle',
  blocked: 'Blocked',
  stopped: 'Not running',
};

const EVENT_LABELS = {
  allow: 'Allow',
  ask: 'Ask',
  block: 'Block',
  observe: 'Observed',
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'observed', label: 'Observed' },
  { id: 'policy', label: 'Policy covered' },
];

const COLUMNS = [
  { key: 'name', label: 'Application' },
  { key: 'state', label: 'Status' },
  { key: 'rule', label: 'Rule' },
  { key: 'downBps', label: 'Download', numeric: true },
  { key: 'upBps', label: 'Upload', numeric: true },
  { key: 'totalBytes', label: 'Data consumed', numeric: true },
  { key: 'spark', label: 'Activity' },
];

const SORTABLE = new Set(['name', 'downBps', 'upBps', 'totalBytes']);

function ruleLabel(rule) {
  return RULE_LABELS[rule] || 'No rule';
}

function isPolicyCovered(application) {
  return application.rule !== 'none';
}

function matchesFilter(application, filter) {
  if (filter === 'observed') return application.observed;
  if (filter === 'policy') return isPolicyCovered(application);
  return true;
}

function sortValue(application, key) {
  if (key === 'name') return application.name.toLocaleLowerCase();
  if (key === 'downBps') return application.current.downBps;
  if (key === 'upBps') return application.current.upBps;
  return application.totalBytes;
}

function AppAvatar({ application, large = false }) {
  return html`
    <span
      class=${`apps-avatar${large ? ' is-large' : ''}`}
      style=${{
        color: application.tint,
        backgroundColor: `color-mix(in srgb, ${application.tint} 14%, transparent)`,
      }}
      aria-hidden="true"
    >${application.initials}</span>
  `;
}

function StateBadge({ application }) {
  return html`
    <span class=${`apps-state is-${application.state}`}>
      <span class="apps-state-dot" aria-hidden="true"></span>
      ${STATE_LABELS[application.state] || application.state}
    </span>
  `;
}

function RuleBadge({ rule }) {
  return html`<span class=${`apps-badge is-${rule}`}>${ruleLabel(rule)}</span>`;
}

function StatCard({ label, value, unit = '', detail, tone }) {
  return html`
    <article class=${`card apps-stat${tone ? ` is-${tone}` : ''}`}>
      <span class="apps-stat-label">${label}</span>
      <span class="apps-stat-value tabular-nums">
        <span>${value}</span>
        ${unit ? html`<small class="apps-stat-unit">${unit}</small>` : null}
      </span>
      ${detail ? html`<span class="apps-stat-detail">${detail}</span>` : null}
    </article>
  `;
}

function Sparkline({ history }) {
  const points = history.slice(-45);
  if (points.length === 0) return null;

  const width = 108;
  const height = 30;
  const pad = 3;
  const peak = Math.max(1, ...points.map((point) => Math.max(point.downBps, point.upBps)));
  const x = (index) => pad + (index / Math.max(1, points.length - 1)) * (width - pad * 2);
  const y = (value) => height - pad - (value / peak) * (height - pad * 2);
  const line = (key) => points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(1)} ${y(point[key]).toFixed(1)}`)
    .join(' ');

  return html`
    <svg
      class="apps-spark"
      viewBox=${`0 0 ${width} ${height}`}
      role="img"
      aria-label="Download and upload rate over the last 45 seconds"
    >
      <path d=${line('downBps')} fill="none" stroke="var(--accent-primary)" stroke-width="1.6" stroke-linecap="round" />
      <path d=${line('upBps')} fill="none" stroke="var(--accent-secondary)" stroke-width="1.4" stroke-linecap="round" opacity="0.85" />
    </svg>
  `;
}

function UsageCell({ application }) {
  const share = SESSION_TOTAL_BYTES > 0
    ? (application.totalBytes / SESSION_TOTAL_BYTES) * 100
    : 0;

  return html`
    <div class="apps-usage">
      <span class="apps-usage-value tabular-nums">${formatBytesString(application.totalBytes)}</span>
      <span
        class="apps-usage-track"
        title=${`${share.toFixed(1)}% of application data this session`}
      >
        <span
          class="apps-usage-fill"
          style=${{ width: `${Math.max(share, application.totalBytes > 0 ? 1.5 : 0)}%` }}
        ></span>
      </span>
    </div>
  `;
}

function ApplicationsList({ onOpen }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState({ key: 'totalBytes', direction: 'desc' });

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visible = useMemo(() => {
    const rows = PREVIEW_APPLICATIONS.filter((application) => {
      if (!matchesFilter(application, filter)) return false;
      if (!normalizedQuery) return true;
      return [application.name, application.executable, application.publisher, application.path]
        .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
    });

    rows.sort((left, right) => {
      const leftValue = sortValue(left, sort.key);
      const rightValue = sortValue(right, sort.key);
      const comparison = typeof leftValue === 'string'
        ? leftValue.localeCompare(rightValue)
        : leftValue - rightValue;
      return sort.direction === 'asc' ? comparison : -comparison;
    });

    return rows;
  }, [filter, normalizedQuery, sort]);

  const downTotal = PREVIEW_APPLICATIONS.reduce(
    (total, application) => total + application.current.downBps,
    0,
  );
  const upTotal = PREVIEW_APPLICATIONS.reduce(
    (total, application) => total + application.current.upBps,
    0,
  );
  const total = formatBytes(SESSION_TOTAL_BYTES);
  const down = formatBytes(downTotal);
  const up = formatBytes(upTotal);
  const policyCount = PREVIEW_APPLICATIONS.filter(isPolicyCovered).length;
  const activeCount = PREVIEW_APPLICATIONS.filter(
    (application) => application.state === 'active',
  ).length;

  const changeSort = (key) => {
    if (!SORTABLE.has(key)) return;
    setSort((previous) => (
      previous.key === key
        ? { key, direction: previous.direction === 'desc' ? 'asc' : 'desc' }
        : { key, direction: key === 'name' ? 'asc' : 'desc' }
    ));
  };

  const resetFilters = () => {
    setQuery('');
    setFilter('all');
  };

  return html`
    <div class="apps-view">
      <div class="apps-preview-note" role="note">
        <span class="apps-preview-badge">Preview</span>
        <p>
          <strong>Sample data.</strong> This page is read-only while the native
          application feed and rule controls are being connected. Figures below are
          illustrative, not measured traffic.
        </p>
      </div>

      <section class="apps-summary" aria-label="Application traffic summary">
        <${StatCard}
          label="Session data"
          value=${total.value}
          unit=${total.unit}
          detail="All tracked applications"
        />
        <${StatCard}
          label="Download now"
          value=${down.value}
          unit=${`${down.unit}/s`}
          detail=${`${activeCount} active applications`}
          tone="down"
        />
        <${StatCard}
          label="Upload now"
          value=${up.value}
          unit=${`${up.unit}/s`}
          detail="Across tracked applications"
          tone="up"
        />
        <${StatCard}
          label="Applications tracked"
          value=${PREVIEW_APPLICATIONS.length}
          detail=${`${policyCount} policy-covered`}
        />
      </section>

      <section class="card apps-table-card" aria-labelledby="apps-list-title">
        <header class="apps-table-head">
          <div>
            <h2 id="apps-list-title">Applications</h2>
            <p class="apps-table-caption">
              Observed this session, plus applications covered by a rule.
            </p>
          </div>
          <span class="apps-count">${visible.length} of ${PREVIEW_APPLICATIONS.length}</span>
        </header>

        <div class="apps-toolbar">
          <label class="apps-search">
            <span class="apps-search-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
                <circle cx="10.8" cy="10.8" r="6.3" />
                <path d="m16 16 4 4" />
              </svg>
            </span>
            <input
              type="search"
              value=${query}
              placeholder="Search by name, publisher, or path"
              aria-label="Search applications"
              onInput=${(event) => setQuery(event.currentTarget.value)}
            />
          </label>

          <div class="apps-filter-group" role="group" aria-label="Application coverage">
            ${FILTERS.map((option) => html`
              <button
                key=${option.id}
                type="button"
                class=${`apps-filter${filter === option.id ? ' is-active' : ''}`}
                aria-pressed=${filter === option.id}
                onClick=${() => setFilter(option.id)}
              >${option.label}</button>
            `)}
          </div>
        </div>

        ${visible.length > 0
          ? html`
              <div class="apps-table-scroll">
                <table class="apps-table">
                  <thead>
                    <tr>
                      ${COLUMNS.map((column) => {
                        const isSorted = sort.key === column.key;
                        const sortable = SORTABLE.has(column.key);
                        return html`
                          <th
                            key=${column.key}
                            scope="col"
                            class=${`${column.numeric ? 'is-numeric' : ''}${sortable ? ' is-sortable' : ''}`}
                            aria-sort=${sortable
                              ? isSorted
                                ? sort.direction === 'asc' ? 'ascending' : 'descending'
                                : 'none'
                              : undefined}
                          >
                            ${sortable
                              ? html`
                                  <button
                                    type="button"
                                    class="apps-sort-button"
                                    onClick=${() => changeSort(column.key)}
                                  >
                                    ${column.label}
                                    <span class=${`apps-sort-arrow${isSorted ? ' is-active' : ''}`}>
                                      ${isSorted ? (sort.direction === 'asc' ? '↑' : '↓') : ''}
                                    </span>
                                  </button>
                                `
                              : html`<span class="apps-column-label">${column.label}</span>`}
                          </th>
                        `;
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    ${visible.map((application) => html`
                      <tr key=${application.id} class="apps-row" onClick=${() => onOpen(application)}>
                        <td>
                          <div class="apps-identity">
                            <${AppAvatar} application=${application} />
                            <span class="apps-identity-copy">
                              <button
                                type="button"
                                class="apps-name"
                                onClick=${(event) => {
                                  event.stopPropagation();
                                  onOpen(application);
                                }}
                              >${application.name}</button>
                              <small>${application.publisher} · ${application.executable}</small>
                            </span>
                          </div>
                        </td>
                        <td><${StateBadge} application=${application} /></td>
                        <td><${RuleBadge} rule=${application.rule} /></td>
                        <td class="is-numeric tabular-nums">
                          <span class="apps-rate is-down">${formatRate(application.current.downBps)}</span>
                        </td>
                        <td class="is-numeric tabular-nums">
                          <span class="apps-rate is-up">${formatRate(application.current.upBps)}</span>
                        </td>
                        <td class="is-numeric"><${UsageCell} application=${application} /></td>
                        <td><${Sparkline} history=${application.history} /></td>
                      </tr>
                    `)}
                  </tbody>
                </table>
              </div>
            `
          : html`
              <div class="apps-empty">
                <strong>No applications match this view.</strong>
                <p>Try another search term or switch the coverage filter.</p>
                <button type="button" class="apps-clear" onClick=${resetFilters}>Clear filters</button>
              </div>
            `}
      </section>
    </div>
  `;
}

function Field({ label, value, wide = false }) {
  if (value === undefined || value === null || value === '') return null;
  return html`
    <div class=${`apps-field${wide ? ' is-wide' : ''}`}>
      <dt>${label}</dt>
      <dd>${value}</dd>
    </div>
  `;
}

function splitShare(value, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, (value / total) * 100));
}

function OverviewTab({ application }) {
  const downloadShare = splitShare(application.downloadedBytes, application.totalBytes);
  const uploadShare = splitShare(application.uploadedBytes, application.totalBytes);
  const shareOfAll = splitShare(application.totalBytes, SESSION_TOTAL_BYTES);

  return html`
    <div class="apps-detail-grid">
      <div class="apps-detail-main">
        <section class="card apps-panel">
          <div class="apps-panel-head">
            <h2>Data consumed</h2>
            <span class="apps-panel-caption">This session</span>
          </div>
          <div
            class="apps-split-bar"
            role="img"
            aria-label=${`Downloaded ${formatBytesString(application.downloadedBytes)}, uploaded ${formatBytesString(application.uploadedBytes)}`}
          >
            <span class="apps-split-down" style=${{ width: `${downloadShare}%` }}></span>
            <span class="apps-split-up" style=${{ width: `${uploadShare}%` }}></span>
          </div>
          <div class="apps-split-legend">
            <span><i class="apps-legend-dot is-down"></i>Downloaded <strong>${formatBytesString(application.downloadedBytes)}</strong></span>
            <span><i class="apps-legend-dot is-up"></i>Uploaded <strong>${formatBytesString(application.uploadedBytes)}</strong></span>
          </div>
          <dl class="apps-fields">
            <${Field} label="Session total" value=${formatBytesString(application.totalBytes)} />
            <${Field} label="Share of application data" value=${`${shareOfAll.toFixed(1)}%`} />
          </dl>
        </section>

        <section class="card apps-panel">
          <div class="apps-panel-head">
            <h2>Top destinations</h2>
            <span class="apps-panel-caption">${application.endpoints.length} observed</span>
          </div>
          ${application.endpoints.length > 0
            ? html`
                <div class="apps-mini-scroll">
                  <table class="apps-mini-table">
                    <thead>
                      <tr>
                        <th scope="col">Destination</th>
                        <th scope="col">Protocol</th>
                        <th scope="col" class="is-numeric">Down</th>
                        <th scope="col" class="is-numeric">Up</th>
                        <th scope="col" class="is-numeric">Data</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${application.endpoints.map((endpoint) => html`
                        <tr key=${`${application.id}-${endpoint.host}-${endpoint.address}`}>
                          <td>
                            <span class="apps-dest">
                              <strong>${endpoint.host}</strong>
                              <small>${endpoint.address}</small>
                            </span>
                          </td>
                          <td>${endpoint.protocol}</td>
                          <td class="is-numeric tabular-nums">${formatRate(endpoint.downBps)}</td>
                          <td class="is-numeric tabular-nums">${formatRate(endpoint.upBps)}</td>
                          <td class="is-numeric tabular-nums">${formatBytesString(endpoint.bytes)}</td>
                        </tr>
                      `)}
                    </tbody>
                  </table>
                </div>
              `
            : html`<p class="apps-empty-text">No destinations were observed for this application this session.</p>`}
        </section>
      </div>

      <aside class="apps-detail-aside">
        <section class="card apps-panel">
          <h2>Identity</h2>
          <dl class="apps-fields is-single">
            <${Field} label="Executable" value=${application.executable} />
            <${Field} label="Publisher" value=${application.publisher} />
            <${Field} label="Version" value=${application.version} />
            <${Field} label="Process" value=${application.pid ? `PID ${application.pid}` : 'Not running'} />
            <${Field} label="Installed" value=${application.installedAt} />
            <${Field} label="Path" value=${application.path} wide />
          </dl>
        </section>

        <section class="card apps-panel">
          <div class="apps-panel-head">
            <h2>Coverage</h2>
            <${RuleBadge} rule=${application.rule} />
          </div>
          ${application.policies.length > 0
            ? html`
                <ul class="apps-policy-list">
                  ${application.policies.map((policy) => html`
                    <li key=${policy.id} class="apps-policy">
                      <div class="apps-policy-head">
                        <strong>${policy.label}</strong>
                        <span class="apps-policy-scope">${policy.scope}</span>
                      </div>
                      <p>${policy.detail}</p>
                      <span class="apps-policy-meta">${policy.matched}</span>
                    </li>
                  `)}
                </ul>
              `
            : html`
                <p class="apps-empty-text">
                  No rule covers this application. It appears because it is currently
                  observed.
                </p>
              `}
        </section>
      </aside>
    </div>
  `;
}

function ConnectionsTab({ application }) {
  return html`
    <section class="card apps-panel">
      <div class="apps-panel-head">
        <div>
          <h2>Connections</h2>
          <p class="apps-panel-caption">Live and recently closed sockets for this application.</p>
        </div>
        <span class="apps-count">${application.connectionCount} active</span>
      </div>

      ${application.connections.length > 0
        ? html`
            <div class="apps-mini-scroll">
              <table class="apps-mini-table">
                <thead>
                  <tr>
                    <th scope="col">Destination</th>
                    <th scope="col">Remote address</th>
                    <th scope="col">Protocol</th>
                    <th scope="col">State</th>
                    <th scope="col" class="is-numeric">Down</th>
                    <th scope="col" class="is-numeric">Up</th>
                    <th scope="col">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  ${application.connections.map((connection) => html`
                    <tr key=${`${application.id}-${connection.address}-${connection.port}`}>
                      <td><strong class="apps-table-strong">${connection.host}</strong></td>
                      <td class="tabular-nums">${`${connection.address}:${connection.port}`}</td>
                      <td>${connection.protocol}</td>
                      <td>
                        <span class=${`apps-state is-${connection.state === 'Blocked' ? 'blocked' : connection.state === 'Idle' ? 'idle' : 'active'}`}>
                          <span class="apps-state-dot" aria-hidden="true"></span>
                          ${connection.state}
                        </span>
                      </td>
                      <td class="is-numeric tabular-nums">${formatRate(connection.downBps)}</td>
                      <td class="is-numeric tabular-nums">${formatRate(connection.upBps)}</td>
                      <td class="apps-muted">${connection.lastSeen}</td>
                    </tr>
                  `)}
                </tbody>
              </table>
            </div>
          `
        : html`
            <p class="apps-empty-text">
              No connections are recorded. The application is listed because a rule
              covers it, not because traffic was observed.
            </p>
          `}
    </section>
  `;
}

function ActivityTab({ application }) {
  return html`
    <section class="card apps-panel">
      <div class="apps-panel-head">
        <div>
          <h2>Recent activity</h2>
          <p class="apps-panel-caption">Rule matches and traffic milestones recorded this session.</p>
        </div>
        <span class="apps-count">${application.events.length} events</span>
      </div>

      <ul class="apps-timeline">
        ${application.events.map((event, index) => html`
          <li key=${`${application.id}-event-${index}`} class="apps-event">
            <span class="apps-event-time">${event.when}</span>
            <span class=${`apps-badge is-${event.action === 'observe' ? 'none' : event.action}`}>
              ${EVENT_LABELS[event.action] || event.action}
            </span>
            <span class="apps-event-copy">
              <strong>${event.title}</strong>
              <small>${event.detail}</small>
            </span>
          </li>
        `)}
      </ul>
    </section>
  `;
}

function ApplicationDetailPage({ application, onBack }) {
  const [tab, setTab] = useState('overview');

  if (!application) {
    return html`
      <div class="apps-view">
        <button type="button" class="apps-back" onClick=${onBack}>
          <span aria-hidden="true">←</span> Back to Applications
        </button>
        <div class="apps-empty">
          <strong>That application is no longer in the list.</strong>
          <p>Return to Applications and choose another row.</p>
        </div>
      </div>
    `;
  }

  const total = formatBytes(application.totalBytes);
  const downNow = formatBytes(application.current.downBps);
  const upNow = formatBytes(application.current.upBps);
  const peakDown = Math.max(0, ...application.history.map((point) => point.downBps));
  const peakUp = Math.max(0, ...application.history.map((point) => point.upBps));

  const TABS = [
    { id: 'overview', label: 'Overview' },
    { id: 'connections', label: 'Connections' },
    { id: 'activity', label: 'Recent activity' },
  ];

  return html`
    <div class="apps-view apps-detail">
      <button type="button" class="apps-back" onClick=${onBack}>
        <span aria-hidden="true">←</span> Back to Applications
      </button>

      <header class="apps-detail-header">
        <${AppAvatar} application=${application} large />
        <div class="apps-detail-heading">
          <div class="apps-detail-title-row">
            <h2 class="apps-detail-title">${application.name}</h2>
            <${StateBadge} application=${application} />
            <${RuleBadge} rule=${application.rule} />
          </div>
          <p class="apps-detail-identity">
            ${application.publisher} · v${application.version}
            ${application.pid ? ` · PID ${application.pid}` : ''}
          </p>
          <p class="apps-detail-path">${application.path}</p>
        </div>
        <div class="apps-detail-actions">
          <span class="apps-actions-label">Rule</span>
          <div class="apps-rule-switch" role="group" aria-label="Application rule, read-only in this preview">
            ${['allow', 'ask', 'block'].map((rule) => html`
              <button
                key=${rule}
                type="button"
                class=${`apps-rule-option${application.rule === rule ? ' is-selected' : ''}`}
                aria-pressed=${application.rule === rule}
                disabled
              >${RULE_LABELS[rule]}</button>
            `)}
          </div>
          <span class="apps-actions-note">Read-only preview</span>
        </div>
      </header>

      <p class="apps-readonly-note" role="note">
        Rule editing and native enforcement are not connected yet. This subpage reads
        from sample data only.
      </p>

      <section class="apps-kpis" aria-label="Application usage">
        <${StatCard}
          label="Session data"
          value=${total.value}
          unit=${total.unit}
          detail=${`${formatBytesString(application.downloadedBytes)} down · ${formatBytesString(application.uploadedBytes)} up`}
        />
        <${StatCard}
          label="Download now"
          value=${downNow.value}
          unit=${`${downNow.unit}/s`}
          detail=${`Peak ${formatRate(peakDown)}`}
          tone="down"
        />
        <${StatCard}
          label="Upload now"
          value=${upNow.value}
          unit=${`${upNow.unit}/s`}
          detail=${`Peak ${formatRate(peakUp)}`}
          tone="up"
        />
        <${StatCard}
          label="Connections"
          value=${application.connectionCount}
          detail=${`${application.remoteAddressCount} remote addresses`}
        />
      </section>

      <${TrafficChart}
        history=${application.history}
        title=${`${application.name} throughput`}
        subtitle="(Past 1 Minute)"
        ariaLabel=${`Download and upload throughput for ${application.name} over the past minute`}
      />

      <div class="apps-tabs" role="tablist" aria-label="Application detail sections">
        ${TABS.map((entry) => html`
          <button
            key=${entry.id}
            type="button"
            role="tab"
            class=${`apps-tab${tab === entry.id ? ' is-active' : ''}`}
            aria-selected=${tab === entry.id}
            onClick=${() => setTab(entry.id)}
          >${entry.label}</button>
        `)}
      </div>

      <div role="tabpanel">
        ${tab === 'overview'
          ? html`<${OverviewTab} application=${application} />`
          : tab === 'connections'
            ? html`<${ConnectionsTab} application=${application} />`
            : html`<${ActivityTab} application=${application} />`}
      </div>
    </div>
  `;
}

export function ApplicationsPage({
  view = 'list',
  application,
  onOpenApplication,
  onBack,
}) {
  return view === 'detail'
    ? html`<${ApplicationDetailPage} application=${application} onBack=${onBack} />`
    : html`<${ApplicationsList} onOpen=${onOpenApplication} />`;
}
