import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Gauge } from "lucide-react";
import { Badge } from "./ui/badge.jsx";
import { Button } from "./ui/button.jsx";
import { TrafficEvidencePanel } from "./TrafficEvidencePanel.jsx";
import { TrafficHistoryChart, bucketRange } from "./TrafficHistoryChart.jsx";
import {
  DEFAULT_TRAFFIC_PERIOD,
  TRAFFIC_PERIODS,
  focusBreakdown,
  getTrafficHistory,
} from "../../data/trafficHistoryPreview.js";
import { formatBytes, formatBytesString } from "../../utils/formatters.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const SEVERITY_LABELS = {
  info: "Notable",
  warning: "Review",
  critical: "Critical",
};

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

function AppRow({ app, totalBytes }) {
  const share = totalBytes > 0 ? (app.totalBytes / totalBytes) * 100 : 0;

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
          <span style={{ width: `${Math.max(share, app.totalBytes > 0 ? 1.5 : 0)}%` }}></span>
        </span>
      </div>
      <div className="traffic-app-values">
        <strong>{formatBytesString(app.totalBytes)}</strong>
        <span>{share.toFixed(1)}%</span>
        <small>
          {formatBytesString(app.downBytes)} received · {formatBytesString(app.upBytes)} sent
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
 * Analytics first: period totals, a receive/send timeline, a ranked
 * application breakdown with an explicit unattributed row, and notable events
 * that open a docked evidence inspector. Selecting a chart bucket focuses the
 * breakdown and the event feed on that interval.
 *
 * Every figure is sample data until the native Activity history query is
 * added to the WebView bridge; the page says so instead of implying live
 * monitoring.
 */
export function TrafficHistoryPage() {
  const [periodId, setPeriodId] = useState(DEFAULT_TRAFFIC_PERIOD);
  const [focusIndex, setFocusIndex] = useState(null);
  const [selectedEventId, setSelectedEventId] = useState(null);

  const period = useMemo(() => getTrafficHistory(periodId), [periodId]);
  const focused = focusIndex === null ? null : focusBreakdown(period, focusIndex);
  const activeApps = focused ? focused.apps : period.apps;
  const activeTotals = focused ? focused.totals : period.totals;
  const visibleEvents = focused
    ? period.events.filter((event) => event.bucketIndex === focusIndex)
    : period.events;
  const selectedEvent =
    period.events.find((event) => event.id === selectedEventId) || null;

  if (!period) {
    return (
      <section className="card traffic-empty-state" role="status">
        <strong>History is not available yet.</strong>
        <p>
          The activity store has not returned a history window for this period. Nothing is
          being inferred from the missing data.
        </p>
      </section>
    );
  }

  const hasTraffic = period.totals.totalBytes > 0;
  const down = formatBytes(period.totals.downBytes);
  const up = formatBytes(period.totals.upBytes);
  const total = formatBytes(period.totals.totalBytes);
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
            <span>Updated {clock(period.end)}</span>
          </p>
        </div>
        <div className="traffic-head-status">
          <Badge variant="outline" className="traffic-tier is-likely">
            Preview data
          </Badge>
          <span>Native history not connected</span>
        </div>
      </header>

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
          <TrafficHistoryChart
            period={period}
            focusIndex={focusIndex}
            onFocusIndex={toggleFocus}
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
                    <span className="traffic-count">{activeApps.length} rows</span>
                  </header>

                  <ul className="traffic-apps">
                    {activeApps.map((app) => (
                      <AppRow key={app.id} app={app} totalBytes={activeTotals.totalBytes} />
                    ))}
                  </ul>

                  <p className="traffic-card-note">
                    {focused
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
                      <strong>No notable activity in this interval.</strong>
                      <p>
                        The selected interval moved data without a recorded event, so
                        nothing is being inferred.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => toggleFocus(focusIndex)}
                      >
                        Show the full period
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
