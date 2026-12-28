/**
 * @file    servicemain.cpp
 * @brief   OasisService.exe: the always-on Oasis recorder.
 *
 * Runs as a Windows service (LocalSystem, automatic start) and records network
 * usage with the same backend the UI used to host: capture, per-application
 * accounting, Activity history, Data Saver and policies. The UI process
 * (Oasis.exe) connects to the local pipe and never records anything itself.
 *
 * Run with --console to run the same recorder in a normal console window for
 * testing. Double-clicking the exe (no Service Control Manager) also falls
 * back to console mode.
 */
#include <windows.h>

#include <QApplication>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QTimer>

#include <cstring>
#include <thread>

#include "api/backendapi.h"
#include "core/oasispaths.h"
#include "core/servicehost.h"
#include "core/version.h"
#include "network/datasavernotification.h"
#include "network/networkwidget.h"
#include "service/ipcserver.h"

#include <QByteArray>

namespace {

SERVICE_STATUS_HANDLE g_statusHandle = nullptr;
SERVICE_STATUS g_status = {};
HANDLE g_stopEvent = nullptr;
HANDLE g_backendDoneEvent = nullptr;
HANDLE g_serviceReadyEvent = nullptr;
volatile LONG g_dispatchFailed = 0;

void logService(const QString &message)
{
    const QString dir = OasisPaths::serviceDataDir();
    QDir().mkpath(dir);
    QFile file(QDir(dir).filePath(QStringLiteral("OasisService.log")));
    if (!file.open(QIODevice::WriteOnly | QIODevice::Append | QIODevice::Text))
        return;
    const QString line = QStringLiteral("%1 %2\n")
                             .arg(QDateTime::currentDateTime().toString(
                                      QStringLiteral("yyyy-MM-dd HH:mm:ss")),
                                  message);
    file.write(line.toUtf8());
}

// Runs the recorder until stop is requested. Always called on the process main
// thread, because Qt widgets and timers require it.
int runBackend(int argc, char **argv, bool serviceMode)
{
    // The Windows display plugin crashes when the process started by the
    // Service Control Manager (session 0) creates QApplication. The recorder
    // never shows a window, so it uses Qt's minimal platform plugin instead.
    if (serviceMode)
        qputenv("QT_QPA_PLATFORM", QByteArrayLiteral("minimal"));
    QApplication app(argc, argv);
    app.setApplicationName(APP_NAME);
    app.setApplicationVersion(APP_VERSION_STR);
    app.setOrganizationName(APP_COMPANY);

    // LocalSystem has its own AppData folder; recorder data lives in ProgramData.
    OasisPaths::setDataDir(OasisPaths::serviceDataDir());
    QDir().mkpath(OasisPaths::dataDir());
    logService(QStringLiteral("Recorder starting (data: %1)").arg(OasisPaths::dataDir()));

    ServiceHost services;
    services.start();
    logService(QStringLiteral("Recorder started (capturing: %1)")
                   .arg(services.isCapturing() ? QStringLiteral("yes")
                                               : QStringLiteral("no")));

    IpcServer server(&services);
    server.start();

    QObject::connect(
        &services, &ServiceHost::notificationPosted, &app,
        [&services, &server](const AppNotification &notification, int suppressedCount) {
            // The evidence is retained before the notice is announced, so the
            // pushed message can carry the Inspect summary as well.
            NetworkWidget *network = services.network();
            DataSaverNotifications::DecisionNotice evidence;
            const bool hasEvidence =
                network && network->noticeEvidence(notification.effectiveKey(), &evidence);
            server.pushEvent(BackendApi::noticeEvent(
                notification, suppressedCount, hasEvidence ? &evidence : nullptr));
        });
    QObject::connect(&services, &ServiceHost::noticeInspectionRequested, &app,
                     [&server](const QString &key) {
                         server.pushEvent(BackendApi::noticeInspectionEvent(key));
                     });
    if (NetworkWidget *network = services.network()) {
        QObject::connect(
            network, &NetworkWidget::dataSaverNoticeResolved, &app,
            [&server](const QString &key, const QString &token) {
                server.pushEvent(BackendApi::noticeResolvedEvent(key, token));
            });
        QObject::connect(network, &NetworkWidget::policiesChanged, &app,
                         [&server]() { server.pushEvent(BackendApi::rulesChangedEvent()); });
        QObject::connect(
            network, &NetworkWidget::policyReconciliationFinished, &app,
            [&server](const ReconciliationReport &) {
                server.pushEvent(BackendApi::rulesChangedEvent());
            });
    }

    QTimer stopPoll;
    stopPoll.setInterval(250);
    QObject::connect(&stopPoll, &QTimer::timeout, &app, [&app]() {
        if (g_stopEvent && WaitForSingleObject(g_stopEvent, 0) == WAIT_OBJECT_0)
            app.quit();
    });
    stopPoll.start();

    const int code = app.exec();
    logService(QStringLiteral("Recorder stopping"));
    server.stop();
    services.stop();
    logService(QStringLiteral("Recorder stopped"));
    if (g_backendDoneEvent)
        SetEvent(g_backendDoneEvent);
    return code;
}

void WINAPI serviceCtrlHandler(DWORD control)
{
    switch (control) {
    case SERVICE_CONTROL_STOP:
    case SERVICE_CONTROL_SHUTDOWN:
        if (g_status.dwCurrentState == SERVICE_RUNNING) {
            g_status.dwCurrentState = SERVICE_STOP_PENDING;
            g_status.dwWaitHint = 20000;
            SetServiceStatus(g_statusHandle, &g_status);
        }
        if (g_stopEvent)
            SetEvent(g_stopEvent);
        break;
    case SERVICE_CONTROL_INTERROGATE:
        SetServiceStatus(g_statusHandle, &g_status);
        break;
    default:
        break;
    }
}

void WINAPI serviceMain(DWORD, LPWSTR *)
{
    g_statusHandle = RegisterServiceCtrlHandlerW(L"OasisService", serviceCtrlHandler);
    if (!g_statusHandle) {
        logService(QStringLiteral("RegisterServiceCtrlHandler failed: %1").arg(GetLastError()));
        if (g_serviceReadyEvent)
            SetEvent(g_serviceReadyEvent);
        return;
    }

    g_status.dwServiceType = SERVICE_WIN32_OWN_PROCESS;
    g_status.dwCurrentState = SERVICE_START_PENDING;
    g_status.dwControlsAccepted = 0;
    g_status.dwWaitHint = 20000;
    SetServiceStatus(g_statusHandle, &g_status);

    g_status.dwCurrentState = SERVICE_RUNNING;
    g_status.dwControlsAccepted = SERVICE_ACCEPT_STOP | SERVICE_ACCEPT_SHUTDOWN;
    g_status.dwWaitHint = 0;
    SetServiceStatus(g_statusHandle, &g_status);

    // Tell main() that the Service Manager accepted us and the backend can run.
    if (g_serviceReadyEvent)
        SetEvent(g_serviceReadyEvent);

    // Stay alive until the backend has fully stopped, then report STOPPED.
    WaitForSingleObject(g_backendDoneEvent, INFINITE);

    g_status.dwCurrentState = SERVICE_STOPPED;
    g_status.dwControlsAccepted = 0;
    g_status.dwWin32ExitCode = 0;
    g_status.dwWaitHint = 0;
    SetServiceStatus(g_statusHandle, &g_status);
}

} // namespace

int main(int argc, char **argv)
{
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "--console") == 0)
            return runBackend(argc, argv, false);
    }

    g_stopEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    g_backendDoneEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    g_serviceReadyEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);

    SERVICE_TABLE_ENTRYW table[] = {
        { const_cast<LPWSTR>(L"OasisService"), serviceMain },
        { nullptr, nullptr }
    };

    // StartServiceCtrlDispatcherW blocks its thread until the service stops, so
    // it runs on its own thread. The Qt backend keeps the process main thread.
    std::thread dispatcher([&table]() {
        if (!StartServiceCtrlDispatcherW(table)) {
            logService(QStringLiteral("StartServiceCtrlDispatcher failed: %1").arg(GetLastError()));
            InterlockedExchange(&g_dispatchFailed, 1);
            if (g_serviceReadyEvent)
                SetEvent(g_serviceReadyEvent);
        }
    });

    WaitForSingleObject(g_serviceReadyEvent, 15000);

    if (InterlockedCompareExchange(&g_dispatchFailed, 0, 0) != 0) {
        // Not started by the Service Control Manager: run the recorder as a
        // normal foreground process so a manual launch still records data.
        if (dispatcher.joinable())
            dispatcher.join();
        return runBackend(argc, argv, false);
    }

    if (!g_statusHandle) {
        if (dispatcher.joinable())
            dispatcher.join();
        return 1;
    }

    const int code = runBackend(argc, argv, true);
    if (dispatcher.joinable())
        dispatcher.join();
    return code;
}
