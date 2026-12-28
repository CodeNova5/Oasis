/**
 * @file    webuibridge.h
 * @author  Oasis
 * @brief   JSON message bridge between the React UI and the Oasis recorder.
 *
 * WebView2 gives the page `window.chrome.webview.postMessage()`, which is a
 * complete transport without the Qt WebChannel module (not part of this Qt
 * kit). The bridge only validates the request and forwards it to the recorder
 * service over the local service pipe; the service runs the actual backend
 * API and answers on the same pipe.
 *
 * Protocol, request (JS -> native):
 *   { "id": 1, "method": "app.status", "params": {} }
 * Reply (native -> JS), posted to the same page:
 *   { "id": 1, "ok": true,  "result": { ... } }
 *   { "id": 1, "ok": false, "error": { "code": "...", "message": "..." } }
 *
 * `id` is echoed verbatim so number and string ids both work.
 */
#pragma once

#include <QJsonObject>
#include <QObject>
#include <QPointer>

#include <WebView2.h>

class ServiceClient;

class WebUiBridge final : public QObject
{
    Q_OBJECT
public:
    // Registers the WebMessageReceived handler on webView. The handler is
    // removed again before the WebView2 interfaces are released.
    WebUiBridge(ICoreWebView2 *webView, ServiceClient *client, QObject *parent = nullptr);
    ~WebUiBridge() override;

    // Largest request accepted from the page. A message beyond this is refused
    // instead of parsed; nothing the UI sends should come close.
    static constexpr int kMaxRequestBytes = 64 * 1024;

    // Sends one raw JSON object to the page. Used for replies and for events
    // pushed by the recorder service.
    void postToPage(const QJsonObject &message);

    // Event name a delivered notification is pushed under, e.g.
    // "datasaver.notice". The page binds buttons from `payload.actions`, so it
    // never has to parse the message copy.
    static QString noticeEventName();
    // Event name pushed when a notice action was applied, so the page can retire
    // the card the tray just acted on.
    static QString noticeResolvedEventName();

    // Entry point for the WebView2 completion handler.
    void handleMessageJson(const QString &json);

private:
    ICoreWebView2 *m_webView = nullptr;
    QPointer<ServiceClient> m_client;
    EventRegistrationToken m_messageToken{};
    bool m_handlerRegistered = false;
};
