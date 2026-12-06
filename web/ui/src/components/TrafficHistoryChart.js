import { useEffect, useRef, useState } from 'preact/hooks';
import { html } from 'htm/preact';
import { formatBytesString } from '../utils/formatters.js';

const HEIGHT = 252;
const PAD_LEFT = 64;
const PAD_RIGHT = 14;
const PAD_TOP = 30;
const PAD_BOTTOM = 28;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function pad(value) {
  return String(value).padStart(2, '0');
}

function clock(timestamp) {
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function monthDay(timestamp) {
  const date = new Date(timestamp);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function weekday(timestamp) {
  const date = new Date(timestamp);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()}`;
}

function bucketLabel(periodId, timestamp) {
  if (periodId === 'month') return monthDay(timestamp);
  if (periodId === 'week') return weekday(timestamp);
  if (periodId === 'day') return `${WEEKDAYS[new Date(timestamp).getDay()]} ${clock(timestamp)}`;
  return clock(timestamp);
}

function bucketSpan(periodId, bucket) {
  if (periodId === 'month') return monthDay(bucket.start);
  if (periodId === 'day') return `${monthDay(bucket.start)} ${clock(bucket.start)} – ${clock(bucket.end)}`;
  if (periodId === 'week') {
    return `${WEEKDAYS[new Date(bucket.start).getDay()]} ${clock(bucket.start)} – ${clock(bucket.end)}`;
  }
  return `${clock(bucket.start)} – ${clock(bucket.end)}`;
}

/**
 * Rounds a byte value up to a short axis maximum. Keeping the unit stable
 * means the labels read 0 / 5 GB / 10 GB instead of mixing MB and GB ticks.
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
  if (!value) return '0';
  const formatted = formatBytesString(value);
  return formatted.replace('.0 ', ' ');
}

function severityOf(events) {
  let severity = 'info';
  for (const event of events) {
    if (event.severity === 'critical') return 'critical';
    if (event.severity === 'warning') severity = 'warning';
  }
  return severity;
}

const MARKER_COLORS = {
  info: 'var(--accent-primary)',
  warning: 'var(--status-warning)',
  critical: 'var(--status-danger)',
};

export function TrafficHistoryChart({ period, focusIndex = null, onFocus }) {
  const wrapperRef = useRef(null);
  const [width, setWidth] = useState(640);
  const [hoverIndex, setHoverIndex] = useState(null);

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver((entries) => {
      const measured = entries[0].contentRect.width;
      if (measured > 0) setWidth(Math.round(measured));
    });
    observer.observe(element);
    setWidth(Math.round(element.clientWidth) || 640);

    return () => observer.disconnect();
  }, []);

  const buckets = period?.buckets || [];
  const count = buckets.length;

  useEffect(() => {
    setHoverIndex(null);
  }, [period?.id]);

  if (count === 0) {
    return html`
      <section class="card chart-card traffic-chart-card">
        <header class="chart-header">
          <h2 class="chart-title">Traffic over time</h2>
        </header>
        <p class="chart-empty">No traffic history is available for this interval.</p>
      </section>
    `;
  }

  const plotWidth = Math.max(1, width - PAD_LEFT - PAD_RIGHT);
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const baselineY = PAD_TOP + plotHeight;
  const slot = plotWidth / count;
  const barWidth = Math.max(1.5, Math.min(slot * 0.68, 24));
  const totalPeak = buckets.reduce((maximum, bucket) => Math.max(maximum, bucket.totalBytes), 0);
  const yMax = niceCeilBytes(Math.max(totalPeak, 1024) * 1.1);

  const xFor = (index) => PAD_LEFT + (index + 0.5) * slot;
  const topFor = (index) => (
    baselineY - (Math.min(buckets[index].totalBytes, yMax) / yMax) * plotHeight
  );

  const peakIndex = buckets.reduce(
    (best, bucket, index) => (bucket.totalBytes > buckets[best].totalBytes ? index : best),
    0,
  );
  const peakTime = bucketLabel(period.id, buckets[peakIndex].start);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round((count - 1) * fraction));
  const gridLines = [0, 0.25, 0.5, 0.75, 1];

  const eventsAt = (index) => period.events.filter((event) => event.bucketIndex === index);

  const indexFromPointer = (clientX) => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const relative = clientX - rect.left - PAD_LEFT;
    return Math.max(0, Math.min(count - 1, Math.floor(relative / slot)));
  };

  const handlePointerMove = (event) => {
    const index = indexFromPointer(event.clientX);
    if (index !== null) setHoverIndex(index);
  };

  const handleSelect = (index) => {
    if (typeof onFocus !== 'function' || index === null) return;
    onFocus(index === focusIndex ? null : index);
  };

  const handleKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight'
      && event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    event.preventDefault();
    if (event.key === 'Enter' || event.key === ' ') {
      handleSelect(hoverIndex ?? focusIndex ?? 0);
      return;
    }

    const current = hoverIndex ?? focusIndex ?? 0;
    const next = event.key === 'ArrowLeft'
      ? Math.max(0, current - 1)
      : Math.min(count - 1, current + 1);
    setHoverIndex(next);
  };

  const activePoint = hoverIndex === null ? null : buckets[hoverIndex];
  const activeEvents = hoverIndex === null ? [] : eventsAt(hoverIndex);
  const activeRange = activePoint
    ? bucketSpan(period.id, buckets[hoverIndex])
    : '';
  const tooltipLeft = hoverIndex === null
    ? 0
    : Math.max(92, Math.min(Math.max(92, width - 92), xFor(hoverIndex)));

  return html`
    <section class="card chart-card traffic-chart-card" aria-labelledby="traffic-chart-title">
      <header class="chart-header">
        <div>
          <h2 class="chart-title" id="traffic-chart-title">
            Traffic over time
            <span class="chart-subtitle">(${period.label})</span>
          </h2>
          <p class="traffic-chart-caption">
            Peak ${formatBytesString(totalPeak)} at ${peakTime}
            <span aria-hidden="true">·</span>
            Click or use Enter on a bar to focus that interval
          </p>
        </div>
        <div class="chart-legend" aria-label="Chart legend">
          <span class="legend-item"><span class="legend-dot legend-dot-down"></span>Received</span>
          <span class="legend-item"><span class="legend-dot legend-dot-up"></span>Sent</span>
        </div>
      </header>

      <div
        class="chart-plot traffic-chart-plot"
        ref=${wrapperRef}
        role="group"
        tabIndex="0"
        aria-label=${`Stacked received and sent traffic for the past ${period.label}. Use left and right arrows to inspect intervals, and Enter to focus one.`}
        onPointerMove=${handlePointerMove}
        onPointerLeave=${() => setHoverIndex(null)}
        onClick=${(event) => handleSelect(indexFromPointer(event.clientX))}
        onKeyDown=${handleKeyDown}
      >
        <svg
          class="chart-svg"
          width=${width}
          height=${HEIGHT}
          viewBox=${`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label=${`${period.label} of traffic, peak ${formatBytesString(totalPeak)} at ${peakTime}. Received in blue, sent in green.`}
        >
          ${gridLines.map((fraction) => {
            const y = PAD_TOP + fraction * plotHeight;
            return html`
              <g key=${`grid-${fraction}`}>
                <line
                  x1=${PAD_LEFT}
                  y1=${y}
                  x2=${width - PAD_RIGHT}
                  y2=${y}
                  stroke="var(--border-subtle)"
                  stroke-width="1"
                />
                <text x=${PAD_LEFT - 10} y=${y + 4} text-anchor="end" class="chart-axis-label">
                  ${axisLabel(yMax * (1 - fraction))}
                </text>
              </g>
            `;
          })}

          ${ticks.map((index, position) => html`
            <text
              key=${`tick-${index}-${position}`}
              x=${xFor(index)}
              y=${HEIGHT - 6}
              text-anchor=${position === 0 ? 'start' : position === ticks.length - 1 ? 'end' : 'middle'}
              class="chart-axis-label"
            >
              ${bucketLabel(period.id, buckets[index].start)}
            </text>
          `)}

          ${focusIndex !== null && html`
            <rect
              x=${PAD_LEFT + focusIndex * slot}
              y=${PAD_TOP}
              width=${slot}
              height=${plotHeight}
              fill="var(--accent-primary)"
              fill-opacity="0.08"
            />
          `}

          ${hoverIndex !== null && hoverIndex !== focusIndex && html`
            <rect
              x=${PAD_LEFT + hoverIndex * slot}
              y=${PAD_TOP}
              width=${slot}
              height=${plotHeight}
              fill="var(--text-primary)"
              fill-opacity="0.035"
            />
          `}

          ${buckets.map((bucket) => {
            const x = xFor(bucket.index) - barWidth / 2;
            const downHeight = (bucket.downBytes / yMax) * plotHeight;
            const upHeight = (bucket.upBytes / yMax) * plotHeight;
            const totalHeight = Math.max(
              bucket.totalBytes > 0 ? 1.2 : 0,
              downHeight + upHeight,
            );
            const downY = baselineY - downHeight;
            const upY = downY - upHeight;
            const highlighted = bucket.index === focusIndex || bucket.index === hoverIndex;

            return html`
              <g key=${`bar-${bucket.index}`}>
                ${bucket.totalBytes > 0 && html`
                  <rect
                    x=${x}
                    y=${baselineY - totalHeight}
                    width=${barWidth}
                    height=${totalHeight}
                    rx=${Math.min(1.8, barWidth / 2)}
                    fill="var(--border-subtle)"
                    fill-opacity="0.25"
                  />
                `}
                ${bucket.downBytes > 0 && html`
                  <rect
                    x=${x}
                    y=${downY}
                    width=${barWidth}
                    height=${Math.max(downHeight, 0.8)}
                    rx=${Math.min(1.8, barWidth / 2)}
                    fill="var(--accent-primary)"
                    fill-opacity=${highlighted ? 0.98 : 0.82}
                  />
                `}
                ${bucket.upBytes > 0 && html`
                  <rect
                    x=${x}
                    y=${upY}
                    width=${barWidth}
                    height=${Math.max(upHeight, 0.8)}
                    rx=${Math.min(1.8, barWidth / 2)}
                    fill="var(--accent-secondary)"
                    fill-opacity=${highlighted ? 0.98 : 0.82}
                  />
                `}
              </g>
            `;
          })}

          <line
            x1=${PAD_LEFT}
            y1=${topFor(peakIndex)}
            x2=${width - PAD_RIGHT}
            y2=${topFor(peakIndex)}
            stroke="var(--border-strong)"
            stroke-width="1"
            stroke-dasharray="3 4"
          />
          <circle
            cx=${xFor(peakIndex)}
            cy=${topFor(peakIndex)}
            r="2.6"
            fill="var(--text-primary)"
            stroke="var(--bg-canvas)"
            stroke-width="1.5"
          />

          ${period.events.map((event) => {
            const events = eventsAt(event.bucketIndex);
            if (events.length === 0 || events[0].id !== event.id) return null;
            const severity = severityOf(events);
            const markerX = xFor(event.bucketIndex);
            const markerY = 12;
            const barTop = topFor(event.bucketIndex);

            return html`
              <g key=${`marker-${event.bucketIndex}`}>
                <title>
                  ${events.map((entry) => `${bucketLabel(period.id, entry.at)} · ${entry.title}`).join('\n')}
                </title>
                <line
                  x1=${markerX}
                  y1=${markerY + 5}
                  x2=${markerX}
                  y2=${Math.max(markerY + 5, barTop - 3)}
                  stroke=${MARKER_COLORS[severity]}
                  stroke-width="1"
                  stroke-dasharray="2 3"
                  stroke-opacity="0.5"
                />
                <circle
                  cx=${markerX}
                  cy=${markerY}
                  r="3.2"
                  fill=${MARKER_COLORS[severity]}
                  stroke="var(--bg-canvas)"
                  stroke-width="1.5"
                />
              </g>
            `;
          })}

          ${focusIndex !== null && html`
            <rect
              x=${xFor(focusIndex) - barWidth / 2 - 1.5}
              y=${topFor(focusIndex) - 1.5}
              width=${barWidth + 3}
              height=${Math.max(2, baselineY - topFor(focusIndex) + 1.5)}
              rx=${Math.min(2.4, barWidth / 2)}
              fill="none"
              stroke="var(--accent-primary)"
              stroke-width="1.5"
            />
          `}
        </svg>

        ${activePoint && html`
          <div
            class="chart-tooltip traffic-tooltip"
            style=${{ left: `${tooltipLeft}px` }}
            role="status"
          >
            <span class="tooltip-time">${activeRange}</span>
            <span class="traffic-tooltip-row">
              <span>Received</span>
              <strong class="tooltip-down">${formatBytesString(activePoint.downBytes)}</strong>
            </span>
            <span class="traffic-tooltip-row">
              <span>Sent</span>
              <strong class="tooltip-up">${formatBytesString(activePoint.upBytes)}</strong>
            </span>
            <span class="traffic-tooltip-total">
              ${formatBytesString(activePoint.totalBytes)} total
              ${activeEvents.length > 0
                ? ` · ${activeEvents.length} notable ${activeEvents.length === 1 ? 'event' : 'events'}`
                : ''}
            </span>
          </div>
        `}
      </div>

      <p class="traffic-chart-hint">
        Bars stack received and sent bytes. Markers flag notable activity;
        hovering shows totals, and selecting a bar focuses its app mix and events.
      </p>
    </section>
  `;
}
