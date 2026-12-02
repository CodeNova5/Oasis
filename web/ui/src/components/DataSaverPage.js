import { useEffect, useRef, useState } from 'preact/hooks';
import { html } from 'htm/preact';
import {
  getDataSaverAiStatus,
  getDataSaverStatus,
  isAvailable,
  onEvent,
  performNoticeAction,
  setDataSaverAiOptIn,
  setDataSaverMode,
} from '../bridge/client.js';
import { allowOnceMinutes } from '../utils/formatters.js';

// Shown only when the page runs outside the desktop app (a plain browser or
// the design preview), the same way Overview falls back to generated traffic.
// It is labelled as preview data on the page so it is never mistaken for live
// enforcement state.
const PREVIEW_STATUS = {
  schemaVersion: 1,
  allowOnceTtlMinutes: 60,
  servicesAvailable: true,
  mode: { token: 'enforce', label: 'enforce', value: 2 },
  enforcing: true,
  throttledExecutables: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Users\\Public\\Downloads\\GameSetup.exe',
  ],
  auditEvents: 128,
  capture: { running: true, adapter: 'Wi-Fi (metered)' },
  // Mirrors the native `decisions` rows: one committed record per milestone
  // crossing, with its evidence and the real enforcement result.
  decisions: [
    {
      timestamp: '2026-11-29T09:41:12Z',
      decisionId: 'dec_51c0a9e2',
      observationId: 'obs_9f82a1c4',
      flowId: 'flow_3ab19d0e',
      origin: 'profile',
      tier: 3,
      action: 'throttle',
      scope: 'executable',
      direction: 'download',
      rateBitsPerSecond: 512000,
      until: 'milestone_next',
      confidence: 0.94,
      targetExecutable: 'code.exe',
      identityId: 'id_code',
      domain: 'update.code.visualstudio.com',
      matchedRuleId: 'profile:app_update+deferrable',
      reason: 'Background updater crossing the 10 MiB milestone.',
      milestone: { index: 1, bytes: 10485760 },
      evidence: {
        foregroundState: 'foreground_idle',
        uxProfile: 'deferrable',
        domainConfidence: 'strong_inference',
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: 'applied',
        changed: true,
        policyId: 'dsauto_0123456789ab',
        channels: 'WinDivert download',
        message: 'Receive rate cap active',
      },
      nextSteps: [
        'Let the update finish on an unmetered network.',
        'Pin an allow rule if this update is urgent.',
      ],
    },
    {
      timestamp: '2026-11-29T09:38:04Z',
      decisionId: 'dec_7b21f0d3',
      observationId: 'obs_1c4e77aa',
      flowId: 'flow_8d2f11b0',
      origin: 'pinned',
      tier: 1,
      action: 'allow',
      scope: 'domain',
      direction: 'both',
      rateBitsPerSecond: 0,
      until: 'milestone_next',
      confidence: 1,
      targetExecutable: 'chrome.exe',
      identityId: 'id_chrome',
      domain: 'meet.google.com',
      matchedRuleId: 'pin_1111111111111111',
      reason: 'A pinned allow rule covers this destination.',
      milestone: { index: 2, bytes: 20971520 },
      evidence: {
        foregroundState: 'foreground_active',
        uxProfile: 'interactive',
        domainConfidence: 'confirmed',
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: 'not_applied',
        changed: false,
        policyId: '',
        channels: '',
        message: '',
      },
      nextSteps: ['No action needed; the pinned rule stays in effect.'],
    },
    {
      timestamp: '2026-11-29T09:31:47Z',
      decisionId: 'dec_c0de4a19',
      observationId: 'obs_58b2d001',
      flowId: 'flow_44c9af02',
      origin: 'fallback',
      tier: 5,
      action: 'notify',
      scope: 'executable',
      direction: 'upload',
      rateBitsPerSecond: 0,
      until: 'foreground_change',
      confidence: 0,
      targetExecutable: 'backup-agent.exe',
      identityId: 'id_backup',
      domain: '',
      matchedRuleId: '',
      reason: 'Unknown background activity passed the safety checks.',
      milestone: { index: 1, bytes: 10485760 },
      evidence: {
        foregroundState: 'background',
        uxProfile: 'unclassified',
        domainConfidence: 'unknown',
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: 'not_applied',
        changed: false,
        policyId: '',
        channels: '',
        message: '',
      },
      nextSteps: [
        'Allow it once to finish this upload without a limit.',
        'Always allow it if this backup should never be shaped.',
      ],
    },
  ],
};

// Browser/preview fixture for the optional-AI panel. It mirrors the native
// `datasaver.ai.status` schema, including one exact request body, so the panel
// can be reviewed without a desktop bridge. The body is built with
// JSON.stringify so the nested context stays a valid JSON string.
const PREVIEW_AI_BODY = JSON.stringify({
  model: 'llama-3.1-8b-instant',
  messages: [
    {
      role: 'system',
      content:
        'You classify one redacted network observation for a Windows bandwidth manager. Reply with exactly one JSON object and nothing else.',
    },
    {
      role: 'user',
      content: JSON.stringify({
        format: 'oasis-ai-context',
        schemaVersion: 1,
        view: {
          executableName: 'helper.exe',
          destination: '***.net',
          bytesPerSecond: 184320,
          foreground: false,
        },
      }),
    },
  ],
});

const PREVIEW_AI = {
  schemaVersion: 1,
  servicesAvailable: true,
  available: true,
  configured: true,
  ready: true,
  optIn: false,
  enforcing: true,
  provider: 'groq',
  providerLabel: 'Groq (OpenAI-compatible)',
  model: 'llama-3.1-8b-instant',
  endpoint: 'https://api.groq.com/openai/v1/chat/completions',
  keyVariable: 'GROQ_API_KEY',
  keyPresent: true,
  preview: {
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'llama-3.1-8b-instant',
    bytes: new TextEncoder().encode(PREVIEW_AI_BODY).length,
    limitBytes: 8192,
    body: PREVIEW_AI_BODY,
  },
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

const ACTION_LABELS = {
  allow: 'Allow',
  notify: 'Notify',
  ask: 'Ask',
  throttle: 'Throttle',
  block: 'Block',
  schedule: 'Schedule',
  no_action: 'No action',
};

const ORIGIN_LABELS = {
  pinned: 'Pinned rule',
  session: 'Session override',
  profile: 'Profile match',
  cache: 'Cache hit',
  ai: 'AI classification',
  fallback: 'Fallback',
};

const SCOPE_LABELS = {
  executable: 'Executable',
  domain: 'Domain',
  flow: 'Flow',
  group: 'Group',
};

const DIRECTION_LABELS = {
  download: 'Download',
  upload: 'Upload',
  both: 'Both directions',
};

const ENFORCEMENT_LABELS = {
  not_applied: 'Not applied',
  requested: 'Requested',
  applied: 'Applied',
  partial: 'Partial',
  failed: 'Failed',
};

const FOREGROUND_LABELS = {
  foreground_active: 'Foreground active',
  foreground_idle: 'Foreground idle',
  background: 'Background',
  unknown: 'Unknown',
};

const DOMAIN_CONFIDENCE_LABELS = {
  confirmed: 'Confirmed',
  strong_inference: 'Strong inference',
  weak_inference: 'Weak inference',
  unknown: 'Unknown',
};

const UNTIL_LABELS = {
  milestone_next: 'Next milestone',
  foreground_change: 'Foreground change',
  session_end: 'Session end',
  manual_override: 'Manual override',
};

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let scaled = value;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || scaled >= 100 ? 0 : 1;
  return `${scaled.toFixed(digits)} ${units[unit]}`;
}

function formatRate(bits) {
  const value = Number(bits) || 0;
  if (value <= 0) return 'No limit';
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)} Mbps`;
  if (value >= 1e3) return `${Math.round(value / 1e3)} kbps`;
  return `${Math.round(value)} bps`;
}

function formatDecisionTime(timestamp) {
  const date = new Date(cleanText(timestamp));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * Normalises one committed decision row from `datasaver.status`. The page never
 * recomputes a decision: every field is the bounded record the native side
 * audited, and an unknown token is shown as its raw value rather than guessed.
 */
function normalizeDecision(row) {
  if (!row || typeof row !== 'object') return null;

  const decisionId = cleanText(row.decisionId);
  if (!decisionId) return null;

  const evidence = row.evidence && typeof row.evidence === 'object' ? row.evidence : {};
  const enforcement =
    row.enforcement && typeof row.enforcement === 'object' ? row.enforcement : {};
  const milestone = row.milestone && typeof row.milestone === 'object' ? row.milestone : {};
  const conflict = row.conflict && typeof row.conflict === 'object' ? row.conflict : null;
  const confidence = finiteNumber(row.confidence);

  return {
    key: decisionId,
    decisionId,
    observationId: cleanText(row.observationId),
    noticeKey: cleanText(row.noticeKey),
    timestamp: cleanText(row.timestamp),
    origin: cleanText(row.origin),
    tier: finiteNumber(row.tier),
    action: cleanText(row.action),
    scope: cleanText(row.scope),
    direction: cleanText(row.direction),
    rateBitsPerSecond: finiteNumber(row.rateBitsPerSecond) || 0,
    until: cleanText(row.until),
    confidence: confidence === null ? null : Math.min(1, Math.max(0, confidence)),
    executable: cleanText(row.targetExecutable),
    domain: cleanText(row.domain),
    matchedRuleId: cleanText(row.matchedRuleId),
    reason: cleanText(row.reason),
    milestoneIndex: finiteNumber(milestone.index),
    milestoneBytes: finiteNumber(milestone.bytes) || 0,
    evidence: {
      foregroundState: cleanText(evidence.foregroundState),
      uxProfile: cleanText(evidence.uxProfile),
      domainConfidence: cleanText(evidence.domainConfidence),
      multiplexed: evidence.multiplexed === true,
      shared: evidence.shared === true,
    },
    enforcement: {
      status: cleanText(enforcement.status),
      channels: cleanText(enforcement.channels),
      message: cleanText(enforcement.message),
      policyId: cleanText(enforcement.policyId),
    },
    nextSteps: (Array.isArray(row.nextSteps) ? row.nextSteps : [])
      .map((step) => cleanText(step))
      .filter(Boolean)
      .slice(0, 4),
    conflict: conflict
      ? {
          tier: finiteNumber(conflict.conflictingTier),
          resolution: cleanText(conflict.resolution),
          detail: cleanText(conflict.detail),
        }
      : null,
  };
}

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
    allowOnceTtlMinutes: allowOnceMinutes(payload?.allowOnceTtlMinutes),
    capture: {
      running: Boolean(payload?.capture?.running),
      adapter: typeof payload?.capture?.adapter === 'string'
        ? payload.capture.adapter.trim()
        : '',
    },
    decisions: Array.isArray(payload?.decisions)
      ? payload.decisions.map(normalizeDecision).filter(Boolean)
      : [],
  };
}

/**
 * Normalises `datasaver.ai.status`. The panel is shown when a provider is
 * configured (or an old opt-in is still on, so it can be switched off), and
 * the switch is only enabled when the credential is present. Unknown fields
 * fail closed: no panel rather than a false claim about the AI path.
 */
function normalizeAiStatus(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const preview = payload.preview;
  return {
    available: payload.available === true,
    configured: payload.configured === true,
    ready: payload.ready === true,
    optIn: payload.optIn === true,
    enforcing: payload.enforcing === true,
    providerLabel: typeof payload.providerLabel === 'string' ? payload.providerLabel.trim() : '',
    model: typeof payload.model === 'string' ? payload.model.trim() : '',
    endpoint: typeof payload.endpoint === 'string' ? payload.endpoint.trim() : '',
    keyVariable:
      typeof payload.keyVariable === 'string' && payload.keyVariable.trim()
        ? payload.keyVariable.trim()
        : 'GROQ_API_KEY',
    keyPresent: payload.keyPresent === true,
    reason:
      typeof payload.previewUnavailableReason === 'string'
        ? payload.previewUnavailableReason
        : '',
    preview:
      preview && typeof preview.body === 'string'
        ? {
            body: preview.body,
            bytes: Number(preview.bytes) || 0,
            limitBytes: Number(preview.limitBytes) || 0,
            model: typeof preview.model === 'string' ? preview.model : '',
            endpoint: typeof preview.endpoint === 'string' ? preview.endpoint : '',
          }
        : null,
  };
}

function executableName(path) {
  const parts = String(path).split(/[\\/]/);
  return parts[parts.length - 1] || String(path);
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
  const captureState = !status.servicesAvailable
    ? 'Unavailable'
    : status.capture.running
      ? 'Active'
      : 'Stopped';
  const metrics = [
    { label: 'Capture state', value: captureState, icon: 'capture', active: status.capture.running },
    { label: 'Adapter', value: status.capture.adapter || 'No adapter', icon: 'capture' },
    { label: 'Active throttles', value: status.throttled.length, icon: 'controls' },
    { label: 'Audit events', value: status.auditEvents, icon: 'audit' },
  ];

  return html`
    <section class=${`saver-hero${enforcing ? ' is-enforcing' : ''}`} aria-label="Data Saver mode and system status">
      <div class="saver-hero-primary">
        <span class="saver-hero-mark">${icons.controls}</span>
        <div class="saver-hero-copy">
          <span class="saver-eyebrow">Data Saver mode</span>
          <h2 class="saver-hero-title">${enforcing ? 'Enforcing' : 'Off'}</h2>
          <p class="saver-hero-text">
            ${enforcing
              ? 'Automatic controls can limit sustained background transfers. Pinned rules and one-off allowances still take priority.'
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
        </div>
      </div>

      <div class="saver-system-status">
        <h3 class="saver-system-heading">
          <span class=${`saver-system-pulse${status.servicesAvailable ? '' : ' is-inactive'}`} aria-hidden="true"></span>
          System status
        </h3>
        <div class="saver-system-metrics">
          ${metrics.map((metric) => html`
            <div class="saver-system-metric" key=${metric.label}>
              <div class="saver-system-metric-heading">
                ${icons[metric.icon]}
                <span>${metric.label}</span>
              </div>
              <strong class=${metric.active ? 'is-active' : ''}>${metric.value}</strong>
            </div>
          `)}
        </div>
      </div>
    </section>
  `;
}

function ControlsPanel({ status, ai, onOpenAi }) {
  const controls = status.throttled;
  const canConfigureAi = ai && (ai.available || ai.optIn);

  return html`
    <section class="saver-panel">
      <div class="saver-panel-head">
        <div>
          <h2>Automatic controls</h2>
          <p class="saver-panel-caption">
            Executables currently limited by Data Saver enforcement.
          </p>
        </div>
        <div class="saver-panel-actions">
          ${canConfigureAi
            ? html`<button type="button" class="saver-ai-open" onClick=${onOpenAi}>
                AI settings <span class=${ai.optIn ? 'is-on' : ''}>${ai.optIn ? 'On' : 'Off'}</span>
              </button>`
            : null}
          <span class="saver-count">${controls.length} active</span>
        </div>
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

function decisionNoticeStateLabel(noticeState, allowOnceTtlMinutes) {
  if (!noticeState) return '';
  const pinned = noticeState.action === 'always_allow';
  if (noticeState.phase === 'pending') return pinned ? 'Pinning…' : 'Allowing…';
  if (noticeState.phase === 'resolved')
    return pinned ? 'Pinned' : `Allowed · ${allowOnceTtlMinutes} min`;
  if (noticeState.phase === 'failed') return 'Action failed';
  return '';
}

function DecisionRow({ decision, selected, onSelect, noticeState, allowOnceTtlMinutes }) {
  const action = ACTION_LABELS[decision.action] || decision.action || 'Decision';
  const origin = ORIGIN_LABELS[decision.origin] || decision.origin;
  const enforcement = ENFORCEMENT_LABELS[decision.enforcement.status] || 'Not applied';
  const failing =
    decision.enforcement.status === 'failed' || decision.enforcement.status === 'partial';
  const flag = decisionNoticeStateLabel(noticeState, allowOnceTtlMinutes);
  const meta = [
    origin,
    decision.tier === null ? '' : `tier ${decision.tier}`,
    decision.domain,
    formatDecisionTime(decision.timestamp),
  ].filter(Boolean);

  return html`
    <li>
      <button
        type="button"
        class=${`saver-decision${selected ? ' is-selected' : ''}`}
        aria-pressed=${selected}
        aria-busy=${noticeState?.phase === 'pending'}
        data-decision-key=${decision.key}
        onClick=${() => onSelect(decision.key)}
      >
        <span class=${`saver-decision-action saver-decision-action--${decision.action || 'unknown'}`}>
          ${action}
        </span>
        <span class="saver-decision-main">
          <strong>${decision.executable || decision.domain || 'Unknown target'}</strong>
          <small>${meta.join(' · ')}</small>
        </span>
        <span class="saver-decision-flags">
          ${flag
            ? html`<span class=${`saver-decision-flag is-${noticeState.phase}`}>
                ${flag}
              </span>`
            : null}
          <span class=${`saver-decision-status${failing ? ' is-failure' : ''}`}>
            ${enforcement}
          </span>
        </span>
      </button>
    </li>
  `;
}

function DecisionActions({ decision, noticeState, onApply, allowOnceTtlMinutes }) {
  const [confirming, setConfirming] = useState('');
  const busy = noticeState?.phase === 'pending';
  const outcome = noticeState?.phase === 'resolved' ? noticeState.action : '';
  const error = noticeState?.phase === 'failed' ? noticeState.message : '';

  const labels = {
    allow_once: `Allow for ${allowOnceTtlMinutes} minutes`,
    always_allow: 'Always allow',
  };

  const questions = {
    allow_once: `Allow this flow for ${allowOnceTtlMinutes} minutes? The session allowance covers only this flow, expires on its own, and other transfers are still checked.`,
    always_allow:
      'Pin an allow rule for this application? The rule stays until you remove it and takes priority over every automatic decision.',
  };

  const apply = (action) => onApply(decision, action);

  // A resolved or failed action closes the confirmation block, including one
  // applied from the tray while it was open.
  useEffect(() => {
    if (noticeState?.phase === 'resolved' || noticeState?.phase === 'failed')
      setConfirming('');
  }, [noticeState?.phase]);

  // Nothing left to offer: the notice was evicted and no action was applied
  // here. A recorded outcome stays visible while this decision is selected.
  if (!decision.noticeKey && !outcome && !error) return null;

  return html`
    <div class="saver-inspector-block">
      <h4>Decision actions</h4>
      ${outcome
        ? html`<p class="saver-action-success" role="status">
            ${outcome === 'always_allow'
              ? 'Always Allow saved. The pinned rule applies at the next milestone.'
              : `Allowed for ${allowOnceTtlMinutes} minutes. This flow only; the allowance expires on its own.`}
          </p>`
        : !decision.noticeKey
          ? null
          : confirming
          ? html`<div
              class="saver-action-confirm"
              role="group"
              aria-label=${`Confirm ${labels[confirming].toLowerCase()}`}
            >
              <p>${questions[confirming]}</p>
              <div class="saver-action-row">
                <button
                  type="button"
                  class="saver-action-button is-primary"
                  disabled=${busy}
                  onClick=${() => apply(confirming)}
                >
                  ${busy ? 'Applying…' : `Confirm ${labels[confirming].toLowerCase()}`}
                </button>
                <button
                  type="button"
                  class="saver-action-button"
                  disabled=${busy}
                  onClick=${() => setConfirming('')}
                >
                  Cancel
                </button>
              </div>
            </div>`
          : html`<div class="saver-action-row">
              <button
                type="button"
                class="saver-action-button"
                onClick=${() => setConfirming('allow_once')}
              >
                ${labels.allow_once}
              </button>
              <button
                type="button"
                class="saver-action-button"
                onClick=${() => setConfirming('always_allow')}
              >
                Always allow
              </button>
            </div>`}
      ${error ? html`<p class="saver-error" role="alert">${error}</p>` : null}
      ${decision.noticeKey
        ? html`<p class="saver-ai-note">
            These actions appear only while the live notice for this decision is
            still available. Each writes a policy for later decisions; nothing is
            enforced directly from this page.
          </p>`
        : null}
    </div>
  `;
}

function DecisionInspector({ decision, noticeState, onApply, allowOnceTtlMinutes }) {
  if (!decision) {
    return html`
      <aside class="saver-inspector" aria-label="Decision inspector">
        <p class="saver-ai-note">Select a decision to inspect its evidence.</p>
      </aside>
    `;
  }

  const action = ACTION_LABELS[decision.action] || decision.action || 'Unknown action';
  const origin = ORIGIN_LABELS[decision.origin] || decision.origin || 'Unknown precedence';
  const enforcement =
    ENFORCEMENT_LABELS[decision.enforcement.status] ||
    decision.enforcement.status ||
    'Not reported';
  const failing =
    decision.enforcement.status === 'failed' || decision.enforcement.status === 'partial';
  const isThrottle = decision.action === 'throttle' && decision.rateBitsPerSecond > 0;
  const precedence = [
    origin,
    decision.tier === null ? '' : `tier ${decision.tier}`,
  ].filter(Boolean).join(' · ');

  return html`
    <aside class="saver-inspector" aria-label="Decision inspector" aria-live="polite">
      <header class="saver-inspector-head">
        <div>
          <span class="saver-eyebrow">Inspector</span>
          <h3>${decision.executable || decision.domain || 'Unknown target'}</h3>
        </div>
        <span class=${`saver-decision-status${failing ? ' is-failure' : ''}`}>
          ${enforcement}
        </span>
      </header>

      <dl class="saver-fields saver-inspector-fields">
        <div class="saver-field">
          <dt>Decision</dt>
          <dd>
            ${action} · ${SCOPE_LABELS[decision.scope] || decision.scope || 'Unknown scope'}
            · ${DIRECTION_LABELS[decision.direction] || decision.direction || 'Unknown direction'}
          </dd>
        </div>
        <div class="saver-field">
          <dt>Precedence</dt>
          <dd>
            ${precedence}${decision.matchedRuleId ? ` · ${decision.matchedRuleId}` : ''}
          </dd>
        </div>
        <div class="saver-field">
          <dt>Confidence</dt>
          <dd>
            ${decision.confidence === null
              ? 'Not reported'
              : `${Math.round(decision.confidence * 100)}%`}
          </dd>
        </div>
        <div class="saver-field">
          <dt>Milestone</dt>
          <dd>
            ${decision.milestoneIndex === null ? 'Not reported' : `#${decision.milestoneIndex}`}
            · ${formatBytes(decision.milestoneBytes)}
          </dd>
        </div>
        ${isThrottle
          ? html`<div class="saver-field">
              <dt>Limit</dt>
              <dd>
                ${formatRate(decision.rateBitsPerSecond)} · until
                ${(UNTIL_LABELS[decision.until] || decision.until || 'unknown').toLowerCase()}
              </dd>
            </div>`
          : null}
        <div class="saver-field">
          <dt>Destination</dt>
          <dd>${decision.domain || 'Not named for this decision'}</dd>
        </div>
      </dl>

      <div class="saver-inspector-block">
        <h4>Evidence</h4>
        <dl class="saver-fields saver-inspector-fields">
          <div class="saver-field">
            <dt>Foreground</dt>
            <dd>
              ${FOREGROUND_LABELS[decision.evidence.foregroundState] ||
                decision.evidence.foregroundState || 'Unknown'}
            </dd>
          </div>
          <div class="saver-field">
            <dt>UX profile</dt>
            <dd>${decision.evidence.uxProfile || 'Unclassified'}</dd>
          </div>
          <div class="saver-field">
            <dt>Destination confidence</dt>
            <dd>
              ${DOMAIN_CONFIDENCE_LABELS[decision.evidence.domainConfidence] ||
                decision.evidence.domainConfidence || 'Unknown'}
            </dd>
          </div>
          <div class="saver-field">
            <dt>Flow shape</dt>
            <dd>${decision.evidence.shared ? 'Shared flow' : 'Dedicated flow'}</dd>
          </div>
        </dl>
        ${decision.evidence.multiplexed
          ? html`<p class="saver-ai-note">
              This destination multiplexes several services, so attribution stays
              conservative.
            </p>`
          : null}
      </div>

      <div class="saver-inspector-block">
        <h4>Enforcement result</h4>
        <dl class="saver-fields saver-inspector-fields">
          <div class="saver-field">
            <dt>Status</dt>
            <dd>${enforcement}</dd>
          </div>
          <div class="saver-field">
            <dt>Channels</dt>
            <dd>${decision.enforcement.channels || 'No channel changed a control'}</dd>
          </div>
          ${decision.enforcement.policyId
            ? html`<div class="saver-field">
                <dt>Policy</dt>
                <dd class="tabular-nums">${decision.enforcement.policyId}</dd>
              </div>`
            : null}
        </dl>
        ${decision.enforcement.message
          ? html`<p class="saver-ai-note">${decision.enforcement.message}</p>`
          : null}
      </div>

      ${decision.reason
        ? html`<p class="saver-inspector-reason">${decision.reason}</p>`
        : null}
      ${decision.conflict
        ? html`<p class="saver-ai-note">
            Tier ${decision.conflict.tier} disagreed;
            ${decision.conflict.detail || 'the higher-precedence decision was kept'}.
          </p>`
        : null}

      <div class="saver-inspector-block">
        <h4>Safe next steps</h4>
        ${decision.nextSteps.length > 0
          ? html`<ol class="saver-inspector-steps">
              ${decision.nextSteps.map((step, index) => html`
                <li key=${index}>${step}</li>
              `)}
            </ol>`
          : html`<p class="saver-ai-note">
              No next step was recorded for this decision.
            </p>`}
      </div>

      <${DecisionActions}
        key=${decision.key}
        decision=${decision}
        noticeState=${noticeState}
        onApply=${onApply}
        allowOnceTtlMinutes=${allowOnceTtlMinutes}
      />

      <p class="saver-inspector-ids">
        <span>${decision.decisionId}</span>
        ${decision.observationId ? html`<span>${decision.observationId}</span>` : null}
        ${formatDecisionTime(decision.timestamp)
          ? html`<span>${formatDecisionTime(decision.timestamp)}</span>`
          : null}
      </p>
    </aside>
  `;
}

function DecisionFlowPanel({ status }) {
  const decisions = status.decisions;
  const [selectedKey, setSelectedKey] = useState('');
  // Action state is per decision, so a row keeps showing what happened even when
  // its live notice key disappears on the next status poll.
  const [noticeStates, setNoticeStates] = useState({});
  const listRef = useRef(null);

  const markNotice = (decisionKey, state) =>
    setNoticeStates((current) => ({ ...current, [decisionKey]: state }));

  const applyNoticeAction = async (decision, action) => {
    if (!decision.noticeKey) return;
    markNotice(decision.key, { phase: 'pending', action });
    try {
      await performNoticeAction(decision.noticeKey, action, { confirmed: true });
      markNotice(decision.key, { phase: 'resolved', action });
    } catch (failure) {
      markNotice(decision.key, {
        phase: 'failed',
        action,
        message: failure.message || 'The action could not be applied.',
      });
    }
  };

  // A tray action resolves the same notice; the push carries the applied token,
  // and the decision is found by the notice key it still advertises.
  useEffect(() => {
    return onEvent((event, payload) => {
      if (event !== 'datasaver.notice.resolved' || !payload || !payload.key) return;
      const match = decisions.find((decision) => decision.noticeKey === payload.key);
      if (!match) return;
      markNotice(match.key, { phase: 'resolved', action: payload.action || 'allow_once' });
    });
  }, [decisions]);

  // The newest decision is shown until the user picks one; a selection that
  // leaves the bounded history falls back to the newest instead of blanking.
  const selected =
    decisions.find((decision) => decision.key === selectedKey) ||
    decisions[0] ||
    null;

  const onKeyDown = (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(
      listRef.current ? listRef.current.querySelectorAll('button[data-decision-key]') : [],
    );
    if (buttons.length === 0) return;

    const current = buttons.indexOf(document.activeElement);
    let next = current;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % buttons.length;
    if (event.key === 'ArrowUp') next = current <= 0 ? buttons.length - 1 : current - 1;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = buttons.length - 1;

    event.preventDefault();
    buttons[next].focus();
  };

  return html`
    <section class="saver-panel saver-flow" aria-labelledby="saver-flow-title">
      <div class="saver-panel-head">
        <div>
          <h2 id="saver-flow-title">Recent decisions</h2>
          <p class="saver-panel-caption">
            Each committed milestone crossing, with the evidence that produced it and
            what enforcement actually did.
          </p>
        </div>
        <span class="saver-count">${decisions.length} recent</span>
      </div>

      ${decisions.length > 0
        ? html`
            <div class="saver-flow-grid">
              <ul
                class="saver-decision-list"
                aria-label="Recent Data Saver decisions"
                ref=${listRef}
                onKeyDown=${onKeyDown}
              >
                ${decisions.map((decision) => html`
                  <${DecisionRow}
                    key=${decision.key}
                    decision=${decision}
                    selected=${selected !== null && decision.key === selected.key}
                    noticeState=${noticeStates[decision.key]}
                    allowOnceTtlMinutes=${status.allowOnceTtlMinutes}
                    onSelect=${setSelectedKey}
                  />
                `)}
              </ul>
              <${DecisionInspector}
                decision=${selected}
                noticeState=${selected ? noticeStates[selected.key] : null}
                onApply=${applyNoticeAction}
                allowOnceTtlMinutes=${status.allowOnceTtlMinutes}
              />
            </div>
          `
        : html`
            <div class="saver-empty">
              <strong>No decision has been committed yet.</strong>
              <p>
                The first sustained background transfer that crosses a milestone
                appears here, with the tier that decided it and the enforcement
                result. Pinned rules and one-off allowances always appear as their
                own decisions.
              </p>
            </div>
          `}
    </section>
  `;
}

function RecentDecisionsPanel({ decisions, onViewAll }) {
  const recent = decisions.slice(0, 5);

  return html`
    <section class="saver-panel saver-recent" aria-labelledby="saver-recent-title">
      <div class="saver-panel-head">
        <div>
          <h2 id="saver-recent-title">Recent decisions</h2>
          <p class="saver-panel-caption">Latest committed outcomes and enforcement results.</p>
        </div>
        <button type="button" class="saver-view-all" onClick=${onViewAll}>
          View all decisions
        </button>
      </div>

      ${recent.length > 0
        ? html`<div class="saver-recent-scroll">
            <table class="saver-recent-table">
              <thead>
                <tr>
                  <th scope="col">Target</th>
                  <th scope="col">Action</th>
                  <th scope="col">Source</th>
                  <th scope="col">Time</th>
                  <th scope="col">Enforcement</th>
                </tr>
              </thead>
              <tbody>
                ${recent.map((decision) => {
                  const action = ACTION_LABELS[decision.action] || decision.action || 'Unknown';
                  const origin = ORIGIN_LABELS[decision.origin] || decision.origin || 'Unknown';
                  const enforcement =
                    ENFORCEMENT_LABELS[decision.enforcement.status] || 'Not reported';
                  const failed =
                    decision.enforcement.status === 'failed' ||
                    decision.enforcement.status === 'partial';
                  return html`<tr key=${decision.key}>
                    <td class="saver-recent-target">
                      <strong>${decision.executable || decision.domain || 'Unknown target'}</strong>
                      ${decision.domain && decision.domain !== decision.executable
                        ? html`<small>${decision.domain}</small>`
                        : null}
                    </td>
                    <td>
                      <span class=${`saver-decision-action saver-decision-action--${decision.action || 'unknown'}`}>
                        ${action}
                      </span>
                    </td>
                    <td>${origin}</td>
                    <td class="saver-recent-time">${formatDecisionTime(decision.timestamp) || '—'}</td>
                    <td>
                      <span class=${`saver-decision-status${failed ? ' is-failure' : decision.enforcement.status === 'applied' ? ' is-success' : ''}`}>
                        ${enforcement}
                      </span>
                    </td>
                  </tr>`;
                })}
              </tbody>
            </table>
          </div>`
        : html`<div class="saver-empty">
            <strong>No decisions yet.</strong>
            <p>Committed decisions will appear here with their enforcement result.</p>
          </div>`}
    </section>
  `;
}

function AiPanel({ ai, preview, busy, error, onChange }) {
  // Nothing to configure and nothing switched on: the panel stays absent
  // instead of claiming an AI path this build does not have.
  if (!ai || (!ai.available && !ai.optIn)) return null;

  const canToggle = !preview && !busy && (ai.optIn || ai.ready);

  return html`
    <section class="saver-ai" aria-labelledby="saver-ai-title">
      <div class="saver-panel-head">
        <div>
          <h2 id="saver-ai-title">Optional AI classification</h2>
          <p class="saver-panel-caption">
            Off by default. Only unknown background activity, and only while Data
            Saver is enforcing, is sent — after the local result is already applied.
          </p>
        </div>
        <span class=${`saver-count saver-ai-count${ai.optIn ? ' is-on' : ''}`}>
          ${ai.optIn ? 'On' : 'Off'}
        </span>
      </div>

      <label class=${`saver-ai-toggle${canToggle ? '' : ' is-muted'}`}>
        <input
          type="checkbox"
          checked=${ai.optIn}
          disabled=${!canToggle}
          onChange=${(event) => onChange(event.currentTarget.checked)}
        />
        <span>
          <strong>Allow optional AI classification</strong>
          <small>
            A provider can recommend an outcome, but the app validates it and pinned
            rules or one-off allowances still win. Nothing is sent while this is off.
          </small>
        </span>
      </label>

      ${!ai.keyPresent
        ? html`<p class="saver-error" role="alert">
            The credential is missing. Set ${ai.keyVariable} in the environment and
            reopen the app. Its value is never stored, logged, or shown here.
          </p>`
        : null}
      ${!ai.configured
        ? html`<p class="saver-error" role="alert">
            The configured provider is not usable, so nothing is sent. You can still
            switch the opt-in off.
          </p>`
        : null}
      ${ai.optIn && !ai.enforcing
        ? html`<p class="saver-ai-note">
            Classification runs only while Data Saver is enforcing. The opt-in stays on
            and resumes when you switch back.
          </p>`
        : null}
      ${error ? html`<p class="saver-error" role="alert">${error}</p>` : null}

      <details class="saver-ai-preview" open=${preview}>
        <summary>
          Exact request preview${ai.preview
            ? ` · ${ai.preview.bytes} of ${ai.preview.limitBytes} bytes`
            : ''}
        </summary>
        <div class="saver-ai-preview-body">
          ${ai.preview
            ? html`
                <dl class="saver-fields">
                  <div class="saver-field">
                    <dt>Endpoint</dt>
                    <dd>${ai.preview.endpoint}</dd>
                  </div>
                  <div class="saver-field">
                    <dt>Model</dt>
                    <dd>${ai.preview.model}</dd>
                  </div>
                  <div class="saver-field">
                    <dt>Credential</dt>
                    <dd>${ai.keyVariable} · sent at request time</dd>
                  </div>
                </dl>
                <p class="saver-ai-note">
                  This is the exact body the classifier would post for the most
                  recent eligible observation, rebuilt with the current timestamp.
                  It carries the executable name, a masked destination, and
                  aggregate rates — no path, address, packet, or credential.
                </p>
                <pre
                  class="saver-ai-body"
                  tabindex="0"
                  aria-label="Exact optional AI request body"
                >${ai.preview.body}</pre>
              `
            : html`<p class="saver-ai-note">
                ${ai.reason || 'No unknown background activity has been eligible yet.'}
              </p>`}
        </div>
      </details>
    </section>
  `;
}

function AiSettingsDialog({ open, ai, preview, busy, error, onChange, onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!ai || (!ai.available && !ai.optIn)) return null;

  return html`
    <dialog
      ref=${dialogRef}
      class="saver-ai-dialog"
      aria-labelledby="saver-ai-dialog-label"
      onCancel=${onClose}
      onClose=${onClose}
      onKeyDown=${(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <header class="saver-dialog-head">
        <span id="saver-ai-dialog-label" class="saver-eyebrow">AI settings</span>
        <button type="button" class="saver-dialog-close" onClick=${onClose}>Close</button>
      </header>
      <${AiPanel}
        ai=${ai}
        preview=${preview}
        busy=${busy}
        error=${error}
        onChange=${onChange}
      />
    </dialog>
  `;
}

export function DataSaverPage({ view = 'overview', onNavigate }) {
  const preview = !isAvailable();
  const [status, setStatus] = useState(() => normalizeStatus(preview ? PREVIEW_STATUS : {}));
  const [ai, setAi] = useState(() => normalizeAiStatus(preview ? PREVIEW_AI : null));
  const [error, setError] = useState('');
  const [commandError, setCommandError] = useState('');
  const [aiError, setAiError] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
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

    // The AI snapshot is a separate request, so an older native build without
    // the method hides the panel instead of breaking the whole Data Saver poll.
    const pollAi = async () => {
      const seq = commandSeq.current;
      try {
        const payload = await getDataSaverAiStatus();
        if (!cancelled && seq === commandSeq.current) setAi(normalizeAiStatus(payload));
      } catch {
        // An older native build has no AI method (the panel stays absent) and a
        // transient timeout must not hide the last good snapshot.
      }
    };

    poll();
    pollAi();
    const timer = setInterval(poll, 2000);
    const aiTimer = setInterval(pollAi, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearInterval(aiTimer);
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

  const changeAi = async (next) => {
    if (preview || aiBusy || !ai || next === ai.optIn) return;

    setAiBusy(true);
    setAiError('');
    try {
      const payload = await setDataSaverAiOptIn(next);
      commandSeq.current += 1;
      setAi(normalizeAiStatus(payload));
    } catch (aiFailure) {
      commandSeq.current += 1;
      setAiError(aiFailure.message || 'The AI opt-in could not be changed.');
    } finally {
      setAiBusy(false);
    }
  };

  return html`
    <div class="saver-view">
      ${view === 'decisions'
        ? html`<${DecisionFlowPanel} status=${status} />`
        : html`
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

            <${ControlsPanel}
              status=${status}
              ai=${ai}
              onOpenAi=${() => setAiSettingsOpen(true)}
            />

            <${RecentDecisionsPanel}
              decisions=${status.decisions}
              onViewAll=${() => onNavigate?.('datasaver-decisions')}
            />

            <${AiSettingsDialog}
              open=${aiSettingsOpen}
              ai=${ai}
              preview=${preview}
              busy=${aiBusy}
              error=${aiError}
              onChange=${changeAi}
              onClose=${() => setAiSettingsOpen(false)}
            />
          `}
    </div>
  `;
}
