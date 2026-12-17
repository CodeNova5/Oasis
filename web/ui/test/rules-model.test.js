import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRuleSummary,
  filterRules,
  hasActiveFilters,
  normalizeRulesPayload,
  statusLabel,
} from '../src/state/rulesModel.js';

const sampleRules = [
  {
    id: 'p-block',
    targetId: 'C:/Apps/Browser.exe',
    executable: 'Browser.exe',
    displayName: 'Browser',
    action: 'block',
    actionLabel: 'Block',
    effectSummary: 'Block all traffic',
    expiration: '',
    expirationSummary: 'No expiration',
    enabled: true,
    activation: 'active',
    verification: 'verified',
    verificationLabel: 'Verified',
    reason: '',
  },
  {
    id: 'p-throttle',
    targetId: 'D:/Tools/Backup.exe',
    executable: 'Backup.exe',
    displayName: 'Backup',
    action: 'throttle',
    actionLabel: 'Throttle',
    effectSummary: 'Throttle to 0.40 Mbit/s',
    rateBitsPerSecond: 400000,
    rateText: '0.40 Mbit/s',
    expiration: '2026-12-18T12:00:00Z',
    expirationSummary: 'Expires in 1 d',
    enabled: true,
    activation: 'active',
    verification: 'failed',
    verificationLabel: 'Failed',
    reason: 'The upload limit is not active.',
  },
  {
    id: 'p-disabled',
    targetId: 'C:/Apps/Archive.exe',
    executable: 'Archive.exe',
    displayName: 'Archive',
    action: 'allow',
    actionLabel: 'Allow',
    enabled: false,
    activation: 'disabled',
    verification: 'inactive',
    verificationLabel: 'Inactive',
  },
];

test('normalization keeps canonical fields and never upgrades an unknown state', () => {
  const payload = normalizeRulesPayload({
    readOnly: true,
    firewallAvailable: false,
    rules: [
      ...sampleRules,
      { id: 'p-weird', targetId: 'C:/Apps/Weird.exe', action: 'throttle', verification: 'mystery' },
    ],
  });

  assert.equal(payload.readOnly, true);
  assert.equal(payload.firewallAvailable, false);
  assert.equal(payload.rules.length, 4);
  const weird = payload.rules.find((rule) => rule.id === 'p-weird');
  assert.equal(weird.verification, 'unresolved');
  assert.equal(weird.verificationLabel, 'Unresolved');
  assert.equal(weird.displayName, 'Weird.exe');
  assert.equal(weird.expirationSummary, 'No expiration');
  assert.equal(payload.rules[0].displayName, 'Browser');
  assert.equal(payload.rules[1].effectSummary, 'Throttle to 0.40 Mbit/s');
});

test('an empty or missing payload produces no invented rules', () => {
  const payload = normalizeRulesPayload(null);
  assert.deepEqual(payload.rules, []);
  assert.equal(payload.summary.total, 0);
  assert.equal(payload.summary.verified, 0);
  assert.equal(payload.firewallAvailable, true);
});

test('summary counts rows when the native summary is missing', () => {
  const payload = normalizeRulesPayload({ rules: sampleRules });
  assert.deepEqual(payload.summary, {
    total: 3,
    allow: 1,
    block: 1,
    throttle: 1,
    enabled: 2,
    verified: 1,
    unresolved: 0,
    failed: 1,
    inactive: 1,
    applications: 3,
  });
});

test('native summary values are kept and completed from the rows', () => {
  const payload = normalizeRulesPayload({
    rules: sampleRules,
    summary: { total: 12, allow: 5, verified: 9, applications: 7 },
  });
  assert.equal(payload.summary.total, 12);
  assert.equal(payload.summary.allow, 5);
  assert.equal(payload.summary.verified, 9);
  assert.equal(payload.summary.block, 1);
  assert.equal(payload.summary.failed, 1);
});

test('filters compose on query, action, status, and verification state', () => {
  const rules = normalizeRulesPayload({ rules: sampleRules }).rules;
  assert.deepEqual(
    filterRules(rules, { query: 'browser' }).map((rule) => rule.id),
    ['p-block'],
  );
  assert.deepEqual(
    filterRules(rules, { query: 'D:/TOOLS' }).map((rule) => rule.id),
    ['p-throttle'],
  );
  assert.deepEqual(
    filterRules(rules, { action: 'throttle', status: 'enabled', verification: 'failed' })
      .map((rule) => rule.id),
    ['p-throttle'],
  );
  assert.deepEqual(
    filterRules(rules, { status: 'disabled' }).map((rule) => rule.id),
    ['p-disabled'],
  );
  assert.deepEqual(
    filterRules(rules, { verification: 'verified' }).map((rule) => rule.id),
    ['p-block'],
  );
  assert.deepEqual(filterRules(rules, {}).map((rule) => rule.id), [
    'p-disabled',
    'p-throttle',
    'p-block',
  ]);
});

test('active filter check and status labels match the read-only display', () => {
  assert.equal(hasActiveFilters({}), false);
  assert.equal(hasActiveFilters({ query: '   ' }), false);
  assert.equal(hasActiveFilters({ action: 'block' }), true);
  assert.equal(hasActiveFilters({ verification: 'failed' }), true);
  assert.equal(statusLabel({ enabled: true }), 'Enabled');
  assert.equal(statusLabel({ enabled: false }), 'Disabled');
  assert.equal(buildRuleSummary([]).applications, 0);
});
