import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytesString } from "../../utils/formatters.js";

const HEIGHT = 264;
const PAD_LEFT = 64;
const PAD_RIGHT = 14;
const PAD_TOP = 26;
const PAD_BOTTOM = 28;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const SEVERITY_RANK = { info: 0, warning: 1, critical: 2 };
const MARKER_COLORS = {
  info: "var(--text-muted)",
  warning: "var(--status-warning)",
  critical: "var(--status-danger)",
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

function tickLabel(periodId, timestamp) {
  if (periodId === "month") return monthDay(timestamp);
  if (periodId === "week") return `${WEEKDAYS[new Date(timestamp).getDay()]} ${new Date(timestamp).getDate()}`;
  if (periodId === "day") return clock(timestamp);
  return clock(timestamp);
}

export function bucketRange(periodId, bucket) {
  if (periodId === "month") return monthDay(bucket.start);
  if (periodId === "day") {
    return `${monthDay(bucket.start)} ${clock(bucket.start)} – ${clock(bucket.end)}`;
  }
  if (periodId === "week") {
    return `${WEEKDAYS[new Date(bucket.start).getDay()]} ${clock(bucket.start)} – ${clock(bucket.end)}`;
  }
  return `${clock(bucket.start)} – ${clock(bucket.end)}`;
}

/**
 * Rounds a byte value up to a short axis maximum. Keeping the unit stable means
 * the labels read 0 / 5 GB / 10 GB instead of mixing MB and GB ticks.
 */
function niceCeilBytes(value) {
  const units = [1, 1024, 1024 ** 2, 1024 ** 3, 1024 ** 4];
  let unit = 1;
  for (const candidate of units) {
    if (value >= candidate) unit = candidate;
  }

  const scaled = value / unit;
  const base = 10 ** Math.floor(Math.log10(scaled));
  const normalized = scaled / base;
  const steps = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const step = steps.find((candidate) => normalized <= candidate + 1e-9) || 10;
  return step * base * unit;
}

function axisLabel(value) {
  if (!value) return "0";
  return formatBytesString(value).replace(".0 ", " ");
}

function severityOf(events) {
  let severity = "info";
  for (const event of events) {
    if (SEVERITY_RANK[event.severity] > SEVERITY_RANK[severity]) {
      severity = event.severity;
    }
  }
  return severity;
}

/**
 * Stacked receive/send history for the selected period.
 *
 * The chart is the page's primary investigation surface: hovering a bucket
 * shows its exact totals, the markers flag notable activity, and clicking a
 * bucket (or marker) focuses it, which updates the breakdown and the event
 * feed in the page above. Selection is also reachable from the keyboard:
 * arrows move the hovered bucket, Enter selects it, Escape clears it.
 */
export function TrafficHistoryChart({ period, focusIndex, onFocusIndex, direction = "both" }) {
  const plotRef = useRef(null);
  const [width, setWidth] = useState(720);
  const [hoverIndex, setHoverIndex] = useState(null);

  useEffect(() => {
    const element = plotRef.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver((entries) => {
      const measured = entries[0].contentRect.width;
      if (measured > 0) setWidth(Math.round(measured));
    });
    observer.observe(element);
    setWidth(Math.round(element.clientWidth) || 720);

    return () => observer.disconnect();
  }, []);

  const eventsByBucket = useMemo(() => {
    const map = new Map();
    for (const event of period.events) {
      const list = map.get(event.bucketIndex) || [];
      list.push(event);
      map.set(event.bucketIndex, list);
    }
    return map;
  }, [period]);

  const count = period.buckets.length;
  const plotWidth = Math.max(1, width - PAD_LEFT - PAD_RIGHT);
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const baselineY = PAD_TOP + plotHeight;
  const slot = plotWidth / Math.max(1, count);
  const barWidth = Math.max(1.5, slot * 0.62);

  const valueFor = (bucket) =>
    direction === "down"
      ? bucket.downBytes
      : direction === "up"
        ? bucket.upBytes
        : bucket.totalBytes;

  let peakIndex = 0;
  for (let index = 1; index < count; index += 1) {
    if (valueFor(period.buckets[index]) > valueFor(period.buckets[peakIndex])) {
      peakIndex = index;
    }
  }

  const peak = period.buckets[peakIndex];
  const yMax = niceCeilBytes(
    period.buckets.reduce((max, bucket) => Math.max(max, valueFor(bucket)), 0),
  );
  const showReceived = direction !== "up";
  const showSent = direction !== "down";
  const directionLabel =
    direction === "down" ? "received bytes" : direction === "up" ? "sent bytes" : "received and sent bytes";

  const xFor = (index) => PAD_LEFT + slot * (index + 0.5);
  const heightFor = (bytes) => (bytes / yMax) * plotHeight;
  const topFor = (index) => baselineY - heightFor(valueFor(period.buckets[index]));

  const tickIndices =
    count > 1
      ? [0, Math.round((count - 1) * 0.25), Math.round((count - 1) * 0.5),
        Math.round((count - 1) * 0.75), count - 1]
      : [0];

  const activeIndex = hoverIndex ?? focusIndex;
  const activeBucket = activeIndex === null ? null : period.buckets[activeIndex];
  const activeEvents = activeIndex === null ? [] : eventsByBucket.get(activeIndex) || [];
  const tooltipLeft =
    activeIndex === null ? 0 : Math.max(110, Math.min(width - 110, xFor(activeIndex)));

  const indexFromPointer = (clientX) => {
    const rect = plotRef.current.getBoundingClientRect();
    const relativeX = clientX - rect.left - PAD_LEFT;
    return Math.max(0, Math.min(count - 1, Math.floor(relativeX / slot)));
  };

  const select = (index) => {
    setHoverIndex(index);
    onFocusIndex(index);
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      const current = hoverIndex ?? focusIndex ?? 0;
      setHoverIndex(Math.max(0, Math.min(count - 1, current + step)));
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const index = hoverIndex ?? focusIndex;
      if (index !== null) onFocusIndex(index);
      return;
    }
    if (event.key === "Escape") {
      setHoverIndex(null);
      onFocusIndex(null);
    }
  };

  if (!count) {
    return (
      <section className="card traffic-chart-card">
        <header className="chart-header">
          <h2 className="chart-title">Usage timeline</h2>
        </header>
        <p className="chart-empty">No history buckets were returned for this period.</p>
      </section>
    );
  }

  return (
    <section className="card traffic-chart-card" aria-labelledby="traffic-timeline-title">
      <header className="chart-header">
        <div>
          <h2 className="chart-title" id="traffic-timeline-title">
            Usage timeline <span className="chart-subtitle">{period.label}</span>
          </h2>
          <p className="traffic-chart-caption">
            {direction === "down" ? "Received" : direction === "up" ? "Sent" : "Received and sent"} bytes per {period.bucketLabel}
            <span aria-hidden="true">·</span>
            Peak {bucketRange(period.id, peak)} · {formatBytesString(valueFor(peak))}
          </p>
        </div>
        <div className="chart-legend">
          {showReceived && (
            <span className="legend-item">
              <span className="legend-dot legend-dot-down"></span>Received
            </span>
          )}
          {showSent && (
            <span className="legend-item">
              <span className="legend-dot legend-dot-up"></span>Sent
            </span>
          )}
        </div>
      </header>

      <div
        className="chart-plot traffic-chart-plot"
        ref={plotRef}
        tabIndex={0}
        role="group"
        aria-label={`Usage timeline of ${directionLabel} for ${period.label}. Use the arrow keys to inspect an interval, Enter to focus it, Escape to clear.`}
        onPointerMove={(event) => setHoverIndex(indexFromPointer(event.clientX))}
        onPointerLeave={() => setHoverIndex(null)}
        onClick={(event) => select(indexFromPointer(event.clientX))}
        onKeyDown={handleKeyDown}
      >
        <svg
          className="chart-svg"
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={`${directionLabel} per ${period.bucketLabel} over ${period.label}`}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
            const y = PAD_TOP + fraction * plotHeight;
            return (
              <g key={`grid-${fraction}`}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={width - PAD_RIGHT}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeWidth="1"
                />
                <text x={PAD_LEFT - 10} y={y + 4} textAnchor="end" className="chart-axis-label">
                  {axisLabel(yMax * (1 - fraction))}
                </text>
              </g>
            );
          })}

          {tickIndices.map((index, position) => (
            <text
              key={`tick-${index}`}
              x={xFor(index)}
              y={HEIGHT - 6}
              textAnchor={
                position === 0
                  ? "start"
                  : position === tickIndices.length - 1
                    ? "end"
                    : "middle"
              }
              className="chart-axis-label"
            >
              {tickLabel(period.id, period.buckets[index].start)}
            </text>
          ))}

          {period.buckets.map((bucket, index) => {
            const downHeight = showReceived ? heightFor(bucket.downBytes) : 0;
            const upHeight = showSent ? heightFor(bucket.upBytes) : 0;
            const downY = baselineY - downHeight;
            const upY = downY - upHeight;
            const highlighted = index === focusIndex || index === activeIndex;
            const x = xFor(index) - barWidth / 2;

            return (
              <g key={`bar-${bucket.index}`}>
                {bucket.totalBytes > 0 && (
                  <rect
                    x={x}
                    y={baselineY - downHeight - upHeight}
                    width={barWidth}
                    height={downHeight + upHeight}
                    rx={Math.min(1.8, barWidth / 2)}
                    fill="var(--border-subtle)"
                    fillOpacity="0.25"
                  />
                )}
                {showReceived && bucket.downBytes > 0 && (
                  <rect
                    x={x}
                    y={downY}
                    width={barWidth}
                    height={Math.max(downHeight, 0.8)}
                    rx={Math.min(1.8, barWidth / 2)}
                    fill="var(--accent-primary)"
                    fillOpacity={highlighted ? 0.98 : 0.82}
                  />
                )}
                {showSent && bucket.upBytes > 0 && (
                  <rect
                    x={x}
                    y={upY}
                    width={barWidth}
                    height={Math.max(upHeight, 0.8)}
                    rx={Math.min(1.8, barWidth / 2)}
                    fill="var(--accent-secondary)"
                    fillOpacity={highlighted ? 0.98 : 0.82}
                  />
                )}
              </g>
            );
          })}

          <line
            x1={PAD_LEFT}
            y1={topFor(peakIndex)}
            x2={width - PAD_RIGHT}
            y2={topFor(peakIndex)}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <circle
            cx={xFor(peakIndex)}
            cy={topFor(peakIndex)}
            r="2.6"
            fill="var(--text-primary)"
            stroke="var(--bg-canvas)"
            strokeWidth="1.5"
          />

          {[...eventsByBucket.entries()].map(([bucketIndex, events]) => {
            const severity = severityOf(events);
            const markerX = xFor(bucketIndex);
            const markerY = 12;

            return (
              <g key={`marker-${bucketIndex}`} className="traffic-marker">
                <title>
                  {events
                    .map((entry) => `${bucketRange(period.id, period.buckets[bucketIndex])} · ${entry.title}`)
                    .join("\n")}
                </title>
                <line
                  x1={markerX}
                  y1={markerY + 5}
                  x2={markerX}
                  y2={Math.max(markerY + 5, topFor(bucketIndex) - 3)}
                  stroke={MARKER_COLORS[severity]}
                  strokeWidth="1"
                  strokeDasharray="2 3"
                  strokeOpacity="0.5"
                />
                <circle
                  cx={markerX}
                  cy={markerY}
                  r="3.2"
                  fill={MARKER_COLORS[severity]}
                  stroke="var(--bg-canvas)"
                  strokeWidth="1.5"
                />
              </g>
            );
          })}

          {focusIndex !== null && (
            <rect
              x={xFor(focusIndex) - barWidth / 2 - 1.5}
              y={topFor(focusIndex) - 1.5}
              width={barWidth + 3}
              height={Math.max(2, baselineY - topFor(focusIndex) + 1.5)}
              rx={Math.min(2.4, barWidth / 2)}
              fill="none"
              stroke="var(--accent-primary)"
              strokeWidth="1.5"
            />
          )}
        </svg>

        {activeBucket && (
          <div className="chart-tooltip traffic-tooltip" style={{ left: `${tooltipLeft}px` }} role="status">
            <span className="tooltip-time">{bucketRange(period.id, activeBucket)}</span>
            {showReceived && (
              <span className="traffic-tooltip-row">
                <span>Received</span>
                <strong className="tooltip-down">{formatBytesString(activeBucket.downBytes)}</strong>
              </span>
            )}
            {showSent && (
              <span className="traffic-tooltip-row">
                <span>Sent</span>
                <strong className="tooltip-up">{formatBytesString(activeBucket.upBytes)}</strong>
              </span>
            )}
            <span className="traffic-tooltip-total">
              {formatBytesString(valueFor(activeBucket))}{" "}
              {direction === "both" ? "total" : direction === "down" ? "received" : "sent"}
              {activeEvents.length > 0
                ? ` · ${activeEvents.length} notable ${activeEvents.length === 1 ? "event" : "events"}`
                : ""}
            </span>
          </div>
        )}
      </div>

      <p className="traffic-chart-hint">
        Bars stack received and sent bytes. Markers flag notable activity; select a bar to
        focus its interval, application mix, and events.
      </p>
    </section>
  );
}
