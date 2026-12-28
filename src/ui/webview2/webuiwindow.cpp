#include "webuiwindow.h"

#include "webuipage.h"

#include <QCloseEvent>

WebUiWindow::WebUiWindow(const QString &pageDir, const QString &pageFile,
                         const QString &displayName, ServiceClient *client,
                         QWidget *parent)
    : QMainWindow(parent)
{
    // No menu bar, tool bar, dock or status bar: the page owns the whole window.
    setCentralWidget(new WebUiPage(pageDir, pageFile, displayName, client, this));
}

void WebUiWindow::closeEvent(QCloseEvent *event)
{
    // Closing the window hides it and tells the host to destroy it: the recorder
    // service keeps recording and the tray icon stays, but the window and its
    // WebView2 process release their memory until Oasis is opened again.
    event->ignore();
    hide();
    if (!m_closeHintShown) {
        m_closeHintShown = true;
        emit hiddenToTray();
    }
    emit closedToTray();
}
