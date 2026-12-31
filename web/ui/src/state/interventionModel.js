/**
 * One normalised view model for a live Data Saver intervention.
 *
 * The native notice push carries identity and copy only, while the read-only
 * Inspect reply carries the evidence summary. Both are folded here so a single
 * component renders every live notice, regardless of which fields a build
 * provided. Nothing is inferred: a field the native service did not report
 * stays empty and the component says so instead of filling a plausible value.
 */

import { allowOnceMinutes } from '../utils/formatters.js';

/** `DataSaverDecision::kGentleThrottleBitsPerSecond`; the canonical cap. */
export const GENTLE_THROTTLE_BITS_PER_SECOND = 409600;
export const GENTLE_THROTTLE_LABEL = '50 KiB/s';

const MIB = 1024 * 1024;
const KIB = 1024;

export const ACTION_LABELS = {
  allow: 'Allow',
  notify: 'Notify',
  ask: 'Ask',
  throttle: 'Throttle',
  block: 'Block',
  schedule: 'Schedule',
  no_action: 'No action',
};

export const DIRECTION_LABELS = {
  download: 'Download',
  upload: 'Upload',
  both: 'Both directions',
};

export const ENFORCEMENT_LABELS = {
  not_applied: 'Not applied',
  requested: 'Requested',
  applied: 'Applied',
  partial: 'Partially applied',
  failed: 'Failed',
};

/**
 * The four Activity categories this build explains. The copy is deliberately
 * narrow: it describes what was observed and never claims a baseline multiple,
 * a sample count, or malicious intent that the native contract cannot back.
 */
const CATEGORY_VIEWS = {
  spike: { label: 'Spike', tone: 'warning' },
  'high-bandwidth': { label: 'High Bandwidth', tone: 'accent' },
  background: { label: 'Background Usage', tone: 'muted' },
  consumption: { label: 'Data Consumption', tone: 'warning' },
};

/** A readable application name from a display name or an executable name. */
function applicationLabel(displayName, executable) {
  const named = text(displayName);
  if (named) return named;
  const raw = text(executable);
  if (!raw) return '';
  const base = raw.split(/[\\/]/).pop().replace(/\.exe$/i, '').trim();
  if (!base) return '';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** Only a state the native summary reported becomes a foreground clause. */
function foregroundClause(token) {
  if (token === 'foreground_active') return ' while in the foreground';
  if (token === 'foreground_idle') return ' while in the foreground but idle';
  if (token === 'background') return ' while in the background';
  return '';
}

/** Event copy that names the application and the state it was seen in. */
function categoryExplanation(category, app, foregroundToken) {
  const application = app || 'This application';
  const clause = foregroundClause(foregroundToken);
  if (category === 'spike') {
    return `${application} produced a short burst well above its recent rate${clause}. This is unusual for the app, but bursts can be normal downloads and are not evidence of malicious activity.`;
  }
  if (category === 'high-bandwidth') {
    return `${application} sustained a heavy transfer above the high-bandwidth floor${clause}. Large downloads can be normal; the event is shown because sustained throughput is worth reviewing.`;
  }
  if (category === 'background') {
    return `${application} moved a notable amount of data while it was not in the foreground. Background sync and updates can be expected, but this use is easy to miss.`;
  }
  if (category === 'consumption') {
    return `${application} crossed the app-level critical data-volume threshold within the rolling window. This event is about total data consumed, even when throughput is not continuously high.`;
  }
  return '';
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Formats the persisted first-detected ISO date for the summary card:
 * `Since Dec 18, 2026` plus a relative day count. An absent or invalid value
 * returns null so the card can show that no record exists.
 */
export function formatFirstDetected(value, now = Date.now()) {
  const raw = text(value);
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  const reference = new Date(now);
  if (Number.isNaN(reference.getTime())) return null;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.max(0, Math.round((startOfDay(reference) - startOfDay(date)) / 86400000));
  const since = `Since ${date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`;
  const relative = days === 0 ? 'Today' : days === 1 ? '1 day ago' : `${days} days ago`;
  return { since, relative, at: raw };
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Volume is always MiB, matching the native notice volume text. */
export function formatVolume(bytes) {
  const value = finite(bytes);
  if (value === null || value <= 0) return '';
  const mib = value / MIB;
  const precision = mib >= 10 ? 0 : 1;
  return `${mib.toFixed(precision)} MiB`;
}

/** Throughput is MiB/s above the floor and KiB/s below it. */
export function formatThroughput(bytesPerSecond) {
  const value = finite(bytesPerSecond);
  if (value === null || value <= 0) return '';
  if (value >= MIB) return `${(value / MIB).toFixed(1)} MiB/s`;
  const kib = value / KIB;
  return `${kib.toFixed(kib >= 10 ? 0 : 1)} KiB/s`;
}

/**
 * A throttle rate is reported in bits per second. An unset rate on a throttle
 * decision is the canonical gentle cap, which the native layer clamps to.
 */
export function formatThrottleRate(bitsPerSecond) {
  const bits = finite(bitsPerSecond);
  if (bits === null || bits <= 0) return GENTLE_THROTTLE_LABEL;
  return formatThroughput(bits / 8);
}

function categoryFor(token) {
  const key = text(token);
  const view = CATEGORY_VIEWS[key];
  if (!view) {
    return {
      token: key,
      label: key ? key : 'Unknown category',
      tone: 'neutral',
      known: false,
    };
  }
  return { token: key, tone: view.tone, known: true, ...view };
}

/**
 * Evidence carried by the notice push itself. Newer native builds include the
 * same summary the Inspect action returns, so the live card needs no second
 * round-trip; older builds omit the key and return null here, which tells the
 * caller to fall back to the read-only lookup.
 */
export function payloadEvidence(payload) {
  const value = payload && typeof payload === 'object' ? payload.evidence : null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}

/**
 * Classifies a bridge failure into a notice state. The native side uses
 * `notice_unavailable` when the retained evidence has been dropped, and
 * `services_unavailable` when the Data Saver services are not running; a
 * request that never reached the bridge (timeout, no transport) is equally a
 * bridge outage. Everything else is an action failure the user can retry.
 */
export function noticeFailurePhase(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (code === 'notice_unavailable') return 'expired';
  if (code === 'services_unavailable') return 'bridge-unavailable';
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/timed out|bridge is only available/i.test(message)) return 'bridge-unavailable';
  return 'failed';
}

/** Activity category label for audit rows, which do not carry evidence. */
export function activityCategoryLabel(token) {
  return categoryFor(token).label;
}

function statusLabel(action, enforcementStatus, throttleLabel) {
  if (enforcementStatus === 'failed') return 'Enforcement failed';
  if (enforcementStatus === 'partial') return 'Partially applied';
  // A notify decision changes nothing by design; "not applied" would read as
  // a failure when it is the intended outcome.
  if (action === 'notify') return 'Advisory notice';
  if (enforcementStatus === 'requested') {
    return action === 'throttle' ? `Requested · ${throttleLabel}` : 'Requested';
  }
  if (enforcementStatus === 'applied') {
    if (action === 'throttle') return `Throttled · ${throttleLabel}`;
    if (action === 'block') return 'Blocked';
    if (action === 'notify') return 'Advisory notice';
    if (action === 'allow') return 'Allowed';
    return 'Applied';
  }
  return ENFORCEMENT_LABELS[enforcementStatus] || 'Status not reported';
}

/**
 * Builds the display model. `notice` is the pushed payload; `evidence` is the
 * `notice` object from the read-only Inspect reply and may be null while the
 * lookup is pending or when the native service cannot return it.
 */
export function normalizeIntervention({ notice, evidence, displayName } = {}) {
  const pushed = notice && typeof notice === 'object' ? notice : {};
  const summary = evidence && typeof evidence === 'object' ? evidence : {};

  const key = text(pushed.key);
  if (!key) return null;

  const action = text(summary.action);
  const direction = text(summary.direction);
  const enforcementStatus = text(summary.status);
  const category = categoryFor(summary.activityCategory);

  const volumeBytes = finite(summary.activityVolumeBytes);
  const peakBytesPerSecond = finite(summary.activityPeakBytesPerSecond);
  const volumeLabel = formatVolume(volumeBytes);
  const peakLabel = formatThroughput(peakBytesPerSecond);

  const throttleLabel = formatThrottleRate(summary.rateBitsPerSecond);
  const throttled = action === 'throttle' && enforcementStatus === 'applied';

  // Background usage is the one category that proves the app was unfocused.
  // Anything else is only shown when the native summary explicitly reports it.
  const explicitForeground = text(summary.foregroundState);
  const foregroundToken = explicitForeground || (category.token === 'background' ? 'background' : '');
  const foregroundLabel =
    foregroundToken === 'background'
      ? 'Background'
      : foregroundToken === 'foreground_active'
        ? 'Foreground active'
        : foregroundToken === 'foreground_idle'
          ? 'Foreground idle'
          : explicitForeground
            ? explicitForeground
            : 'Not reported';

  const appLabel = applicationLabel(displayName, summary.executable);

  const evidenceItems = [];
  if (category.known) {
    if (category.token === 'consumption') {
      if (volumeLabel) evidenceItems.push({ label: 'Consumed', value: volumeLabel });
    } else if (category.token === 'background') {
      if (volumeLabel) evidenceItems.push({ label: 'Background volume', value: volumeLabel });
    } else {
      if (volumeLabel) evidenceItems.push({ label: 'Transferred', value: volumeLabel });
    }
    if (peakLabel) evidenceItems.push({ label: 'Peak rate', value: peakLabel });
    evidenceItems.push({ label: 'App state', value: foregroundLabel });
  } else {
    // Neutral evidence for a category this build does not describe: report the
    // observed values without drawing a conclusion from them.
    if (volumeLabel) evidenceItems.push({ label: 'Transferred', value: volumeLabel });
    if (peakLabel) evidenceItems.push({ label: 'Peak rate', value: peakLabel });
  }

  const actions = (Array.isArray(pushed.actions) ? pushed.actions : [])
    .map((token) => text(token))
    .filter(
      (token) =>
        token === 'throttle' ||
        token === 'allow_once' ||
        token === 'always_allow' ||
        token === 'inspect',
    );

  const remoteAddress = text(summary.remoteAddress);
  const remotePortValue = finite(summary.remotePort);
  const remotePort =
    remotePortValue !== null && remotePortValue >= 0 && remotePortValue <= 65535
      ? Math.trunc(remotePortValue)
      : 0;
  const protocol = text(summary.protocol);

  const reason = text(summary.reason);
  const nextSteps = (Array.isArray(summary.nextSteps) ? summary.nextSteps : [])
    .map((step) => text(step))
    .filter(Boolean)
    .slice(0, 4);

  return {
    key,
    firstDetectedAt: text(summary.firstDetectedAt),
    title: text(pushed.title),
    message: text(pushed.message),
    priority: text(pushed.priority) || 'info',
    suppressedCount: Math.max(0, finite(pushed.suppressedCount) || 0),
    allowOnceTtlMinutes: allowOnceMinutes(pushed.allowOnceTtlMinutes),
    actions,
    identity: {
      executable: text(summary.executable),
      domain: text(summary.domain),
      identityId: text(summary.identityId) || text(pushed.identityId),
      decisionId: text(summary.decisionId),
      observationId: text(summary.observationId),
      flowId: text(summary.flowId),
    },
    destination: {
      address: remoteAddress,
      port: remotePort,
      protocol,
    },
    category,
    explanation: category.known
      ? categoryExplanation(category.token, appLabel, foregroundToken)
      : '',
    reason,
    nextSteps,
    action: { token: action, label: ACTION_LABELS[action] || action || 'Not reported' },
    direction: {
      token: direction,
      label: DIRECTION_LABELS[direction] || direction || 'Not reported',
    },
    throttle: {
      active: throttled,
      rateBitsPerSecond: Math.max(0, finite(summary.rateBitsPerSecond) || 0),
      label: throttleLabel,
    },
    enforcement: {
      status: enforcementStatus,
      label: ENFORCEMENT_LABELS[enforcementStatus] || enforcementStatus || 'Not reported',
      message: text(summary.enforcementMessage),
      channels: text(summary.enforcementChannels),
      failed: enforcementStatus === 'failed' || enforcementStatus === 'partial',
    },
    statusLabel: statusLabel(action, enforcementStatus, throttleLabel),
    volume: { bytes: Math.max(0, volumeBytes || 0), label: volumeLabel },
    peak: { bytesPerSecond: Math.max(0, peakBytesPerSecond || 0), label: peakLabel },
    foreground: { token: foregroundToken, label: foregroundLabel },
    evidence: evidenceItems,
  };
}

/** True when a resolved notice action still describes the current state. */
export function resolutionActive(resolution, now = Date.now()) {
  if (!resolution || resolution.phase !== 'resolved') return false;
  if (resolution.action === 'allow_once') {
    const decided = Number(resolution.decidedAt);
    if (!Number.isFinite(decided)) return false;
    const ttl = allowOnceMinutes(resolution.ttlMinutes) * 60 * 1000;
    return decided + ttl > now;
  }
  return true;
}

/**
 * The one application rule state shown for a set of issues. A chosen
 * resolution wins over the automatic decision, in this order: Always allow,
 * Allow for 60 minutes, Throttle, then the advisory notice from the evidence.
 * An unknown or blocked notice has no active state (empty string).
 */
export function deriveRuleState(issues = [], now = Date.now()) {
  let alwaysAllow = false;
  let allowOnce = false;
  let throttle = false;
  let advisory = false;
  for (const issue of issues) {
    const model = issue?.model || null;
    const resolution = issue?.resolution || null;
    if (resolution) {
      if (resolutionActive(resolution, now)) {
        if (resolution.action === 'always_allow') alwaysAllow = true;
        else if (resolution.action === 'allow_once') allowOnce = true;
        else if (resolution.action === 'throttle') throttle = true;
      }
    }
    if (model) {
      if (model.throttle?.active) throttle = true;
      if (model.action?.token === 'notify') advisory = true;
    }
  }
  if (alwaysAllow) return 'always_allow';
  if (allowOnce) return 'allow_once';
  if (throttle) return 'throttle';
  if (advisory) return 'advisory';
  return '';
}
