#include "webuiwindow.h"

#include "webuipage.h"

#include <QCloseEvent>

WebUiWindow::WebUiWindow(const QString &pageDir, const QString &pageFile,
                         const QString &displayName, ServiceHost *services,
                         QWidget *parent)
    : QMainWindow(parent)
{
    // No menu bar, tool bar, dock or status bar: the page owns the whole window.
    setCentralWidget(new WebUiPage(pageDir, pageFile, displayName, services, this));
}

void WebUiWindow::closeEvent(QCloseEvent *event)
{
    // Closing the window hides it. Capture and the tray icon keep running, so
    // Oasis records data whether or not the window is open.
    event->ignore();
    hide();
    if (!m_closeHintShown) {
        m_closeHintShown = true;
        emit hiddenToTray();
    }
}
