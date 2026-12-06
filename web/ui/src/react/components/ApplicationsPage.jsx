import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { TrafficChart } from "./TrafficChart.jsx";
import { PREVIEW_APPLICATIONS } from "../../data/applicationsPreview.js";
import {
  applyApplicationRule,
  getApplicationDetail,
  getApplicationsStatus,
  isAvailable,
  request,
} from "../../bridge/client.js";
import { formatBytes, formatBytesString, formatRate } from "../../utils/formatters.js";

/**
 * Read-only Applications page.
 *
 * The list polls the native `applications.status` feed: observed applications
 * plus the names the activity store recorded for today, with live rates and a
 * rolling per-application window. Opening a row reads `applications.detail` for
 * its identity, observed sockets, and the audit records that name the
 * application, and keeps following the rates. Sample rows are a labelled
 * preview: they fill the page while the first native answer is pending, and
 * stay as the fallback when the bridge is absent or the first request fails.
 * Rule controls stay disabled until they are connected to the native
 * confirmation flow.
 */

// The list and detail subpage poll the status feed every two seconds, so a
// 30-point window covers the minute the detail chart labels.
const FEED_POLL_MS = 2000;
const HISTORY_LENGTH = 30;

const PALETTE = [
  "#1b6dc1", "#2a7f62", "#7a5af8", "#0b6fa4", "#0f7b0f",
  "#5b5fc7", "#c42b1c", "#9d5d00", "#611f69",
];

// Preview rows carry session-shaped values, so the labels that name the period
// can tell them apart from the native today-based totals.
const PREVIEW_ROWS = PREVIEW_APPLICATIONS.map((application) => ({
  ...application,
  preview: true,
}));

// The native feed reports a display status, which is coarser than the states
// this page renders; blocked and not-running are never inferred from it.
const NATIVE_STATES = {
  Active: "active",
  System: "active",
  Background: "idle",
};

const RULE_LABELS = {
  allow: "Allow",
  ask: "Ask",
  block: "Block",
  none: "No rule",
};

const STATE_LABELS = {
  active: "Active",
  idle: "Idle",
  blocked: "Blocked",
  stopped: "Not running",
};

const EVENT_LABELS = {
  allow: "Allow",
  ask: "Ask",
  block: "Block",
  observe: "Observed",
};

const FILTERS = [
  { id: "all", label: "All" },
  { id: "observed", label: "Observed" },
  { id: "policy", label: "Policy covered" },
];

const COLUMNS = [
  { key: "name", label: "Application" },
  { key: "state", label: "Status" },
  { key: "rule", label: "Rule" },
  { key: "downBps", label: "Download", numeric: true },
  { key: "upBps", label: "Upload", numeric: true },
  { key: "totalBytes", label: "Data consumed", numeric: true },
];

const SORTABLE = new Set(["name", "downBps", "upBps", "totalBytes"]);

function ruleLabel(rule) {
  return RULE_LABELS[rule] || "No rule";
}

function isPolicyCovered(application) {
  return application.rule !== "none";
}

function matchesFilter(application, filter) {
  if (filter === "observed") return application.observed;
  if (filter === "policy") return isPolicyCovered(application);
  return true;
}

function sortValue(application, key) {
  if (key === "name") return application.name.toLocaleLowerCase();
  if (key === "downBps") return application.current.downBps;
  if (key === "upBps") return application.current.upBps;
  return application.totalBytes;
}

function initialsFrom(name) {
  const words = name.replace(/[^A-Za-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "??";
  if (words.length === 1) return words[0].slice(0, 2).toLocaleUpperCase();
  return `${words[0][0]}${words[1][0]}`.toLocaleUpperCase();
}

function tintFrom(key) {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1)
    hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

/**
 * Maps one `applications.status` row onto the shape this page renders. The feed
 * carries identity, live rates, and activity-store byte totals only, so the
 * detail fields (endpoints, policies, events, history) start empty and are
 * filled by the detail request later. Nullable byte totals mean the activity
 * store had no record for that application, not that it moved nothing.
 */
function fromNativeApplication(row, index) {
  const executable = String(row?.executable || row?.name || "").trim();
  const name = String(row?.name || executable || "Unknown application").trim();
  const id = (executable || `application-${index}`).toLocaleLowerCase();
  const downloadedBytes = Number.isFinite(row?.downloadedBytes) ? row.downloadedBytes : 0;
  const uploadedBytes = Number.isFinite(row?.uploadedBytes) ? row.uploadedBytes : 0;

  return {
    id,
    name,
    executable: executable || name,
    iconKey: String(row?.iconKey || executable || name || "").trim(),
    initials: initialsFrom(name),
    tint: tintFrom(id),
    publisher: "",
    version: "",
    path: "",
    pid: Number.isFinite(row?.pid) && row.pid > 0 ? row.pid : undefined,
    observed: true,
    state: NATIVE_STATES[row?.status] || (row?.active ? "active" : "idle"),
    rule: "none",
    current: {
      downBps: Number.isFinite(row?.downBps) ? row.downBps : 0,
      upBps: Number.isFinite(row?.upBps) ? row.upBps : 0,
    },
    downloadedBytes,
    uploadedBytes,
    totalBytes: downloadedBytes + uploadedBytes,
    preview: false,
    connectionCount: 0,
    remoteAddressCount: 0,
    history: [],
    endpoints: [],
    connections: [],
    policies: [],
    events: [],
  };
}

function formatEventWhen(value) {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "";

  const seconds = Math.max(0, Math.round((Date.now() - at.getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return at.toLocaleDateString();
}

/**
 * Maps the audit records attached to a native detail onto the timeline shape.
 * The native side supplies a truthful badge label and a tone token, so a policy
 * change is not shown as an allow or a block; `when` is derived from the
 * record's timestamp when the subpage renders.
 */
function parseNativeActivityEvents(events) {
  if (!Array.isArray(events)) return [];

  return events.map((event) => ({
    when: formatEventWhen(event.at),
    action: ["allow", "ask", "block", "observe"].includes(event.action)
      ? event.action
      : "observe",
    label: typeof event.label === "string" ? event.label : "",
    title: String(event.title || ""),
    detail: String(event.detail || ""),
  }));
}

function parseNativeConnections(connections) {
  if (!Array.isArray(connections)) return [];

  return connections.map((connection, index) => ({
    id: `${connection.address || "socket"}-${connection.port || 0}-${index}`,
    host: String(connection.host || ""),
    address: String(connection.address || ""),
    port: Number.isFinite(connection.port) ? connection.port : 0,
    protocol: String(connection.protocol || ""),
    downBps: Number.isFinite(connection.downBps) ? connection.downBps : 0,
    upBps: Number.isFinite(connection.upBps) ? connection.upBps : 0,
    bytes: Number.isFinite(connection.bytes) ? connection.bytes : 0,
  }));
}

/**
 * Maps the stored policies the native side matched to this application. The
 * scheduler's activation state is already resolved there, so an inactive or
 * expired policy is never presented as enforcing.
 */
function parseNativePolicies(policies) {
  if (!Array.isArray(policies)) return [];

  return policies.map((policy, index) => {
    const expires = policy.expiration ? String(policy.expiration).slice(0, 10) : "";
    const state = policy.inForce ? "In force" : String(policy.state || "Not in force");
    return {
      id: policy.id || `policy-${index}`,
      label: String(policy.summary || policy.id || "Stored policy"),
      scope: String(policy.scope || ""),
      detail: [policy.action, policy.direction].filter(Boolean).join(" · "),
      matched: expires ? `${state} · Expires ${expires}` : state,
    };
  });
}

function parseNativeEndpoints(endpoints) {
  if (!Array.isArray(endpoints)) return [];

  return endpoints.map((value, index) => {
    const [host, address] = String(value).split(" · ");
    return {
      id: `endpoint-${index}`,
      host: (host || "").trim(),
      address: (address || "").trim(),
      protocol: "",
      downBps: 0,
      upBps: 0,
      bytes: 0,
    };
  });
}

/**
 * The list row owns the byte totals (the activity store's range totals) and the
 * live rates; the detail request only replaces the identity, rule, and socket
 * fields the list does not carry. Keeping one source for bytes means the
 * detail's share-of-total stays on the same basis as the list bars.
 */
function withNativeDetail(application, detail) {
  if (!detail) return application;

  return {
    ...application,
    name: detail.displayName || detail.name || application.name,
    executable: detail.name || application.executable,
    publisher: detail.publisher || "",
    version: detail.version || "",
    path: detail.path || "",
    pid: detail.pid || application.pid,
    installedAt: detail.installedAt ? String(detail.installedAt).slice(0, 10) : "",
    rule: detail.rule || application.rule,
    connectionCount: Number.isFinite(detail.connectionCount) ? detail.connectionCount : 0,
    remoteAddressCount: Number.isFinite(detail.remoteAddressCount)
      ? detail.remoteAddressCount
      : 0,
    endpoints: parseNativeEndpoints(detail.endpoints),
    connections: parseNativeConnections(detail.connections),
    policies: parseNativePolicies(detail.policies),
    events: parseNativeActivityEvents(detail.events),
  };
}

/**
 * Reads one application's native detail when the subpage opens. A failure keeps
 * the list row on screen, so identity and rates still render; only the fields
 * the detail request supplies are missing.
 */
function useApplicationDetail(application, refreshKey = 0) {
  const nativeAvailable = isAvailable();
  const preview = application?.preview === true;
  const [detail, setDetail] = useState(null);
  const [status, setStatus] = useState(
    nativeAvailable && !preview ? "loading" : "preview",
  );
  const [error, setError] = useState("");

  const applicationId = application?.id;
  const executable = application?.executable;
  const pid = application?.pid;

  useEffect(() => {
    // A preview row already carries a complete illustrative detail; asking the
    // native side for it would only mix measured fields into sample values.
    if (!nativeAvailable || preview || !applicationId) return undefined;
    let cancelled = false;

    setStatus("loading");
    setDetail(null);
    setError("");

    getApplicationDetail({ executable, pid })
      .then((result) => {
        if (cancelled) return;
        setDetail(result || null);
        setStatus("ready");
      })
      .catch((reason) => {
        if (cancelled) return;
        setStatus("failed");
        setError(reason?.message || "The application detail could not be loaded.");
      });

    return () => {
      cancelled = true;
    };
  }, [nativeAvailable, preview, applicationId, executable, pid, refreshKey]);

  return { detail, status, error };
}

/**
 * Follows one application's rates while its subpage is open. The detail payload
 * carries no rates, so the subpage reads the same status feed the list uses and
 * keeps its own rolling window, seeded with whatever the list recorded before
 * the row was opened. An application that stopped is simply absent from the
 * feed, which reads as zero.
 */
function useApplicationLiveRates(application) {
  const nativeAvailable = isAvailable();
  const preview = application?.preview === true;
  const [current, setCurrent] = useState(
    application?.current || { downBps: 0, upBps: 0 },
  );
  const [history, setHistory] = useState(application?.history || []);

  const applicationId = application?.id;
  const executable = String(application?.executable || "").toLocaleLowerCase();

  useEffect(() => {
    if (!nativeAvailable || preview || !applicationId) return undefined;
    let cancelled = false;
    let inFlight = false;
    let warned = false;

    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await getApplicationsStatus();
        if (cancelled) return;
        const applications = Array.isArray(result?.applications) ? result.applications : [];
        const row = applications.find(
          (entry) =>
            String(entry?.executable || entry?.name || "").trim().toLocaleLowerCase() ===
            executable,
        );
        const point = {
          time: Date.now(),
          downBps: Number.isFinite(row?.downBps) ? row.downBps : 0,
          upBps: Number.isFinite(row?.upBps) ? row.upBps : 0,
        };

        setCurrent({ downBps: point.downBps, upBps: point.upBps });
        setHistory((previous) => [...previous, point].slice(-HISTORY_LENGTH));
      } catch (reason) {
        // A failed refresh leaves the last window in place; the static detail
        // from `applications.detail` still renders.
        if (!warned) {
          warned = true;
          console.warn("Application rates refresh failed; keeping the last window.", reason);
        }
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = setInterval(poll, FEED_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [nativeAvailable, preview, applicationId, executable]);

  return { current, history };
}

function rowsWithDayTotal(rows) {
  const dayTotalBytes = rows.reduce(
    (total, application) => total + application.totalBytes,
    0,
  );
  return rows.map((application) => ({ ...application, dayTotalBytes }));
}

/**
 * Appends this poll's rates to each row's rolling window. The windows live in a
 * ref so a poll does not need a second state copy, and so the detail subpage can
 * start its chart with the points the list already collected.
 */
function withRateHistory(applications, historyRef, now) {
  const windows = new Map();
  const rows = applications.map((application) => {
    const previous = historyRef.current.get(application.id) || [];
    const window = [
      ...previous,
      { time: now, downBps: application.current.downBps, upBps: application.current.upBps },
    ].slice(-HISTORY_LENGTH);
    windows.set(application.id, window);
    return { ...application, history: window };
  });
  historyRef.current = windows;
  return rows;
}

/**
 * Loads the native feed on mount and refreshes it on a timer, because the
 * native snapshot rates are a live figure rather than a stored total. Preview
 * rows fill the page until the first answer; a successful request replaces
 * them with native rows, and a first failure keeps the labelled preview. A
 * later failed refresh keeps the last real snapshot on screen.
 */
function useApplicationFeed() {
  const nativeAvailable = isAvailable();
  const [rows, setRows] = useState(PREVIEW_ROWS);
  const [source, setSource] = useState(nativeAvailable ? "loading" : "preview");
  const [error, setError] = useState("");
  const historyRef = useRef(new Map());

  useEffect(() => {
    if (!nativeAvailable) return undefined;
    let cancelled = false;
    let inFlight = false;
    let hasSnapshot = false;

    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await getApplicationsStatus();
        if (cancelled) return;
        const applications = Array.isArray(result?.applications) ? result.applications : [];
        const mapped = withRateHistory(
          applications.map(fromNativeApplication),
          historyRef,
          Date.now(),
        );
        setRows(rowsWithDayTotal(mapped));
        setSource("native");
        hasSnapshot = true;
      } catch (reason) {
        if (cancelled) return;
        if (!hasSnapshot) {
          setRows(PREVIEW_ROWS);
          setSource("preview");
          setError(reason?.message || "The native application feed could not be loaded.");
        } else {
          console.warn("applications.status refresh failed; keeping the last snapshot.", reason);
        }
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = setInterval(poll, FEED_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [nativeAvailable]);

  return { rows, source, error };
}

function AppAvatar({ application, icons = {}, large = false }) {
  const iconKey = application?.iconKey || application?.executable;
  const icon = iconKey ? icons?.[iconKey] : null;
  if (icon) {
    return (
      <img
        className={`apps-avatar${large ? " is-large" : ""}`}
        src={icon}
        alt=""
        width={large ? 52 : 34}
        height={large ? 52 : 34}
        draggable="false"
      />
    );
  }
  return (
    <span
      className={`apps-avatar${large ? " is-large" : ""}`}
      style={{
        color: application.tint,
        backgroundColor: `color-mix(in srgb, ${application.tint} 14%, transparent)`,
      }}
      aria-hidden="true"
    >
      {application.initials}
    </span>
  );
}

function StateBadge({ application }) {
  return (
    <span className={`apps-state is-${application.state}`}>
      <span className="apps-state-dot" aria-hidden="true"></span>
      {STATE_LABELS[application.state] || application.state}
    </span>
  );
}

function RuleBadge({ rule }) {
  return <span className={`apps-badge is-${rule}`}>{ruleLabel(rule)}</span>;
}

function StatCard({ label, value, unit = "", detail, tone }) {
  return (
    <article className={`card apps-stat${tone ? ` is-${tone}` : ""}`}>
      <span className="apps-stat-label">{label}</span>
      <span className="apps-stat-value tabular-nums">
        <span>{value}</span>
        {unit ? <small className="apps-stat-unit">{unit}</small> : null}
      </span>
      {detail ? <span className="apps-stat-detail">{detail}</span> : null}
    </article>
  );
}

function UsageCell({ application }) {
  const share =
    application.dayTotalBytes > 0
      ? (application.totalBytes / application.dayTotalBytes) * 100
      : 0;

  return (
    <div className="apps-usage">
      <span className="apps-usage-value tabular-nums">
        {formatBytesString(application.totalBytes)}
      </span>
      <span
        className="apps-usage-track"
        title={`${share.toFixed(1)}% of application data ${application.preview ? "this session" : "today"}`}
      >
        <span
          className="apps-usage-fill"
          style={{ width: `${Math.max(share, application.totalBytes > 0 ? 1.5 : 0)}%` }}
        ></span>
      </span>
    </div>
  );
}

function ApplicationsList({ onOpen }) {
  const { rows, source, error } = useApplicationFeed();
  const [icons, setIcons] = useState({});
  const requestedIcons = useRef(new Set());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState({ key: "totalBytes", direction: "desc" });

  const nativeAvailable = isAvailable();
  useEffect(() => {
    if (!nativeAvailable) return;
    for (const application of rows) {
      if (application?.preview) continue;
      const key = application?.iconKey || application?.executable;
      if (!key || requestedIcons.current.has(key)) continue;
      requestedIcons.current.add(key);
      request("overview.icon", { name: key }, { timeoutMs: 5000 })
        .then((result) => {
          const icon = result?.icon;
          if (typeof icon !== "string" || !icon.startsWith("data:image/")) {
            requestedIcons.current.delete(key);
            return;
          }
          setIcons((previous) =>
            previous[key] === icon ? previous : { ...previous, [key]: icon },
          );
        })
        .catch((reason) => {
          requestedIcons.current.delete(key);
          console.warn(`overview.icon unavailable for ${key}.`, reason);
        });
    }
  }, [rows, nativeAvailable]);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visible = useMemo(() => {
    const matched = rows.filter((application) => {
      if (!matchesFilter(application, filter)) return false;
      if (!normalizedQuery) return true;
      return [application.name, application.executable, application.publisher, application.path]
        .some((value) => value && value.toLocaleLowerCase().includes(normalizedQuery));
    });

    matched.sort((left, right) => {
      const leftValue = sortValue(left, sort.key);
      const rightValue = sortValue(right, sort.key);
      const comparison =
        typeof leftValue === "string"
          ? leftValue.localeCompare(rightValue)
          : leftValue - rightValue;
      return sort.direction === "asc" ? comparison : -comparison;
    });

    return matched;
  }, [rows, filter, normalizedQuery, sort]);

  const downTotal = rows.reduce(
    (total, application) => total + application.current.downBps,
    0,
  );
  const upTotal = rows.reduce(
    (total, application) => total + application.current.upBps,
    0,
  );
  const dayBytes = rows.reduce(
    (total, application) => total + application.totalBytes,
    0,
  );
  const total = formatBytes(dayBytes);
  const down = formatBytes(downTotal);
  const up = formatBytes(upTotal);
  const activeCount = rows.filter((application) => application.state === "active").length;
  const policyCount = rows.filter(isPolicyCovered).length;
  const native = source === "native";

  const changeSort = (key) => {
    if (!SORTABLE.has(key)) return;
    setSort((previous) =>
      previous.key === key
        ? { key, direction: previous.direction === "desc" ? "asc" : "desc" }
        : { key, direction: key === "name" ? "asc" : "desc" },
    );
  };

  const resetFilters = () => {
    setQuery("");
    setFilter("all");
  };

  return (
    <div className="apps-view">
      <div className="apps-preview-note" role="note">
        <span className={`apps-preview-badge${native ? " is-live" : ""}`}>
          {source === "loading" ? "Loading" : native ? "Live" : "Preview"}
        </span>
        <p>
          {native ? (
            <>
              <strong>Desktop data.</strong> Values come from the native application
              feed. Rule controls stay read-only while they are being connected.
            </>
          ) : source === "loading" ? (
            <>
              <strong>Connecting.</strong> Showing preview data while the native
              application feed loads.
            </>
          ) : error ? (
            <>
              <strong>Sample data.</strong> {error} Showing illustrative figures
              instead, not measured traffic.
            </>
          ) : (
            <>
              <strong>Sample data.</strong> This page is read-only while the native
              application feed and rule controls are being connected. Figures below
              are illustrative, not measured traffic.
            </>
          )}
        </p>
      </div>

      <section className="apps-summary" aria-label="Application traffic summary">
        <StatCard
          label={native ? "Data today" : "Session data"}
          value={total.value}
          unit={total.unit}
          detail="All tracked applications"
        />
        <StatCard
          label="Download now"
          value={down.value}
          unit={`${down.unit}/s`}
          detail={`${activeCount} active applications`}
          tone="down"
        />
        <StatCard
          label="Upload now"
          value={up.value}
          unit={`${up.unit}/s`}
          detail="Across tracked applications"
          tone="up"
        />
        <StatCard
          label="Applications tracked"
          value={rows.length}
          detail={native ? "From the native feed" : `${policyCount} policy-covered`}
        />
      </section>

      <section className="card apps-table-card" aria-labelledby="apps-list-title">
        <header className="apps-table-head">
          <div>
            <h2 id="apps-list-title">Applications</h2>
            <p className="apps-table-caption">
              {native
                ? "Live processes, plus applications with activity today."
                : "Observed this session, plus applications covered by a rule."}
            </p>
          </div>
          <span className="apps-count">
            {visible.length} of {rows.length}
          </span>
        </header>

        <div className="apps-toolbar">
          <label className="apps-search">
            <span className="apps-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.9} />
            </span>
            <input
              type="search"
              value={query}
              placeholder="Search by name, publisher, or path"
              aria-label="Search applications"
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </label>

          <div className="apps-filter-group" role="group" aria-label="Application coverage">
            {FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`apps-filter${filter === option.id ? " is-active" : ""}`}
                aria-pressed={filter === option.id}
                onClick={() => setFilter(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {source === "loading" && rows.length === 0 ? (
          <p className="apps-loading" role="status">
            Loading applications…
          </p>
        ) : visible.length > 0 ? (
          <div className="apps-table-scroll">
            <table className="apps-table">
              <thead>
                <tr>
                  {COLUMNS.map((column) => {
                    const isSorted = sort.key === column.key;
                    const sortable = SORTABLE.has(column.key);
                    return (
                      <th
                        key={column.key}
                        scope="col"
                        className={`${column.numeric ? "is-numeric" : ""}${sortable ? " is-sortable" : ""}`}
                        aria-sort={
                          sortable
                            ? isSorted
                              ? sort.direction === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                            : undefined
                        }
                      >
                        {sortable ? (
                          <button
                            type="button"
                            className="apps-sort-button"
                            onClick={() => changeSort(column.key)}
                          >
                            {column.label}
                            <span
                              className={`apps-sort-arrow${isSorted ? " is-active" : ""}`}
                            >
                              {isSorted ? (sort.direction === "asc" ? "↑" : "↓") : ""}
                            </span>
                          </button>
                        ) : (
                          <span className="apps-column-label">{column.label}</span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map((application) => (
                  <tr
                    key={application.id}
                    className="apps-row"
                    onClick={() => onOpen(application)}
                  >
                    <td>
                      <div className="apps-identity">
                        <AppAvatar application={application} icons={icons} />
                        <span className="apps-identity-copy">
                          <button
                            type="button"
                            className="apps-name"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpen(application);
                            }}
                          >
                            {application.name}
                          </button>
                          <small>
                            {application.publisher
                              ? `${application.publisher} · ${application.executable}`
                              : application.executable}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <StateBadge application={application} />
                    </td>
                    <td>
                      <RuleBadge rule={application.rule} />
                    </td>
                    <td className="is-numeric tabular-nums">
                      <span className="apps-rate is-down">
                        {formatRate(application.current.downBps)}
                      </span>
                    </td>
                    <td className="is-numeric tabular-nums">
                      <span className="apps-rate is-up">
                        {formatRate(application.current.upBps)}
                      </span>
                    </td>
                    <td className="is-numeric">
                      <UsageCell application={application} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : rows.length === 0 ? (
          <div className="apps-empty">
            <strong>
              {native
                ? "No applications have been observed today."
                : "No application data is available."}
            </strong>
            <p>
              {native
                ? "Applications appear here once they move traffic or match a rule."
                : "The native application feed could not be read in this environment."}
            </p>
          </div>
        ) : (
          <div className="apps-empty">
            <strong>No applications match this view.</strong>
            <p>Try another search term or switch the coverage filter.</p>
            <button type="button" className="apps-clear" onClick={resetFilters}>
              Clear filters
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function Field({ label, value, wide = false }) {
  if (value === undefined || value === null || value === "") return null;
  return (
    <div className={`apps-field${wide ? " is-wide" : ""}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function splitShare(value, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, (value / total) * 100));
}

function OverviewTab({ application }) {
  const downloadShare = splitShare(application.downloadedBytes, application.totalBytes);
  const uploadShare = splitShare(application.uploadedBytes, application.totalBytes);
  const shareOfAll = splitShare(application.totalBytes, application.dayTotalBytes);

  return (
    <div className="apps-detail-grid">
      <div className="apps-detail-main">
        <section className="card apps-panel">
          <div className="apps-panel-head">
            <h2>Data consumed</h2>
            <span className="apps-panel-caption">
              {application.preview ? "This session" : "Today"}
            </span>
          </div>
          <div
            className="apps-split-bar"
            role="img"
            aria-label={`Downloaded ${formatBytesString(application.downloadedBytes)}, uploaded ${formatBytesString(application.uploadedBytes)}`}
          >
            <span className="apps-split-down" style={{ width: `${downloadShare}%` }}></span>
            <span className="apps-split-up" style={{ width: `${uploadShare}%` }}></span>
          </div>
          <div className="apps-split-legend">
            <span>
              <i className="apps-legend-dot is-down"></i>Downloaded{" "}
              <strong>{formatBytesString(application.downloadedBytes)}</strong>
            </span>
            <span>
              <i className="apps-legend-dot is-up"></i>Uploaded{" "}
              <strong>{formatBytesString(application.uploadedBytes)}</strong>
            </span>
          </div>
          <dl className="apps-fields">
            <Field
              label={application.preview ? "Session total" : "Total today"}
              value={formatBytesString(application.totalBytes)}
            />
            <Field
              label="Share of application data"
              value={`${shareOfAll.toFixed(1)}%`}
            />
          </dl>
        </section>

        <section className="card apps-panel">
          <div className="apps-panel-head">
            <h2>Top destinations</h2>
            <span className="apps-panel-caption">
              {application.endpoints.length} observed
            </span>
          </div>
          {application.endpoints.length > 0 ? (
            <div className="apps-mini-scroll">
              <table className="apps-mini-table">
                <thead>
                  <tr>
                    <th scope="col">Destination</th>
                    <th scope="col">Protocol</th>
                    <th scope="col" className="is-numeric">
                      Down
                    </th>
                    <th scope="col" className="is-numeric">
                      Up
                    </th>
                    <th scope="col" className="is-numeric">
                      Data
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {application.endpoints.map((endpoint) => (
                    <tr key={`${application.id}-${endpoint.host}-${endpoint.address}`}>
                      <td>
                        <span className="apps-dest">
                          <strong>{endpoint.host}</strong>
                          <small>{endpoint.address}</small>
                        </span>
                      </td>
                      <td>{endpoint.protocol || "—"}</td>
                      <td className="is-numeric tabular-nums">
                        {endpoint.protocol ? formatRate(endpoint.downBps) : "—"}
                      </td>
                      <td className="is-numeric tabular-nums">
                        {endpoint.protocol ? formatRate(endpoint.upBps) : "—"}
                      </td>
                      <td className="is-numeric tabular-nums">
                        {endpoint.protocol ? formatBytesString(endpoint.bytes) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="apps-empty-text">
              No destinations were observed for this application{" "}
              {application.preview ? "this session" : "today"}.
            </p>
          )}
        </section>
      </div>

      <aside className="apps-detail-aside">
        <section className="card apps-panel">
          <h2>Identity</h2>
          <dl className="apps-fields is-single">
            <Field label="Executable" value={application.executable} />
            <Field label="Publisher" value={application.publisher} />
            <Field label="Version" value={application.version} />
            <Field
              label="Process"
              value={application.pid ? `PID ${application.pid}` : "Not running"}
            />
            <Field label="Installed" value={application.installedAt} />
            <Field label="Path" value={application.path} wide />
          </dl>
        </section>

        <section className="card apps-panel">
          <div className="apps-panel-head">
            <h2>Coverage</h2>
            <RuleBadge rule={application.rule} />
          </div>
          {application.policies.length > 0 ? (
            <ul className="apps-policy-list">
              {application.policies.map((policy) => (
                <li key={policy.id} className="apps-policy">
                  <div className="apps-policy-head">
                    <strong>{policy.label}</strong>
                    <span className="apps-policy-scope">{policy.scope}</span>
                  </div>
                  <p>{policy.detail}</p>
                  <span className="apps-policy-meta">{policy.matched}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="apps-empty-text">
              {application.rule === "none"
                ? "No rule covers this application. It appears because it is currently observed."
                : "No stored policies were reported for this application; only its current rule is known."}
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}

function ConnectionsTab({ application }) {
  return (
    <section className="card apps-panel">
      <div className="apps-panel-head">
        <div>
          <h2>Connections</h2>
          <p className="apps-panel-caption">
            Sockets observed for this application in the latest native snapshot.
          </p>
        </div>
        <span className="apps-count">{application.connections.length} observed</span>
      </div>

      {application.connections.length > 0 ? (
        <div className="apps-mini-scroll">
          <table className="apps-mini-table">
            <thead>
              <tr>
                <th scope="col">Destination</th>
                <th scope="col">Remote address</th>
                <th scope="col">Protocol</th>
                <th scope="col" className="is-numeric">
                  Down
                </th>
                <th scope="col" className="is-numeric">
                  Up
                </th>
                <th scope="col" className="is-numeric">
                  Data
                </th>
              </tr>
            </thead>
            <tbody>
              {application.connections.map((connection) => (
                <tr key={connection.id}>
                  <td>
                    <strong className="apps-table-strong">
                      {connection.host || "Direct address"}
                    </strong>
                  </td>
                  <td className="tabular-nums">
                    {connection.port
                      ? `${connection.address}:${connection.port}`
                      : connection.address}
                  </td>
                  <td>{connection.protocol || "—"}</td>
                  <td className="is-numeric tabular-nums">
                    {formatRate(connection.downBps)}
                  </td>
                  <td className="is-numeric tabular-nums">
                    {formatRate(connection.upBps)}
                  </td>
                  <td className="is-numeric tabular-nums">
                    {formatBytesString(connection.bytes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="apps-empty-text">
          No sockets were observed for this application in the latest snapshot.
        </p>
      )}
    </section>
  );
}

function ActivityTab({ application }) {
  return (
    <section className="card apps-panel">
      <div className="apps-panel-head">
        <div>
          <h2>Recent activity</h2>
          <p className="apps-panel-caption">
            Policy changes, decisions, and enforcement results recorded for this application.
          </p>
        </div>
        <span className="apps-count">{application.events.length} events</span>
      </div>

      {application.events.length > 0 ? (
        <ul className="apps-timeline">
          {application.events.map((event, index) => (
            <li key={`${application.id}-event-${index}`} className="apps-event">
              <span className="apps-event-time">{event.when}</span>
              <span
                className={`apps-badge is-${event.action === "observe" ? "none" : event.action}`}
              >
                {event.label || EVENT_LABELS[event.action] || event.action}
              </span>
              <span className="apps-event-copy">
                <strong>{event.title}</strong>
                <small>{event.detail}</small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="apps-empty-text">
          No policy or enforcement records reference this application yet.
        </p>
      )}
    </section>
  );
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "connections", label: "Connections" },
  { id: "activity", label: "Recent activity" },
];

function ApplicationDetailPage({ application: row, onBack }) {
  const [tab, setTab] = useState("overview");
  const [icons, setIcons] = useState({});
  const requestedIcons = useRef(new Set());
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [ruleStatus, setRuleStatus] = useState("idle");
  const [ruleError, setRuleError] = useState("");
  const { detail, status: detailStatus, error: detailError } = useApplicationDetail(
    row,
    detailRefresh,
  );
  const live = useApplicationLiveRates(row);

  const nativeAvailable = isAvailable();
  const preview = row?.preview === true;

  const applyRule = async (rule) => {
    if (!nativeAvailable || preview) return;
    setRuleStatus("applying");
    setRuleError("");
    try {
      const result = await applyApplicationRule({
        executable: row?.executable,
        pid: row?.pid,
        name: row?.name,
        rule,
      });
      if (result && result.applied === false) {
        setRuleError("The rule change was not applied.");
      }
    } catch (reason) {
      setRuleError(reason?.message || "The rule could not be changed.");
    } finally {
      setRuleStatus("idle");
      setDetailRefresh((value) => value + 1);
    }
  };

  useEffect(() => {
    if (!nativeAvailable || !row || row.preview) return;
    const key = row.iconKey || row.executable;
    if (!key || requestedIcons.current.has(key)) return;
    requestedIcons.current.add(key);
    request("overview.icon", { name: key }, { timeoutMs: 5000 })
      .then((result) => {
        const icon = result?.icon;
        if (typeof icon !== "string" || !icon.startsWith("data:image/")) {
          requestedIcons.current.delete(key);
          return;
        }
        setIcons((previous) =>
          previous[key] === icon ? previous : { ...previous, [key]: icon },
        );
      })
      .catch((reason) => {
        requestedIcons.current.delete(key);
        console.warn(`overview.icon unavailable for ${key}.`, reason);
      });
  }, [nativeAvailable, row]);

  if (!row) {
    return (
      <div className="apps-view">
        <button type="button" className="apps-back" onClick={onBack}>
          <span aria-hidden="true">←</span> Back to Applications
        </button>
        <div className="apps-empty">
          <strong>That application is no longer in the list.</strong>
          <p>Return to Applications and choose another row.</p>
        </div>
      </div>
    );
  }

  const application = {
    ...withNativeDetail(row, detail),
    current: live.current,
    history: live.history,
  };

  const detailNote =
    detailStatus === "loading"
      ? "Loading native details…"
      : detailStatus === "failed"
        ? `Native details could not be loaded. ${detailError}`
        : detailStatus === "unavailable" || application.preview
          ? "Sample data. Rule editing stays read-only in this mode."
          : nativeAvailable
            ? "Rule changes use the native confirmation dialog; the firewall and policy store are the only enforcement path."
            : "Read-only. Rule editing and native enforcement are not connected yet.";

  const total = formatBytes(application.totalBytes);
  const downNow = formatBytes(application.current.downBps);
  const upNow = formatBytes(application.current.upBps);
  const peakDown = Math.max(0, ...application.history.map((point) => point.downBps));
  const peakUp = Math.max(0, ...application.history.map((point) => point.upBps));

  // The list feed carries identity and rates but not publisher or version, so
  // the header shows only the parts it actually has.
  const identity = [
    application.publisher,
    application.version ? `v${application.version}` : "",
    application.pid ? `PID ${application.pid}` : "",
  ].filter(Boolean);

  return (
    <div className="apps-view apps-detail">
      <button type="button" className="apps-back" onClick={onBack}>
        <span aria-hidden="true">←</span> Back to Applications
      </button>

      <header className="apps-detail-header">
        <AppAvatar application={application} icons={icons} large />
        <div className="apps-detail-heading">
          <div className="apps-detail-title-row">
            <h2 className="apps-detail-title">{application.name}</h2>
            <StateBadge application={application} />
            <RuleBadge rule={application.rule} />
          </div>
          {identity.length > 0 ? (
            <p className="apps-detail-identity">{identity.join(" · ")}</p>
          ) : null}
          {application.path ? (
            <p className="apps-detail-path">{application.path}</p>
          ) : null}
        </div>
        <div className="apps-detail-actions">
          <span className="apps-actions-label">Rule</span>
          <div className="apps-rule-switch" role="group" aria-label="Application rule">
            {["allow", "ask", "block"].map((rule) => (
              <button
                key={rule}
                type="button"
                className={`apps-rule-option${application.rule === rule ? " is-selected" : ""}`}
                aria-pressed={application.rule === rule}
                disabled={!nativeAvailable || preview || ruleStatus === "applying"}
                onClick={() => applyRule(rule)}
              >
                {RULE_LABELS[rule]}
              </button>
            ))}
          </div>
          <span className="apps-actions-note">
            {nativeAvailable && !preview
              ? ruleStatus === "applying"
                ? "Applying…"
                : "Confirmed natively"
              : "Read-only"}
          </span>
        </div>
      </header>

      <p
        className="apps-readonly-note"
        role={detailStatus === "failed" ? "alert" : "note"}
      >
        {ruleError ? `${detailNote} ${ruleError}` : detailNote}
      </p>

      <section className="apps-kpis" aria-label="Application usage">
        <StatCard
          label={application.preview ? "Session data" : "Data today"}
          value={total.value}
          unit={total.unit}
          detail={`${formatBytesString(application.downloadedBytes)} down · ${formatBytesString(application.uploadedBytes)} up`}
        />
        <StatCard
          label="Download now"
          value={downNow.value}
          unit={`${downNow.unit}/s`}
          detail={
            application.history.length > 0 ? `Peak ${formatRate(peakDown)}` : "No history yet"
          }
          tone="down"
        />
        <StatCard
          label="Upload now"
          value={upNow.value}
          unit={`${upNow.unit}/s`}
          detail={
            application.history.length > 0 ? `Peak ${formatRate(peakUp)}` : "No history yet"
          }
          tone="up"
        />
        <StatCard
          label="Connections"
          value={application.connectionCount}
          detail={`${application.remoteAddressCount} remote addresses`}
        />
      </section>

      <TrafficChart
        history={application.history}
        title={`${application.name} throughput`}
        subtitle="(Past 1 Minute)"
        ariaLabel={`Download and upload throughput for ${application.name} over the past minute`}
      />

      <div className="apps-tabs" role="tablist" aria-label="Application detail sections">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            className={`apps-tab${tab === entry.id ? " is-active" : ""}`}
            aria-selected={tab === entry.id}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "overview" ? (
          <OverviewTab application={application} />
        ) : tab === "connections" ? (
          <ConnectionsTab application={application} />
        ) : (
          <ActivityTab application={application} />
        )}
      </div>
    </div>
  );
}

export function ApplicationsPage({
  view = "list",
  application,
  onOpenApplication,
  onBack,
}) {
  return view === "detail" ? (
    <ApplicationDetailPage application={application} onBack={onBack} />
  ) : (
    <ApplicationsList onOpen={onOpenApplication} />
  );
}
