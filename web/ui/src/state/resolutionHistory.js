/**
 * Pure helpers for the Data Saver resolution history page and its persisted
 * entries. The native store owns the records; these helpers only normalise,
 * sort, filter, and format what it sends.
 */

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeResolutionEntries(payload) {
  const rows = Array.isArray(payload?.entries)
    ? payload.entries
    : Array.isArray(payload)
      ? payload
      : [];
  return rows
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const key = text(row.key);
      const title = text(row.title);
      const resolvedAt = text(row.resolvedAt);
      if (!key || !title) return null;
      return {
        key,
        title,
        resolvedAt,
        identityId: text(row.identityId),
        executable: text(row.executable),
        domain: text(row.domain),
        detail: text(row.detail),
      };
    })
    .filter(Boolean);
}

export function sortResolutionEntries(entries) {
  return [...(entries || [])].sort((left, right) => {
    const a = Date.parse(left?.resolvedAt || '');
    const b = Date.parse(right?.resolvedAt || '');
    if (Number.isNaN(a) || Number.isNaN(b)) return 0;
    return b - a;
  });
}

export function filterResolutionEntries(entries, query) {
  const needle = text(query).toLowerCase();
  if (!needle) return entries || [];
  return (entries || []).filter((entry) =>
    `${entry.title} ${entry.executable} ${entry.domain} ${entry.detail}`
      .toLowerCase()
      .includes(needle),
  );
}

export function formatResolutionDate(value) {
  const date = new Date(text(value));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function applicationLabel(executable) {
  const raw = text(executable);
  if (!raw) return 'Application';
  const base = raw.split(/[\\/]/).pop().replace(/\.exe$/i, '').trim();
  if (!base) return 'Application';
  return base.charAt(0).toUpperCase() + base.slice(1);
}
