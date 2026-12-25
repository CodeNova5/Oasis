import { useCallback, useEffect, useRef, useState } from "react";
import { Sidebar } from "./components/Sidebar.jsx";
import { ApplicationDetail } from "./components/ApplicationDetail.jsx";
import { ApplicationsPage } from "./components/ApplicationsPage.jsx";
import { DataSaverPage } from "./components/DataSaverPage.jsx";
import { ProcessTable } from "./components/ProcessTable.jsx";
import { RulesPage } from "./components/RulesPage.jsx";
import { StagePlaceholder } from "./components/StagePlaceholder.jsx";
import { SummaryCard } from "./components/SummaryCard.jsx";
import { TrafficChart } from "./components/TrafficChart.jsx";
import { TrafficHistoryPage } from "./components/TrafficHistoryPage.jsx";
import { APP_ROUTES } from "../navigation.js";
import {
  advanceTelemetry,
  applyOverviewPayload,
  collectIconKeys,
  createEmptyTelemetry,
  createInitialTelemetry,
} from "../state/overviewStore.js";
import {
  getResolutionHistory,
  isAvailable,
  markResolution,
  onEvent,
  performNoticeAction,
  reopenResolution,
  request,
} from "../bridge/client.js";
import { noticeFailurePhase, payloadEvidence } from "../state/interventionModel.js";
import { allowOnceMinutes, formatBytes } from "../utils/formatters.js";

/**
 * Same telemetry contract as the original shell: poll `overview.status` once a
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
  const nativeAvailable = isAvailable();
  const { bridgeOk, telemetry, paused, togglePaused, icons } = useOverviewTelemetry();
  const [page, setPage] = useState("overview");
  const [isDashboardPreview, setIsDashboardPreview] = useState(
    () =>
      import.meta.env.DEV &&
      new URLSearchParams(window.location.search).get("preview") === "data-saver",
  );
  const [DashboardPreview, setDashboardPreview] = useState(null);
  // Notices pushed by the native coordinator. Only the three most recent are
  // kept: the coordinator already folds repeats, so this is a small stack of
  // distinct decisions rather than a feed.
  const [notices, setNotices] = useState([]);
  // The rich screen needs the evidence summary, which the push does not carry.
  // Each notice resolves it once through the read-only Inspect action; until
  // then the card shows a loading state, and a missing reply is explicit.
  const [evidenceByKey, setEvidenceByKey] = useState({});
  const [evidenceStates, setEvidenceStates] = useState({});
  const [resolutions, setResolutions] = useState({});
  const [resolutionHistory, setResolutionHistory] = useState([]);
  const [noticeStatus, setNoticeStatus] = useState("");
  const [noticeError, setNoticeError] = useState("");
  // The application evidence the Inspect action opens. Null means the shell
  // shows the selected section; the window itself keeps hosting the same page.
  const [selectedApplication, setSelectedApplication] = useState(null);
  const [applicationView, setApplicationView] = useState(null);
  // The one live notice shown on the single-application intervention page.
  const [interventionKey, setInterventionKey] = useState("");
  // Development-only notices, loaded so the plain-browser preview can open the
  // full intervention page. A packaged build has the native bridge instead.
  const [previewActive, setPreviewActive] = useState(false);
  const route = isDashboardPreview
    ? APP_ROUTES.datasaver
    : APP_ROUTES[page] || APP_ROUTES.overview;

  const interventionName = interventionKey
    ? evidenceByKey[interventionKey]?.executable || "Intervention"
    : "";

  useEffect(() => {
    if (!isDashboardPreview) return undefined;

    let cancelled = false;
    import("./components/DataSaverDashboardPreview.jsx").then((module) => {
      if (!cancelled) setDashboardPreview(() => module.DataSaverDashboardPreview);
    });

    return () => {
      cancelled = true;
    };
  }, [isDashboardPreview]);

  useEffect(() => {
    const title =
      page === "datasaver-intervention" && interventionName
        ? interventionName
        : applicationView
          ? "Application"
          : route.section === "application-detail"
            ? selectedApplication?.name || route.title
            : route.title;
    document.title = `${title} | Oasis`;
  }, [
    applicationView,
    interventionName,
    page,
    route.section,
    route.title,
    selectedApplication,
  ]);

  useEffect(() => {
    if (nativeAvailable || !import.meta.env.DEV) return undefined;

    let cancelled = false;
    import("../data/dataSaverPreview.js")
      .then(({ PREVIEW_INTERVENTIONS }) => {
        if (cancelled) return;
        setNotices(PREVIEW_INTERVENTIONS.notices);
        setEvidenceByKey(PREVIEW_INTERVENTIONS.evidenceByKey);
        setEvidenceStates(
          Object.fromEntries(
            PREVIEW_INTERVENTIONS.notices.map((notice) => [
              notice.key,
              PREVIEW_INTERVENTIONS.evidenceByKey[notice.key] ? "ready" : "missing",
            ]),
          ),
        );
        setResolutions(PREVIEW_INTERVENTIONS.resolutions);
        setResolutionHistory(PREVIEW_INTERVENTIONS.resolutionHistory || []);
        setPreviewActive(true);
      })
      .catch(() => {
        // A failed fixture load leaves the honest empty state.
      });

    return () => {
      cancelled = true;
    };
  }, [nativeAvailable]);

  useEffect(() => {
    if (!nativeAvailable) return undefined;
    let cancelled = false;
    getResolutionHistory()
      .then((payload) => {
        if (!cancelled && Array.isArray(payload?.entries)) {
          setResolutionHistory(payload.entries);
        }
      })
      .catch(() => {
        // A failed history read leaves the honest empty history.
      });
    return () => {
      cancelled = true;
    };
  }, [nativeAvailable]);

  const markIssueResolved = useCallback(async (entry) => {
    if (previewActive || !nativeAvailable) {
      const stored = {
        ...entry,
        resolvedAt: new Date().toISOString(),
      };
      setResolutionHistory((previous) => [
        stored,
        ...previous.filter((item) => item.key !== stored.key),
      ]);
      return stored;
    }
    const result = await markResolution(entry);
    const stored = result?.entry || {
      ...entry,
      resolvedAt: new Date().toISOString(),
    };
    setResolutionHistory((previous) => [
      stored,
      ...previous.filter((item) => item.key !== stored.key),
    ]);
    return stored;
  }, [previewActive, nativeAvailable]);

  const reopenResolvedIssue = useCallback(async (key) => {
    if (!key) return;
    if (previewActive || !nativeAvailable) {
      setResolutionHistory((previous) =>
        previous.filter((item) => item.key !== key),
      );
      return;
    }
    await reopenResolution(key);
    setResolutionHistory((previous) =>
      previous.filter((item) => item.key !== key),
    );
  }, [previewActive, nativeAvailable]);

  const dismissNotice = (key) => {
    // Keep a small result line after the card goes away, so a resolved
    // intervention does not disappear without a trace.
    const resolution = resolutions[key];
    if (resolution?.phase === "resolved") {
      const notice = notices.find((entry) => entry.key === key);
      const fallback =
        resolution.action === "allow_once"
          ? `Allowed for ${allowOnceMinutes(notice?.allowOnceTtlMinutes)} minutes. This flow is paused; other transfers are still checked.`
          : "Always allowed. A pinned rule now covers this application.";
      setNoticeStatus(resolution.message || fallback);
    }
    setNotices((previous) => previous.filter((notice) => notice.key !== key));
  };

  // Applies one action and records its outcome against the notice key. The
  // component keeps the pending/confirmation state; this owns the bridge call
  // so a tray-applied action and a page-applied action land in the same place.
  const applyNoticeAction = useCallback(async (key, token, options = {}) => {
    setNoticeError("");
    // The overview keeps a time-limited allowance in view after its notice is
    // dismissed, so the result carries the moment it started and its label.
    const notice = notices.find((entry) => entry.key === key) ?? null;
    const allowance = {
      decidedAt: Date.now(),
      ttlMinutes: allowOnceMinutes(notice?.allowOnceTtlMinutes),
      label: evidenceByKey?.[key]?.executable || notice?.title || "",
    };
    // In the browser preview nothing is applied; the result is display state.
    if (previewActive) {
      const message =
        token === "always_allow"
          ? "Always allowed. A pinned rule now covers this application."
          : "Allowed for 60 minutes. This flow is paused; other transfers are still checked.";
      setResolutions((previous) => ({
        ...previous,
        [key]: { phase: "resolved", action: token, message, ...allowance },
      }));
      return { message };
    }
    try {
      const result = await performNoticeAction(key, token, {
        confirmed: Boolean(options.confirmed),
      });
      setResolutions((previous) => ({
        ...previous,
        [key]: {
          phase: "resolved",
          action: token,
          message: result?.message || "",
          ...allowance,
        },
      }));
      return result;
    } catch (error) {
      // Expired and unavailable states are different from a refused action:
      // the first has no recovery, the second can be retried once the service is
      // back, and only a plain failure is a retryable action error.
      setResolutions((previous) => ({
        ...previous,
        [key]: {
          phase: noticeFailurePhase(error),
          action: token,
          message: error.message || "",
        },
      }));
      throw error;
    }
  }, [previewActive, notices, evidenceByKey]);

  const loadNoticeEvidence = useCallback(async (key) => {
    if (!key) return;
    // A retry re-enters the loading state, so the card never sits on a stale
    // "unavailable" message while a fresh read is in flight.
    setEvidenceStates((previous) => ({ ...previous, [key]: "loading" }));
    try {
      const result = await performNoticeAction(key, "inspect");
      const summary = result?.notice ?? null;
      if (summary) {
        setEvidenceByKey((previous) => ({ ...previous, [key]: summary }));
        setEvidenceStates((previous) => ({ ...previous, [key]: "ready" }));
      } else {
        setEvidenceStates((previous) => ({ ...previous, [key]: "missing" }));
      }
    } catch (error) {
      const phase = noticeFailurePhase(error);
      setEvidenceStates((previous) => ({
        ...previous,
        [key]:
          phase === "expired"
            ? "expired"
            : phase === "bridge-unavailable"
              ? "bridge-unavailable"
              : "missing",
      }));
    }
  }, []);

  // Inspect is a read: the native side returns the retained decision and the
  // application metadata the evidence view renders. It applies nothing.
  const openNoticeApplication = useCallback(async (key) => {
    if (!key) return;
    setNoticeError("");
    try {
      const result = await performNoticeAction(key, "inspect");
      setApplicationView({
        key,
        notice: result?.notice ?? null,
        application: result?.application ?? null,
      });
    } catch (error) {
      setNoticeError(error.message || "The application detail could not be loaded.");
    }
  }, []);

  useEffect(() => {
    if (!nativeAvailable) return undefined;

    return onEvent((event, payload) => {
      if (!payload || !payload.key) return;

      // The tray applied an action for this notice. The action is resolved on
      // both surfaces, but the card stays until dismissed so its result state
      // is visible instead of the intervention vanishing mid-read.
      if (event === "datasaver.notice.resolved") {
        setResolutions((previous) => ({
          ...previous,
          [payload.key]: {
            phase: "resolved",
            action: payload.action || "allow_once",
            message: payload.message || "",
            decidedAt: Date.now(),
            ttlMinutes: allowOnceMinutes(payload.allowOnceTtlMinutes),
            label: payload.title || "",
          },
        }));
        return;
      }

      // The tray's Inspect action asks the page to open the same evidence view.
      if (event === "datasaver.notice.inspect") {
        openNoticeApplication(payload.key);
        return;
      }

      if (event !== "datasaver.notice") return;
      setNoticeStatus("");
      // A repeat of the same key is a fresh notice, as in the native ledger:
      // drop an older result so the card cannot stay stuck in a resolved state.
      setResolutions((previous) => {
        if (!(payload.key in previous)) return previous;
        const next = { ...previous };
        delete next[payload.key];
        return next;
      });
      // Newer native builds put the evidence summary in the push itself. An
      // older build omits it, so the card reads it once through Inspect.
      const inlineEvidence = payloadEvidence(payload);
      if (inlineEvidence) {
        setEvidenceByKey((previous) => ({ ...previous, [payload.key]: inlineEvidence }));
        setEvidenceStates((previous) => ({ ...previous, [payload.key]: "ready" }));
      } else {
        setEvidenceStates((previous) => ({ ...previous, [payload.key]: "loading" }));
      }
      setNotices((previous) => {
        // The same key replaces its older card and moves to the top.
        const next = previous.filter((notice) => notice.key !== payload.key);
        next.unshift(payload);
        return next.slice(0, 3);
      });
      if (!inlineEvidence) loadNoticeEvidence(payload.key);
    });
  }, [nativeAvailable, openNoticeApplication, loadNoticeEvidence]);

  // Evidence and resolution maps are keyed by notice; a notice that is
  // dismissed or pushed out of the stack must not leave its entry behind for
  // the rest of a long-running session. A running temporary allowance is the
  // one exception: it stays visible until its time is up.
  useEffect(() => {
    const live = new Set(notices.map((notice) => notice.key));
    const now = Date.now();
    const prune = (map) => {
      const entries = Object.entries(map);
      const kept = entries.filter(([key]) => live.has(key));
      if (kept.length === entries.length) return map;
      return Object.fromEntries(kept);
    };
    const keepRunningAllowance = ([key, resolution]) => {
      if (live.has(key)) return true;
      if (resolution?.phase !== "resolved" || resolution.action !== "allow_once") {
        return false;
      }
      if (!Number.isFinite(resolution.decidedAt)) return false;
      const minutes = allowOnceMinutes(resolution.ttlMinutes);
      return resolution.decidedAt + minutes * 60 * 1000 > now;
    };
    setEvidenceByKey(prune);
    setEvidenceStates(prune);
    setResolutions((previous) => {
      const entries = Object.entries(previous);
      const kept = entries.filter(keepRunningAllowance);
      if (kept.length === entries.length) return previous;
      return Object.fromEntries(kept);
    });
  }, [notices]);

  const navigateTo = (nextPage) => {
    if (!APP_ROUTES[nextPage]) return;
    if (isDashboardPreview) {
      setIsDashboardPreview(false);
      const url = new URL(window.location.href);
      url.searchParams.delete("preview");
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    }
    setApplicationView(null);
    setSelectedApplication(null);
    setInterventionKey("");
    setPage(nextPage);
  };

  // Opens the dedicated page for one application's live intervention. The
  // notice stays in the stack, so navigating back shows it unchanged.
  const openIntervention = (key) => {
    if (!key) return;
    setApplicationView(null);
    setSelectedApplication(null);
    setInterventionKey(key);
    setPage("datasaver-intervention");
  };

  // The Applications list opens one row in the same window; the shell keeps
  // hosting the page and simply renders the detail subpage in its place.
  const openApplication = (application) => {
    setApplicationView(null);
    setSelectedApplication(application);
    setPage("application-detail");
  };

  return (
    <div className="app-shell">
      <Sidebar
        paused={paused}
        onTogglePause={togglePaused}
        activePage={
          isDashboardPreview
            ? "datasaver"
            : page === "application-detail"
            ? "applications"
            : page === "datasaver-history"
              ? "datasaver"
              : page
        }
        onNavigate={navigateTo}
      />

      <main className="workspace">
        <header className="workspace-header">
          <div className="page-heading">
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <ol>
                {[
                  ...route.breadcrumbs,
                  ...(interventionName ? [interventionName] : []),
                  ...(applicationView
                    ? ["Application"]
                    : route.section === "application-detail"
                      ? [selectedApplication?.name || "Application"]
                      : []),
                ].map(
                  (label, index, crumbs) => (
                    <li key={`${label}-${index}`}>
                      {index > 0 ? <span aria-hidden="true">&gt;</span> : null}
                      <span aria-current={index === crumbs.length - 1 ? "page" : undefined}>
                        {label}
                      </span>
                    </li>
                  ),
                )}
              </ol>
            </nav>
            <h1 className="workspace-title">
              {applicationView || route.section === "application-detail"
                ? "Application details"
                : route.title}
            </h1>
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
            {isDashboardPreview
              ? "Design Preview"
              : paused
                ? "Monitoring Paused"
                : bridgeOk
                  ? "Monitoring Active"
                  : "Preview Data"}
          </span>
        </header>

        <div className="workspace-content">
          {applicationView ? (
            <ApplicationDetail
              view={applicationView}
              backLabel={`Back to ${route.title}`}
              onBack={() => setApplicationView(null)}
            />
          ) : (
            <>
              {/* Live Data Saver notices are shown only on the Data Saver pages. */}
              {noticeStatus ? (
                <p className="notice-status" role="status">
                  {noticeStatus}
                </p>
              ) : null}
              {noticeError ? (
                <p className="notice-error" role="alert">
                  {noticeError}
                </p>
              ) : null}

              {isDashboardPreview ? (
                DashboardPreview ? (
                  <DashboardPreview telemetry={telemetry} onNavigate={navigateTo} />
                ) : (
                  <p role="status">Loading dashboard preview…</p>
                )
              ) : route.section === "overview" ? (
                <OverviewPage telemetry={telemetry} icons={icons} />
              ) : route.section === "datasaver" ? (
                <DataSaverPage
                  view={route.view}
                  onNavigate={navigateTo}
                  onOpenIntervention={openIntervention}
                  interventionKey={interventionKey}
                  processes={telemetry.processes}
                  processIcons={icons}
                  interventions={{
                    notices,
                    evidenceByKey,
                    evidenceStates,
                    resolutions,
                    resolutionHistory,
                    onAction: applyNoticeAction,
                    onDismiss: dismissNotice,
                    onInspect: openNoticeApplication,
                    onRetryEvidence: loadNoticeEvidence,
                    onMarkResolved: markIssueResolved,
                    onUndoResolved: reopenResolvedIssue,
                  }}
                />
              ) : route.section === "traffic" ? (
                <TrafficHistoryPage />
              ) : route.section === "applications" ? (
                <ApplicationsPage onOpenApplication={openApplication} />
              ) : route.section === "application-detail" ? (
                <ApplicationsPage
                  view="detail"
                  application={selectedApplication}
                  onBack={() => navigateTo("applications")}
                />
              ) : route.section === "rules" ? (
                <RulesPage />
              ) : (
                <StagePlaceholder title={route.title} />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
