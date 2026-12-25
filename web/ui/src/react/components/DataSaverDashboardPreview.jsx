import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Gauge,
  Leaf,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { formatBytes } from "../../utils/formatters.js";
import { Button } from "./ui/button.jsx";
import { TrafficChart } from "./TrafficChart.jsx";

const METRICS = [
  {
    label: "Currently throttled",
    value: "3",
    caption: "Applications restricted now",
    icon: ShieldAlert,
    tone: "warning",
  },
  {
    label: "Interventions today",
    value: "12",
    caption: "Across all applications",
    icon: Activity,
    tone: "accent",
  },
  {
    label: "Data usage restricted",
    value: "1.42",
    unit: "GB",
    caption: "Measured since the limit began",
    icon: Leaf,
    tone: "active",
  },
  {
    label: "Pending decisions",
    value: "2",
    caption: "Awaiting your attention",
    icon: AlertTriangle,
    tone: "danger",
  },
];

const PENDING = [
  {
    name: "Google Chrome",
    monogram: "C",
    brand: "chrome",
    reason: "High background bandwidth",
    age: "2 min ago",
  },
  {
    name: "Visual Studio Code",
    monogram: "VS",
    brand: "code",
    reason: "High background bandwidth",
    age: "5 min ago",
  },
];

const INTERVENTIONS = [
  { name: "Visual Studio Code", path: "C:\\Program Files\\Microsoft VS Code", rate: "48.6 KB/s", state: "Throttled", tone: "active", brand: "code", monogram: "VS" },
  { name: "Google Chrome", path: "C:\\Program Files\\Google\\Chrome", rate: "120 KB/s", state: "Throttled", tone: "active", brand: "chrome", monogram: "C" },
  { name: "OneDrive", path: "C:\\Users\\You\\AppData\\Local\\Microsoft\\OneDrive", rate: "32 KB/s", state: "Blocked", tone: "danger", brand: "cloud", monogram: "O" },
];

const ALLOWANCES = [
  { name: "Windows Update", monogram: "W", brand: "windows", detail: "Allowed at 11:15 AM", remaining: "24:09", progress: 68 },
  { name: "Microsoft Store", monogram: "M", brand: "store", detail: "Allowed at 11:21 AM", remaining: "18:42", progress: 51 },
];

const RECENT_ACTIVITY = [
  { title: "Throttled: OneDrive", detail: "Due to data budget rules · 11:35 AM", state: "Applied", tone: "active", icon: CheckCircle2 },
  { title: "Allowed: Windows Update", detail: "One-time allowance · 11:15 AM", state: "Allowed", tone: "accent", icon: Clock3 },
];

function formatThroughput(bytesPerSecond) {
  const rate = Math.max(0, Number(bytesPerSecond) || 0);
  if (rate >= 1024 * 1024) return `${(rate / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(rate / 1024)} KB/s`;
}

function Metric({ metric }) {
  const Icon = metric.icon;
  return (
    <article className="card saver-preview-metric">
      <div className="saver-preview-metric-label">
        <Icon size={15} strokeWidth={1.9} aria-hidden="true" />
        <span>{metric.label}</span>
      </div>
      <div className="saver-preview-metric-value">
        {metric.value}
        {metric.unit ? <span>{metric.unit}</span> : null}
      </div>
      <p>{metric.caption}</p>
      <span className={`saver-preview-metric-mark tone-${metric.tone}`} aria-hidden="true" />
    </article>
  );
}

function AppMark({ brand, monogram }) {
  return <span className={`saver-preview-app-mark brand-${brand}`} aria-hidden="true">{monogram}</span>;
}

function SectionHeading({ icon: Icon, title, detail, badge, action }) {
  return (
    <header className="saver-preview-section-heading">
      <div className="saver-preview-section-title">
        <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
        <div>
          <div className="saver-preview-heading-line">
            <h2>{title}</h2>
            {badge ? <span className={`saver-preview-count ${badge.tone}`}>{badge.label}</span> : null}
          </div>
          {detail ? <p>{detail}</p> : null}
        </div>
      </div>
      {action}
    </header>
  );
}

export function DataSaverDashboardPreview({ telemetry, onNavigate }) {
  const latest = telemetry.history.at(-1) || { downBps: 0, upBps: 0 };
  const sessionTotal = formatBytes(telemetry.summary.totalBytes);

  return (
    <div className="saver-preview-page">
      <section className="saver-preview-status" aria-label="Data Saver status preview">
        <span className="saver-preview-status-icon"><ShieldCheck size={23} strokeWidth={1.9} aria-hidden="true" /></span>
        <div className="saver-preview-status-copy">
          <div className="saver-preview-heading-line">
            <h2>Data Saver is active</h2>
            <span className="saver-preview-design-label">Design preview</span>
          </div>
          <p>Monitoring and managing data usage in real time.</p>
        </div>
        <div className="saver-preview-capture"><span />Traffic capture active</div>
      </section>

      <section className="saver-preview-metrics" aria-label="Data Saver summary">
        {METRICS.map((metric) => <Metric key={metric.label} metric={metric} />)}
      </section>

      <div className="saver-preview-main-grid">
        <div className="saver-preview-primary">
          <div className="saver-preview-chart-layout">
            <TrafficChart
              history={telemetry.history}
              title="Current Status"
              subtitle="(Past 1 Minute)"
              ariaLabel="Download and upload throughput over the past minute"
            />

            <aside className="card saver-preview-live-stats" aria-label="Live traffic and session data">
              <h2>Live traffic</h2>
              <div className="saver-preview-rate">
                <ArrowDown className="down" size={19} strokeWidth={2} aria-hidden="true" />
                <div><span>Current Download</span><strong>{formatThroughput(latest.downBps)}</strong></div>
              </div>
              <div className="saver-preview-rate">
                <ArrowUp className="up" size={19} strokeWidth={2} aria-hidden="true" />
                <div><span>Current Upload</span><strong>{formatThroughput(latest.upBps)}</strong></div>
              </div>
              <div className="saver-preview-session">
                <div className="saver-preview-session-label"><CalendarClock size={15} aria-hidden="true" />Session Data</div>
                <strong>{sessionTotal.value} {sessionTotal.unit}</strong>
                <span>Since monitoring started</span>
              </div>
              <div className="saver-preview-protection-state">
                <span className="saver-preview-state-dot" />3 apps under intervention
              </div>
            </aside>
          </div>

          <section className="card saver-preview-panel saver-preview-interventions">
            <SectionHeading
              icon={Gauge}
              title="Active Interventions"
              detail="Applications currently restricted to protect your data."
              badge={{ label: "3 active", tone: "active" }}
              action={<Button variant="ghost" size="sm" onClick={() => onNavigate("rules")}>Manage Rules <ChevronRight size={15} /></Button>}
            />
            <div className="saver-preview-intervention-list">
              {INTERVENTIONS.map((item) => (
                <div className="saver-preview-intervention-row" key={item.name}>
                  <AppMark brand={item.brand} monogram={item.monogram} />
                  <div className="saver-preview-app-copy"><strong>{item.name}</strong><span title={item.path}>{item.path}</span></div>
                  <div className="saver-preview-limit"><strong>{item.rate}</strong><span>Current limit</span></div>
                  <span className={`saver-preview-state-pill ${item.tone}`}>{item.state}</span>
                  <span className="saver-preview-row-end" aria-hidden="true">•••</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="saver-preview-secondary">
          <section className="card saver-preview-panel">
            <SectionHeading
              icon={AlertTriangle}
              title="Pending Decisions"
              detail="Live interventions needing review."
              badge={{ label: "2 awaiting", tone: "warning" }}
            />
            <div className="saver-preview-pending-list">
              {PENDING.map((item) => (
                <article className="saver-preview-pending-row" key={item.name}>
                  <AppMark brand={item.brand} monogram={item.monogram} />
                  <div className="saver-preview-app-copy"><strong>{item.name}</strong><span>{item.reason}</span><small>Latest notice · {item.age}</small></div>
                  <Button variant="outline" size="sm" onClick={() => onNavigate("datasaver")}>Review <ChevronRight size={14} /></Button>
                </article>
              ))}
            </div>
          </section>

          <section className="card saver-preview-panel">
            <SectionHeading
              icon={Clock3}
              title="Temporary Allowances"
              detail="Allow once, for a limited time."
              badge={{ label: "2 active", tone: "accent" }}
            />
            <div className="saver-preview-allowance-list">
              {ALLOWANCES.map((item) => (
                <article className="saver-preview-allowance" key={item.name}>
                  <AppMark brand={item.brand} monogram={item.monogram} />
                  <div className="saver-preview-allowance-copy"><strong>{item.name}</strong><span>{item.detail}</span><div className="saver-preview-progress"><span style={{ width: `${item.progress}%` }} /></div></div>
                  <strong className="saver-preview-countdown">{item.remaining}</strong>
                </article>
              ))}
            </div>
          </section>

          <section className="card saver-preview-panel">
            <SectionHeading
              icon={Activity}
              title="Recent Activity"
              action={<Button variant="ghost" size="sm" onClick={() => onNavigate("datasaver-history")}>View All <ArrowRight size={14} /></Button>}
            />
            <div className="saver-preview-recent-list">
              {RECENT_ACTIVITY.map((item) => {
                const Icon = item.icon;
                return (
                  <article className="saver-preview-recent-row" key={item.title}>
                    <Icon className={`tone-${item.tone}`} size={19} strokeWidth={2} aria-hidden="true" />
                    <div><strong>{item.title}</strong><span>{item.detail}</span></div>
                    <span className={`saver-preview-state-pill ${item.tone}`}>{item.state}</span>
                  </article>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}