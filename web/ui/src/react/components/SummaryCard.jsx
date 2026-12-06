import { ArrowDown, ArrowUp, Gauge } from "lucide-react";

const ICONS = {
  gauge: Gauge,
  down: ArrowDown,
  up: ArrowUp,
};

export function SummaryCard({ label, icon, value, unit, caption, tint }) {
  const Icon = ICONS[icon] || ICONS.gauge;

  return (
    <article className="card kpi-card">
      <header className="kpi-header">
        <span className="kpi-label">{label}</span>
        <span
          className="kpi-icon"
          style={{
            color: tint,
            backgroundColor: `color-mix(in srgb, ${tint} 12%, transparent)`,
          }}
        >
          <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
        </span>
      </header>
      <div className="kpi-value tabular-nums">
        <span>{value}</span>
        <span className="kpi-unit">{unit}</span>
      </div>
      <span className="kpi-caption">{caption}</span>
    </article>
  );
}
