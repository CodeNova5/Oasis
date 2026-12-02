/**
 * Shared formatting helpers: byte / rate values for the KPI cards, chart axis
 * and process table, plus the Allow once window both native surfaces report.
 *
 * Every byte helper auto-scales between B, KB, MB, GB and TB (1024-based,
 * matching how the native layer counts bytes) so a value never has to be
 * pre-formatted by the caller.
 */

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/**
 * Fallback for a native build that predates `allowOnceTtlMinutes`. It matches
 * `DataSaverNotifications::kAllowOnceTtlSeconds`; every surface that shows the
 * duration goes through `allowOnceMinutes`, so this is the only literal.
 */
export const DEFAULT_ALLOW_ONCE_TTL_MINUTES = 60;

/** The Allow once window, in whole minutes, as reported by the native side. */
export function allowOnceMinutes(value) {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes > 0
    ? Math.round(minutes)
    : DEFAULT_ALLOW_ONCE_TTL_MINUTES;
}

export function formatBytes(bytes) {
  const negative = bytes < 0;
  let value = Math.abs(Number(bytes) || 0);
  let unit = 0;

  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  const decimals = unit === 0 ? 0 : value >= 100 ? 0 : 1;

  return {
    value: `${negative ? '-' : ''}${value.toFixed(decimals)}`,
    unit: UNITS[unit],
  };
}

export function formatBytesString(bytes) {
  const { value, unit } = formatBytes(bytes);
  return `${value} ${unit}`;
}

/** "12.5 MB/s" for live throughput cells and tooltips. */
export function formatRate(bytesPerSecond) {
  return `${formatBytesString(bytesPerSecond)}/s`;
}

/** Compact axis label; drops a trailing ".0" so ticks stay short. */
export function formatRateAxis(bytesPerSecond) {
  if (!bytesPerSecond) return '0';
  const { value, unit } = formatBytes(bytesPerSecond);
  const trimmed = value.endsWith('.0') ? value.slice(0, -2) : value;
  return `${trimmed} ${unit}/s`;
}

export function formatClock(timestamp) {
  const date = new Date(timestamp);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
