import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GENTLE_THROTTLE_LABEL,
  formatFirstDetected,
  formatThrottleRate,
  formatThroughput,
  formatVolume,
  deriveRuleState,
  normalizeIntervention,
  noticeFailurePhase,
  payloadEvidence,
  resolutionActive,
} from '../src/state/interventionModel.js';
import { PREVIEW_INTERVENTIONS } from '../src/data/dataSaverPreview.js';

const MIB = 1024 * 1024;

const notice = (overrides = {}) => ({
  key: 'notice_1',
  title: 'Data Saver limited code.exe',
  message: 'Data Saver limited code.exe.',
  priority: 'warning',
  actions: ['allow_once', 'always_allow', 'inspect'],
  allowOnceTtlMinutes: 60,
  suppressedCount: 0,
  ...overrides,
});

const summary = (overrides = {}) => ({
  executable: 'code.exe',
  domain: 'update.code.visualstudio.com',
  remoteAddress: '151.101.1.69',
  remotePort: 443,
  protocol: 'TCP',
  firstDetectedAt: '2026-12-18T12:00:00',
  activityCategory: 'spike',
  activityVolumeBytes: 18.4 * MIB,
  activityPeakBytesPerSecond: 1.8 * MIB,
  action: 'throttle',
  direction: 'download',
  rateBitsPerSecond: 409600,
  reason: 'A notable activity event was evaluated.',
  status: 'applied',
  ...overrides,
});

test('the canonical gentle throttle is 50 KiB/s', () => {
  assert.equal(GENTLE_THROTTLE_LABEL, '50 KiB/s');
  assert.equal(formatThrottleRate(409600), '50 KiB/s');
  // An unset rate on a throttle is the gentle cap, never "no limit".
  assert.equal(formatThrottleRate(0), '50 KiB/s');
});

test('volume is MiB and throughput picks MiB/s or KiB/s', () => {
  assert.equal(formatVolume(18.4 * MIB), '18 MiB');
  assert.equal(formatVolume(5.25 * MIB), '5.3 MiB');
  assert.equal(formatVolume(0), '');
  assert.equal(formatThroughput(1.8 * MIB), '1.8 MiB/s');
  assert.equal(formatThroughput(51200), '50 KiB/s');
  assert.equal(formatThroughput(0), '');
});

test('Spike keeps observed evidence and makes no baseline claim', () => {
  const model = normalizeIntervention({ notice: notice(), evidence: summary() });
  assert.equal(model.category.label, 'Spike');
  assert.equal(model.category.known, true);
  assert.deepEqual(
    model.evidence.map((item) => item.label),
    ['Transferred', 'Peak rate', 'App state'],
  );
  assert.equal(model.volume.label, '18 MiB');
  assert.equal(model.peak.label, '1.8 MiB/s');
  assert.equal(model.foreground.label, 'Not reported');
  assert.equal(model.statusLabel, 'Throttled · 50 KiB/s');
  assert.deepEqual(model.destination, {
    address: '151.101.1.69',
    port: 443,
    protocol: 'TCP',
  });
  assert.equal(model.firstDetectedAt, '2026-12-18T12:00:00');
  assert.doesNotMatch(model.explanation, /baseline|multiplier|three of|3 of/i);
});

test('High Bandwidth, Background Usage, and Data Consumption map their own copy', () => {
  const high = normalizeIntervention({
    notice: notice(),
    evidence: summary({ activityCategory: 'high-bandwidth', action: 'notify', status: 'not_applied' }),
  });
  assert.equal(high.category.label, 'High Bandwidth');
  assert.equal(high.statusLabel, 'Advisory notice');

  const background = normalizeIntervention({
    notice: notice(),
    evidence: summary({ activityCategory: 'background' }),
  });
  assert.equal(background.category.label, 'Background Usage');
  assert.equal(background.foreground.label, 'Background');
  assert.equal(background.evidence[0].label, 'Background volume');

  const consumption = normalizeIntervention({
    notice: notice(),
    evidence: summary({ activityCategory: 'consumption' }),
  });
  assert.equal(consumption.category.label, 'Data Consumption');
  assert.equal(consumption.evidence[0].label, 'Consumed');
});

test('a throttle is active only when native enforcement reports it applied', () => {
  for (const status of ['requested', 'not_applied', 'failed']) {
    const model = normalizeIntervention({
      notice: notice(),
      evidence: summary({ status }),
    });
    assert.equal(model.throttle.active, false, `${status} must not appear active`);
    assert.notEqual(model.statusLabel, 'Throttled · 50 KiB/s');
  }

  const partial = normalizeIntervention({
    notice: notice(),
    evidence: summary({ status: 'partial' }),
  });
  assert.equal(partial.throttle.active, false);
  assert.equal(partial.statusLabel, 'Partially applied');

  const advisory = normalizeIntervention({
    notice: notice(),
    evidence: summary({ action: 'notify', status: 'applied' }),
  });
  assert.equal(advisory.throttle.active, false);
  assert.equal(advisory.statusLabel, 'Advisory notice');
});

test('an unknown category shows neutral evidence and no conclusion', () => {
  const model = normalizeIntervention({
    notice: notice(),
    evidence: summary({ activityCategory: 'respawn' }),
  });
  assert.equal(model.category.known, false);
  assert.equal(model.category.label, 'respawn');
  assert.equal(model.explanation, '');
  assert.deepEqual(
    model.evidence.map((item) => item.label),
    ['Transferred', 'Peak rate'],
  );
});

test('missing evidence is explicit rather than guessed', () => {
  const model = normalizeIntervention({ notice: notice() });
  assert.equal(model.category.known, false);
  assert.equal(model.category.label, 'Unknown category');
  assert.deepEqual(model.evidence, []);
  assert.equal(model.identity.executable, '');
  assert.equal(model.volume.label, '');
  assert.equal(model.peak.label, '');
  assert.deepEqual(model.destination, { address: '', port: 0, protocol: '' });
  assert.equal(model.statusLabel, 'Status not reported');
});

test('first detected formats the stored date and relative day count', () => {
  const now = new Date(2026, 11, 23, 12, 0, 0);
  assert.deepEqual(formatFirstDetected('2026-12-18T12:00:00', now.getTime()), {
    since: 'Since Dec 18, 2026',
    relative: '5 days ago',
    at: '2026-12-18T12:00:00',
  });
  assert.equal(formatFirstDetected('2026-12-23T12:00:00', now.getTime()).relative, 'Today');
  assert.equal(formatFirstDetected('2026-12-22T12:00:00', now.getTime()).relative, '1 day ago');
  assert.equal(formatFirstDetected('', now.getTime()), null);
  assert.equal(formatFirstDetected('not-a-date', now.getTime()), null);
});

test('the dev preview interventions normalize into complete cards', () => {
  for (const previewNotice of PREVIEW_INTERVENTIONS.notices) {
    const evidence = PREVIEW_INTERVENTIONS.evidenceByKey[previewNotice.key];
    assert.ok(evidence, `missing preview evidence for ${previewNotice.key}`);
    const model = normalizeIntervention({ notice: previewNotice, evidence });
    assert.ok(model, `preview notice ${previewNotice.key} did not normalize`);
    assert.equal(model.category.known, true);
    assert.ok(model.evidence.length > 0);
    assert.ok(model.actions.length > 0);
  }
});

test('the push evidence is used when present and absent safely', () => {
  assert.equal(payloadEvidence({}), null);
  assert.equal(payloadEvidence({ evidence: 'nope' }), null);
  assert.equal(payloadEvidence({ evidence: [] }), null);

  const inline = summary();
  assert.equal(payloadEvidence({ evidence: inline }), inline);
  const model = normalizeIntervention({ notice: notice(), evidence: inline });
  assert.equal(model.category.label, 'Spike');
  assert.equal(model.volume.label, '18 MiB');
});

test('a payload without a key is not an intervention', () => {
  assert.equal(normalizeIntervention({}), null);
  assert.equal(normalizeIntervention({ notice: { key: '   ' } }), null);
});

test('unknown action tokens are dropped and the TTL falls back safely', () => {
  const model = normalizeIntervention({
    notice: notice({ actions: ['allow_once', 'inspect', 'delete_everything'], allowOnceTtlMinutes: null }),
    evidence: summary(),
  });
  assert.deepEqual(model.actions, ['allow_once', 'inspect']);
  assert.equal(model.allowOnceTtlMinutes, 60);
});

test('bridge failures classify into distinct notice states', () => {
  assert.equal(
    noticeFailurePhase({ code: 'notice_unavailable', message: 'gone' }),
    'expired',
  );
  assert.equal(
    noticeFailurePhase({ code: 'services_unavailable', message: 'offline' }),
    'bridge-unavailable',
  );
  assert.equal(
    noticeFailurePhase({ message: 'Bridge request "x" timed out after 10000 ms.' }),
    'bridge-unavailable',
  );
  assert.equal(
    noticeFailurePhase({ message: 'The Oasis bridge is only available in the desktop app.' }),
    'bridge-unavailable',
  );
  assert.equal(
    noticeFailurePhase({ code: 'notice_action_failed', message: 'refused' }),
    'failed',
  );
  assert.equal(noticeFailurePhase(null), 'failed');
});

test('failed enforcement is marked as a failure', () => {
  const model = normalizeIntervention({
    notice: notice({ priority: 'critical' }),
    evidence: summary({ status: 'failed', enforcementMessage: 'The adapter refused the cap.' }),
  });
  assert.equal(model.enforcement.failed, true);
  assert.equal(model.enforcement.message, 'The adapter refused the cap.');
  assert.equal(model.statusLabel, 'Enforcement failed');
});


test('the rule state comes from the action in force', () => {
  const issueFor = (evidenceOverrides, resolution = null) => ({
    model: normalizeIntervention({
      notice: notice(),
      evidence: summary(evidenceOverrides),
    }),
    resolution,
  });

  assert.equal(deriveRuleState([issueFor({ action: 'notify', status: 'not_applied' })]), 'advisory');
  assert.equal(deriveRuleState([issueFor({ action: 'notify', status: 'applied' })]), 'advisory');
  assert.equal(deriveRuleState([issueFor({ action: 'throttle', status: 'applied' })]), 'throttle');
  for (const status of ['requested', 'not_applied', 'failed', 'partial']) {
    assert.equal(
      deriveRuleState([issueFor({ action: 'throttle', status })]),
      '',
      `${status} throttle has no active state`,
    );
  }
  assert.equal(deriveRuleState([issueFor({ action: 'block', status: 'applied' })]), '');
});

test('a chosen resolution wins over the automatic decision', () => {
  const now = 1_800_000_000_000;
  const throttled = {
    model: normalizeIntervention({
      notice: notice(),
      evidence: summary({ action: 'throttle', status: 'applied' }),
    }),
    resolution: null,
  };
  const advisory = {
    model: normalizeIntervention({
      notice: notice(),
      evidence: summary({ action: 'notify', status: 'not_applied' }),
    }),
    resolution: null,
  };

  assert.equal(
    deriveRuleState(
      [{ ...throttled, resolution: { phase: 'resolved', action: 'allow_once', decidedAt: now - 10 * 60000, ttlMinutes: 60 } }],
      now,
    ),
    'allow_once',
  );
  assert.equal(
    deriveRuleState(
      [{ ...advisory, resolution: { phase: 'resolved', action: 'throttle', decidedAt: now } }],
      now,
    ),
    'throttle',
  );
  assert.equal(
    deriveRuleState(
      [{ ...throttled, resolution: { phase: 'resolved', action: 'always_allow', decidedAt: now } }],
      now,
    ),
    'always_allow',
  );

  const expiredAllow = { phase: 'resolved', action: 'allow_once', decidedAt: now - 61 * 60000, ttlMinutes: 60 };
  assert.equal(resolutionActive(expiredAllow, now), false);
  assert.equal(deriveRuleState([{ ...throttled, resolution: expiredAllow }], now), 'throttle');
  assert.equal(deriveRuleState([{ ...advisory, resolution: expiredAllow }], now), 'advisory');
  assert.equal(resolutionActive({ phase: 'failed', action: 'throttle' }, now), false);
  assert.equal(resolutionActive({ phase: 'resolved', action: 'always_allow' }, now), true);
});

test('throttle is an accepted notice action', () => {
  const model = normalizeIntervention({
    notice: notice({ actions: ['throttle', 'allow_once', 'always_allow', 'inspect'] }),
    evidence: summary(),
  });
  assert.deepEqual(model.actions, ['throttle', 'allow_once', 'always_allow', 'inspect']);
});
