import { useEffect, useRef, useState } from 'preact/hooks';
import { html } from 'htm/preact';
import { getDataSaverStatus, isAvailable, setDataSaverMode } from '../bridge/client.js';

// Shown only when the page runs outside the desktop app (a plain browser or
// the design preview), the same way Overview falls back to generated traffic.
// It is labelled as preview data on the page so it is never mistaken for live
// enforcement state.
const PREVIEW_STATUS = {
  schemaVersion: 1,
  servicesAvailable: true,
  mode: { token: 'enforce', label: 'enforce', value: 2 },
  enforcing: true,
  throttledExecutables: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Users\\Public\\Downloads\\GameSetup.exe',
  ],
  auditEvents: 128,
  capture: { running: true, adapter: 'Wi-Fi (metered)' },
};

const icons = {
  mode: html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.9 19a9 9 0 1 1 14.2 0" /><path d="M12 13l4-4" />
  </svg>`,
  controls: html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 3 5 6v5.4c0 4.2 2.8 7.4 7 8.6 4.2-1.2 7-4.4 7-8.6V6z" />
    <path d="M9.4 11.9l1.8 1.8 3.4-3.6" />
  </svg>`,
  audit: html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M8 8h8M8 12h8M8 16h5" />
  </svg>`,
  capture: html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 12h3l2.5-6 4 12 3-6H21" />
  </svg>`,
};

const shieldMark = html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3 5 6v5.4c0 4.2 2.8 7.4 7 8.6 4.2-1.2 7-4.4 7-8.6V6z" />
  <path d="M12 8v3.4M12 14.6v.1" />
</svg>`;

/**
 * Normalises `datasaver.status` (schemaVersion 1). `mode.token` is the
 * canonical field; `mode.value` is deprecated. Anything unknown fails closed to
 * Off so the page never claims automation that is not running.
 */
function normalizeStatus(payload) {
  const mode = payload?.mode?.token === 'enforce' ? 'enforce' : 'off';
  const executables = Array.isArray(payload?.throttledExecutables)
    ? payload.throttledExecutables.filter(
        (path) => typeof path === 'string' && path.trim().length > 0,
      )
    : [];

  return {
    servicesAvailable: payload?.servicesAvailable !== false,
    mode,
    enforcing: mode === 'enforce' && payload?.enforcing !== false,
    throttled: executables,
    auditEvents: Number(payload?.auditEvents) || 0,
    capture: {
      running: Boolean(payload?.capture?.running),
      adapter: typeof payload?.capture?.adapter === 'string'
        ? payload.capture.adapter.trim()
        : '',
    },
  };
}

function executableName(path) {
  const parts = String(path).split(/[\\/]/);
  return parts[parts.length - 1] || String(path);
}

function SaverStat({ label, value, detail, icon, tint }) {
  return html`
    <article class="card saver-stat">
      <header class="saver-stat-head">
        <span class="saver-stat-label">${label}</span>
        <span class="saver-stat-icon" style=${{ color: tint, backgroundColor: `${tint}1f` }}>
          ${icons[icon]}
        </span>
      </header>
      <strong class="saver-stat-value tabular-nums">${value}</strong>
      <span class="saver-stat-detail">${detail}</span>
    </article>
  `;
}

function ModeSwitch({ mode, busy, disabled, onChange }) {
  return html`
    <div class="saver-mode-switch" role="group" aria-label="Data Saver mode">
      ${['off', 'enforce'].map((token) => html`
        <button
          type="button"
          key=${token}
          class=${`saver-mode-option${mode === token ? ' is-selected' : ''}`}
          aria-pressed=${mode === token}
          disabled=${disabled || busy}
          onClick=${() => onChange(token)}
        >
          ${token === 'off' ? 'Off' : 'Enforce'}
        </button>
      `)}
    </div>
  `;
}

function ModeHero({ status, preview, busy, onChange }) {
  const enforcing = status.enforcing;

  return html`
    <section class=${`saver-hero${enforcing ? ' is-enforcing' : ''}`} aria-label="Data Saver mode">
      <div class="saver-hero-copy">
        <span class="saver-eyebrow">Protection mode</span>
        <h2 class="saver-hero-title">${enforcing ? 'Enforcing' : 'Off'}</h2>
        <p class="saver-hero-text">
          ${enforcing
            ? 'Automatic controls can limit sustained background transfers. Pinned rules and one-off allowances still take priority over anything Data Saver decides.'
            : 'Traffic is measured, but no automatic limit is applied. Pinned rules remain in effect while Data Saver is off.'}
        </p>
      </div>

      <div class="saver-mode-state">
        <${ModeSwitch}
          mode=${enforcing ? 'enforce' : 'off'}
          busy=${busy}
          disabled=${preview}
          onChange=${onChange}
        />
        <span class="saver-mode-caption">
          ${busy
            ? 'Applying the change…'
            : enforcing
              ? 'Automatic throttling is available'
              : 'Automatic throttling is withdrawn'}
        </span>
        ${preview ? html`<span class="saver-preview-tag">Preview data</span>` : null}
      </div>
    </section>
  `;
}

function ControlsPanel({ status }) {
  const controls = status.throttled;

  return html`
    <section class="saver-panel">
      <div class="saver-panel-head">
        <div>
          <h2>Automatic controls</h2>
          <p class="saver-panel-caption">
            Executables currently limited by Data Saver enforcement.
          </p>
        </div>
        <span class="saver-count">${controls.length} active</span>
      </div>

      ${controls.length > 0
        ? html`
            <ul class="saver-control-list">
              ${controls.map((path) => html`
                <li class="saver-control" key=${path}>
                  <span class="saver-control-mark">${shieldMark}</span>
                  <span class="saver-control-name">
                    <strong>${executableName(path)}</strong>
                    <small>${path}</small>
                  </span>
                  <span class="saver-control-state">Throttled</span>
                </li>
              `)}
            </ul>
          `
        : html`
            <div class="saver-empty">
              <strong>No automatic control is active.</strong>
              <p>
                When Data Saver is enforcing and a decision allows a limit, the affected
                executable appears here. Pinned rules are unchanged.
              </p>
            </div>
          `}
    </section>
  `;
}

function CapturePanel({ status, preview }) {
  const adapter = status.capture.adapter;

  return html`
    <section class="saver-panel">
      <div class="saver-panel-head">
        <h2>Capture</h2>
        <span
          class=${`saver-state-dot${status.capture.running ? ' is-running' : ''}`}
          aria-hidden="true"
        ></span>
      </div>

      <dl class="saver-fields">
        <div class="saver-field">
          <dt>Status</dt>
          <dd>${status.capture.running ? 'Running' : 'Stopped'}</dd>
        </div>
        <div class="saver-field">
          <dt>Adapter</dt>
          <dd>${adapter || 'No adapter reported'}</dd>
        </div>
        <div class="saver-field">
          <dt>Services</dt>
          <dd>${status.servicesAvailable ? 'Available' : 'Unavailable'}</dd>
        </div>
        <div class="saver-field">
          <dt>Source</dt>
          <dd>${preview ? 'Preview fixture' : 'Native service'}</dd>
        </div>
      </dl>
    </section>
  `;
}

export function DataSaverPage() {
  const preview = !isAvailable();
  const [status, setStatus] = useState(() => normalizeStatus(preview ? PREVIEW_STATUS : {}));
  const [error, setError] = useState('');
  const [commandError, setCommandError] = useState('');
  const [busy, setBusy] = useState(false);
  // A poll that started before a mode change must not overwrite the newer
  // snapshot with the pre-change one when it lands afterwards.
  const commandSeq = useRef(0);

  useEffect(() => {
    if (preview) return undefined;

    let cancelled = false;
    let inFlight = false;

    // Mode and controls change only on a decision or a user command, so this
    // polls slower than the one-second traffic beat.
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      const seq = commandSeq.current;
      try {
        const payload = await getDataSaverStatus();
        if (!cancelled && seq === commandSeq.current) {
          setStatus(normalizeStatus(payload));
          setError('');
        }
      } catch (pollError) {
        if (!cancelled) {
          setError(pollError.message || 'The Data Saver status could not be read.');
        }
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [preview]);

  const changeMode = async (next) => {
    if (preview || busy || next === status.mode) return;

    setBusy(true);
    setCommandError('');
    try {
      const payload = await setDataSaverMode(next);
      commandSeq.current += 1;
      setStatus(normalizeStatus(payload));
      setError('');
    } catch (modeError) {
      commandSeq.current += 1;
      setCommandError(modeError.message || 'The Data Saver mode could not be changed.');
    } finally {
      setBusy(false);
    }
  };

  return html`
    <div class="saver-view">
      <${ModeHero}
        status=${status}
        preview=${preview}
        busy=${busy}
        onChange=${changeMode}
      />

      ${commandError
        ? html`<p class="saver-error" role="alert">${commandError}</p>`
        : null}
      ${error ? html`<p class="saver-error" role="alert">${error}</p>` : null}

      <section class="saver-stat-grid" aria-label="Data Saver summary">
        <${SaverStat}
          label="Current mode"
          value=${status.enforcing ? 'Enforce' : 'Off'}
          detail=${status.enforcing
            ? 'Automatic controls enabled'
            : 'Automatic controls withdrawn'}
          icon="mode"
          tint="#a594f9"
        />
        <${SaverStat}
          label="Throttled applications"
          value=${status.throttled.length}
          detail="Active automatic controls"
          icon="controls"
          tint="#7371fc"
        />
        <${SaverStat}
          label="Audit events"
          value=${status.auditEvents}
          detail="Recorded in the audit store"
          icon="audit"
          tint="#5ce1e6"
        />
        <${SaverStat}
          label="Capture"
          value=${status.capture.running ? 'Live' : 'Idle'}
          detail=${status.capture.adapter || 'No adapter reported'}
          icon="capture"
          tint="#3dd598"
        />
      </section>

      <div class="saver-columns">
        <${ControlsPanel} status=${status} />
        <${CapturePanel} status=${status} preview=${preview} />
      </div>
    </div>
  `;
}
