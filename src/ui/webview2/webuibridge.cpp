/**
 * @file    webuibridge.cpp
 * @author  Oasis
 */
#include "webuibridge.h"

#include <QJsonDocument>
#include <QJsonObject>

#include <string>

#include "service/serviceclient.h"

namespace {

// WebView2 keeps the handler alive for as long as it is registered, so the
// QPointer is what protects against the page being destroyed first.
class WebMessageHandler final : public ICoreWebView2WebMessageReceivedEventHandler
{
public:
    explicit WebMessageHandler(WebUiBridge *bridge) : m_bridge(bridge) {}

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void **object) override
    {
        if (!object)
            return E_POINTER;
        *object = nullptr;
        if (riid == IID_IUnknown
            || riid == IID_ICoreWebView2WebMessageReceivedEventHandler) {
            *object = static_cast<ICoreWebView2WebMessageReceivedEventHandler *>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }

    ULONG STDMETHODCALLTYPE AddRef() override { return ++m_references; }

    ULONG STDMETHODCALLTYPE Release() override
    {
        const ULONG references = --m_references;
        if (references == 0)
            delete this;
        return references;
    }

    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2 *,
                                     ICoreWebView2WebMessageReceivedEventArgs *args) override
    {
        if (!args)
            return E_POINTER;

        LPWSTR raw = nullptr;
        if (FAILED(args->get_WebMessageAsJson(&raw)) || !raw)
            return S_OK;

        const QString json = QString::fromWCharArray(raw);
        CoTaskMemFree(raw);

        if (m_bridge)
            m_bridge->handleMessageJson(json);
        return S_OK;
    }

private:
    ULONG m_references = 1;
    QPointer<WebUiBridge> m_bridge;
};

QJsonObject errorReply(const QJsonValue &id, const QString &code, const QString &message)
{
    QJsonObject error;
    error.insert(QStringLiteral("code"), code);
    error.insert(QStringLiteral("message"), message);

    QJsonObject reply;
    reply.insert(QStringLiteral("id"), id);
    reply.insert(QStringLiteral("ok"), false);
    reply.insert(QStringLiteral("error"), error);
    return reply;
}

} // namespace

WebUiBridge::WebUiBridge(ICoreWebView2 *webView, ServiceClient *client, QObject *parent)
    : QObject(parent)
    , m_webView(webView)
    , m_client(client)
{
    if (m_client) {
        // Replies to page requests are posted back verbatim; the page
        // correlates them by id, so asynchronous answers in any order are fine.
        connect(m_client, &ServiceClient::pageReply, this,
                [this](const QJsonObject &reply) { postToPage(reply); });
        // Events pushed by the recorder (Data Saver notices, rule changes)
        // reach the page through the same channel.
        connect(m_client, &ServiceClient::eventReceived, this,
                [this](const QJsonObject &eventMessage) { postToPage(eventMessage); });
    }

    if (!m_webView)
        return;

    auto *handler = new WebMessageHandler(this);
    if (SUCCEEDED(m_webView->add_WebMessageReceived(handler, &m_messageToken))) {
        m_handlerRegistered = true;
    } else {
        m_handlerRegistered = false;
    }
    handler->Release();
}

WebUiBridge::~WebUiBridge()
{
    if (m_webView && m_handlerRegistered) {
        m_webView->remove_WebMessageReceived(m_messageToken);
        m_handlerRegistered = false;
    }
    m_webView = nullptr;
}

void WebUiBridge::handleMessageJson(const QString &json)
{
    // Refuse before parsing: a page cannot make the native side allocate an
    // unbounded document.
    if (json.size() > kMaxRequestBytes) {
        postToPage(errorReply(QJsonValue::Null, QStringLiteral("message_too_large"),
                              QStringLiteral("The request exceeded %1 characters.")
                                  .arg(kMaxRequestBytes)));
        return;
    }

    QJsonParseError parseError;
    const QJsonDocument document = QJsonDocument::fromJson(json.toUtf8(), &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isObject()) {
        postToPage(errorReply(QJsonValue::Null, QStringLiteral("invalid_json"),
                              QStringLiteral("A request must be a single JSON object.")));
        return;
    }

    const QJsonObject request = document.object();
    const QJsonValue id = request.value(QStringLiteral("id"));
    const QJsonValue methodValue = request.value(QStringLiteral("method"));
    const QJsonValue paramsValue = request.value(QStringLiteral("params"));
    if (!paramsValue.isUndefined() && !paramsValue.isNull() && !paramsValue.isObject()) {
        postToPage(errorReply(id, QStringLiteral("invalid_request"),
                              QStringLiteral("\"params\" must be an object when present.")));
        return;
    }

    if (!m_client) {
        postToPage(errorReply(id, QStringLiteral("services_unavailable"),
                              QStringLiteral("The Oasis recorder service is not running.")));
        return;
    }

    // The recorder service answers asynchronously over the local pipe. When it
    // is not running the page gets the same unavailable answer as before.
    m_client->sendPageRequest(request);
}

QString WebUiBridge::noticeEventName()
{
    return QStringLiteral("datasaver.notice");
}

QString WebUiBridge::noticeResolvedEventName()
{
    return QStringLiteral("datasaver.notice.resolved");
}

void WebUiBridge::postToPage(const QJsonObject &message)
{
    if (!m_webView)
        return;

    const std::wstring payload =
        QString::fromUtf8(QJsonDocument(message).toJson(QJsonDocument::Compact)).toStdWString();
    m_webView->PostWebMessageAsJson(payload.c_str());
}
