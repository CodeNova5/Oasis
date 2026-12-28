#pragma once

#include <QMainWindow>

class QCloseEvent;
class ServiceClient;

/**
 * The application window for the web UI.
 *
 * It hosts one WebUiPage edge to edge and draws no Qt chrome: no sidebar, no
 * header, no status bar. Everything the user sees is the React bundle.
 *
 * Closing the window hides it and emits closedToTray(). The host destroys the
 * window (freeing the WebView2 memory) and recreates it on the next open. The
 * recorder service and the tray icon stay; Quit Oasis in the tray menu ends
 * the UI process.
 */
class WebUiWindow final : public QMainWindow
{
    Q_OBJECT
public:
    // pageDir is relative to the executable directory, e.g. "web/ui/dist".
    // pageFile is the page inside that folder, e.g. "index.html". client is
    // the connection to the recorder service that the page queries over the
    // JSON message bridge.
    explicit WebUiWindow(const QString &pageDir, const QString &pageFile,
                         const QString &displayName, ServiceClient *client = nullptr,
                         QWidget *parent = nullptr);

signals:
    // Emitted once, the first time the user closes the window. The tray uses
    // it to tell the user that Oasis is still running.
    void hiddenToTray();
    // Emitted on every close. The host destroys the window so the WebView2
    // process and its memory are released while Oasis sits in the tray.
    void closedToTray();

protected:
    void closeEvent(QCloseEvent *event) override;

private:
    bool m_closeHintShown = false;
};
