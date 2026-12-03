import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calendarWindow,
  filterAndSortApplications,
} from '../src/state/applicationsModel.js';

const now = new Date(2026, 11, 3, 10, 30);

test('Current Session and Today use the same local calendar day', () => {
  assert.deepEqual(calendarWindow('current', 'custom', '', now), {
    from: '2026-12-03',
    to: '2026-12-03',
  });
  assert.deepEqual(calendarWindow('history', 'today', '', now), {
    from: '2026-12-03',
    to: '2026-12-03',
  });
});

test('calendar presets use Monday week starts and the local month start', () => {
  assert.deepEqual(calendarWindow('history', 'week', '', now), {
    from: '2026-11-30',
    to: '2026-12-03',
  });
  assert.deepEqual(calendarWindow('history', 'month', '', now), {
    from: '2026-12-01',
    to: '2026-12-03',
  });
});

test('a custom history selection covers exactly one day', () => {
  assert.deepEqual(calendarWindow('history', 'custom', '2026-11-24', now), {
    from: '2026-11-24',
    to: '2026-11-24',
  });
});

test('search and activity filters compose, ordered by combined period bytes', () => {
  const applications = [
    { name: 'Google Chrome', executable: 'chrome.exe', status: 'Active', downloadedBytes: 800, uploadedBytes: 200 },
    { name: 'Spotify', executable: 'spotify.exe', status: 'Background', downloadedBytes: 900, uploadedBytes: 0 },
    { name: 'Chrome Helper', executable: 'chrome-helper.exe', status: 'System', downloadedBytes: 100, uploadedBytes: 50 },
  ];
  assert.deepEqual(
    filterAndSortApplications(applications, 'CHROME', 'Active').map((app) => app.executable),
    ['chrome.exe'],
  );
  assert.deepEqual(
    filterAndSortApplications(applications, '', 'all').map((app) => app.executable),
    ['chrome.exe', 'spotify.exe', 'chrome-helper.exe'],
  );
});