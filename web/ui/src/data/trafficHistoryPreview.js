/**
 * Sample data for the Traffic history preview.
 *
 * The page is a labelled design preview: there is no native history query wired
 * into the shell yet, so every period below is generated locally. The shape
 * matches what an Activity-store query should return (interval totals, time
 * buckets, app/service rows including an explicit unattributed row, and notable
 * metadata events), so the same components can later render native answers.
 *
 * Invariants the page relies on:
 *   - bucket down/up totals sum to the period down/up totals;
 *   - app rows plus the unattributed row sum to the period totals;
 *   - every event points at one bucket, which is the interval selecting it
 *     focuses.
 */

const MB = 1024 * 1024;
const GB = 1024 * MB;

/**
 * Strict explanation tiers. A guess never becomes a confirmed explanation:
 *   confirmed  - supported by reliable recorded evidence;
 *   likely     - evidence supports the reading, attribution is not conclusive;
 *   unresolved - bytes were recorded without a confident cause.
 */
export const ATTRIBUTION_TIER = {
  exact: 'confirmed',
  estimated: 'likely',
  unknown: 'unresolved',
};

export const CONFIDENCE_TIER = {
  high: 'confirmed',
  estimated: 'likely',
  unknown: 'unresolved',
};

export const TIER_LABELS = {
  confirmed: 'Confirmed',
  likely: 'Likely',
  unresolved: 'Unresolved',
};

/**
 * Shown in the evidence inspector so an explanation cannot outgrow its
 * evidence. A native query would generate these from what it actually
 * recorded; the preview carries them alongside the sample events.
 */
export const TIER_LIMITATIONS = {
  confirmed:
    'The transfer, application, and destination are supported by recorded evidence. Oasis cannot determine what the data contained or why the application requested it.',
  likely:
    'Oasis correlated process activity with this transfer. The exact process or connection is not confirmed, so another application could be responsible.',
  unresolved:
    'No owning process was recorded for this transfer. Oasis cannot identify the application, the destination owner, or the purpose of the transfer.',
};

/// Destination family of the sample apps. Unattributed events carry an
/// explicit address instead.
const APP_DESTINATIONS = {
  steam: 'cdn.steamcontent.com',
  chrome: 'googlevideo.com',
  'windows-update': 'download.windowsupdate.com',
  onedrive: 'graph.microsoft.com',
  spotify: 'audio-fa.scdn.co',
  teams: 'teams.microsoft.com',
  dropbox: 'dl.dropboxusercontent.com',
};

/// Foreground/background is a property of the app, not of one event; the
/// attribution tier still decides how far that reading can be trusted.
const APP_STATES = {
  steam: 'Background',
  chrome: 'Foreground',
  'windows-update': 'Background',
  onedrive: 'Background',
  spotify: 'Foreground',
  teams: 'Foreground',
  dropbox: 'Background',
};

const APP_CATALOG = [
  {
    id: 'steam',
    name: 'Steam',
    executable: 'steam.exe',
    initials: 'ST',
    tint: '#1b6dc1',
    kind: 'Application',
    attribution: 'exact',
    mix: {
      hour: { down: 0.58, up: 0.1 },
      day: { down: 0.55, up: 0.08 },
      week: { down: 0.52, up: 0.08 },
      month: { down: 0.49, up: 0.07 },
    },
  },
  {
    id: 'chrome',
    name: 'Google Chrome',
    executable: 'chrome.exe',
    initials: 'CH',
    tint: '#2a7f62',
    kind: 'Application',
    attribution: 'exact',
    mix: {
      hour: { down: 0.12, up: 0.09 },
      day: { down: 0.16, up: 0.1 },
      week: { down: 0.17, up: 0.12 },
      month: { down: 0.19, up: 0.14 },
    },
  },
  {
    id: 'windows-update',
    name: 'Windows Update',
    executable: 'TiWorker.exe',
    initials: 'WU',
    tint: '#7a5af8',
    kind: 'Windows service',
    attribution: 'estimated',
    mix: {
      hour: { down: 0.08, up: 0.02 },
      day: { down: 0.12, up: 0.03 },
      week: { down: 0.13, up: 0.05 },
      month: { down: 0.12, up: 0.05 },
    },
  },
  {
    id: 'onedrive',
    name: 'OneDrive',
    executable: 'OneDrive.exe',
    initials: 'OD',
    tint: '#0b6fa4',
    kind: 'Application',
    attribution: 'exact',
    mix: {
      hour: { down: 0.05, up: 0.45 },
      day: { down: 0.04, up: 0.42 },
      week: { down: 0.04, up: 0.39 },
      month: { down: 0.04, up: 0.37 },
    },
  },
  {
    id: 'spotify',
    name: 'Spotify',
    executable: 'Spotify.exe',
    initials: 'SP',
    tint: '#0f7b0f',
    kind: 'Application',
    attribution: 'exact',
    mix: {
      hour: { down: 0.02, up: 0.01 },
      day: { down: 0.03, up: 0.02 },
      week: { down: 0.04, up: 0.03 },
      month: { down: 0.05, up: 0.03 },
    },
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    executable: 'ms-teams.exe',
    initials: 'TM',
    tint: '#5b5fc7',
    kind: 'Application',
    attribution: 'exact',
    mix: {
      hour: { down: 0.03, up: 0.18 },
      day: { down: 0.03, up: 0.18 },
      week: { down: 0.02, up: 0.16 },
      month: { down: 0.02, up: 0.15 },
    },
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    executable: 'Dropbox.exe',
    initials: 'DB',
    tint: '#c42b1c',
    kind: 'Application',
    attribution: 'estimated',
    mix: {
      hour: { down: 0.02, up: 0.03 },
      day: { down: 0.01, up: 0.05 },
      week: { down: 0.01, up: 0.06 },
      month: { down: 0.01, up: 0.07 },
    },
  },
  {
    id: 'unknown',
    name: 'Unattributed',
    executable: 'No process match',
    initials: '?',
    tint: '#616161',
    kind: 'Unresolved destination',
    attribution: 'unknown',
    mix: {
      hour: { down: 0.1, up: 0.12 },
      day: { down: 0.06, up: 0.12 },
      week: { down: 0.07, up: 0.11 },
      month: { down: 0.08, up: 0.12 },
    },
  },
];

const APP_BY_ID = new Map(APP_CATALOG.map((app) => [app.id, app]));

const HOUR = 60 * 60 * 1000;

/// Relative size of the preceding window, so the comparison strip has a
/// period-over-period figure even before the native store exposes history.
const PREVIOUS_SCALE = {
  hour: 0.86,
  day: 0.78,
  week: 1.08,
  month: 0.92,
};

const PREVIOUS_LABEL = {
  hour: 'previous hour',
  day: 'previous 24 hours',
  week: 'previous 7 days',
  month: 'previous 35 days',
};

const PERIOD_DEFINITIONS = [
  {
    id: 'hour',
    label: '1 hour',
    resolution: '1-minute buckets',
    bucketLabel: '1-minute interval',
    bucketMs: 60 * 1000,
    bucketCount: 60,
    totalDown: 412 * MB,
    totalUp: 148 * MB,
    spikeAt: 0.66,
    spikeSpread: 0.055,
    spikeStrength: 3.1,
    seed: 1.2,
    events: [
      {
        ratio: 0.14,
        appId: 'windows-update',
        title: 'Windows Update scanned for updates',
        evidence: 'Catalog check ran in the background; no download was queued.',
        category: 'Background',
        severity: 'info',
        volumeBytes: 18 * MB,
        confidence: 'estimated',
        control: 'Data Saver: allowed',
      },
      {
        ratio: 0.64,
        appId: 'steam',
        title: 'Steam update burst',
        evidence: 'Burst at 6.8 MB/s for 34 seconds across nine sockets to three CDN addresses.',
        category: 'Update',
        severity: 'info',
        volumeBytes: 232 * MB,
        confidence: 'high',
        control: 'Data Saver: not limited',
      },
      {
        ratio: 0.8,
        appId: 'onedrive',
        title: 'OneDrive backup finished',
        evidence: 'Upload to graph.microsoft.com; 61 MB of a 1,842-file queue completed.',
        category: 'Upload',
        severity: 'info',
        volumeBytes: 61 * MB,
        confidence: 'high',
        control: 'No policy matched',
      },
      {
        ratio: 0.94,
        appId: 'unknown',
        title: 'HTTPS transfer without process attribution',
        destination: '203.0.113.87:443',
        evidence: 'Destination 203.0.113.87:443 had no owning process at capture time.',
        category: 'Unattributed',
        severity: 'warning',
        volumeBytes: 24 * MB,
        confidence: 'unknown',
        control: 'No rule matched',
      },
    ],
  },
  {
    id: 'day',
    label: '24 hours',
    resolution: '30-minute buckets',
    bucketLabel: '30-minute interval',
    bucketMs: 30 * 60 * 1000,
    bucketCount: 48,
    totalDown: 9933 * MB,
    totalUp: 3891 * MB,
    spikeAt: 0.1,
    spikeSpread: 0.06,
    spikeStrength: 2.4,
    seed: 2.4,
    events: [
      {
        ratio: 0.08,
        appId: 'steam',
        title: 'Steam downloaded a game update',
        evidence: 'Downloaded 5.2 GB over 38 minutes, peaking above 20 MB/s from cdn.steamcontent.com.',
        category: 'Update',
        severity: 'info',
        volumeBytes: Math.round(5.2 * GB),
        confidence: 'high',
        control: 'Data Saver: not limited',
      },
      {
        ratio: 0.25,
        appId: 'windows-update',
        title: 'Windows Update installed a cumulative update',
        evidence: 'Downloaded from download.windowsupdate.com in the early morning window.',
        category: 'Background',
        severity: 'info',
        volumeBytes: Math.round(1.14 * GB),
        confidence: 'high',
        control: 'Data Saver: deferred, then allowed',
      },
      {
        ratio: 0.41,
        appId: 'onedrive',
        title: 'OneDrive completed a nightly upload',
        evidence: '1,842 files totalling 1.55 GB uploaded while the laptop was idle.',
        category: 'Upload',
        severity: 'info',
        volumeBytes: Math.round(1.55 * GB),
        confidence: 'high',
        control: 'Ask notice sent; allowed once',
      },
      {
        ratio: 0.64,
        appId: 'chrome',
        title: 'Chrome streamed media for 47 minutes',
        evidence: 'QUIC sessions to www.youtube.com and googlevideo.com carried 1.24 GB.',
        category: 'Streaming',
        severity: 'info',
        volumeBytes: Math.round(1.24 * GB),
        confidence: 'estimated',
        control: 'No policy matched',
      },
      {
        ratio: 0.82,
        appId: 'dropbox',
        title: 'Dropbox sync blocked after 82 MB',
        evidence: 'A stored block rule stopped uploads after the first 82 MB.',
        category: 'Policy',
        severity: 'warning',
        volumeBytes: 82 * MB,
        confidence: 'high',
        control: 'Blocked by rule',
      },
      {
        ratio: 0.96,
        appId: 'unknown',
        title: 'Unattributed HTTPS burst',
        destination: '203.0.113.87:443 · 198.51.100.24:443 · 192.0.2.61:443',
        evidence: 'Three destinations carried 210 MB without a resolvable owning process.',
        category: 'Unattributed',
        severity: 'warning',
        volumeBytes: 210 * MB,
        confidence: 'unknown',
        control: 'No rule matched',
      },
    ],
  },
  {
    id: 'week',
    label: '7 days',
    resolution: '4-hour buckets',
    bucketLabel: '4-hour interval',
    bucketMs: 4 * HOUR,
    bucketCount: 42,
    totalDown: 49766 * MB,
    totalUp: 12698 * MB,
    spikeAt: 0.62,
    spikeSpread: 0.04,
    spikeStrength: 2.0,
    seed: 3.7,
    events: [
      {
        ratio: 0.08,
        appId: 'windows-update',
        title: 'Windows Update downloaded a feature update',
        evidence: '4.8 GB of servicing traffic over six hours on the cellular connection.',
        category: 'Background',
        severity: 'warning',
        volumeBytes: Math.round(4.8 * GB),
        confidence: 'high',
        control: 'Data Saver: allowed after notice',
      },
      {
        ratio: 0.2,
        appId: 'onedrive',
        title: 'OneDrive photo backup ran all night',
        evidence: 'Camera roll uploads totalled 4.6 GB between 01:00 and 06:00.',
        category: 'Upload',
        severity: 'info',
        volumeBytes: Math.round(4.6 * GB),
        confidence: 'high',
        control: 'No policy matched',
      },
      {
        ratio: 0.34,
        appId: 'chrome',
        title: 'Chrome media sessions',
        evidence: 'Streaming and video calls carried 2.1 GB across two evenings.',
        category: 'Streaming',
        severity: 'info',
        volumeBytes: Math.round(2.1 * GB),
        confidence: 'estimated',
        control: 'Data Saver: not limited',
      },
      {
        ratio: 0.48,
        appId: 'unknown',
        title: 'Unrecognised background upload',
        destination: 'Not recorded',
        evidence: 'An unidentified background service uploaded 1.2 GB outside the configured window.',
        category: 'Upload',
        severity: 'warning',
        volumeBytes: Math.round(1.2 * GB),
        confidence: 'unknown',
        control: 'No rule matched',
      },
      {
        ratio: 0.62,
        appId: 'steam',
        title: 'Steam installed a large game patch',
        evidence: '12.4 GB downloaded in one sustained burst; the largest interval this week.',
        category: 'Update',
        severity: 'info',
        volumeBytes: Math.round(12.4 * GB),
        confidence: 'high',
        control: 'Data Saver: not limited',
      },
      {
        ratio: 0.78,
        appId: 'unknown',
        title: 'Unattributed HTTPS traffic',
        evidence: 'Destinations without a process match accounted for 3.1 GB this week.',
        category: 'Unattributed',
        severity: 'warning',
        volumeBytes: Math.round(3.1 * GB),
        confidence: 'unknown',
        control: 'No rule matched',
      },
      {
        ratio: 0.9,
        appId: 'spotify',
        title: 'Spotify streamed through the weekend',
        evidence: 'Audio sessions stayed below 320 kbps but ran for most of Saturday.',
        category: 'Streaming',
        severity: 'info',
        volumeBytes: Math.round(1.4 * GB),
        confidence: 'high',
        control: 'No policy matched',
      },
    ],
  },
  {
    id: 'month',
    label: '35 days',
    resolution: 'Daily buckets',
    bucketLabel: 'Daily interval',
    bucketMs: 24 * HOUR,
    bucketCount: 35,
    totalDown: 226304 * MB,
    totalUp: 39322 * MB,
    spikeAt: 0.93,
    spikeSpread: 0.035,
    spikeStrength: 1.9,
    seed: 4.8,
    events: [
      {
        ratio: 0.06,
        appId: 'steam',
        title: 'Steam cleared a 28.6 GB patch',
        evidence: 'The month opened with a multi-hour download from three CDN regions.',
        category: 'Update',
        severity: 'info',
        volumeBytes: Math.round(28.6 * GB),
        confidence: 'high',
        control: 'Data Saver: not limited',
      },
      {
        ratio: 0.18,
        appId: 'windows-update',
        title: 'Windows Update downloaded a feature release',
        evidence: '21.4 GB of operating-system servicing traffic in one day.',
        category: 'Background',
        severity: 'warning',
        volumeBytes: Math.round(21.4 * GB),
        confidence: 'high',
        control: 'Data Saver: allowed after notice',
      },
      {
        ratio: 0.31,
        appId: 'onedrive',
        title: 'OneDrive ran a full library sync',
        evidence: '14.2 GB uploaded while the machine was left on overnight.',
        category: 'Upload',
        severity: 'info',
        volumeBytes: Math.round(14.2 * GB),
        confidence: 'high',
        control: 'No policy matched',
      },
      {
        ratio: 0.43,
        appId: 'chrome',
        title: 'Chrome video conferencing peak',
        evidence: 'Nine meetings in one week contributed 9.8 GB, mostly in both directions.',
        category: 'Streaming',
        severity: 'info',
        volumeBytes: Math.round(9.8 * GB),
        confidence: 'estimated',
        control: 'Data Saver: not limited',
      },
      {
        ratio: 0.56,
        appId: 'unknown',
        title: 'Unclassified background upload',
        evidence: '4.1 GB uploaded during working hours by a service that could not be identified.',
        category: 'Upload',
        severity: 'warning',
        volumeBytes: Math.round(4.1 * GB),
        confidence: 'unknown',
        control: 'No rule matched',
      },
      {
        ratio: 0.69,
        appId: 'dropbox',
        title: 'Dropbox sync stopped by a rule',
        evidence: 'A stored block rule limited the sync to 3.2 GB over the month.',
        category: 'Policy',
        severity: 'warning',
        volumeBytes: Math.round(3.2 * GB),
        confidence: 'high',
        control: 'Blocked by rule',
      },
      {
        ratio: 0.81,
        appId: 'unknown',
        title: 'Unattributed HTTPS transfer',
        destination: 'Multiple unresolved destinations',
        evidence: '8.4 GB had no process match; the largest unexplained total this month.',
        category: 'Unattributed',
        severity: 'warning',
        volumeBytes: Math.round(8.4 * GB),
        confidence: 'unknown',
        control: 'No rule matched',
      },
      {
        ratio: 0.93,
        appId: 'steam',
        title: 'Steam downloaded a new release',
        evidence: '16.8 GB arrived in a two-hour burst; the busiest interval in the last week.',
        category: 'Update',
        severity: 'info',
        volumeBytes: Math.round(16.8 * GB),
        confidence: 'high',
        control: 'Data Saver: not limited',
      },
    ],
  },
];

function noise(index, seed) {
  const value = Math.sin((index + 1) * (12.9898 + seed)) * 43758.5453;
  return value - Math.floor(value);
}

function hourCurve(hour) {
  const morning = Math.exp(-((hour - 9.5) ** 2) / 10);
  const evening = Math.exp(-((hour - 20.25) ** 2) / 12);
  const awake = hour < 6 ? 0.18 + hour * 0.04 : 1;
  return (0.28 + 0.8 * morning + 1.15 * evening) * awake;
}

function spikeFactor(definition, ratio) {
  const distance = ratio - definition.spikeAt;
  return 1
    + definition.spikeStrength
      * Math.exp(-(distance ** 2) / (2 * definition.spikeSpread ** 2));
}

/**
 * Distributes an integer total over weights without losing a byte. The largest
 * fractional shares absorb the remainder, so the returned values always sum to
 * the input total.
 */
function allocate(total, weights) {
  const sum = weights.reduce((accumulator, weight) => accumulator + weight, 0);
  if (!(sum > 0) || !(total > 0)) return weights.map(() => 0);

  const exact = weights.map((weight) => (weight / sum) * total);
  const values = exact.map((value) => Math.floor(value));
  const assigned = values.reduce((accumulator, value) => accumulator + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction);

  for (let index = 0; index < total - assigned; index += 1) {
    values[order[index % order.length].index] += 1;
  }

  return values;
}

function alignedEnd(now, stepMs) {
  const date = new Date(now);
  const millisecondsIntoDay = (
    date.getHours() * 60 * 60 * 1000
    + date.getMinutes() * 60 * 1000
    + date.getSeconds() * 1000
    + date.getMilliseconds()
  );
  return now - (millisecondsIntoDay % stepMs);
}

function buildBuckets(definition, now) {
  if (definition.id === 'month') {
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    return Array.from({ length: definition.bucketCount }, (_, index) => {
      const startDate = new Date(todayStart);
      startDate.setDate(startDate.getDate() - (definition.bucketCount - 1 - index));
      const end = index === definition.bucketCount - 1
        ? now
        : new Date(startDate.getTime() + 24 * HOUR).getTime();
      return { index, start: startDate.getTime(), end };
    });
  }

  const end = alignedEnd(now, definition.bucketMs);
  const start = end - definition.bucketCount * definition.bucketMs;

  return Array.from({ length: definition.bucketCount }, (_, index) => ({
    index,
    start: start + index * definition.bucketMs,
    end: start + (index + 1) * definition.bucketMs,
  }));
}

function buildBucketWeights(definition, buckets) {
  const count = buckets.length;

  return buckets.map((bucket, index) => {
    const date = new Date(bucket.start);
    const ratio = count <= 1 ? 0 : index / (count - 1);
    const weekend = date.getDay() === 0 || date.getDay() === 6;

    let base;
    if (definition.id === 'month') {
      base = (weekend ? 1.18 : 0.94)
        * (0.72 + 0.56 * noise(index, definition.seed));
    } else if (definition.id === 'week') {
      base = hourCurve(date.getHours())
        * (weekend ? 1.14 : 1)
        * (0.78 + 0.44 * noise(index, definition.seed));
    } else {
      base = hourCurve(date.getHours())
        * (0.72 + 0.56 * noise(index, definition.seed));
    }

    return base * spikeFactor(definition, ratio);
  });
}

function buildApps(definition) {
  const downWeights = APP_CATALOG.map((app) => app.mix[definition.id].down);
  const upWeights = APP_CATALOG.map((app) => app.mix[definition.id].up);
  const downValues = allocate(definition.totalDown, downWeights);
  const upValues = allocate(definition.totalUp, upWeights);

  return APP_CATALOG
    .map((app, index) => {
      const { mix, ...identity } = app;
      const tier = ATTRIBUTION_TIER[app.attribution] || 'unresolved';
      return {
        ...identity,
        tier,
        tierLabel: TIER_LABELS[tier],
        state: APP_STATES[app.id] || 'Not recorded',
        downBytes: downValues[index],
        upBytes: upValues[index],
        totalBytes: downValues[index] + upValues[index],
      };
    })
    .sort((left, right) => right.totalBytes - left.totalBytes);
}

function buildEvents(definition, buckets) {
  const count = buckets.length;

  const events = definition.events.map((specification, index) => {
    const bucketIndex = Math.min(
      count - 1,
      Math.max(0, Math.round(specification.ratio * (count - 1))),
    );
    const bucket = buckets[bucketIndex];
    const within = 0.28 + 0.45 * noise(index, definition.seed + 3);
    const at = Math.round(bucket.start + within * (bucket.end - bucket.start));
    const app = APP_BY_ID.get(specification.appId) || APP_BY_ID.get('unknown');
    const tier = CONFIDENCE_TIER[specification.confidence] || 'unresolved';

    return {
      id: `${definition.id}-event-${index}`,
      at,
      bucketIndex,
      title: specification.title,
      evidence: specification.evidence,
      category: specification.category,
      severity: specification.severity,
      volumeBytes: specification.volumeBytes,
      confidence: specification.confidence,
      tier,
      tierLabel: TIER_LABELS[tier],
      limitation: TIER_LIMITATIONS[tier],
      destination: specification.destination || APP_DESTINATIONS[app.id] || 'Not recorded',
      state: APP_STATES[app.id] || 'Not recorded',
      control: specification.control,
      app: {
        id: app.id,
        name: app.name,
        kind: app.kind,
        initials: app.initials,
        tint: app.tint,
      },
    };
  });

  events.sort((left, right) => right.at - left.at);
  return events;
}

function buildPeriod(definition, now) {
  const buckets = buildBuckets(definition, now);
  const weights = buildBucketWeights(definition, buckets);
  const downValues = allocate(definition.totalDown, weights);
  const upValues = allocate(
    definition.totalUp,
    weights.map((weight, index) => weight * (0.55 + 0.9 * noise(index, definition.seed + 7))),
  );

  buckets.forEach((bucket, index) => {
    bucket.downBytes = downValues[index];
    bucket.upBytes = upValues[index];
    bucket.totalBytes = downValues[index] + upValues[index];
    bucket.eventIds = [];
  });

  const events = buildEvents(definition, buckets);
  for (const event of events) {
    buckets[event.bucketIndex].eventIds.push(event.id);
  }

  const apps = buildApps(definition);
  const totals = {
    downBytes: downValues.reduce((accumulator, value) => accumulator + value, 0),
    upBytes: upValues.reduce((accumulator, value) => accumulator + value, 0),
  };

  let peakIndex = 0;
  for (let index = 1; index < buckets.length; index += 1) {
    if (buckets[index].totalBytes > buckets[peakIndex].totalBytes) peakIndex = index;
  }

  const scale = PREVIOUS_SCALE[definition.id] ?? 1;
  const previous = {
    downBytes: Math.round(totals.downBytes * scale),
    upBytes: Math.round(totals.upBytes * scale),
  };
  previous.totalBytes = previous.downBytes + previous.upBytes;

  const periodTotals = {
    ...totals,
    totalBytes: totals.downBytes + totals.upBytes,
  };

  return {
    id: definition.id,
    label: definition.label,
    resolution: definition.resolution,
    bucketLabel: definition.bucketLabel,
    start: buckets[0].start,
    end: buckets[buckets.length - 1].end,
    buckets,
    apps,
    events,
    peakIndex,
    totals: periodTotals,
    previous,
    previousLabel: PREVIOUS_LABEL[definition.id] || 'previous period',
    changePercent:
      previous.totalBytes > 0
        ? ((periodTotals.totalBytes - previous.totalBytes) / previous.totalBytes) * 100
        : 0,
  };
}

const NOW = Date.now();
const BUILT_PERIODS = new Map(
  PERIOD_DEFINITIONS.map((definition) => [definition.id, buildPeriod(definition, NOW)]),
);

export const TRAFFIC_PERIODS = PERIOD_DEFINITIONS.map((definition) => ({
  id: definition.id,
  label: definition.label,
  resolution: definition.resolution,
}));

export const DEFAULT_TRAFFIC_PERIOD = 'day';

export function getTrafficHistory(periodId) {
  return BUILT_PERIODS.get(periodId) || BUILT_PERIODS.get(DEFAULT_TRAFFIC_PERIOD);
}

/**
 * Re-splits one bucket by the period's app mix. This is how the mock models a
 * focused interval; the rows are estimates, and the page says so.
 */
export function focusBreakdown(period, bucketIndex) {
  const bucket = period?.buckets?.[bucketIndex];
  if (!bucket) return null;

  const downValues = allocate(bucket.downBytes, period.apps.map((app) => app.downBytes));
  const upValues = allocate(bucket.upBytes, period.apps.map((app) => app.upBytes));
  const apps = period.apps
    .map((app, index) => ({
      ...app,
      downBytes: downValues[index],
      upBytes: upValues[index],
      totalBytes: downValues[index] + upValues[index],
      estimated: true,
    }))
    .sort((left, right) => right.totalBytes - left.totalBytes);

  return {
    bucket,
    apps,
    totals: {
      downBytes: bucket.downBytes,
      upBytes: bucket.upBytes,
      totalBytes: bucket.totalBytes,
    },
  };
}
