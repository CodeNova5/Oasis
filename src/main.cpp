/**
 =============================================================================
    Oasis
    Copyright © 2026  Oasis  |  All Rights Reserved
 -----------------------------------------------------------------------------
    GitHub   : https://github.com/CodeNova5/Oasis
 =============================================================================
*/

// -- Windows first ------------------------------------------------------------
#ifndef _WIN32_WINNT
#  define _WIN32_WINNT 0x0601
#endif
#include <windows.h>
#include <shellapi.h>

// -- Qt -----------------------------------------------------------------------
#include <QApplication>
#include <QByteArray>
#include <QDebug>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonObject>
#include <QLocalServer>
#include <QLocalSocket>
#include <QMessageBox>
#include <QPair>
#include <QSharedMemory>
#include <QStyle>

// -- Project ------------------------------------------------------------------
#include "core/version.h"
#include "ui/webview2/webuiwindow.h"
#include "ui/theme/thememanager.h"
#include "core/appinstaller.h"
#include "service/serviceclient.h"
#include "network/datasavernotification.h"
#include "taskbar/systemtrayicon.h"

// -----------------------------------------------------------------------------
// Admin check / elevation
// -----------------------------------------------------------------------------
static bool isAdmin()
{
    BOOL   admin = FALSE;
    PSID   sid   = nullptr;
    SID_IDENTIFIER_AUTHORITY ntAuth = SECURITY_NT_AUTHORITY;
    if (AllocateAndInitializeSid(&ntAuth, 2,
                                 SECURITY_BUILTIN_DOMAIN_RID, DOMAIN_ALIAS_RID_ADMINS,
                                 0,0,0,0,0,0, &sid))
    {
        CheckTokenMembership(nullptr, sid, &admin);
        FreeSid(sid);
    }
    return admin == TRUE;
}

static void elevate(const QString &exe)
{
    const std::wstring path = exe.toStdWString();
    SHELLEXECUTEINFOW sei   = {};
    sei.cbSize = sizeof(sei);
    sei.lpVerb = L"runas";
    sei.lpFile = path.c_str();
    sei.nShow  = SW_SHOWNORMAL;
    ShellExecuteExW(&sei);
}

// -----------------------------------------------------------------------------
int main(int argc, char *argv[])
{
    // -- DPI awareness --------------------------------------------------------
    // Per-monitor (V2) awareness is declared in app.manifest and embedded into
    // the executable via appicon.rc, so Windows applies it before main() runs:
    // the window receives WM_DPICHANGED and each screen reports its own scale
    // factor. Qt 6 turns high-DPI scaling on by itself; pinning the rounding
    // policy to PassThrough keeps fractional factors (125%, 150%) at their true
    // ratio so the window and the policy dialog scale with the monitor instead
    // of snapping between 100% and 200%.
    QGuiApplication::setHighDpiScaleFactorRoundingPolicy(
        Qt::HighDpiScaleFactorRoundingPolicy::PassThrough);

    // -- App Initialization ---------------------------------------------------
    QApplication app(argc, argv);
    app.setApplicationName(APP_NAME);
    app.setApplicationVersion(APP_VERSION_STR);
    app.setOrganizationName(APP_COMPANY);

    // -- Self-install / auto-update check -------------------------------------
    // Installing or updating writes to Program Files and registers the recorder
    // service, so only this step needs administrator rights. The normal UI runs
    // without elevation and talks to OasisService.exe over the local pipe.
    // The check runs BEFORE the single-instance guard: the installed copy holds
    // the shared memory lock, and this instance may need to replace it.
    if (!AppInstaller::isRunningFromInstallDir()) {
        if (!isAdmin()) {
            elevate(QCoreApplication::applicationFilePath());
            return 0;
        }
        if (!AppInstaller::run())
            return 0;
    }

    // -- Tray-only start ------------------------------------------------------
    // The startup entry (AppInstaller) runs Oasis.exe --tray at logon: the tray
    // icon starts, but no window (and no WebView2 process) is created until the
    // user opens Oasis from the tray or launches it again.
    const QStringList arguments = app.arguments();
    const bool startInTray = arguments.contains(QStringLiteral("--tray"))
                             || arguments.contains(QStringLiteral("--background"));

    // -- Single-instance lock (QSharedMemory) ---------------------------------
    // The first instance listens on a local socket. A second launch (for
    // example the desktop shortcut while Oasis sits in the tray) asks the
    // first instance to show its window, then exits.
    QSharedMemory sharedMemory("Oasis_SharedMemory");
    if (!sharedMemory.create(1))
    {
        QLocalSocket socket;
        socket.connectToServer(QStringLiteral("Oasis_ShowWindow"));
        if (socket.waitForConnected(500)) {
            socket.write("show");
            socket.flush();
            socket.waitForBytesWritten(500);
            socket.disconnectFromServer();
        }
        return 0;
    }

    // Closing or hiding the window must not end the process: the tray stays
    // until Quit Oasis is chosen from the tray menu.
    app.setQuitOnLastWindowClosed(false);

    // -- Runtime icon ---------------------------------------------------------
    // Load PNG from Qt Resources (.qrc)
    QIcon appIcon(":/icons/Oasis.png");

    // Fallback if PNG is missing from resources
    if (appIcon.isNull()) {
        qWarning() << "PNG Icon not found in resources! Trying ICO...";
        appIcon = QIcon(":/icons/app.ico");
    }

    // Set the global window icon for the entire application
    QApplication::setWindowIcon(appIcon);

    // -- Apply theme ----------------------------------------------------------
    // Resolves design tokens (src/ui/theme) into the styles/ partials and installs the
    // matching QPalette + Segoe UI Variable font.
    ThemeManager::instance().apply(&app);

    // -- Recorder service connection ------------------------------------------
    // Capture, policies and history all live in OasisService.exe. This process
    // only shows data: it asks the service over the local pipe and shows what
    // comes back. The client reconnects on its own if the service restarts.
    ServiceClient client;
    client.start();

    // -- Tray alert and Data Saver notice actions ------------------------------
    // The tray carries the passive alert (a Windows tray balloon has no
    // buttons) plus the actions of the latest notice in its menu; the page in
    // the window carries the actionable card. Both address the notice by the
    // key the service delivered it under.
    SystemTrayIcon tray;
    tray.show();

    // -- Web window, created on first use -------------------------------------
    // The window hosts the single React bundle edge to edge; all visible
    // application UI comes from web/ui. In tray mode it is not created until the
    // user opens Oasis, so no WebView2 process sits idle at logon.
    WebUiWindow *window = nullptr;
    auto bringWindowForward = [&] {
        if (!window) {
            window = new WebUiWindow(QStringLiteral("web/ui/dist"),
                                     QStringLiteral("index.html"),
                                     QStringLiteral("Oasis"), &client);
            // The instance that runs in the tray keeps this title so the window
            // can be restored by the taskbar like any other.
            window->setWindowTitle(QStringLiteral("%1 Version %2")
                                       .arg(APP_NAME, APP_VERSION_STR));
            window->setWindowIcon(appIcon);
            QObject::connect(window, &WebUiWindow::hiddenToTray, &tray, [&tray] {
                tray.showNotice(QStringLiteral("Oasis is still running"),
                                QStringLiteral("The recorder keeps running in the background. "
                                               "Open it or quit from the tray icon."),
                                false);
            });
            // Destroy the window on close, so the WebView2 process and its
            // memory are released. Opening Oasis again recreates it.
            QObject::connect(window, &WebUiWindow::closedToTray, window,
                             [&window]() {
                                 if (window) {
                                     window->deleteLater();
                                     window = nullptr;
                                 }
                             });
        }
        if (window->isMinimized())
            window->showNormal();
        else
            window->showMaximized();
        window->raise();
        window->activateWindow();
    };

    QObject::connect(&tray, &SystemTrayIcon::showRequested, &app, bringWindowForward);
    QObject::connect(&tray, &SystemTrayIcon::quitRequested, &app, [&app] { app.quit(); });

    // -- Second-launch requests -----------------------------------------------
    // A later launch of Oasis.exe connects to this socket and sends "show".
    QLocalServer showServer;
    QObject::connect(&showServer, &QLocalServer::newConnection, &app,
                     [&showServer, &bringWindowForward] {
        while (QLocalSocket *socket = showServer.nextPendingConnection()) {
            QObject::connect(socket, &QLocalSocket::disconnected,
                             socket, &QObject::deleteLater);
            socket->readAll();
            bringWindowForward();
            socket->disconnectFromServer();
        }
    });
    showServer.listen(QStringLiteral("Oasis_ShowWindow"));

    if (!startInTray)
        bringWindowForward();

    // -- Delivered notices from the recorder ----------------------------------
    QObject::connect(&client, &ServiceClient::eventReceived, &tray,
                     [&tray](const QJsonObject &message) {
        if (message.value(QStringLiteral("event")).toString()
            != QLatin1String("datasaver.notice"))
            return;

        const QJsonObject payload = message.value(QStringLiteral("payload")).toObject();
        const QString key = payload.value(QStringLiteral("key")).toString();
        QString text = payload.value(QStringLiteral("message")).toString();
        const int suppressed = payload.value(QStringLiteral("suppressedCount")).toInt();
        if (suppressed > 0)
            text += QStringLiteral("\n(+%1 similar notices folded)").arg(suppressed);
        tray.showNotice(payload.value(QStringLiteral("title")).toString(), text,
                        payload.value(QStringLiteral("priority")).toString()
                            == QLatin1String("critical"));

        QList<QPair<QString, QString>> actions;
        const QJsonArray tokens = payload.value(QStringLiteral("actions")).toArray();
        for (const QJsonValue &value : tokens) {
            const QString token = value.toString();
            const QString label = DataSaverNotifications::actionLabel(token);
            if (!label.isEmpty())
                actions.append(qMakePair(token, label));
        }
        tray.setNoticeActions(key, actions);
    });

    // -- Tray notice actions ---------------------------------------------------
    // Each action is the same bridge request the page sends, answered by the
    // recorder service; nothing is enforced inside the UI process.
    QObject::connect(&tray, &SystemTrayIcon::noticeActionRequested, &tray,
                     [&client, &tray, bringWindowForward](
                         const QString &noticeKey, const QString &token) {
        // Inspect opens the application detail view in the page; the request
        // travels as a bridge event so the page can fetch the evidence itself.
        if (token == DataSaverNotifications::inspectActionToken()) {
            bringWindowForward();
            QJsonObject payload;
            payload.insert(QStringLiteral("key"), noticeKey);
            QJsonObject message;
            message.insert(QStringLiteral("event"), QStringLiteral("datasaver.notice.inspect"));
            message.insert(QStringLiteral("payload"), payload);
            client.postLocalEvent(message);
            return;
        }

        auto showFailure = [&tray](const QString &title, const QJsonObject &reply) {
            const QString error =
                reply.value(QStringLiteral("error")).toObject()
                    .value(QStringLiteral("message")).toString();
            tray.showNotice(title,
                            error.isEmpty() ? QStringLiteral("The action could not be applied.")
                                            : error,
                            true);
        };

        if (token == DataSaverNotifications::allowOnceActionToken()
            || token == DataSaverNotifications::throttleActionToken()) {
            const bool isThrottle =
                token == DataSaverNotifications::throttleActionToken();
            QJsonObject params;
            params.insert(QStringLiteral("key"), noticeKey);
            params.insert(QStringLiteral("action"), token);
            QJsonObject request;
            request.insert(QStringLiteral("id"), isThrottle
                                                   ? QStringLiteral("tray-throttle")
                                                   : QStringLiteral("tray-allow-once"));
            request.insert(QStringLiteral("method"), QStringLiteral("datasaver.notice.action"));
            request.insert(QStringLiteral("params"), params);
            client.call(request, [&tray, noticeKey, isThrottle,
                                  showFailure](const QJsonObject &reply) {
                if (!reply.value(QStringLiteral("ok")).toBool()) {
                    showFailure(isThrottle ? QStringLiteral("Could not throttle the application")
                                           : QStringLiteral("Could not allow the flow"),
                                reply);
                    return;
                }
                // Do not offer the same action again from a stale menu.
                tray.setNoticeActions(noticeKey, QList<QPair<QString, QString>>());
                if (isThrottle) {
                    tray.showNotice(QStringLiteral("Throttled"),
                                    QStringLiteral("Traffic is limited to 50 KiB/s while you "
                                                   "resolve the issue."),
                                    false);
                } else {
                    tray.showNotice(QStringLiteral("Allowed for 60 minutes"),
                                    QStringLiteral("This flow is paused; other transfers are "
                                                   "still checked."),
                                    false);
                }
            });
            return;
        }

        if (token != DataSaverNotifications::alwaysAllowActionToken())
            return;

        // Always Allow is tier 1, so it needs the explicit confirmation the
        // pinned store enforces (DS-005). The application name comes from the
        // same Inspect answer the page uses.
        QJsonObject inspectParams;
        inspectParams.insert(QStringLiteral("key"), noticeKey);
        inspectParams.insert(QStringLiteral("action"),
                             DataSaverNotifications::inspectActionToken());
        QJsonObject inspectRequest;
        inspectRequest.insert(QStringLiteral("id"), QStringLiteral("tray-inspect"));
        inspectRequest.insert(QStringLiteral("method"),
                              QStringLiteral("datasaver.notice.action"));
        inspectRequest.insert(QStringLiteral("params"), inspectParams);
        client.call(inspectRequest,
                    [&client, &tray, noticeKey, token, showFailure](
                        const QJsonObject &inspectReply) {
            QString application;
            if (inspectReply.value(QStringLiteral("ok")).toBool()) {
                application = inspectReply.value(QStringLiteral("result")).toObject()
                                  .value(QStringLiteral("notice")).toObject()
                                  .value(QStringLiteral("executable")).toString();
            }
            const QString question =
                (application.isEmpty()
                     ? QStringLiteral("Create a permanent allow rule for this application?")
                     : QStringLiteral("Create a permanent allow rule for %1?").arg(application))
                + QStringLiteral("\n\nA pinned rule survives Data Saver Off and takes "
                                 "precedence over automatic controls.");
            if (QMessageBox::question(nullptr, QStringLiteral("Always allow"), question,
                                      QMessageBox::Yes | QMessageBox::No, QMessageBox::No)
                != QMessageBox::Yes) {
                return;
            }

            QJsonObject params;
            params.insert(QStringLiteral("key"), noticeKey);
            params.insert(QStringLiteral("action"), token);
            params.insert(QStringLiteral("confirmed"), true);
            QJsonObject request;
            request.insert(QStringLiteral("id"), QStringLiteral("tray-always-allow"));
            request.insert(QStringLiteral("method"), QStringLiteral("datasaver.notice.action"));
            request.insert(QStringLiteral("params"), params);
            client.call(request,
                        [&tray, noticeKey, application, showFailure](
                            const QJsonObject &reply) {
                if (!reply.value(QStringLiteral("ok")).toBool()) {
                    showFailure(QStringLiteral("Could not save the rule"), reply);
                    return;
                }
                tray.setNoticeActions(noticeKey, QList<QPair<QString, QString>>());
                tray.showNotice(
                    QStringLiteral("Always allowed"),
                    application.isEmpty()
                        ? QStringLiteral("A pinned allow rule was saved.")
                        : QStringLiteral("%1 is now allowed by a pinned rule.").arg(application),
                    false);
            });
        });
    });

    const int exitCode = app.exec();

    // The window may never have been created (tray mode); delete it before the
    // application object goes away.
    delete window;
    window = nullptr;
    client.stop();

    return exitCode;
}
