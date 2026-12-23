import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applicationLabel,
  filterResolutionEntries,
  formatResolutionDate,
  normalizeResolutionEntries,
  sortResolutionEntries,
} from '../src/state/resolutionHistory.js';

test('resolution history normalises, sorts, and filters native entries', () => {
  const entries = normalizeResolutionEntries({
    entries: [
      {
        key: 'notice_core',
        title: 'Application updates',
        executable: 'code.exe',
        domain: 'update.code.visualstudio.com',
        resolvedAt: '2026-12-18T10:30:00Z',
      },
      {
        key: 'notice_extensions',
        title: 'Extension updates',
        executable: 'code.exe',
        domain: 'marketplace.visualstudio.com',
        resolvedAt: '2026-12-19T10:30:00Z',
      },
      { key: 'missing_title', resolvedAt: '2026-12-19T10:30:00Z' },
      null,
    ],
  });
  assert.equal(entries.length, 2);
  const sorted = sortResolutionEntries(entries);
  assert.deepEqual(
    sorted.map((entry) => entry.key),
    ['notice_extensions', 'notice_core'],
  );
  assert.deepEqual(
    filterResolutionEntries(sorted, 'marketplace').map((entry) => entry.key),
    ['notice_extensions'],
  );
  assert.equal(filterResolutionEntries(sorted, '  ').length, 2);
  assert.equal(applicationLabel('C:\\Apps\\Code.exe'), 'Code');
  assert.equal(applicationLabel(''), 'Application');
  assert.ok(formatResolutionDate('2026-12-18T10:30:00Z').length > 0);
  assert.equal(formatResolutionDate('not-a-date'), '');
});
