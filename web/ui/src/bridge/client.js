/**
 * Client for the native JSON message bridge (src/ui/webview2/webuibridge.h).
 *
 * Requests: { id, method, params } -> replies: { id, ok, result | error }.
 * Ids are correlated locally, so several requests can be in flight and a reply
 * that arrives out of order still resolves the right promise.
 *
 * Pushed events arrive on the same transport without an `id`:
 *   { event: "datasaver.notice", payload: { ... } }
 * A surface subscribes with `onEvent()`; nothing is replayed, so an event that
 * arrives while no page is open is simply not shown.
 *
 * A Data Saver notice payload may also carry `evidence`, the same summary the
 * Inspect action returns. It is optional: an older native build omits the key,
 * and the page then reads the evidence once through Inspect instead.
 *
 * Outside the desktop app (a plain browser, the Node test harness) there is no
 * transport; `isAvailable()` reports that and every request rejects instead of
 * hanging.
 */

let nextId = 1;
const pending = new Map();
const eventHandlers = new Set();
let listenerInstalled = false;

function webview() {
  if (typeof window === 'undefined') return null;
  return window.chrome && window.chrome.webview ? window.chrome.webview : null;
}

function ensureListener() {
  if (listenerInstalled) return;
  const transport = webview();
  if (!transport) return;

  transport.addEventListener('message', (event) => {
    const message = event.data;
    if (!message) return;

    // A push has an event name and no id; a reply always has an id.
    if (message.event) {
      for (const handler of Array.from(eventHandlers)) {
        try {
          handler(message.event, message.payload);
        } catch (error) {
          console.error(`Bridge event "${message.event}" handler failed.`, error);
        }
      }
      return;
    }

    if (message.id === undefined || message.id === null) return;

    const entry = pending.get(message.id);
    if (!entry) return;

    pending.delete(message.id);
    clearTimeout(entry.timer);

    if (message.ok) {
      entry.resolve(message.result);
    } else {
      const error = new Error(
        (message.error && message.error.message) || 'The bridge rejected the request.',
      );
      error.code = (message.error && message.error.code) || 'unknown_error';
      entry.reject(error);
    }
  });

  listenerInstalled = true;
}

export function isAvailable() {
  return Boolean(webview());
}

/**
 * Subscribes to pushed events. Returns an unsubscribe function, so a component
 * effect can clean up when it unmounts.
 */
export function onEvent(handler) {
  ensureListener();
  eventHandlers.add(handler);
  return () => {
    eventHandlers.delete(handler);
  };
}

export function request(method, params = {}, options = {}) {
  const transport = webview();
  if (!transport) {
    return Promise.reject(new Error('The Oasis bridge is only available in the desktop app.'));
  }

  ensureListener();

  const id = nextId++;
  const timeoutMs = options.timeoutMs === undefined ? 10000 : options.timeoutMs;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Bridge request "${method}" timed out after ${timeoutMs} ms.`));
    }, timeoutMs);

    pending.set(id, { resolve, reject, timer });
    transport.postMessage({ id, method, params });
  });
}

export function getAppStatus() {
  return request('app.status');
}

export function getDataSaverStatus() {
  return request('datasaver.status');
}

/**
 * One application's identity and observed sockets. The native side resolves the
 * pid against its live model; a row that is not running is looked up by
 * executable name instead.
 */
export function getApplicationDetail({ executable, pid } = {}) {
  const params = {};
  if (executable) params.executable = executable;
  if (pid) params.pid = pid;
  return request('applications.detail', params);
}

/**
 * Read-only Rules page feed: stored app-path policies with their activation
 * and verification state. It has no matching write method in this bridge.
 */
export function getRulesStatus() {
  return request('rules.status', {}, { timeoutMs: 30000 });
}

/**
 * Applies one application rule (allow or block) through the native
 * confirmation flow. The native side may show a confirmation dialog and may
 * refuse the change; `result.applied` reports whether it took effect.
 */
export function applyApplicationRule({ executable, pid, name, rule } = {}) {
  const params = { rule };
  if (executable) params.executable = executable;
  if (pid) params.pid = pid;
  if (name) params.name = name;
  return request('applications.rule', params, { timeoutMs: 120000 });
}

export function getTrafficHistory(period) {
  // The history read walks the retained series and the event feed; give it a
  // wider window than a one-shot UI read, but keep the page's fallback quick.
  return request('traffic.history', { period }, { timeoutMs: 15000 });
}

export function getApplicationsStatus(from, to) {
  // The native side reads a missing range as today; sending explicit
  // "undefined" keys instead would fail its string validation. The status
  // payload reads the process model and the activity store, so it gets a wider
  // window than a command; the page shows labelled preview rows while it waits.
  const params = {};
  if (from && to) {
    params.from = from;
    params.to = to;
  }
  return request('applications.status', params, { timeoutMs: 30000 });
}

/**
 * Requests one of the two contract modes. The native side rejects anything
 * that is not `"off"` or `"enforce"`, persists the change, withdraws automatic
 * controls when leaving Enforce, and answers with the refreshed status.
 */
export function setDataSaverMode(mode) {
  return request('datasaver.mode.set', { mode });
}

/**
 * Applies one action of a delivered Data Saver notice. `action` is the token the
 * notice carried (allow_once, always_allow, inspect); Always Allow additionally
 * needs `confirmed: true`, which is the user's explicit confirmation.
 */
export function performNoticeAction(key, action, options = {}) {
  return request('datasaver.notice.action', {
    key,
    action,
    confirmed: Boolean(options.confirmed),
  });
}

/** Reads the persisted Data Saver resolution history, newest first. */
export function getResolutionHistory() {
  return request('datasaver.resolution.list');
}

/** Records one issue as resolved in the native resolution history. */
export function markResolution(entry = {}) {
  return request('datasaver.resolution.mark', {
    key: entry.key || '',
    identityId: entry.identityId || '',
    executable: entry.executable || '',
    domain: entry.domain || '',
    title: entry.title || '',
    detail: entry.detail || '',
  });
}

/** Reopens one resolved issue by removing it from the history. */
export function reopenResolution(key) {
  return request('datasaver.resolution.undo', { key: key || '' });
}
