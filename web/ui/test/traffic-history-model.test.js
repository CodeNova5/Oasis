import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIER_LABELS,
  TIER_LIMITATIONS,
  TRAFFIC_PERIODS,
  focusBreakdown,
  getTrafficHistory,
} from '../src/data/trafficHistoryPreview.js';

function sum(rows, key) {
  return rows.reduce((total, row) => total + row[key], 0);
}

for (const definition of TRAFFIC_PERIODS) {
  const period = getTrafficHistory(definition.id);

  test(`${definition.id} buckets reconcile with the period totals`, () => {
    assert.equal(sum(period.buckets, 'downBytes'), period.totals.downBytes);
    assert.equal(sum(period.buckets, 'upBytes'), period.totals.upBytes);
    assert.equal(sum(period.buckets, 'totalBytes'), period.totals.totalBytes);
    assert.ok(period.buckets.length > 0);
    assert.ok(period.peakIndex >= 0 && period.peakIndex < period.buckets.length);
  });

  test(`${definition.id} app rows account for all traffic including unattributed`, () => {
    assert.equal(sum(period.apps, 'downBytes'), period.totals.downBytes);
    assert.equal(sum(period.apps, 'upBytes'), period.totals.upBytes);
    assert.equal(sum(period.apps, 'totalBytes'), period.totals.totalBytes);
    assert.ok(period.apps.some((app) => app.attribution === 'unknown'));
  });

  test(`${definition.id} events point at a real bucket`, () => {
    for (const event of period.events) {
      assert.ok(event.bucketIndex >= 0 && event.bucketIndex < period.buckets.length);
      assert.ok(period.buckets[event.bucketIndex].eventIds.includes(event.id));
    }
  });

  test(`${definition.id} event volumes fit inside their app row`, () => {
    for (const event of period.events) {
      const app = period.apps.find((row) => row.id === event.app.id);
      assert.ok(app, `missing app row for ${event.id}`);
      assert.ok(
        event.volumeBytes <= app.totalBytes,
        `${event.id} reports ${event.volumeBytes} B but its row totals ${app.totalBytes} B`,
      );
    }
  });

  test(`${definition.id} exposes a previous-period comparison`, () => {
    assert.ok(period.previous.totalBytes > 0);
    assert.equal(
      period.previous.totalBytes,
      period.previous.downBytes + period.previous.upBytes,
    );
    assert.ok(period.previousLabel);
    assert.equal(
      period.changePercent,
      ((period.totals.totalBytes - period.previous.totalBytes) / period.previous.totalBytes) * 100,
    );
  });

  test(`${definition.id} app rows carry a foreground or background state`, () => {
    for (const app of period.apps) {
      assert.ok(app.state, `missing state for ${app.id}`);
    }
  });

  test(`${definition.id} explanations carry a tier, limitation, and evidence context`, () => {
    for (const event of period.events) {
      assert.ok(TIER_LABELS[event.tier], `missing tier for ${event.id}`);
      assert.equal(event.tierLabel, TIER_LABELS[event.tier]);
      assert.equal(event.limitation, TIER_LIMITATIONS[event.tier]);
      assert.ok(event.destination, `missing destination for ${event.id}`);
      assert.ok(event.state, `missing recorded state for ${event.id}`);
    }

    for (const app of period.apps) {
      assert.ok(TIER_LABELS[app.tier], `missing tier for ${app.id}`);
      assert.equal(app.tierLabel, TIER_LABELS[app.tier]);
    }
  });

  test(`${definition.id} focused breakdown preserves the bucket total`, () => {
    const index = period.peakIndex;
    const focused = focusBreakdown(period, index);
    assert.ok(focused);
    assert.equal(focused.totals.downBytes, period.buckets[index].downBytes);
    assert.equal(focused.totals.upBytes, period.buckets[index].upBytes);
    assert.equal(sum(focused.apps, 'downBytes'), focused.totals.downBytes);
    assert.equal(sum(focused.apps, 'upBytes'), focused.totals.upBytes);
    assert.equal(sum(focused.apps, 'totalBytes'), focused.totals.totalBytes);
  });
}
