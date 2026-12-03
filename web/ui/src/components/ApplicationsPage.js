import { useEffect, useRef, useState } from 'preact/hooks';
import { html } from 'htm/preact';
import { getApplicationsStatus, request } from '../bridge/client.js';
import { calendarWindow, filterAndSortApplications, localDateString } from '../state/applicationsModel.js';
import { formatBytesString, formatRate } from '../utils/formatters.js';

const STATUS_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'Active', label: 'Active' },
  { id: 'Background', label: 'Background / idle' },
  { id: 'System', label: 'System' },
];

const HISTORY_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
];

function SearchIcon() {
  return html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4 4" />
  </svg>`;
}

function ApplicationIcon({ application, icons }) {
  const icon = icons[application.iconKey];
  if (icon) {
    return html`<img class="applications-icon" src=${icon} alt="" width="30" height="30" draggable="false" />`;
  }
  return html`<span class="applications-icon applications-icon-fallback" aria-hidden="true">
    ${(application.name || application.executable || '?').slice(0, 1).toLocaleUpperCase()}
  </span>`;
}

function ApplicationRow({ application, icons, historyAvailable, onOpen }) {
  const open = () => onOpen(application);
  const keyDown = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    open();
  };

  return html`
    <tr
      class="applications-row"
      role="link"
      tabIndex="0"
      aria-label=${`Open ${application.name} details`}
      onClick=${open}
      onKeyDown=${keyDown}
    >
      <td>
        <div class="applications-name-cell">
          <${ApplicationIcon} application=${application} icons=${icons} />
          <span class="applications-name-copy">
            <strong>${application.name}</strong>
            <small>${application.executable}</small>
          </span>
        </div>
      </td>
      <td><span class=${`application-status is-${application.status.toLowerCase()}`}>${application.status}</span></td>
      <td class="is-numeric tabular-nums">${formatRate(Number(application.downBps || 0) + Number(application.upBps || 0))}</td>
      <td class="is-numeric tabular-nums">${historyAvailable ? formatBytesString(application.downloadedBytes) : 'Unavailable'}</td>
      <td class="is-numeric tabular-nums">${historyAvailable ? formatBytesString(application.uploadedBytes) : 'Unavailable'}</td>
    </tr>
  `;
}

export function ApplicationsPage({ onOpenApplication }) {
  const [mode, setMode] = useState('current');
  const [preset, setPreset] = useState('today');
  const [selectedDate, setSelectedDate] = useState(() => localDateString(new Date()));
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [response, setResponse] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [icons, setIcons] = useState({});
  const requestedIcons = useRef(new Set());

  const range = calendarWindow(mode, preset, selectedDate);
  const rangeKey = `${range.from}:${range.to}`;

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;

    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const payload = await getApplicationsStatus(range.from, range.to);
        if (cancelled) return;
        setResponse({ rangeKey, payload });
        setLoadError('');

        for (const application of payload.applications || []) {
          const iconKey = application.iconKey;
          if (!iconKey || requestedIcons.current.has(iconKey)) continue;
          requestedIcons.current.add(iconKey);
          request('overview.icon', { name: iconKey }, { timeoutMs: 5000 })
            .then((iconPayload) => {
              if (iconPayload?.icon?.startsWith('data:image/')) {
                setIcons((previous) => ({ ...previous, [iconKey]: iconPayload.icon }));
              }
            })
            .catch(() => requestedIcons.current.delete(iconKey));
        }
      } catch (error) {
        if (!cancelled) setLoadError(error.message || 'Application data is unavailable.');
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = setInterval(poll, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [range.from, range.to, rangeKey]);

  const currentResponse = response?.rangeKey === rangeKey ? response.payload : null;
  const applications = Array.isArray(currentResponse?.applications)
    ? currentResponse.applications : [];
  const visibleApplications = filterAndSortApplications(applications, query, status);
  const historyAvailable = currentResponse?.history?.available === true;
  const summary = currentResponse?.summary || {};

  const chooseMode = (nextMode) => {
    setMode(nextMode);
    if (nextMode === 'history' && preset === 'custom') return;
    setPreset('today');
  };

  const chooseDate = (event) => {
    setSelectedDate(event.currentTarget.value);
    setPreset('custom');
  };

  return html`
    <section class="applications-page" aria-label="Applications">
      <div class="applications-time-controls">
        <div class="applications-mode" role="group" aria-label="Traffic period">
          <button type="button" class=${mode === 'current' ? 'is-selected' : ''} aria-pressed=${mode === 'current'} onClick=${() => chooseMode('current')}>
            Current Session
          </button>
          <button type="button" class=${mode === 'history' ? 'is-selected' : ''} aria-pressed=${mode === 'history'} onClick=${() => chooseMode('history')}>
            History
          </button>
        </div>
        ${mode === 'history' ? html`
          <div class="applications-history-controls" aria-label="History range">
            <div class="applications-presets" role="group" aria-label="History presets">
              ${HISTORY_PRESETS.map((item) => html`
                <button
                  key=${item.id}
                  type="button"
                  class=${preset === item.id ? 'is-selected' : ''}
                  aria-pressed=${preset === item.id}
                  onClick=${() => setPreset(item.id)}
                >${item.label}</button>
              `)}
            </div>
            <label class="applications-date-label">
              <span>Day</span>
              <input type="date" value=${selectedDate} max=${localDateString(new Date())} onChange=${chooseDate} aria-label="Choose a history day" />
            </label>
          </div>
        ` : null}
      </div>

      <div class="applications-filters">
        <label class="applications-search">
          <${SearchIcon} />
          <input
            type="search"
            value=${query}
            placeholder="Search applications"
            aria-label="Search applications"
            onInput=${(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <div class="applications-status-filters" role="group" aria-label="Filter by activity status">
          ${STATUS_FILTERS.map((item) => html`
            <button
              key=${item.id}
              type="button"
              class=${status === item.id ? 'is-selected' : ''}
              aria-pressed=${status === item.id}
              onClick=${() => setStatus(item.id)}
            >${item.label}</button>
          `)}
        </div>
      </div>

      <section class="applications-summary" aria-label="Application traffic summary">
        <div><span>Active applications</span><strong>${currentResponse ? summary.activeApplications ?? 0 : '—'}</strong></div>
        <div><span>Current rate</span><strong>${currentResponse ? formatRate(Number(summary.downBps || 0) + Number(summary.upBps || 0)) : '—'}</strong></div>
        <div><span>Policies enforced</span><strong>${currentResponse ? summary.policiesEnforced ?? 0 : '—'}</strong></div>
      </section>

      ${loadError && !currentResponse
        ? html`<p class="applications-message is-error" role="alert">${loadError}</p>`
        : null}
      ${currentResponse && !historyAvailable
        ? html`<p class="applications-message" role="status">History is unavailable for the selected dates.</p>`
        : null}

      <section class="applications-table-card" aria-label="Application usage">
        <div class="applications-table-scroll">
          <table class="applications-table">
            <thead>
              <tr>
                <th scope="col">Application</th>
                <th scope="col">Status</th>
                <th scope="col" class="is-numeric">Live rate</th>
                <th scope="col" class="is-numeric">Downloaded</th>
                <th scope="col" class="is-numeric">Uploaded</th>
              </tr>
            </thead>
            <tbody>
              ${!currentResponse && !loadError
                ? html`<tr><td class="applications-empty" colspan="5">Loading applications…</td></tr>`
                : visibleApplications.length
                  ? visibleApplications.map((application) => html`
                      <${ApplicationRow}
                        key=${application.executable}
                        application=${application}
                        icons=${icons}
                        historyAvailable=${historyAvailable}
                        onOpen=${onOpenApplication}
                      />
                    `)
                  : html`<tr><td class="applications-empty" colspan="5">
                      ${applications.length ? 'No applications match these filters.' : 'No application traffic for this period.'}
                    </td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;
}