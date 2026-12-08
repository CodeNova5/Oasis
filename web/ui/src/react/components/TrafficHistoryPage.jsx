import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Gauge, Search } from "lucide-react";
import { Badge } from "./ui/badge.jsx";
import { Button } from "./ui/button.jsx";
import { Input } from "./ui/input.jsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select.jsx";
import { TrafficEvidencePanel } from "./TrafficEvidencePanel.jsx";
import { TrafficHistoryChart, bucketRange } from "./TrafficHistoryChart.jsx";
import {
  DEFAULT_TRAFFIC_PERIOD,
  TRAFFIC_PERIODS,
  focusBreakdown,
} from "../../data/trafficHistoryPreview.js";
import { useTrafficHistory } from "../../state/useTrafficHistory.js";
import { formatBytes, formatBytesString } from "../../utils/formatters.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const SEVERITY_LABELS = {
  info: "Notable",
  warning: "Review",
  critical: "Critical",
};

const DIRECTION_OPTIONS = [
  { id: "both", label: "Both", short: "both" },
  { id: "down", label: "Received", short: "received" },
  { id: "up", label: "Sent", short: "sent" },
];

const ACTIVITY_OPTIONS = [
  { id: "all", label: "All applications and services", short: "all" },
  { id: "background", label: "Background activity", short: "background" },
  { id: "foreground", label: "Foreground activity", short: "foreground" },
  { id: "unknown", label: "Unknown / unattributed", short: "unattributed" },
];

const SORT_OPTIONS = [
  { id: "total", label: "Total transferred" },
  { id: "down", label: "Received" },
  { id: "up", label: "Sent" },
  { id: "share", label: "Percentage" },
];

function pad(value) {
  return String(value).padStart(2, "0");
}

function clock(timestamp) {
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function monthDay(timestamp) {
  const date = new Date(timestamp);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function intervalLabel(period) {
  const start = new Date(period.start);
  const end = new Date(period.end);

  if (period.id === "week" || period.id === "month") {
    return `${monthDay(period.start)} – ${monthDay(period.end)}, ${end.getFullYear()}`;
  }

  if (start.toDateString() === end.toDateString()) {
    return `${monthDay(period.start)}, ${clock(period.start)} – ${clock(period.end)}`;
  }

  return `${monthDay(period.start)} ${clock(period.start)} – ${monthDay(period.end)} ${clock(period.end)}`;
}

function eventTime(period, timestamp) {
  const date = new Date(timestamp);
  if (period.id === "hour") return clock(timestamp);
  if (period.id === "day") return `${WEEKDAYS[date.getDay()]} ${clock(timestamp)}`;
  if (period.id === "week") return `${WEEKDAYS[date.getDay()]} ${date.getDate()}, ${clock(timestamp)}`;
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${clock(timestamp)}`;
}

function eventMatchesActivity(event, activity) {
  if (activity === "unknown") return event.tier === "unresolved";
  if (activity === "background") return event.state === "Background";
  if (activity === "foreground") return event.state === "Foreground";
  return true;
}

function appMatchesActivity(app, activity) {
  if (activity === "unknown") return app.attribution === "unknown";
  if (activity === "background") return app.state === "Background";
  if (activity === "foreground") return app.state === "Foreground";
  return true;
}

function HistoryStat({ label, value, unit, caption, tone, icon: Icon, tint }) {
  return (
    <article className={`card traffic-stat${tone ? ` is-${tone}` : ""}`}>
      <header className="traffic-stat-head">
        <span className="traffic-stat-label">{label}</span>
        <span
          className="traffic-stat-icon"
          style={{
            color: tint,
            backgroundColor: `color-mix(in srgb, ${tint} 12%, transparent)`,
          }}
          aria-hidden="true"
        >
          <Icon size={16} strokeWidth={1.8} />
        </span>
      </header>
      <div className="traffic-stat-value tabular-nums">
        <span>{value}</span>
        {unit ? <small>{unit}</small> : null}
      </div>
      <span className="traffic-stat-caption">{caption}</span>
    </article>
  );
}

function AppRow({ app, totalBytes, direction }) {
  const value =
    direction === "down" ? app.downBytes : direction === "up" ? app.upBytes : app.totalBytes;
  const share = totalBytes > 0 ? (value / totalBytes) * 100 : 0;

  return (
    <li className={`traffic-app${app.attribution === "unknown" ? " is-unknown" : ""}`}>
      <span
        className="traffic-app-avatar"
        style={{
          color: app.tint,
          backgroundColor: `color-mix(in srgb, ${app.tint} 14%, transparent)`,
        }}
        aria-hidden="true"
      >
        {app.initials}
      </span>
      <div className="traffic-app-body">
        <div className="traffic-app-line">
          <strong>{app.name}</strong>
          <Badge variant="outline" className={`traffic-tier is-${app.tier}`}>
            {app.tierLabel}
          </Badge>
        </div>
        <span className="traffic-app-meta">
          {app.executable} · {app.kind}
        </span>
        <span
          className="traffic-app-meter"
          role="img"
          aria-label={`${share.toFixed(1)} percent of the displayed interval`}
        >
          <span style={{ width: `${Math.max(share, value > 0 ? 1.5 : 0)}%` }}></span>
        </span>
      </div>
      <div className="traffic-app-values">
        <strong>{formatBytesString(value)}</strong>
        <span>{share.toFixed(1)}%</span>
        <small>
          {direction === "both"
            ? `${formatBytesString(app.downBytes)} received · ${formatBytesString(app.upBytes)} sent`
            : direction === "down"
              ? "Received"
              : "Sent"}
        </small>
      </div>
    </li>
  );
}

function EventItem({ event, period, selected, onSelect }) {
  return (
    <li>
      <button
        type="button"
        className={`traffic-event is-${event.severity}${selected ? " is-selected" : ""}`}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="traffic-event-time">{eventTime(period, event.at)}</span>
        <span className="traffic-event-dot" aria-hidden="true"></span>
        <span className="traffic-event-body">
          <span className="traffic-event-top">
            <strong>{event.title}</strong>
            <span className="traffic-chip">{event.category}</span>
            <span className={`traffic-severity is-${event.severity}`}>
              {SEVERITY_LABELS[event.severity] || "Notable"}
            </span>
          </span>
          <span className="traffic-event-detail">{event.evidence}</span>
          <span className="traffic-event-meta">
            <span>{event.app.name}</span>
            <span>{formatBytesString(event.volumeBytes)}</span>
            <span>{event.tierLabel}</span>
            <span>{event.control}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * Traffic history.
 *
 * Analytics first: period totals and a period-over-period comparison, a
 * direction-filtered timeline, a searchable and sortable application breakdown
 * with an explicit unattributed row, and notable events that open a docked
 * evidence inspector. Selecting a chart bucket focuses the breakdown and the
 * event feed on that interval.
 *
 * The page reads the native Activity history when the bridge provides it and
 * falls back to the labelled preview model when it does not, so sample bytes
 * are never presented as measured traffic.
 */
export function TrafficHistoryPage() {
  const [periodId, setPeriodId] = useState(DEFAULT_TRAFFIC_PERIOD);
  const [focusIndex, setFocusIndex] = useState(null);
  const [selectedEventId, setSelectedEventId] = useState(null);
  const [direction, setDirection] = useState("both");
  const [activity, setActivity] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("total");

  const { period, source, error } = useTrafficHistory(periodId);
  const focused = period && focusIndex !== null ? focusBreakdown(period, focusIndex) : null;
  const allApps = period ? (focused ? focused.apps : period.apps) : [];
  const activeTotals = period
    ? (focused ? focused.totals : period.totals)
    : { downBytes: 0, upBytes: 0, totalBytes: 0 };
  const directionTotal =
    direction === "down"
      ? activeTotals.downBytes
      : direction === "up"
        ? activeTotals.upBytes
        : activeTotals.totalBytes;

  const needle = query.trim().toLocaleLowerCase();
  const filtersActive =
    direction !== "both" || activity !== "all" || needle.length > 0 || sort !== "total";

  const visibleApps = useMemo(() => {
    const valueOf = (app) => {
      if (sort === "down") return app.downBytes;
      if (sort === "up") return app.upBytes;
      if (sort === "share") {
        return direction === "down"
          ? app.downBytes
          : direction === "up"
            ? app.upBytes
            : app.totalBytes;
      }
      return app.totalBytes;
    };

    return allApps
      .filter((app) => {
        if (!appMatchesActivity(app, activity)) return false;
        if (!needle) return true;
        return `${app.name} ${app.executable}`.toLocaleLowerCase().includes(needle);
      })
      .sort((left, right) => valueOf(right) - valueOf(left));
  }, [activity, allApps, direction, needle, sort]);

  const visibleEvents = (period
    ? focused
      ? period.events.filter((event) => event.bucketIndex === focusIndex)
      : period.events
    : []
  ).filter((event) => eventMatchesActivity(event, activity));

  const selectedEvent = period
    ? visibleEvents.find((event) => event.id === selectedEventId) || null
    : null;
  const directionLabel =
    DIRECTION_OPTIONS.find((option) => option.id === direction)?.label || "Both";
  const directionShort =
    DIRECTION_OPTIONS.find((option) => option.id === direction)?.short || "both";
  const activityShort =
    ACTIVITY_OPTIONS.find((option) => option.id === activity)?.short || "all";

  if (source === "loading") {
    return (
      <section className="card traffic-empty-state" role="status">
        <strong>Reading activity history…</strong>
        <p>
          The Activity service is assembling the selected period. Sample figures are not
          substituted while it loads.
        </p>
      </section>
    );
  }

  if (source === "unavailable" || !period) {
    return (
      <section className="card traffic-empty-state" role="status">
        <strong>History is not available yet.</strong>
        <p>
          The Activity service has not retained a window for this period. Nothing is being
          inferred from the missing data.
        </p>
      </section>
    );
  }

  const hasTraffic = period.totals.totalBytes > 0;
  const down = formatBytes(period.totals.downBytes);
  const up = formatBytes(period.totals.upBytes);
  const total = formatBytes(period.totals.totalBytes);
  const previousTotal = period.previous ? formatBytes(period.previous.totalBytes) : null;
  const changePercent = Math.round(period.changePercent || 0);
  const downShare =
    period.totals.totalBytes > 0
      ? Math.round((period.totals.downBytes / period.totals.totalBytes) * 100)
      : 0;
  const upShare = period.totals.totalBytes > 0 ? 100 - downShare : 0;

  const choosePeriod = (nextPeriodId) => {
    setPeriodId(nextPeriodId);
    setFocusIndex(null);
    setSelectedEventId(null);
  };

  const toggleFocus = (index) => {
    if (index === null || index === focusIndex) {
      setFocusIndex(null);
      setSelectedEventId(null);
      return;
    }
    setFocusIndex(index);
    setSelectedEventId(null);
  };

  const openEvent = (event) => {
    setFocusIndex(event.bucketIndex);
    setSelectedEventId((current) => (current === event.id ? null : event.id));
  };

  const clearFilters = () => {
    setDirection("both");
    setActivity("all");
    setQuery("");
    setSort("total");
  };

  return (
    <div className="traffic-view">
      <header className="traffic-head">
        <div className="traffic-head-copy">
          <p className="traffic-head-title">Understand where your network data goes</p>
          <p className="traffic-head-meta">
            <span>{intervalLabel(period)}</span>
            <span aria-hidden="true">·</span>
            <span>{period.resolution}</span>
            <span aria-hidden="true">·</span>
            <span>Updated {clock(period.updatedAt || period.end)}</span>
          </p>
        </div>
        <div className="traffic-head-status">
          <Badge
            variant="outline"
            className={`traffic-tier ${source === "native" ? "is-confirmed" : "is-likely"}`}
          >
            {source === "native" ? "Native history" : "Preview data"}
          </Badge>
          <span>
            {source === "native"
              ? "Recorded by the Activity service"
              : error
                ? "Native history unavailable"
                : "Native history not connected"}
          </span>
        </div>
      </header>

      {source === "preview" && error ? (
        <div className="traffic-preview-note" role="note">
          <span className="traffic-preview-badge">Fallback</span>
          <p>
            <strong>Native history unavailable.</strong> {error} Showing labelled preview
            data instead.
          </p>
        </div>
      ) : null}

      <div className="traffic-toolbar">
        <div className="traffic-periods" role="group" aria-label="History period">
          {TRAFFIC_PERIODS.map((option) => (
            <Button
              key={option.id}
              type="button"
              variant="ghost"
              size="sm"
              className={`traffic-period${periodId === option.id ? " is-active" : ""}`}
              aria-pressed={periodId === option.id}
              title={`Show the past ${option.label} (${option.resolution})`}
              onClick={() => choosePeriod(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <div className="traffic-interval">
          <span className="traffic-interval-label">Selected interval</span>
          <strong className="traffic-interval-value">{intervalLabel(period)}</strong>
          <span className="traffic-interval-meta">
            {period.resolution} · Local time · History retained for up to 35 days
          </span>
        </div>
      </div>

      <div className="traffic-filters">
        <div className="traffic-filter">
          <span className="traffic-filter-label">Direction</span>
          <div className="traffic-segment" role="group" aria-label="Traffic direction">
            {DIRECTION_OPTIONS.map((option) => (
              <Button
                key={option.id}
                type="button"
                variant="ghost"
                size="xs"
                className={`traffic-segment-button${direction === option.id ? " is-active" : ""}`}
                aria-pressed={direction === option.id}
                onClick={() => setDirection(option.id)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="traffic-filter">
          <span className="traffic-filter-label">Activity type</span>
          <Select value={activity} onValueChange={setActivity}>
            <SelectTrigger size="sm" className="traffic-select" aria-label="Activity type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACTIVITY_OPTIONS.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="traffic-filter-summary">
          <span>
            Selected: {period.label.toLocaleLowerCase()} · {directionShort} · {activityShort}
          </span>
          {periodId !== DEFAULT_TRAFFIC_PERIOD && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => choosePeriod(DEFAULT_TRAFFIC_PERIOD)}
            >
              Last 24h
            </Button>
          )}
          {filtersActive && (
            <Button type="button" variant="ghost" size="xs" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      </div>

      <section className="traffic-stats" aria-label="Traffic totals">
        <HistoryStat
          label="Received"
          value={down.value}
          unit={down.unit}
          caption={`Downloaded · ${downShare}% of transfer`}
          tone="down"
          icon={ArrowDown}
          tint="var(--accent-primary)"
        />
        <HistoryStat
          label="Sent"
          value={up.value}
          unit={up.unit}
          caption={`Uploaded · ${upShare}% of transfer`}
          tone="up"
          icon={ArrowUp}
          tint="var(--accent-secondary)"
        />
        <HistoryStat
          label="Total transferred"
          value={total.value}
          unit={total.unit}
          caption={`Received + sent · ${period.label}`}
          icon={Gauge}
          tint="var(--text-secondary)"
        />
      </section>

      {hasTraffic ? (
        <>
          {period.previous && previousTotal ? (
            <section
              className="traffic-comparison"
              aria-label={`Comparison with the ${period.previousLabel}`}
            >
              <div className="traffic-comparison-copy">
                <span className="traffic-comparison-label">
                  {period.label} vs {period.previousLabel}
                </span>
                <p>
                  Your data consumption {changePercent >= 0 ? "increased" : "decreased"}{" "}
                  compared with the {period.previousLabel}.
                </p>
              </div>
              <div className="traffic-comparison-values">
                <span className={`traffic-change is-${changePercent >= 0 ? "up" : "down"}`}>
                  {changePercent > 0 ? "+" : ""}
                  {changePercent}%
                </span>
                <span className="traffic-comparison-figures">
                  Current{" "}
                  <strong>
                    {total.value} {total.unit}
                  </strong>{" "}
                  · Previous{" "}
                  <strong>
                    {previousTotal.value} {previousTotal.unit}
                  </strong>
                </span>
              </div>
            </section>
          ) : null}

          <TrafficHistoryChart
            period={period}
            focusIndex={focusIndex}
            onFocusIndex={toggleFocus}
            direction={direction}
          />

          {focused && (
            <div className="traffic-focus-bar" role="status">
              <div className="traffic-focus-item">
                <span>Focused interval</span>
                <strong>{bucketRange(period.id, focused.bucket)}</strong>
              </div>
              <div className="traffic-focus-item">
                <span>Received</span>
                <strong>{formatBytesString(focused.totals.downBytes)}</strong>
              </div>
              <div className="traffic-focus-item">
                <span>Sent</span>
                <strong>{formatBytesString(focused.totals.upBytes)}</strong>
              </div>
              <div className="traffic-focus-item">
                <span>Total</span>
                <strong>{formatBytesString(focused.totals.totalBytes)}</strong>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="traffic-focus-clear"
                onClick={() => toggleFocus(focusIndex)}
              >
                Clear focus
              </Button>
            </div>
          )}

          <div className={`traffic-body${selectedEvent ? " has-inspector" : ""}`}>
            <div className="traffic-main">
              <div className="traffic-columns">
                <section className="card traffic-card" aria-labelledby="traffic-apps-title">
                  <header className="traffic-card-head">
                    <div>
                      <h2 id="traffic-apps-title">Applications & services</h2>
                      <p>
                        {focused
                          ? `Estimated share within ${bucketRange(period.id, focused.bucket)}`
                          : `Combined transfer · ${period.label}`}
                      </p>
                    </div>
                    <span className="traffic-count">
                      {visibleApps.length === allApps.length
                        ? `${visibleApps.length} rows`
                        : `${visibleApps.length} of ${allApps.length}`}
                    </span>
                  </header>

                  <div className="traffic-apps-tools">
                    <label className="traffic-search">
                      <Search size={14} strokeWidth={1.8} aria-hidden="true" />
                      <Input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.currentTarget.value)}
                        placeholder="Search applications"
                        aria-label="Search applications"
                        className="traffic-search-input"
                      />
                    </label>
                    <Select value={sort} onValueChange={setSort}>
                      <SelectTrigger
                        size="sm"
                        className="traffic-select"
                        aria-label="Sort applications"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SORT_OPTIONS.map((option) => (
                          <SelectItem key={option.id} value={option.id}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {visibleApps.length > 0 ? (
                    <ul className="traffic-apps">
                      {visibleApps.map((app) => (
                        <AppRow
                          key={app.id}
                          app={app}
                          totalBytes={directionTotal}
                          direction={direction}
                        />
                      ))}
                    </ul>
                  ) : (
                    <div className="traffic-empty">
                      <strong>No applications match these filters.</strong>
                      <p>
                        Nothing is hidden from the totals above; only this list is filtered.
                      </p>
                      <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    </div>
                  )}

                  <p className="traffic-card-note">
                    {filtersActive
                      ? "Filtered list. The received, sent, and total figures above still describe the full interval."
                      : focused
                        ? "Row values are estimated by this period's app mix; the received, sent, and total figures above are the measured bucket totals."
                        : "Attributed applications plus the Unattributed row reconcile with the received and sent totals. Unknown traffic is shown, not dropped."}
                  </p>
                </section>

                <section className="card traffic-card" aria-labelledby="traffic-events-title">
                  <header className="traffic-card-head">
                    <div>
                      <h2 id="traffic-events-title">Notable activity</h2>
                      <p>Context for spikes and controls, not a connection log.</p>
                    </div>
                    <span className="traffic-count">{visibleEvents.length} events</span>
                  </header>

                  {visibleEvents.length > 0 ? (
                    <ul className="traffic-events">
                      {visibleEvents.map((event) => (
                        <EventItem
                          key={event.id}
                          event={event}
                          period={period}
                          selected={selectedEventId === event.id}
                          onSelect={() => openEvent(event)}
                        />
                      ))}
                    </ul>
                  ) : (
                    <div className="traffic-empty">
                      <strong>
                        {activity !== "all"
                          ? "No notable activity matches these filters."
                          : "No notable activity in this interval."}
                      </strong>
                      <p>
                        {activity !== "all"
                          ? "The activity type filter excludes every recorded event in view."
                          : "The selected interval moved data without a recorded event, so nothing is being inferred."}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => (activity !== "all" ? clearFilters() : toggleFocus(focusIndex))}
                      >
                        {activity !== "all" ? "Clear filters" : "Show the full period"}
                      </Button>
                    </div>
                  )}
                </section>
              </div>

              <p className="traffic-footnote">
                Traffic history aggregates transfer and notable event metadata. It does not
                include packet contents, a complete per-connection ledger, or reliable
                domain-level attribution.
              </p>
            </div>

            {selectedEvent && (
              <TrafficEvidencePanel
                event={selectedEvent}
                when={eventTime(period, selectedEvent.at)}
                interval={bucketRange(period.id, period.buckets[selectedEvent.bucketIndex])}
                onClose={() => setSelectedEventId(null)}
              />
            )}
          </div>
        </>
      ) : (
        <section className="card traffic-empty-state" role="status">
          <strong>No traffic recorded in this interval.</strong>
          <p>
            Oasis keeps up to 35 days of totals. Choose a longer period or wait for the next
            sample; this is different from history being unavailable.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => choosePeriod("day")}>
            Show the last 24 hours
          </Button>
        </section>
      )}
    </div>
  );
}
