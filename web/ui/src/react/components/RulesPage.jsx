import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock,
  FileText,
  Gauge,
  Info,
  LayoutGrid,
  List,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  X,
} from "lucide-react";
import { getRulesStatus, isAvailable, onEvent } from "../../bridge/client.js";
import {
  filterRules,
  hasActiveFilters,
  normalizeRulesPayload,
  statusLabel,
  verificationNote,
} from "../../state/rulesModel.js";

const EMPTY_FILTERS = {
  query: "",
  action: "all",
  status: "all",
  verification: "all",
};

const ACTION_OPTIONS = [
  { value: "all", label: "All actions" },
  { value: "allow", label: "Allow" },
  { value: "block", label: "Block" },
  { value: "throttle", label: "Throttle" },
];

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "enabled", label: "Enabled" },
  { value: "disabled", label: "Disabled" },
];

const STATE_OPTIONS = [
  { value: "all", label: "All states" },
  { value: "verified", label: "Verified" },
  { value: "unresolved", label: "Unresolved" },
  { value: "failed", label: "Failed" },
  { value: "inactive", label: "Inactive" },
];

const REFRESH_INTERVAL_MS = 5000;

function initialsFor(name) {
  const words = String(name || "")
    .replace(/\.[^.]+$/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function ActionBadge({ rule }) {
  return (
    <span className={`rules-badge is-action-${rule.action}`}>
      {rule.action === "allow" ? <ShieldCheck size={13} aria-hidden="true" /> : null}
      {rule.action === "block" ? <ShieldAlert size={13} aria-hidden="true" /> : null}
      {rule.action === "throttle" ? <Gauge size={13} aria-hidden="true" /> : null}
      {rule.actionLabel}
    </span>
  );
}

function StateBadge({ rule }) {
  const icon =
    rule.verification === "verified" ? (
      <CheckCircle2 size={13} aria-hidden="true" />
    ) : rule.verification === "failed" ? (
      <CircleAlert size={13} aria-hidden="true" />
    ) : rule.verification === "inactive" ? (
      <ShieldOff size={13} aria-hidden="true" />
    ) : (
      <AlertTriangle size={13} aria-hidden="true" />
    );
  return (
    <span
      className={`rules-badge is-state-${rule.verification}`}
      title={rule.reason || verificationNote(rule.verification)}
    >
      {icon}
      {rule.verificationLabel}
    </span>
  );
}

function StatusBadge({ rule }) {
  return (
    <span className={`rules-badge is-status-${rule.enabled ? "enabled" : "disabled"}`}>
      {statusLabel(rule)}
    </span>
  );
}

function SummaryCard({ label, value, detail, tone, icon }) {
  return (
    <article className={`rules-stat${tone ? ` is-${tone}` : ""}`}>
      <span className="rules-stat-icon" aria-hidden="true">{icon}</span>
      <div className="rules-stat-copy">
        <span className="rules-stat-label">{label}</span>
        <strong className="rules-stat-value">{value}</strong>
        <span className="rules-stat-detail">{detail}</span>
      </div>
    </article>
  );
}

function RuleInspector({ rule, onClose }) {
  if (!rule) return null;
  return (
    <div className="rules-inspector-backdrop" onClick={onClose}>
      <aside
        className="rules-inspector"
        role="dialog"
        aria-modal="true"
        aria-label="Rule details"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="rules-inspector-header">
          <div>
            <span className="rules-inspector-eyebrow">Rule details</span>
            <h2>Application rule</h2>
          </div>
          <button
            type="button"
            className="rules-icon-button"
            onClick={onClose}
            aria-label="Close rule details"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="rules-inspector-body">
          <div className="rules-app-cell">
            <span className="rules-avatar" aria-hidden="true">
              {initialsFor(rule.displayName)}
            </span>
            <div className="rules-app-copy">
              <strong>{rule.displayName}</strong>
              <span>{rule.executable}</span>
            </div>
          </div>

          <div className="rules-inspector-badges">
            <ActionBadge rule={rule} />
            <StateBadge rule={rule} />
            <StatusBadge rule={rule} />
          </div>

          <dl className="rules-detail-list">
            <div>
              <dt>Executable path</dt>
              <dd className="rules-mono">{rule.targetId || "Not available"}</dd>
            </div>
            <div>
              <dt>Action</dt>
              <dd>{rule.effectSummary}</dd>
            </div>
            <div>
              <dt>Traffic scope</dt>
              <dd>Inbound and outbound traffic</dd>
            </div>
            <div>
              <dt>Expiration</dt>
              <dd>{rule.expirationSummary}</dd>
            </div>
            <div>
              <dt>Rule status</dt>
              <dd>{statusLabel(rule)} · {rule.activationLabel}</dd>
            </div>
            <div>
              <dt>Verification</dt>
              <dd>
                <strong>{rule.verificationLabel}</strong>
                <p className="rules-detail-note">
                  {rule.reason || verificationNote(rule.verification)}
                </p>
              </dd>
            </div>
            {rule.description ? (
              <div>
                <dt>Description</dt>
                <dd>{rule.description}</dd>
              </div>
            ) : null}
            {rule.source ? (
              <div>
                <dt>Source</dt>
                <dd>{rule.source}</dd>
              </div>
            ) : null}
          </dl>
        </div>

        <footer className="rules-inspector-footer">
          <Lock size={14} aria-hidden="true" />
          <span>Read-only view. Change rules in the native Oasis policy dialogs.</span>
        </footer>
      </aside>
    </div>
  );
}

/**
 * Read-only Rules page.
 *
 * Reads `rules.status` and nothing else. It shows saved canonical app-path
 * policies with their real activation and verification state. It does not
 * show Data Saver allowances, legacy records, or any edit/apply control.
 */
export function RulesPage() {
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [viewMode, setViewMode] = useState("list");
  const [selectedId, setSelectedId] = useState("");
  const searchRef = useRef(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (!isAvailable()) {
      setLoading(false);
      setError("The Rules feed is only available in the Oasis desktop app.");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const result = await getRulesStatus();
      setPayload(normalizeRulesPayload(result));
      setError("");
    } catch (loadError) {
      setError(loadError?.message || "The Rules feed could not be read.");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const unsubscribe = onEvent((event) => {
      if (event === "rules.changed") load();
    });
    const timer = setInterval(load, REFRESH_INTERVAL_MS);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && selectedId) {
        setSelectedId("");
        return;
      }
      if (event.key === "/" && !selectedId) {
        const target = event.target;
        const typing = target instanceof HTMLElement
          && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
        if (!typing) {
          event.preventDefault();
          searchRef.current?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  const rules = payload?.rules || [];
  const summary = payload?.summary;
  const filteredRules = useMemo(() => filterRules(rules, filters), [rules, filters]);
  const selectedRule = useMemo(
    () => rules.find((rule) => rule.id === selectedId) || null,
    [rules, selectedId],
  );
  const filtersActive = hasActiveFilters(filters);

  const updateFilter = (key, value) => {
    setFilters((previous) => ({ ...previous, [key]: value }));
  };

  const clearFilters = () => setFilters(EMPTY_FILTERS);

  return (
    <section className="rules-view">
      <div className="rules-intro">
        <p className="rules-lead">
          View the network rules that control how applications connect to the
          internet. Each rule covers one executable path and both traffic
          directions.
        </p>
        <div className="rules-readonly-callout">
          <Info size={18} aria-hidden="true" />
          <div>
            <strong>Read-only view</strong>
            <p>
              This page is for inspection only. To create or change rules, use
              the native Oasis policy dialogs in the desktop app.
            </p>
          </div>
        </div>
      </div>

      {loading && !payload ? (
        <p className="rules-loading" role="status">Reading saved rules…</p>
      ) : null}

      {error ? (
        <div className="rules-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Rules could not be refreshed</strong>
            <p>{error}</p>
          </div>
          <button type="button" className="rules-button" onClick={load}>
            <RefreshCw size={14} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      {payload ? (
        <>
          <section className="rules-summary" aria-label="Rule summary statistics">
            <SummaryCard
              label="Total rules"
              value={summary.total}
              detail={`Across ${summary.applications} ${summary.applications === 1 ? "application" : "applications"}`}
              icon={<FileText size={19} aria-hidden="true" />}
            />
            <SummaryCard
              label="Allow"
              value={summary.allow}
              detail="Rules"
              tone="allow"
              icon={<ShieldCheck size={19} aria-hidden="true" />}
            />
            <SummaryCard
              label="Block"
              value={summary.block}
              detail="Rules"
              tone="block"
              icon={<ShieldAlert size={19} aria-hidden="true" />}
            />
            <SummaryCard
              label="Throttle"
              value={summary.throttle}
              detail="Rules"
              tone="throttle"
              icon={<Gauge size={19} aria-hidden="true" />}
            />
            <SummaryCard
              label="Enabled"
              value={summary.enabled}
              detail={`${summary.total - summary.enabled} disabled`}
              tone="enabled"
              icon={<CheckCircle2 size={19} aria-hidden="true" />}
            />
            <SummaryCard
              label="Verified"
              value={summary.verified}
              detail={
                summary.failed || summary.unresolved
                  ? `${summary.failed} failed · ${summary.unresolved} unresolved`
                  : "All channels observed"
              }
              tone="verified"
              icon={<ShieldCheck size={19} aria-hidden="true" />}
            />
          </section>

          <div className="rules-card">
            <div className="rules-toolbar">
              <div className="rules-search">
                <Search size={15} aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="search"
                  value={filters.query}
                  onChange={(event) => updateFilter("query", event.target.value)}
                  placeholder="Search application, path, or action…"
                  aria-label="Search rules"
                />
                {filters.query ? (
                  <button
                    type="button"
                    className="rules-search-clear"
                    onClick={() => updateFilter("query", "")}
                    aria-label="Clear search"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="rules-filters">
                <select
                  className="rules-select"
                  value={filters.action}
                  onChange={(event) => updateFilter("action", event.target.value)}
                  aria-label="Filter by action"
                >
                  {ACTION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <select
                  className="rules-select"
                  value={filters.status}
                  onChange={(event) => updateFilter("status", event.target.value)}
                  aria-label="Filter by status"
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <select
                  className="rules-select"
                  value={filters.verification}
                  onChange={(event) => updateFilter("verification", event.target.value)}
                  aria-label="Filter by verification state"
                >
                  {STATE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                {filtersActive ? (
                  <button type="button" className="rules-text-button" onClick={clearFilters}>
                    Clear filters
                  </button>
                ) : null}
              </div>

              <div className="rules-toolbar-end">
                <span className="rules-count">
                  {filteredRules.length} of {rules.length} {rules.length === 1 ? "rule" : "rules"}
                </span>
                <div className="rules-view-toggle" role="group" aria-label="Rule layout">
                  <button
                    type="button"
                    className={viewMode === "list" ? "is-active" : ""}
                    onClick={() => setViewMode("list")}
                    aria-label="List view"
                    aria-pressed={viewMode === "list"}
                    title="List view"
                  >
                    <List size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={viewMode === "grid" ? "is-active" : ""}
                    onClick={() => setViewMode("grid")}
                    aria-label="Grid view"
                    aria-pressed={viewMode === "grid"}
                    title="Grid view"
                  >
                    <LayoutGrid size={16} aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  className="rules-icon-button"
                  onClick={load}
                  aria-label="Refresh rules"
                  title="Refresh rules"
                >
                  <RefreshCw size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            {payload.firewallAvailable === false ? (
              <p className="rules-firewall-note">
                <AlertTriangle size={15} aria-hidden="true" />
                Windows Firewall is not available, so firewall-backed rules cannot
                be verified.
              </p>
            ) : null}

            {rules.length === 0 ? (
              <div className="rules-empty">
                <Ban size={28} aria-hidden="true" />
                <strong>No rules yet</strong>
                <p>
                  No saved application rules were found. Rules created in the
                  native Oasis policy dialogs appear here after they are saved.
                </p>
              </div>
            ) : filteredRules.length === 0 ? (
              <div className="rules-empty">
                <Search size={28} aria-hidden="true" />
                <strong>No rules match these filters</strong>
                <p>Change the search or filters to see more rules.</p>
                <button type="button" className="rules-button" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            ) : viewMode === "grid" ? (
              <div className="rules-grid" role="list">
                {filteredRules.map((rule) => (
                  <button
                    type="button"
                    key={rule.id || rule.targetId}
                    className="rules-grid-card"
                    onClick={() => setSelectedId(rule.id)}
                    role="listitem"
                  >
                    <div className="rules-grid-head">
                      <div className="rules-app-cell">
                        <span className="rules-avatar" aria-hidden="true">
                          {initialsFor(rule.displayName)}
                        </span>
                        <div className="rules-app-copy">
                          <strong>{rule.displayName}</strong>
                          <span>{rule.executable}</span>
                        </div>
                      </div>
                      <ChevronRight size={16} aria-hidden="true" />
                    </div>
                    <div className="rules-inspector-badges">
                      <ActionBadge rule={rule} />
                      <StateBadge rule={rule} />
                    </div>
                    <p className="rules-grid-path rules-mono" title={rule.targetId}>
                      {rule.targetId}
                    </p>
                    <dl className="rules-grid-meta">
                      <div>
                        <dt>Effect</dt>
                        <dd>{rule.effectSummary}</dd>
                      </div>
                      <div>
                        <dt>Expiration</dt>
                        <dd>{rule.expirationSummary}</dd>
                      </div>
                      <div>
                        <dt>Status</dt>
                        <dd>{statusLabel(rule)}</dd>
                      </div>
                    </dl>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rules-table-wrap">
                <table className="rules-table">
                  <thead>
                    <tr>
                      <th scope="col">Application</th>
                      <th scope="col">Path</th>
                      <th scope="col">Action</th>
                      <th scope="col">Details</th>
                      <th scope="col">Expiration</th>
                      <th scope="col">Status</th>
                      <th scope="col">State</th>
                      <th scope="col"><span className="rules-sr-only">View details</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRules.map((rule) => (
                      <tr key={rule.id || rule.targetId}>
                        <td>
                          <div className="rules-app-cell">
                            <span className="rules-avatar" aria-hidden="true">
                              {initialsFor(rule.displayName)}
                            </span>
                            <div className="rules-app-copy">
                              <strong>{rule.displayName}</strong>
                              <span>{rule.executable}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="rules-path rules-mono" title={rule.targetId}>
                            {rule.targetId}
                          </span>
                        </td>
                        <td><ActionBadge rule={rule} /></td>
                        <td>
                          <div className="rules-details-cell">
                            <span>{rule.effectSummary}</span>
                            <small>Inbound and outbound</small>
                          </div>
                        </td>
                        <td>
                          <span className="rules-expiration">
                            {rule.expiration ? <Clock size={13} aria-hidden="true" /> : null}
                            {rule.expirationSummary}
                          </span>
                        </td>
                        <td><StatusBadge rule={rule} /></td>
                        <td><StateBadge rule={rule} /></td>
                        <td className="rules-row-action">
                          <button
                            type="button"
                            className="rules-icon-button"
                            onClick={() => setSelectedId(rule.id)}
                            aria-label={`View details for ${rule.displayName}`}
                            title="View details"
                          >
                            <ChevronRight size={16} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rules-scope-note">
            <Info size={16} aria-hidden="true" />
            <p>
              All rules apply to both inbound and outbound traffic. Direction is
              not configurable. Data Saver allowances and profiles are managed
              separately on the Data Saver page.
            </p>
          </div>
        </>
      ) : null}

      <RuleInspector rule={selectedRule} onClose={() => setSelectedId("")} />
    </section>
  );
}
