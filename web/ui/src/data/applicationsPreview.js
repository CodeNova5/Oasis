/**
 * Sample rows for the Applications preview page.
 *
 * The page reads the native `applications.status` feed and uses these rows only
 * when that feed is unavailable, where the UI labels them as sample data. The
 * shape mirrors what the native snapshot/detail path supplies (`name`, `path`,
 * `publisher`, `pid`, activity bytes, live rates, connections, destinations,
 * covering policies), so the fallback renders through the same markup.
 *
 * The population is "observed + policy-covered": every row was seen in this
 * session, or is listed because a rule covers it (Slack below).
 */

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

function makeHistory(downBps, upBps, seed) {
  const now = Date.now();

  return Array.from({ length: 60 }, (_, index) => {
    const noise = (offset) => {
      const value = Math.sin((index + offset + seed) * 12.9898) * 43758.5453;
      return value - Math.floor(value);
    };
    const progress = index / 59;

    return {
      time: now - (59 - index) * 1000,
      downBps: Math.max(
        0,
        Math.round(
          downBps * (0.55 + 0.35 * Math.sin(progress * Math.PI * 2 + seed) + noise(0) * 0.2),
        ),
      ),
      upBps: Math.max(
        0,
        Math.round(
          upBps * (0.6 + 0.3 * Math.cos(progress * Math.PI * 2 + seed) + noise(17) * 0.2),
        ),
      ),
    };
  });
}

function makeApplication(config) {
  const history = makeHistory(config.downBps, config.upBps, config.seed);
  const last = history[history.length - 1];

  return {
    ...config,
    totalBytes: config.downloadedBytes + config.uploadedBytes,
    history,
    current: { downBps: last.downBps, upBps: last.upBps },
  };
}

const APPLICATIONS = [
  makeApplication({
    id: 'steam',
    name: 'Steam',
    executable: 'steam.exe',
    initials: 'ST',
    tint: '#1b6dc1',
    publisher: 'Valve Corporation',
    version: '2.10.91.91',
    path: 'C:\\Program Files (x86)\\Steam\\steam.exe',
    observed: true,
    state: 'active',
    rule: 'allow',
    seed: 0.8,
    downBps: 11.4 * MB,
    upBps: 220 * KB,
    downloadedBytes: 6.42 * GB,
    uploadedBytes: 84 * MB,
    connectionCount: 9,
    remoteAddressCount: 4,
    installedAt: '2024-03-12',
    endpoints: [
      { host: 'cdn.steamcontent.com', address: '23.45.78.12', protocol: 'HTTPS', downBps: 9.8 * MB, upBps: 4 * KB, bytes: 5.2 * GB },
      { host: 'api.steampowered.com', address: '104.21.44.9', protocol: 'HTTPS', downBps: 240 * KB, upBps: 180 * KB, bytes: 42 * MB },
      { host: 'store.steampowered.com', address: '104.21.44.10', protocol: 'HTTPS', downBps: 810 * KB, upBps: 18 * KB, bytes: 380 * MB },
    ],
    connections: [
      { host: 'cdn.steamcontent.com', address: '23.45.78.12', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 9.8 * MB, upBps: 4 * KB, lastSeen: 'Now' },
      { host: 'cdn.steamcontent.com', address: '23.45.78.18', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 1.2 * MB, upBps: 2 * KB, lastSeen: 'Now' },
      { host: 'api.steampowered.com', address: '104.21.44.9', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 240 * KB, upBps: 180 * KB, lastSeen: '1s ago' },
      { host: 'store.steampowered.com', address: '104.21.44.10', port: 443, protocol: 'HTTPS', state: 'Idle', downBps: 0, upBps: 0, lastSeen: '34s ago' },
    ],
    policies: [
      { id: 'pin_5f31c2a4', label: 'Pinned allow', scope: 'Path', detail: 'Always allow matches steam.exe path-wide.', matched: 'Matched 2s ago' },
      { id: 'fw_allow_steam', label: 'Firewall allow', scope: 'Application', detail: 'Outbound TCP 443 is permitted for this executable.', matched: 'In effect' },
    ],
    events: [
      { when: '2s ago', action: 'allow', title: 'Pinned allow rule matched', detail: 'cdn.steamcontent.com · download · content update' },
      { when: '3m ago', action: 'observe', title: 'Milestone crossed', detail: '6 GiB downloaded this session; no limit applied.' },
      { when: '18m ago', action: 'allow', title: 'Firewall allow evaluated', detail: 'Outbound connection to 23.45.78.12:443 permitted.' },
    ],
  }),
  makeApplication({
    id: 'chrome',
    name: 'Google Chrome',
    executable: 'chrome.exe',
    initials: 'CH',
    tint: '#2a7f62',
    publisher: 'Google LLC',
    version: '131.0.6778.86',
    path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    observed: true,
    state: 'active',
    rule: 'allow',
    seed: 2.1,
    downBps: 2.1 * MB,
    upBps: 340 * KB,
    downloadedBytes: 1.86 * GB,
    uploadedBytes: 214 * MB,
    connectionCount: 18,
    remoteAddressCount: 7,
    installedAt: '2024-01-08',
    endpoints: [
      { host: 'meet.google.com', address: '142.250.72.14', protocol: 'QUIC', downBps: 1.2 * MB, upBps: 280 * KB, bytes: 380 * MB },
      { host: 'www.youtube.com', address: '142.250.190.78', protocol: 'QUIC', downBps: 620 * KB, upBps: 40 * KB, bytes: 640 * MB },
      { host: 'github.com', address: '140.82.114.4', protocol: 'HTTPS', downBps: 90 * KB, upBps: 14 * KB, bytes: 120 * MB },
      { host: 'fonts.gstatic.com', address: '142.250.72.99', protocol: 'HTTPS', downBps: 24 * KB, upBps: 2 * KB, bytes: 38 * MB },
    ],
    connections: [
      { host: 'meet.google.com', address: '142.250.72.14', port: 443, protocol: 'QUIC', state: 'Established', downBps: 1.2 * MB, upBps: 280 * KB, lastSeen: 'Now' },
      { host: 'www.youtube.com', address: '142.250.190.78', port: 443, protocol: 'QUIC', state: 'Established', downBps: 620 * KB, upBps: 40 * KB, lastSeen: 'Now' },
      { host: 'github.com', address: '140.82.114.4', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 90 * KB, upBps: 14 * KB, lastSeen: '2s ago' },
      { host: 'fonts.gstatic.com', address: '142.250.72.99', port: 443, protocol: 'HTTPS', state: 'Idle', downBps: 0, upBps: 0, lastSeen: '49s ago' },
    ],
    policies: [
      { id: 'pin_8a44d110', label: 'Pinned allow', scope: 'Path', detail: 'Always allow matches chrome.exe path-wide.', matched: 'Matched 1s ago' },
    ],
    events: [
      { when: '1s ago', action: 'allow', title: 'Pinned allow rule matched', detail: 'meet.google.com · both directions · video call' },
      { when: '6m ago', action: 'observe', title: 'Foreground activity classified', detail: 'Interactive browsing; Data Saver left the flow unshaped.' },
      { when: '22m ago', action: 'allow', title: 'Session override expired', detail: 'One-off allowance ended; the pinned rule now covers this app.' },
    ],
  }),
  makeApplication({
    id: 'windows-update',
    name: 'Windows Update',
    executable: 'TiWorker.exe',
    initials: 'WU',
    tint: '#7a5af8',
    publisher: 'Microsoft Corporation',
    version: '10.0.26100.2454',
    path: 'C:\\Windows\\WinSxS\\amd64_microsoft-windows-servicingstack\\TiWorker.exe',
    observed: true,
    state: 'active',
    rule: 'ask',
    seed: 3.7,
    downBps: 5.8 * MB,
    upBps: 96 * KB,
    downloadedBytes: 1.24 * GB,
    uploadedBytes: 38 * MB,
    connectionCount: 4,
    remoteAddressCount: 2,
    installedAt: '2024-11-12',
    endpoints: [
      { host: 'download.windowsupdate.com', address: '13.107.4.50', protocol: 'HTTPS', downBps: 4.9 * MB, upBps: 12 * KB, bytes: 1.1 * GB },
      { host: 'catalog.update.microsoft.com', address: '13.107.4.51', protocol: 'HTTPS', downBps: 120 * KB, upBps: 8 * KB, bytes: 96 * MB },
    ],
    connections: [
      { host: 'download.windowsupdate.com', address: '13.107.4.50', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 4.9 * MB, upBps: 12 * KB, lastSeen: 'Now' },
      { host: 'download.windowsupdate.com', address: '13.107.4.88', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 780 * KB, upBps: 4 * KB, lastSeen: 'Now' },
      { host: 'catalog.update.microsoft.com', address: '13.107.4.51', port: 443, protocol: 'HTTPS', state: 'Idle', downBps: 0, upBps: 0, lastSeen: '41s ago' },
    ],
    policies: [
      { id: 'ask_2b7e991c', label: 'Ask before limiting', scope: 'Path', detail: 'Advisory policy covers servicing traffic; a notice precedes any limit.', matched: 'Matched 1s ago' },
    ],
    events: [
      { when: '1s ago', action: 'ask', title: 'Ask policy matched', detail: 'download.windowsupdate.com · background update · notice queued.' },
      { when: '4m ago', action: 'observe', title: 'Sustained transfer detected', detail: '5.8 MB/s average over the last minute.' },
    ],
  }),
  makeApplication({
    id: 'onedrive',
    name: 'OneDrive',
    executable: 'OneDrive.exe',
    initials: 'OD',
    tint: '#0b6fa4',
    publisher: 'Microsoft Corporation',
    version: '24.211.1020.0003',
    path: 'C:\\Users\\User\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe',
    observed: true,
    state: 'active',
    rule: 'none',
    seed: 4.2,
    downBps: 480 * KB,
    upBps: 1.6 * MB,
    downloadedBytes: 486 * MB,
    uploadedBytes: 712 * MB,
    connectionCount: 7,
    remoteAddressCount: 3,
    installedAt: '2023-09-20',
    endpoints: [
      { host: 'graph.microsoft.com', address: '20.190.151.7', protocol: 'HTTPS', downBps: 420 * KB, upBps: 1.4 * MB, bytes: 1.1 * GB },
      { host: 'onedrive.live.com', address: '13.107.42.12', protocol: 'HTTPS', downBps: 60 * KB, upBps: 180 * KB, bytes: 90 * MB },
    ],
    connections: [
      { host: 'graph.microsoft.com', address: '20.190.151.7', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 420 * KB, upBps: 1.4 * MB, lastSeen: 'Now' },
      { host: 'onedrive.live.com', address: '13.107.42.12', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 60 * KB, upBps: 180 * KB, lastSeen: '3s ago' },
      { host: 'graph.microsoft.com', address: '20.190.151.9', port: 443, protocol: 'HTTPS', state: 'Idle', downBps: 0, upBps: 0, lastSeen: '58s ago' },
    ],
    policies: [],
    events: [
      { when: '3s ago', action: 'observe', title: 'Upload-heavy traffic observed', detail: '1.6 MB/s to graph.microsoft.com; no rule covers this app.' },
      { when: '9m ago', action: 'observe', title: 'Background profile detected', detail: 'Sync client running without a foreground window.' },
    ],
  }),
  makeApplication({
    id: 'spotify',
    name: 'Spotify',
    executable: 'Spotify.exe',
    initials: 'SP',
    tint: '#0f7b0f',
    publisher: 'Spotify AB',
    version: '1.2.52.442',
    path: 'C:\\Users\\User\\AppData\\Roaming\\Spotify\\Spotify.exe',
    observed: true,
    state: 'active',
    rule: 'ask',
    seed: 5.5,
    downBps: 192 * KB,
    upBps: 24 * KB,
    downloadedBytes: 342 * MB,
    uploadedBytes: 12 * MB,
    connectionCount: 3,
    remoteAddressCount: 2,
    installedAt: '2024-06-02',
    endpoints: [
      { host: 'audio-fa.scdn.co', address: '35.186.224.25', protocol: 'HTTPS', downBps: 180 * KB, upBps: 8 * KB, bytes: 320 * MB },
      { host: 'spclient.wg.spotify.com', address: '35.186.224.30', protocol: 'HTTPS', downBps: 12 * KB, upBps: 16 * KB, bytes: 22 * MB },
    ],
    connections: [
      { host: 'audio-fa.scdn.co', address: '35.186.224.25', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 180 * KB, upBps: 8 * KB, lastSeen: 'Now' },
      { host: 'spclient.wg.spotify.com', address: '35.186.224.30', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 12 * KB, upBps: 16 * KB, lastSeen: '4s ago' },
    ],
    policies: [
      { id: 'ask_7cd201fa', label: 'Ask before limiting', scope: 'Path', detail: 'Advisory policy covers streaming traffic; a notice precedes any limit.', matched: 'Matched 5s ago' },
    ],
    events: [
      { when: '5s ago', action: 'ask', title: 'Ask policy matched', detail: 'audio-fa.scdn.co · download · media stream.' },
      { when: '12m ago', action: 'observe', title: 'Foreground media detected', detail: 'Interactive audio playback; no shape applied.' },
    ],
  }),
  makeApplication({
    id: 'teams',
    name: 'Microsoft Teams',
    executable: 'ms-teams.exe',
    initials: 'TM',
    tint: '#5b5fc7',
    publisher: 'Microsoft Corporation',
    version: '24215.1007.3082.1590',
    path: 'C:\\Program Files\\WindowsApps\\MSTeams_24215.1007.3082.1590_x64__8wekyb3d8bbwe\\ms-teams.exe',
    observed: true,
    state: 'idle',
    rule: 'allow',
    seed: 6.1,
    downBps: 0,
    upBps: 0,
    downloadedBytes: 264 * MB,
    uploadedBytes: 88 * MB,
    connectionCount: 6,
    remoteAddressCount: 4,
    installedAt: '2024-08-15',
    endpoints: [
      { host: 'teams.microsoft.com', address: '52.113.194.132', protocol: 'HTTPS', downBps: 0, upBps: 0, bytes: 240 * MB },
      { host: 'statics.teams.cdn.office.net', address: '13.107.246.40', protocol: 'HTTPS', downBps: 0, upBps: 0, bytes: 72 * MB },
    ],
    connections: [
      { host: 'teams.microsoft.com', address: '52.113.194.132', port: 443, protocol: 'HTTPS', state: 'Idle', downBps: 0, upBps: 0, lastSeen: '2m ago' },
      { host: 'statics.teams.cdn.office.net', address: '13.107.246.40', port: 443, protocol: 'HTTPS', state: 'Idle', downBps: 0, upBps: 0, lastSeen: '4m ago' },
    ],
    policies: [
      { id: 'pin_c91e70ab', label: 'Pinned allow', scope: 'Path', detail: 'Always allow matches ms-teams.exe path-wide.', matched: 'Last matched 2m ago' },
    ],
    events: [
      { when: '2m ago', action: 'allow', title: 'Pinned allow rule matched', detail: 'teams.microsoft.com · both directions · call ended.' },
      { when: '38m ago', action: 'observe', title: 'Application went idle', detail: 'No throughput for 2 minutes; connections retained.' },
    ],
  }),
  makeApplication({
    id: 'dropbox',
    name: 'Dropbox',
    executable: 'Dropbox.exe',
    initials: 'DB',
    tint: '#c42b1c',
    publisher: 'Dropbox, Inc.',
    version: '218.4.4758',
    path: 'C:\\Program Files (x86)\\Dropbox\\Client\\Dropbox.exe',
    observed: true,
    state: 'blocked',
    rule: 'block',
    seed: 7.3,
    downBps: 0,
    upBps: 0,
    downloadedBytes: 74 * MB,
    uploadedBytes: 8 * MB,
    connectionCount: 2,
    remoteAddressCount: 1,
    installedAt: '2022-11-30',
    endpoints: [
      { host: 'dl.dropboxusercontent.com', address: '162.125.4.4', protocol: 'HTTPS', downBps: 0, upBps: 0, bytes: 82 * MB },
    ],
    connections: [
      { host: 'dl.dropboxusercontent.com', address: '162.125.4.4', port: 443, protocol: 'HTTPS', state: 'Blocked', downBps: 0, upBps: 0, lastSeen: '6m ago' },
    ],
    policies: [
      { id: 'fw_block_dropbox', label: 'Firewall block', scope: 'Path', detail: 'Path-wide firewall block applied from the Applications page.', matched: 'In effect' },
    ],
    events: [
      { when: '6m ago', action: 'block', title: 'Firewall block applied', detail: 'Outbound traffic for Dropbox.exe is dropped path-wide.' },
      { when: '6m ago', action: 'observe', title: 'Blocked connection attempt', detail: 'dl.dropboxusercontent.com:443 · 0 B transferred.' },
    ],
  }),
  makeApplication({
    id: 'backup-agent',
    name: 'Backup Agent',
    executable: 'backup-agent.exe',
    initials: 'BA',
    tint: '#9d5d00',
    publisher: 'Contoso Systems',
    version: '4.8.2',
    path: 'C:\\Program Files\\Contoso\\Backup Agent\\backup-agent.exe',
    observed: true,
    state: 'active',
    rule: 'ask',
    seed: 8.4,
    downBps: 40 * KB,
    upBps: 3.2 * MB,
    downloadedBytes: 118 * MB,
    uploadedBytes: 1.9 * GB,
    connectionCount: 2,
    remoteAddressCount: 1,
    installedAt: '2023-02-17',
    endpoints: [
      { host: 'storage.backup.example', address: '203.0.113.24', protocol: 'HTTPS', downBps: 32 * KB, upBps: 3.1 * MB, bytes: 1.8 * GB },
      { host: 'api.backup.example', address: '203.0.113.25', protocol: 'HTTPS', downBps: 8 * KB, upBps: 90 * KB, bytes: 218 * MB },
    ],
    connections: [
      { host: 'storage.backup.example', address: '203.0.113.24', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 32 * KB, upBps: 3.1 * MB, lastSeen: 'Now' },
      { host: 'api.backup.example', address: '203.0.113.25', port: 443, protocol: 'HTTPS', state: 'Established', downBps: 8 * KB, upBps: 90 * KB, lastSeen: '8s ago' },
    ],
    policies: [
      { id: 'ask_44b1e0d7', label: 'Ask before limiting', scope: 'Path', detail: 'Advisory policy covers backup uploads; a notice precedes any limit.', matched: 'Matched 8s ago' },
    ],
    events: [
      { when: '8s ago', action: 'ask', title: 'Ask policy matched', detail: 'storage.backup.example · upload · nightly backup.' },
      { when: '11m ago', action: 'observe', title: 'Upload-heavy traffic observed', detail: '3.2 MB/s sustained for 10 minutes.' },
    ],
  }),
  makeApplication({
    id: 'slack',
    name: 'Slack',
    executable: 'slack.exe',
    initials: 'SL',
    tint: '#611f69',
    publisher: 'Slack Technologies',
    version: '4.41.98',
    path: 'C:\\Users\\User\\AppData\\Local\\Slack\\slack.exe',
    observed: false,
    state: 'stopped',
    rule: 'allow',
    seed: 9.6,
    downBps: 0,
    upBps: 0,
    downloadedBytes: 0,
    uploadedBytes: 0,
    connectionCount: 0,
    remoteAddressCount: 0,
    installedAt: '2024-04-04',
    endpoints: [],
    connections: [],
    policies: [
      { id: 'pin_e12ab904', label: 'Pinned allow', scope: 'Path', detail: 'Always allow matches slack.exe path-wide.', matched: 'Not matched this session' },
    ],
    events: [
      { when: 'Policy', action: 'allow', title: 'Covered by a pinned rule', detail: 'No traffic this session. The application is listed because a rule covers it.' },
    ],
  }),
];

// The detail page shows each row's share of the whole list, so the total travels
// with the rows instead of being recomputed from one fixed source.
const SESSION_TOTAL_BYTES = APPLICATIONS.reduce(
  (total, application) => total + application.totalBytes,
  0,
);

export const PREVIEW_APPLICATIONS = APPLICATIONS.map((application) => ({
  ...application,
  sessionTotalBytes: SESSION_TOTAL_BYTES,
}));
