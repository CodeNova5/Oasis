import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { html } from 'htm/preact';
import { Sidebar } from './components/Sidebar.js';
import { ApplicationDetail } from './components/ApplicationDetail.js';
import { ApplicationsPage } from './components/ApplicationsPage.js';
import { DataSaverPage } from './components/DataSaverPage.js';
import { NoticeStack } from './components/NoticeCard.js';
import { SummaryCard } from './components/SummaryCard.js';
import { TrafficChart } from './components/TrafficChart.js';
import { TrafficHistoryPage } from './components/TrafficHistoryPage.js';
import { ProcessTable } from './components/ProcessTable.js';
import { APP_ROUTES } from './navigation.js';
import {
  advanceTelemetry,
  applyOverviewPayload,
  collectIconKeys,
  createEmptyTelemetry,
  createInitialTelemetry,
} from './state/overviewStore.js';
import { isAvailable, onEvent, performNoticeAction, request } from './bridge/client.js';
import { allowOnceMinutes, formatBytes } from './utils/formatters.js';

export function App() {
  const nativeAvailable = isAvailable();
  // Native payloads are the real source; the local generator only runs in a
  // plain browser or if the running desktop build lacks overview.status.
  const [bridgeOk, setBridgeOk] = useState(nativeAvailable);
  const [telemetry, setTelemetry] = useState(
    nativeAvailable ? createEmptyTelemetry : createInitialTelemetry,
  );
  const [paused, setPaused] = useState(false);
  const [icons, setIcons] = useState({});
  // Notices pushed by the native coordinator. Only the three most recent are
  // kept: the coordinator already folds repeats, so this is a small stack of
  // distinct decisions rather than a feed.
  const [notices, setNotices] = useState([]);
  const [noticeStatus, setNoticeStatus] = useState('');
  const [noticeError, setNoticeError] = useState('');
  // The application detail the Inspect action opens. Null means the shell shows
  // the selected section; the window itself keeps hosting the same page.
  const [applicationView, setApplicationView] = useState(null);
  const [selectedApplication, setSelectedApplication] = useState(null);
  const [page, setPage] = useState('overview');
  const route = APP_ROUTES[page] || APP_ROUTES.overview;
  const requestedIcons = useRef(new Set());

  useEffect(() => {
    document.title = applicationView
      ? 'Application | Oasis'
      : `${route.section === 'application-detail' ? selectedApplication?.name || route.title : route.title} | Oasis`;
  }, [applicationView, route.section, route.title, selectedApplication]);

  const dismissNotice = (key) => {
    setNotices((previous) => previous.filter((notice) => notice.key !== key));
  };

  const resolveNotice = (key, action, result) => {
    // Read the window off the notice before retiring it, so this fallback copy
    // cannot drift from the native label if the constant changes.
    const notice = notices.find((entry) => entry.key === key);
    dismissNotice(key);
    const fallback = action === 'allow_once'
      ? `Allowed for ${allowOnceMinutes(notice?.allowOnceTtlMinutes)} minutes. This flow is paused; other transfers are still checked.`
      : 'Always allowed. A pinned rule now covers this application.';
    setNoticeStatus(result?.message || fallback);
  };

  // Inspect is a read: the native side returns the retained decision and the
  // application metadata the detail view renders. It applies nothing.
  const openNoticeApplication = useCallback(async (key) => {
    if (!key) return;
    setNoticeError('');
    try {
      const result = await performNoticeAction(key, 'inspect');
      setApplicationView({
        key,
        notice: result?.notice ?? null,
        application: result?.application ?? null,
      });
    } catch (error) {
      setNoticeError(error.message || 'The application detail could not be loaded.');
    }
  }, [page]);

  useEffect(() => {
    if (!nativeAvailable) return undefined;

    return onEvent((event, payload) => {
      if (!payload || !payload.key) return;

      // The tray applied an action for this notice; retire the card here too,
      // because the notice is resolved on both surfaces.
      if (event === 'datasaver.notice.resolved') {
        setNotices((previous) => previous.filter((notice) => notice.key !== payload.key));
        return;
      }

      // The tray's Inspect action asks the page to open the same detail view.
      if (event === 'datasaver.notice.inspect') {
        openNoticeApplication(payload.key);
        return;
      }

      if (event !== 'datasaver.notice') return;
      setNoticeStatus('');
      setNotices((previous) => {
        // The same key replaces its older card and moves to the top.
        const next = previous.filter((notice) => notice.key !== payload.key);
        next.unshift(payload);
        return next.slice(0, 3);
      });
    });
  }, [nativeAvailable, openNoticeApplication]);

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

          request('overview.icon', { name: key }, { timeoutMs: 5000 })
            .then((result) => {
              const icon = result?.icon;
              if (typeof icon !== 'string' || !icon.startsWith('data:image/')) {
                requestedIcons.current.delete(key);
                return;
              }
              setIcons((previous) => (
                previous[key] === icon ? previous : { ...previous, [key]: icon }
              ));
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
          const payload = await request('overview.status');
          if (!cancelled) {
            setTelemetry((previous) => applyOverviewPayload(previous, payload));
            requestIcons(payload);
          }
        } catch (error) {
          if (!cancelled) {
            console.warn('overview.status unavailable, using preview data.', error);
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

  const total = formatBytes(telemetry.summary.totalBytes);
  const download = formatBytes(telemetry.summary.downloadBytes);
  const upload = formatBytes(telemetry.summary.uploadBytes);
  const navigateTo = (nextPage) => {
    if (!APP_ROUTES[nextPage]) return;
    setApplicationView(null);
    setSelectedApplication(null);
    setPage(nextPage);
  };

  const openApplication = (application) => {
    setApplicationView(null);
    setSelectedApplication(application);
    setPage('application-detail');
  };

  return html`
    <div class="app-shell">
      <${Sidebar}
        paused=${paused}
        onTogglePause=${() => setPaused((value) => !value)}
        activePage=${page === 'application-detail' ? 'applications' : page}
        onNavigate=${navigateTo}
      />

      <main class="workspace">
        <header class="workspace-header">
          <div class="page-heading">
            <nav class="breadcrumbs" aria-label="Breadcrumb">
              <ol>
                ${[...route.breadcrumbs, ...(applicationView
                  ? ['Application']
                  : route.section === 'application-detail'
                    ? [selectedApplication?.name || 'Application']
                    : [])]
                  .map((label, index, crumbs) => html`
                    <li key=${`${label}-${index}`}>
                      ${index > 0 ? html`<span aria-hidden="true">></span>` : null}
                      <span aria-current=${index === crumbs.length - 1 ? 'page' : undefined}>
                        ${label}
                      </span>
                    </li>
                  `)}
              </ol>
            </nav>
            <h1 class="workspace-title">
              ${applicationView || route.section === 'application-detail'
                ? 'Application details'
                : route.title}
            </h1>
          </div>
          <span
            class=${`status-pill${paused ? ' is-paused' : ''}${!bridgeOk ? ' is-preview' : ''}`}
            role="status"
            title=${bridgeOk ? 'Reading live data from the native service' : 'The native overview service is unavailable; showing preview data'}
          >
            <span class="status-dot"></span>
            ${paused ? 'Monitoring Paused' : bridgeOk ? 'Monitoring Active' : 'Preview Data'}
          </span>
        </header>

        <div class="workspace-content">
          ${applicationView
            ? html`
                <${ApplicationDetail}
                  view=${applicationView}
                  backLabel=${`Back to ${route.title}`}
                  onBack=${() => setApplicationView(null)}
                />
              `
            : html`
                <${NoticeStack}
                  notices=${notices}
                  onDismiss=${dismissNotice}
                  onResolved=${resolveNotice}
                  onInspect=${openNoticeApplication}
                />
                ${noticeStatus
                  ? html`<p class="notice-status" role="status">${noticeStatus}</p>`
                  : null}
                ${noticeError
                  ? html`<p class="notice-error" role="alert">${noticeError}</p>`
                  : null}

                ${route.section === 'datasaver'
                  ? html`<${DataSaverPage} view=${route.view} onNavigate=${navigateTo} />`
                  : route.section === 'traffic'
                    ? html`<${TrafficHistoryPage} />`
                    : route.section === 'applications'
                      ? html`<${ApplicationsPage} onOpenApplication=${openApplication} />`
                    : route.section === 'application-detail'
                      ? html`<${ApplicationsPage}
                          view="detail"
                          application=${selectedApplication}
                          onBack=${() => navigateTo('applications')}
                        />`
                      : html`
                      <section class="summary-grid" aria-label="Session totals">
                        <${SummaryCard}
                          label="Total Data Usage"
                          icon="gauge"
                          tint="var(--accent-primary)"
                          value=${total.value}
                          unit=${total.unit}
                          caption="Session Total"
                        />
                        <${SummaryCard}
                          label="Download"
                          icon="down"
                          tint="var(--accent-secondary)"
                          value=${download.value}
                          unit=${download.unit}
                          caption="Total Received"
                        />
                        <${SummaryCard}
                          label="Upload"
                          icon="up"
                          tint="var(--status-active)"
                          value=${upload.value}
                          unit=${upload.unit}
                          caption="Total Sent"
                        />
                      </section>

                      <${TrafficChart} history=${telemetry.history} />

                      <${ProcessTable}
                        processes=${telemetry.processes}
                        processCount=${telemetry.processCount}
                        icons=${icons}
                      />
                    `}
              `}
        </div>
      </main>
    </div>
  `;
}
