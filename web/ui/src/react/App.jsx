import { useEffect, useRef, useState } from "react";
import { Sidebar } from "./components/Sidebar.jsx";
import { ProcessTable } from "./components/ProcessTable.jsx";
import { StagePlaceholder } from "./components/StagePlaceholder.jsx";
import { SummaryCard } from "./components/SummaryCard.jsx";
import { TrafficChart } from "./components/TrafficChart.jsx";
import { APP_ROUTES } from "../navigation.js";
import {
  advanceTelemetry,
  applyOverviewPayload,
  collectIconKeys,
  createEmptyTelemetry,
  createInitialTelemetry,
} from "../state/overviewStore.js";
import { isAvailable, request } from "../bridge/client.js";
import { formatBytes } from "../utils/formatters.js";

/**
 * Same telemetry contract as the Preact shell: poll `overview.status` once a
 * second while the native bridge answers, fall back to the local generator
 * when it does not, and stop while monitoring is paused.
 */
function useOverviewTelemetry() {
  const nativeAvailable = isAvailable();
  const [bridgeOk, setBridgeOk] = useState(nativeAvailable);
  const [telemetry, setTelemetry] = useState(
    nativeAvailable ? createEmptyTelemetry : createInitialTelemetry,
  );
  const [paused, setPaused] = useState(false);
  const [icons, setIcons] = useState({});
  const requestedIcons = useRef(new Set());

  useEffect(() => {
    if (paused) return undefined;

    if (bridgeOk) {
      let cancelled = false;
      let inFlight = false;

      // Icons travel outside the one-second status: each executable is asked
      // for once and its data URI is kept for the life of the page.
      const requestIcons = (payload) => {
        for (const key of collectIconKeys(payload?.processes)) {
          if (requestedIcons.current.has(key)) continue;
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
            .catch((error) => {
              requestedIcons.current.delete(key);
              console.warn(`overview.icon unavailable for ${key}.`, error);
            });
        }
      };

      const poll = async () => {
        if (inFlight) return;
        inFlight = true;
        try {
          const payload = await request("overview.status");
          if (!cancelled) {
            setTelemetry((previous) => applyOverviewPayload(previous, payload));
            requestIcons(payload);
          }
        } catch (error) {
          if (!cancelled) {
            console.warn("overview.status unavailable, using preview data.", error);
            setBridgeOk(false);
            setTelemetry((previous) => advanceTelemetry(previous));
          }
        } finally {
          inFlight = false;
        }
      };

      poll();
      const timer = setInterval(poll, 1000);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }

    const timer = setInterval(() => setTelemetry(advanceTelemetry), 1000);
    return () => clearInterval(timer);
  }, [paused, bridgeOk]);

  return {
    bridgeOk,
    telemetry,
    paused,
    togglePaused: () => setPaused((value) => !value),
    icons,
  };
}

function OverviewPage({ telemetry, icons }) {
  const total = formatBytes(telemetry.summary.totalBytes);
  const download = formatBytes(telemetry.summary.downloadBytes);
  const upload = formatBytes(telemetry.summary.uploadBytes);

  return (
    <>
      <section className="summary-grid" aria-label="Session totals">
        <SummaryCard
          label="Total Data Usage"
          icon="gauge"
          tint="var(--accent-primary)"
          value={total.value}
          unit={total.unit}
          caption="Session Total"
        />
        <SummaryCard
          label="Download"
          icon="down"
          tint="var(--accent-secondary)"
          value={download.value}
          unit={download.unit}
          caption="Total Received"
        />
        <SummaryCard
          label="Upload"
          icon="up"
          tint="var(--status-active)"
          value={upload.value}
          unit={upload.unit}
          caption="Total Sent"
        />
      </section>

      <TrafficChart history={telemetry.history} />

      <ProcessTable
        processes={telemetry.processes}
        processCount={telemetry.processCount}
        icons={icons}
      />
    </>
  );
}

export default function App() {
  const { bridgeOk, telemetry, paused, togglePaused, icons } = useOverviewTelemetry();
  const [page, setPage] = useState("overview");
  const route = APP_ROUTES[page] || APP_ROUTES.overview;

  useEffect(() => {
    document.title = `${route.title} | Oasis`;
  }, [route.title]);

  const navigateTo = (nextPage) => {
    if (!APP_ROUTES[nextPage]) return;
    setPage(nextPage);
  };

  return (
    <div className="app-shell">
      <Sidebar
        paused={paused}
        onTogglePause={togglePaused}
        activePage={page}
        onNavigate={navigateTo}
      />

      <main className="workspace">
        <header className="workspace-header">
          <div className="page-heading">
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <ol>
                {route.breadcrumbs.map((label, index, crumbs) => (
                  <li key={`${label}-${index}`}>
                    {index > 0 ? <span aria-hidden="true">&gt;</span> : null}
                    <span aria-current={index === crumbs.length - 1 ? "page" : undefined}>
                      {label}
                    </span>
                  </li>
                ))}
              </ol>
            </nav>
            <h1 className="workspace-title">{route.title}</h1>
          </div>
          <span
            className={`status-pill${paused ? " is-paused" : ""}${!bridgeOk ? " is-preview" : ""}`}
            role="status"
            title={
              bridgeOk
                ? "Reading live data from the native service"
                : "The native overview service is unavailable; showing preview data"
            }
          >
            <span className="status-dot"></span>
            {paused ? "Monitoring Paused" : bridgeOk ? "Monitoring Active" : "Preview Data"}
          </span>
        </header>

        <div className="workspace-content">
          {route.section === "overview" ? (
            <OverviewPage telemetry={telemetry} icons={icons} />
          ) : (
            <StagePlaceholder title={route.title} />
          )}
        </div>
      </main>
    </div>
  );
}
