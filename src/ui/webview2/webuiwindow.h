#pragma once

#include <QMainWindow>

class QCloseEvent;
class ServiceHost;

/**
 * The application window for the web UI.
 *
 * It hosts one WebUiPage edge to edge and draws no Qt chrome: no sidebar, no
 * header, no status bar. Everything the user sees is the React bundle.
 *
 * Closing the window only hides it. Oasis keeps recording in the background
 * and the tray icon stays; Quit Oasis in the tray menu ends the process.
 */
class WebUiWindow final : public QMainWindow
{
    Q_OBJECT
public:
    // pageDir is relative to the executable directory, e.g. "web/ui/dist".
    // pageFile is the page inside that folder, e.g. "index.html". services is
    // the backend the page can query over the JSON message bridge.
    explicit WebUiWindow(const QString &pageDir, const QString &pageFile,
                         const QString &displayName, ServiceHost *services = nullptr,
                         QWidget *parent = nullptr);

signals:
    // Emitted once, the first time the user closes the window. The tray uses
    // it to tell the user that Oasis is still running.
    void hiddenToTray();

protected:
    void closeEvent(QCloseEvent *event) override;

private:
    bool m_closeHintShown = false;
};
