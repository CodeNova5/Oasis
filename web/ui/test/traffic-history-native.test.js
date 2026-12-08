import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTrafficHistory } from '../src/data/trafficHistoryNative.js';

const DAY = 24 * 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 6, 0, 0, 0);

function payload(overrides = {}) {
  return {
    schemaVersion: 1,
    source: 'native',
    period: 'day',
    label: '24 hours',
    resolution: '1-hour buckets',
    bucketLabel: '1-hour interval',
    available: true,
    generatedAt: start + DAY,
    start,
    end: start + DAY,
    buckets: [
      {
        index: 0,
        start,
        end: start + DAY / 2,
        downBytes: 900,
        upBytes: 300,
        totalBytes: 1200,
        eventIds: ['event-1'],
      },
      {
        index: 1,
        start: start + DAY / 2,
        end: start + DAY,
        downBytes: 100,
        upBytes: 100,
        totalBytes: 200,
        eventIds: [],
      },
    ],
    apps: [
      {
        id: 'chrome.exe',
        name: 'chrome.exe',
        executable: 'chrome.exe',
        attribution: 'exact',
        state: 'Foreground',
        downBytes: 800,
        upBytes: 200,
      },
      {
        id: 'unattributed',
        name: 'Unattributed',
        executable: 'No process match',
        attribution: 'unknown',
        state: 'Not recorded',
        downBytes: 200,
        upBytes: 200,
      },
    ],
    events: [
      {
        id: 'event-1',
        at: start + 60 * 60,
        bucketIndex: 0,
        title: 'Bandwidth spike',
        evidence: 'Chrome carried 900 bytes in one interval.',
        category: 'Bandwidth Spike',
        severity: 'warning',
        volumeBytes: 900,
        destination: 'example.com',
        confidence: 'high',
        state: 'Foreground',
        control: 'No policy matched',
        appName: 'chrome.exe',
        appKey: 'chrome.exe',
      },
    ],
    totals: { downBytes: 1000, upBytes: 400, totalBytes: 1400 },
    peakIndex: 0,
    previous: { downBytes: 800, upBytes: 200, totalBytes: 1000 },
    previousLabel: 'previous 24 hours',
    ...overrides,
  };
}

test('native history normalizes into the page period shape', () => {
  const period = normalizeTrafficHistory(payload());

  assert.equal(period.source, 'native');
  assert.equal(period.id, 'day');
  assert.equal(period.totals.totalBytes, 1400);
  assert.equal(period.peakIndex, 0);
  assert.equal(period.updatedAt, start + DAY);
  assert.equal(period.buckets.length, 2);
  assert.deepEqual(period.buckets[0].eventIds, ['event-1']);
});

test('native apps get display names, tiers, and the unattributed row', () => {
  const period = normalizeTrafficHistory(payload());

  assert.equal(period.apps.length, 2);
  assert.equal(period.apps[0].name, 'Chrome');
  assert.equal(period.apps[0].tier, 'confirmed');
  assert.equal(period.apps[0].tierLabel, 'Confirmed');
  assert.equal(period.apps[0].initials, 'CH');

  const unknown = period.apps.find((app) => app.attribution === 'unknown');
  assert.ok(unknown);
  assert.equal(unknown.tier, 'unresolved');
  assert.equal(unknown.tierLabel, 'Unresolved');
  assert.equal(unknown.totalBytes, 400);
});

test('native events carry bounded bucket indexes, tiers, and limitations', () => {
  const period = normalizeTrafficHistory(payload());

  assert.equal(period.events.length, 1);
  const event = period.events[0];
  assert.equal(event.tier, 'confirmed');
  assert.equal(event.tierLabel, 'Confirmed');
  assert.ok(event.limitation);
  assert.equal(event.destination, 'example.com');
  assert.equal(event.app.name, 'Chrome');
  assert.equal(event.bucketIndex, 0);
});

test('native previous period yields a real comparison', () => {
  const period = normalizeTrafficHistory(payload());

  assert.ok(period.previous);
  assert.equal(period.previous.totalBytes, 1000);
  assert.equal(period.previousLabel, 'previous 24 hours');
  assert.equal(period.changePercent, 40);
});

test('a missing previous period leaves the comparison unset', () => {
  const period = normalizeTrafficHistory(payload({ previous: null }));

  assert.equal(period.previous, null);
  assert.equal(period.changePercent, null);
});

test('an unavailable or empty native answer normalizes to null', () => {
  assert.equal(normalizeTrafficHistory(null), null);
  assert.equal(normalizeTrafficHistory(payload({ available: false })), null);
  assert.equal(normalizeTrafficHistory(payload({ buckets: [] })), null);
});
