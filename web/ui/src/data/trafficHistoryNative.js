/**
 * Turns `traffic.history` from the native Activity service into the same period
 * shape the preview model uses, so the page does not care where the numbers
 * came from.
 *
 * The bridge carries only what the store recorded: bucket bytes, named
 * applications with an attribution and, when an event supplies it, a
 * foreground/background state. Display names, initials, tints, tiers, and the
 * explicit "what Oasis cannot determine" copy are derived here.
 */

import {
  ATTRIBUTION_TIER,
  CONFIDENCE_TIER,
  TIER_LABELS,
  TIER_LIMITATIONS,
} from "./trafficHistoryPreview.js";

const PALETTE = [
  "#1b6dc1", "#2a7f62", "#7a5af8", "#0b6fa4", "#0f7b0f",
  "#5b5fc7", "#c42b1c", "#9d5d00", "#611f69",
];

const SEVERITIES = new Set(["info", "warning", "critical"]);

function bytes(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

function displayName(executable) {
  const trimmed = String(executable || "").trim();
  const base = trimmed.replace(/\.exe$/i, "").trim();
  if (!base) return "Unknown application";
  // Executable names are often lower-case (chrome.exe); leave a name that
  // already carries its own casing alone.
  return base === base.toLocaleLowerCase()
    ? `${base.charAt(0).toLocaleUpperCase()}${base.slice(1)}`
    : base;
}

function initialsFor(name) {
  const words = String(name || "")
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function normalizeTrafficHistory(payload) {
  if (!payload || payload.available === false) return null;

  const buckets = (Array.isArray(payload.buckets) ? payload.buckets : []).map(
    (bucket, index) => {
      const downBytes = bytes(bucket.downBytes);
      const upBytes = bytes(bucket.upBytes);
      return {
        index: Number.isFinite(Number(bucket.index)) ? Number(bucket.index) : index,
        start: Number(bucket.start) || 0,
        end: Number(bucket.end) || 0,
        downBytes,
        upBytes,
        totalBytes: downBytes + upBytes,
        eventIds: [],
      };
    },
  );
  if (buckets.length === 0) return null;

  const paletteFor = new Map();
  const colorFor = (key) => {
    if (!paletteFor.has(key)) {
      paletteFor.set(key, PALETTE[paletteFor.size % PALETTE.length]);
    }
    return paletteFor.get(key);
  };

  const apps = (Array.isArray(payload.apps) ? payload.apps : [])
    .map((app) => {
      const executable = String(app.executable || app.name || "").trim();
      const id = String(app.id || executable).toLocaleLowerCase() || "unattributed";
      const name = app.id === "unattributed"
        ? "Unattributed"
        : displayName(app.name || executable);
      const attribution = app.attribution === "unknown"
        ? "unknown"
        : app.attribution === "estimated"
          ? "estimated"
          : "exact";
      const tier = ATTRIBUTION_TIER[attribution] || "unresolved";
      const downBytes = bytes(app.downBytes);
      const upBytes = bytes(app.upBytes);

      return {
        id,
        name,
        executable: executable || name,
        initials: app.id === "unattributed" ? "?" : initialsFor(name),
        tint: app.id === "unattributed" ? "#616161" : colorFor(id),
        kind: app.id === "unattributed" ? "Unresolved destination" : "Application",
        attribution,
        tier,
        tierLabel: TIER_LABELS[tier],
        state: app.state || "Not recorded",
        downBytes,
        upBytes,
        totalBytes: downBytes + upBytes,
      };
    })
    .filter((app) => app.totalBytes > 0)
    .sort((left, right) => right.totalBytes - left.totalBytes);

  const appById = new Map(apps.map((app) => [app.id, app]));

  const events = (Array.isArray(payload.events) ? payload.events : [])
    .map((event) => {
      const confidence = ["high", "estimated", "unknown"].includes(event.confidence)
        ? event.confidence
        : "unknown";
      const tier = CONFIDENCE_TIER[confidence] || "unresolved";
      const bucketIndex = Math.max(
        0,
        Math.min(buckets.length - 1, Number(event.bucketIndex) || 0),
      );
      const appName = String(event.appName || "Unattributed").trim() || "Unattributed";
      const appKey = String(event.appKey || event.appName || appName).toLocaleLowerCase();
      const known = appById.get(appKey);
      const severity = SEVERITIES.has(event.severity) ? event.severity : "info";

      return {
        id: String(event.id || `${appKey}-${event.at}`),
        at: Number(event.at) || 0,
        bucketIndex,
        title: String(event.title || "Recorded activity"),
        evidence: String(event.evidence || "No description was recorded."),
        category: String(event.category || "Activity"),
        severity,
        volumeBytes: bytes(event.volumeBytes),
        confidence,
        tier,
        tierLabel: TIER_LABELS[tier],
        limitation: TIER_LIMITATIONS[tier],
        destination: event.destination || "Not recorded",
        state: event.state || known?.state || "Not recorded",
        control: event.control || "No policy matched",
        app: {
          id: appKey,
          name: known?.name || appName,
          kind: known?.kind || "Application",
          initials: known?.initials || initialsFor(appName),
          tint: known?.tint || colorFor(appKey),
        },
      };
    })
    .sort((left, right) => right.at - left.at);

  for (const event of events) {
    const bucket = buckets[event.bucketIndex];
    if (bucket) bucket.eventIds.push(event.id);
  }

  let downBytes = bytes(payload.totals?.downBytes);
  let upBytes = bytes(payload.totals?.upBytes);
  if (downBytes + upBytes === 0) {
    for (const bucket of buckets) {
      downBytes += bucket.downBytes;
      upBytes += bucket.upBytes;
    }
  }

  const previousPayload = payload.previous;
  const previous = previousPayload
    ? {
      downBytes: bytes(previousPayload.downBytes),
      upBytes: bytes(previousPayload.upBytes),
      totalBytes: bytes(previousPayload.totalBytes)
        || bytes(previousPayload.downBytes) + bytes(previousPayload.upBytes),
    }
    : null;

  const totalBytes = downBytes + upBytes;
  const generatedAt = Number(payload.generatedAt) || 0;
  let peakIndex = Number(payload.peakIndex);
  if (!Number.isFinite(peakIndex) || peakIndex < 0 || peakIndex >= buckets.length) {
    peakIndex = 0;
    for (let index = 1; index < buckets.length; index += 1) {
      if (buckets[index].totalBytes > buckets[peakIndex].totalBytes) peakIndex = index;
    }
  }

  return {
    id: String(payload.period || ""),
    source: "native",
    label: String(payload.label || ""),
    resolution: String(payload.resolution || ""),
    bucketLabel: String(payload.bucketLabel || ""),
    available: true,
    updatedAt: generatedAt,
    start: Number(payload.start) || buckets[0].start,
    end: Number(payload.end) || buckets[buckets.length - 1].end,
    buckets,
    apps,
    events,
    peakIndex,
    totals: {
      downBytes,
      upBytes,
      totalBytes,
    },
    previous,
    previousLabel: String(payload.previousLabel || "previous period"),
    changePercent:
      previous && previous.totalBytes > 0
        ? ((totalBytes - previous.totalBytes) / previous.totalBytes) * 100
        : null,
  };
}
