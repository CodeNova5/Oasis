/*
 =============================================================================
    Copyright (c) 2026  Oasis  |  All Rights Reserved
 =============================================================================
*/
#include "appinstaller.h"
#include "version.h"
#include "ui/theme/thememanager.h"

#include <QApplication>
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QProcess>
#include <QSettings>
#include <QStandardPaths>
#include <QThread>
#include <QVBoxLayout>
#include <QHBoxLayout>
#include <QGraphicsDropShadowEffect>
#include <QPainter>
#include <QMouseEvent>
#include <QScreen>
#include <QDebug>

// Windows APIs (project already links shell32, ole32, user32, advapi32)
#include <windows.h>
#include <tlhelp32.h>
#include <shlobj.h>
#include <objbase.h>

// ============================================================================
//  Path helpers
// ============================================================================

QString AppInstaller::installDir()
{
    // Use the official %ProgramFiles% which is typically "C:\Program Files"
    QString pf = qEnvironmentVariable("ProgramFiles", "C:\\Program Files");
    return pf + "\\Oasis";
}

QString AppInstaller::installedExePath()
{
    return installDir() + "\\Oasis.exe";
}

QString AppInstaller::installedServicePath()
{
    return installDir() + "\\OasisService.exe";
}

namespace {
const wchar_t *kRecorderServiceName = L"OasisService";

bool waitForServiceState(SC_HANDLE service, DWORD wantedState, DWORD timeoutMs)
{
    const ULONGLONG start = GetTickCount64();
    SERVICE_STATUS_PROCESS status = {};
    DWORD needed = 0;
    while (GetTickCount64() - start < timeoutMs) {
        if (!QueryServiceStatusEx(service, SC_STATUS_PROCESS_INFO,
                                  reinterpret_cast<LPBYTE>(&status), sizeof(status),
                                  &needed))
            return false;
        if (status.dwCurrentState == wantedState)
            return true;
        Sleep(200);
    }
    return false;
}
} // namespace

bool AppInstaller::isRunningFromInstallDir()
{
    QString current   = QDir::toNativeSeparators(QCoreApplication::applicationFilePath()).toLower();
    QString installed = QDir::toNativeSeparators(installedExePath()).toLower();
    return (current == installed);
}

bool AppInstaller::isAlreadyInstalled()
{
    return QFile::exists(installedExePath());
}

// ============================================================================
//  Version file  (installDir()/version.dat)
// ============================================================================

QString AppInstaller::readInstalledVersion()
{
    QFile f(installDir() + "\\version.dat");
    if (!f.open(QIODevice::ReadOnly | QIODevice::Text))
        return QString();
    return QString::fromUtf8(f.readAll()).trimmed();
}

void AppInstaller::writeVersionFile()
{
    QFile f(installDir() + "\\version.dat");
    if (f.open(QIODevice::WriteOnly | QIODevice::Text | QIODevice::Truncate)) {
        f.write(APP_VERSION_STR);
        f.close();
    }
    setFullPermissions(installDir() + "\\version.dat");
}

// ============================================================================
//  Permissions
// ============================================================================

void AppInstaller::setFullPermissions(const QString &path)
{
    QFile file(path);
    file.setPermissions(
        QFileDevice::ReadOwner  | QFileDevice::WriteOwner  | QFileDevice::ExeOwner  |
        QFileDevice::ReadUser   | QFileDevice::WriteUser   | QFileDevice::ExeUser   |
        QFileDevice::ReadGroup  | QFileDevice::WriteGroup  | QFileDevice::ExeGroup  |
        QFileDevice::ReadOther  | QFileDevice::WriteOther  | QFileDevice::ExeOther);
}

// ============================================================================
//  run()  — called from main() before backend and UI startup
// ============================================================================

bool AppInstaller::run()
{
    // ── Already in Program Files → normal startup, no elevation needed ──
    if (isRunningFromInstallDir())
        return true;

    // ── Running from elsewhere ──
    if (isAlreadyInstalled()) {
        QString oldVer = readInstalledVersion();

        if (!oldVer.isEmpty() && oldVer == APP_VERSION_STR) {
            // Same version already installed. The installed exe can still be an
            // older build (typical after a local rebuild without a version
            // bump), so replace it silently if this binary is newer, then
            // relaunch. Without this, stale code in Program Files keeps
            // running no matter how often the project is rebuilt.
            syncStaleInstall();
            launchInstalledAndExit();
            return false;
        }

        // Different version → show Update dialog
        performUpdate(oldVer.isEmpty() ? "Unknown" : oldVer);
    } else {
        // First time → show Install dialog
        performFirstInstall();
    }

    launchInstalledAndExit();
    return false;
}

// ============================================================================
//  Kill other running instances of the exe
// ============================================================================

void AppInstaller::killOtherInstances()
{
    DWORD myPid = GetCurrentProcessId();
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return;

    PROCESSENTRY32W pe;
    pe.dwSize = sizeof(pe);

    if (Process32FirstW(snap, &pe)) {
        do {
            if (pe.th32ProcessID == myPid) continue;

            QString name = QString::fromWCharArray(pe.szExeFile);
            if (name.compare("Oasis.exe", Qt::CaseInsensitive) == 0
                || name.compare("OasisService.exe", Qt::CaseInsensitive) == 0) {
                HANDLE hProc = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE,
                                           FALSE, pe.th32ProcessID);
                if (hProc) {
                    TerminateProcess(hProc, 0);
                    WaitForSingleObject(hProc, 3000);
                    CloseHandle(hProc);
                }
            }
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);
}

// ============================================================================
//  Copy current exe → install dir
// ============================================================================

bool AppInstaller::copyExe()
{
    // Both executables live next to each other in the build output. The UI
    // (Oasis.exe) is replaced here; the recorder service (OasisService.exe) is
    // copied too, but may be absent when only the UI was built.
    const QString appDir = QCoreApplication::applicationDirPath();
    const QStringList executables{
        QStringLiteral("Oasis.exe"), QStringLiteral("OasisService.exe")
    };
    for (const QString &name : executables) {
        const QString src = QDir(appDir).filePath(name);
        const QString dst = QDir(installDir()).filePath(name);
        if (!QFile::exists(src)) {
            if (name == QLatin1String("Oasis.exe"))
                return false;
            continue;
        }

        // Remove old copy if it exists
        if (QFile::exists(dst)) {
            setFullPermissions(dst);
            QFile::remove(dst);
            QThread::msleep(300);          // brief pause for handle release
        }

        if (!QFile::copy(src, dst))
            return false;
        setFullPermissions(dst);
    }
    return copyRuntimeFiles();
}

bool AppInstaller::copyRuntimeFiles()
{
    const QString appDir = QCoreApplication::applicationDirPath();
    const QString targetDir = installDir();
    if (QDir::cleanPath(appDir).compare(QDir::cleanPath(targetDir),
                                        Qt::CaseInsensitive) == 0)
        return true;

    auto copyReplacing = [](const QString &source, const QString &destination) {
        if (QFile::exists(destination)) {
            setFullPermissions(destination);
            QFile::remove(destination);
        }
        if (!QFile::copy(source, destination))
            return false;
        setFullPermissions(destination);
        return true;
    };

    // Top-level runtime files next to the executable: the Qt runtime and
    // compiler DLLs that windeployqt placed there, plus WinDivert and the
    // WebView2 loader. The service runs as LocalSystem, which does not see the
    // user's PATH, so these files must live in the install folder.
    const QStringList runtimeFiles{
        QStringLiteral("WinDivert.dll"),
        QStringLiteral("WinDivert64.sys"),
        QStringLiteral("WinDivert32.sys"),
        QStringLiteral("WebView2Loader.dll")
    };
    for (const QString &fileName : runtimeFiles)
        if (QFile::exists(QDir(appDir).filePath(fileName))
            && !copyReplacing(QDir(appDir).filePath(fileName),
                              QDir(targetDir).filePath(fileName)))
            return false;

    const QFileInfoList dlls = QDir(appDir).entryInfoList(
        QStringList() << QStringLiteral("*.dll"), QDir::Files, QDir::Name);
    for (const QFileInfo &dll : dlls)
        if (!copyReplacing(dll.absoluteFilePath(),
                           QDir(targetDir).filePath(dll.fileName())))
            return false;

    // Plugin folders created by windeployqt (platform plugin, styles, image
    // formats, TLS backends, ...).
    const QStringList pluginDirs{
        QStringLiteral("platforms"), QStringLiteral("styles"),
        QStringLiteral("imageformats"), QStringLiteral("iconengines"),
        QStringLiteral("generic"), QStringLiteral("networkinformation"),
        QStringLiteral("tls")
    };
    for (const QString &folder : pluginDirs) {
        const QString sourceFolder = QDir(appDir).filePath(folder);
        if (!QDir(sourceFolder).exists())
            continue;
        QDir().mkpath(QDir(targetDir).filePath(folder));
        const QFileInfoList entries = QDir(sourceFolder).entryInfoList(
            QDir::Files, QDir::Name);
        for (const QFileInfo &entry : entries)
            if (!copyReplacing(entry.absoluteFilePath(),
                               QDir(targetDir).filePath(folder + QLatin1Char('/')
                                                        + entry.fileName())))
                return false;
    }

    const QString sourceWebDir = QDir(appDir).filePath(QStringLiteral("web/ui/dist"));
    const QString destinationWebDir = QDir(targetDir).filePath(QStringLiteral("web/ui/dist"));
    if (QDir(sourceWebDir).exists()) {
        QDir().mkpath(destinationWebDir);
        const QFileInfoList webAssets = QDir(sourceWebDir).entryInfoList(
            QDir::Files, QDir::Name);
        for (const QFileInfo &asset : webAssets) {
            if (!copyReplacing(asset.absoluteFilePath(),
                               QDir(destinationWebDir).filePath(asset.fileName())))
                return false;
        }
    }

    return true;
}

// ============================================================================
//  Desktop shortcut via IShellLink COM
// ============================================================================

bool AppInstaller::createDesktopShortcut()
{
    QString targetPath   = installedExePath();
    QString desktopPath  = QStandardPaths::writableLocation(QStandardPaths::DesktopLocation);
    QString shortcutPath = desktopPath + "\\Oasis.lnk";

    CoInitialize(nullptr);

    IShellLinkW *psl = nullptr;
    HRESULT hr = CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER,
                                  IID_IShellLinkW, reinterpret_cast<void**>(&psl));
    bool success = false;

    if (SUCCEEDED(hr) && psl) {
        std::wstring wTarget  = targetPath.toStdWString();
        std::wstring wWorkDir = QFileInfo(targetPath).absolutePath().toStdWString();
        std::wstring wDesc    = L"Oasis - Network Monitor & Firewall Manager";

        psl->SetPath(wTarget.c_str());
        psl->SetWorkingDirectory(wWorkDir.c_str());
        psl->SetDescription(wDesc.c_str());
        psl->SetIconLocation(wTarget.c_str(), 0);

        IPersistFile *ppf = nullptr;
        hr = psl->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(&ppf));
        if (SUCCEEDED(hr) && ppf) {
            hr = ppf->Save(shortcutPath.toStdWString().c_str(), TRUE);
            success = SUCCEEDED(hr);
            ppf->Release();
        }
        psl->Release();
    }

    CoUninitialize();
    return success;
}

// ============================================================================
//  Recorder service control (Windows Service Control Manager)
// ============================================================================

bool AppInstaller::stopService()
{
    SC_HANDLE manager = OpenSCManagerW(nullptr, nullptr, SC_MANAGER_CONNECT);
    if (!manager)
        return true;
    SC_HANDLE service = OpenServiceW(manager, kRecorderServiceName,
                                     SERVICE_STOP | SERVICE_QUERY_STATUS);
    if (!service) {
        // Not installed yet (first install or an older build): nothing to stop.
        CloseServiceHandle(manager);
        return true;
    }

    bool stopped = true;
    SERVICE_STATUS status = {};
    if (ControlService(service, SERVICE_CONTROL_STOP, &status)) {
        stopped = waitForServiceState(service, SERVICE_STOPPED, 20000);
    } else if (GetLastError() == ERROR_SERVICE_NOT_ACTIVE) {
        stopped = true;
    } else {
        stopped = waitForServiceState(service, SERVICE_STOPPED, 20000);
    }
    CloseServiceHandle(service);
    CloseServiceHandle(manager);
    return stopped;
}

bool AppInstaller::installAndStartService()
{
    SC_HANDLE manager = OpenSCManagerW(nullptr, nullptr,
                                       SC_MANAGER_CONNECT | SC_MANAGER_CREATE_SERVICE);
    if (!manager)
        return false;

    const std::wstring image =
        QStringLiteral("\"%1\"").arg(QDir::toNativeSeparators(installedServicePath()))
            .toStdWString();

    SC_HANDLE service = OpenServiceW(
        manager, kRecorderServiceName,
        SERVICE_QUERY_STATUS | SERVICE_CHANGE_CONFIG | SERVICE_START);
    if (!service) {
        service = CreateServiceW(
            manager, kRecorderServiceName, L"Oasis Recorder",
            SERVICE_ALL_ACCESS, SERVICE_WIN32_OWN_PROCESS, SERVICE_AUTO_START,
            SERVICE_ERROR_NORMAL, image.c_str(), nullptr, nullptr, nullptr,
            L"LocalSystem", nullptr);
        if (!service) {
            CloseServiceHandle(manager);
            return false;
        }
    } else {
        ChangeServiceConfigW(service, SERVICE_WIN32_OWN_PROCESS, SERVICE_AUTO_START,
                             SERVICE_ERROR_NORMAL, image.c_str(), nullptr, nullptr,
                             nullptr, L"LocalSystem", nullptr, L"Oasis Recorder");
    }

    // Description shown in services.msc (best effort).
    const wchar_t description[] =
        L"Records network usage for Oasis, including per-application traffic and history.";
    SERVICE_DESCRIPTIONW info = {};
    info.lpDescription = const_cast<LPWSTR>(description);
    ChangeServiceConfig2W(service, SERVICE_CONFIG_DESCRIPTION, &info);

    bool ok = true;
    SERVICE_STATUS_PROCESS status = {};
    DWORD needed = 0;
    if (QueryServiceStatusEx(service, SC_STATUS_PROCESS_INFO,
                             reinterpret_cast<LPBYTE>(&status), sizeof(status), &needed)) {
        if (status.dwCurrentState == SERVICE_STOP_PENDING)
            waitForServiceState(service, SERVICE_STOPPED, 20000);
        if (status.dwCurrentState != SERVICE_RUNNING) {
            if (!StartServiceW(service, 0, nullptr)) {
                if (GetLastError() != ERROR_SERVICE_ALREADY_RUNNING)
                    ok = false;
            } else {
                ok = waitForServiceState(service, SERVICE_RUNNING, 20000);
            }
        }
    } else {
        ok = false;
    }

    CloseServiceHandle(service);
    CloseServiceHandle(manager);
    return ok;
}

// ============================================================================
//  UI startup at logon (per-user Run key, no administrator rights)
// ============================================================================

bool AppInstaller::registerUiStartup()
{
    // The UI only shows a tray icon at logon; the recorder is the service.
    // Task Manager -> Startup shows this entry, and because it runs as the
    // signed-in user it never raises a UAC prompt.
    QSettings run(QStringLiteral("HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
                  QSettings::NativeFormat);
    run.setValue(QStringLiteral("Oasis"),
                 QStringLiteral("\"%1\" --tray")
                     .arg(QDir::toNativeSeparators(installedExePath())));
    run.sync();
    return run.status() == QSettings::NoError;
}

void AppInstaller::removeLegacyStartupTask()
{
    // Builds before the service split registered a Task Scheduler task named
    // "Oasis". The UI now starts from the per-user Run key, so remove the old
    // task when it exists (a missing task is not an error).
    QProcess process;
    process.setCreateProcessArgumentsModifier([](QProcess::CreateProcessArguments *args) {
        args->flags |= CREATE_NO_WINDOW;
    });
    process.start(QStringLiteral("schtasks"),
                  {QStringLiteral("/Delete"), QStringLiteral("/TN"), QStringLiteral("Oasis"),
                   QStringLiteral("/F")});
    if (process.waitForStarted(5000))
        process.waitForFinished(8000);
}

// ============================================================================
//  Same-version re-sync  (local rebuilds)
// ============================================================================

bool AppInstaller::syncStaleInstall()
{
    QFileInfo src(QCoreApplication::applicationFilePath());
    QFileInfo dst(installedExePath());

    if (!src.exists() || !dst.exists())
        return false;

    const QFileInfo srcService(QDir(QCoreApplication::applicationDirPath())
                                   .filePath(QStringLiteral("OasisService.exe")));
    const QFileInfo dstService(installedServicePath());
    const bool uiStale = src.lastModified() > dst.lastModified();
    const bool serviceStale = srcService.exists()
                              && (!dstService.exists()
                                  || srcService.lastModified() > dstService.lastModified());

    // Any rebuild may change the recorder or the startup wiring, so the service
    // is stopped for the copy and started again afterwards.
    stopService();

    if (!uiStale && !serviceStale) {
        const bool ok = copyRuntimeFiles();
        installAndStartService();
        registerUiStartup();
        removeLegacyStartupTask();
        return ok;
    }

    // The installed instance may still be running and holding the files open.
    killOtherInstances();

    if (!copyExe()) {
        qWarning() << "Oasis: could not replace stale installed files at"
                   << installDir();
        installAndStartService();
        return false;
    }

    writeVersionFile();
    installAndStartService();
    registerUiStartup();
    removeLegacyStartupTask();
    return true;
}

// ============================================================================
//  Launch installed exe then exit current process
// ============================================================================

void AppInstaller::launchInstalledAndExit()
{
    QProcess::startDetached(installedExePath(), QStringList());
    // caller returns 0 from main()
}

// ============================================================================
//  First install flow
// ============================================================================

bool AppInstaller::performFirstInstall()
{
    InstallProgressDialog dlg("install", QString(), APP_VERSION_STR);
    dlg.show();
    QCoreApplication::processEvents();

    // 1
    dlg.setStep(1, 6, "Creating installation directory...");
    QDir().mkpath(installDir());
    QThread::msleep(400);
    QCoreApplication::processEvents();

    // 2
    dlg.setStep(2, 6, "Stopping the previous recorder...");
    stopService();
    QThread::msleep(300);
    QCoreApplication::processEvents();

    // 3
    dlg.setStep(3, 6, "Copying application files...");
    bool ok = copyExe();
    QThread::msleep(400);
    QCoreApplication::processEvents();

    if (!ok) {
        dlg.setFinished("Installation failed — could not copy files.");
        QThread::msleep(2500);
        return false;
    }

    // 4
    dlg.setStep(4, 6, "Installing the Oasis recorder service...");
    installAndStartService();
    QThread::msleep(400);
    QCoreApplication::processEvents();

    // 5
    dlg.setStep(5, 6, "Creating shortcuts and startup entry...");
    createDesktopShortcut();
    registerUiStartup();
    removeLegacyStartupTask();
    QThread::msleep(350);
    QCoreApplication::processEvents();

    // 6
    dlg.setStep(6, 6, "Writing version data...");
    writeVersionFile();
    QThread::msleep(300);
    QCoreApplication::processEvents();

    dlg.setFinished("Installation complete!");
    QThread::msleep(900);
    QCoreApplication::processEvents();

    return true;
}

// ============================================================================
//  Update flow
// ============================================================================

bool AppInstaller::performUpdate(const QString &oldVersion)
{
    InstallProgressDialog dlg("update", oldVersion, APP_VERSION_STR);
    dlg.show();
    QCoreApplication::processEvents();

    // 1
    dlg.setStep(1, 6, "Closing previous version...");
    stopService();
    killOtherInstances();
    QThread::msleep(700);
    QCoreApplication::processEvents();

    // 2
    dlg.setStep(2, 6, "Removing old version...");
    setFullPermissions(installedExePath());
    QFile::remove(installedExePath());
    if (QFile::exists(installedServicePath())) {
        setFullPermissions(installedServicePath());
        QFile::remove(installedServicePath());
    }
    QThread::msleep(400);
    QCoreApplication::processEvents();

    // 3
    dlg.setStep(3, 6, QString("Installing version %1...").arg(APP_VERSION_STR));
    bool ok = copyExe();
    QThread::msleep(400);
    QCoreApplication::processEvents();

    if (!ok) {
        dlg.setFinished("Update failed — could not copy files.");
        QThread::msleep(2500);
        return false;
    }

    // 4
    dlg.setStep(4, 6, "Installing the Oasis recorder service...");
    installAndStartService();
    QThread::msleep(400);
    QCoreApplication::processEvents();

    // 5
    dlg.setStep(5, 6, "Updating shortcuts and startup entry...");
    createDesktopShortcut();
    registerUiStartup();
    removeLegacyStartupTask();
    QThread::msleep(350);
    QCoreApplication::processEvents();

    // 6
    dlg.setStep(6, 6, "Finalizing update...");
    writeVersionFile();
    QThread::msleep(300);
    QCoreApplication::processEvents();

    dlg.setFinished("Update complete!");
    QThread::msleep(900);
    QCoreApplication::processEvents();

    return true;
}

// ============================================================================
//  InstallProgressDialog
// ============================================================================

InstallProgressDialog::InstallProgressDialog(const QString &mode,
                                             const QString &oldVersion,
                                             const QString &newVersion,
                                             QWidget *parent)
    : QDialog(parent, Qt::FramelessWindowHint | Qt::WindowStaysOnTopHint | Qt::Dialog)
{
    setAttribute(Qt::WA_TranslucentBackground);
    setFixedWidth(460);

    // ── Card container ──
    QWidget *card = new QWidget(this);
    card->setObjectName("instCard");

    QVBoxLayout *outerLay = new QVBoxLayout(this);
    outerLay->setContentsMargins(14, 14, 14, 14);
    outerLay->addWidget(card);

    QVBoxLayout *lay = new QVBoxLayout(card);
    lay->setSpacing(12);
    lay->setContentsMargins(28, 24, 28, 28);

    // ── Icon + Title ──
    QHBoxLayout *titleRow = new QHBoxLayout;
    QLabel *icon = new QLabel;
    icon->setPixmap(QPixmap(":/icons/Oasis.png")
                        .scaled(32, 32, Qt::KeepAspectRatio, Qt::SmoothTransformation));
    icon->setFixedSize(32, 32);
    titleRow->addWidget(icon);
    titleRow->addSpacing(8);

    m_titleLabel = new QLabel(mode == "update" ? "Updating Oasis" : "Installing Oasis");
    m_titleLabel->setObjectName("instTitle");
    titleRow->addWidget(m_titleLabel, 1);
    lay->addLayout(titleRow);

    // ── Version info ──
    if (mode == "update" && !oldVersion.isEmpty()) {
        m_versionLabel = new QLabel(
            QString("v%1  \u2192  v%2").arg(oldVersion, newVersion));
    } else {
        m_versionLabel = new QLabel(QString("Version %1").arg(newVersion));
    }
    m_versionLabel->setObjectName("instVersion");
    m_versionLabel->setAlignment(Qt::AlignCenter);
    lay->addWidget(m_versionLabel);

    // ── Progress bar ──
    m_progressBar = new QProgressBar;
    m_progressBar->setObjectName("instProgress");
    m_progressBar->setMinimum(0);
    m_progressBar->setMaximum(100);
    m_progressBar->setValue(0);
    m_progressBar->setFixedHeight(8);
    m_progressBar->setTextVisible(false);
    lay->addWidget(m_progressBar);

    // ── Status label ──
    m_statusLabel = new QLabel("Preparing...");
    m_statusLabel->setObjectName("instStatus");
    lay->addWidget(m_statusLabel);

    // ── Shadow ──
    QGraphicsDropShadowEffect *shadow = new QGraphicsDropShadowEffect(card);
    shadow->setBlurRadius(28);
    shadow->setOffset(0, 5);
    shadow->setColor(QColor(0, 0, 0, 100));
    card->setGraphicsEffect(shadow);

    applyTheme();
    adjustSize();

    // Center on screen
    if (QScreen *scr = QApplication::primaryScreen()) {
        QRect geo = scr->availableGeometry();
        move(geo.center() - rect().center());
    }
}

void InstallProgressDialog::setStep(int step, int total, const QString &statusText)
{
    int pct = static_cast<int>((step * 100.0) / total);
    m_progressBar->setValue(pct);
    m_statusLabel->setText(statusText);
    QCoreApplication::processEvents();
}

void InstallProgressDialog::setFinished(const QString &statusText)
{
    m_progressBar->setValue(100);
    m_statusLabel->setText(statusText);
    QCoreApplication::processEvents();
}

// ── Drag support ──
void InstallProgressDialog::mousePressEvent(QMouseEvent *event)
{
    if (event->button() == Qt::LeftButton) {
        m_dragging = true;
        m_dragPos  = event->globalPos() - frameGeometry().topLeft();
        event->accept();
    }
}

void InstallProgressDialog::mouseMoveEvent(QMouseEvent *event)
{
    if (m_dragging && (event->buttons() & Qt::LeftButton)) {
        move(event->globalPos() - m_dragPos);
        event->accept();
    }
}

void InstallProgressDialog::mouseReleaseEvent(QMouseEvent *)
{
    m_dragging = false;
}

// ── Theme ──
void InstallProgressDialog::applyTheme()
{
    bool dark = ThemeManager::instance().isDark();

    QString bgCard       = dark ? "#1E1E2E" : "#FFFFFF";
    QString borderCard   = dark ? "#2D2D3F" : "#E0E0E0";
    QString textPrimary  = dark ? "#E4E4E7" : "#18181B";
    QString textSec      = dark ? "#A1A1AA" : "#52525B";
    QString accent       = "#3B82F6";
    QString badgeBg      = dark ? "#1A2744" : "#DBEAFE";
    QString badgeText    = dark ? "#60A5FA" : "#1D4ED8";
    QString trackBg      = dark ? "#27273A" : "#E4E4E7";

    setStyleSheet(QString(R"(
        #instCard {
            background: %1;
            border: 1px solid %2;
            border-radius: 14px;
        }
        #instTitle {
            font-size: 16px;
            font-weight: 700;
            color: %3;
            background: transparent;
        }
        #instVersion {
            background: %5;
            color: %6;
            font-size: 13px;
            font-weight: 600;
            padding: 7px 16px;
            border-radius: 7px;
        }
        #instProgress {
            background: %7;
            border: none;
            border-radius: 4px;
        }
        #instProgress::chunk {
            background: %8;
            border-radius: 4px;
        }
        #instStatus {
            font-size: 12px;
            color: %4;
            background: transparent;
        }
    )")
    .arg(bgCard, borderCard, textPrimary, textSec,
         badgeBg, badgeText, trackBg, accent));
}
