/**
 * @file    serviceclient.h
 * @brief   Local pipe client for the Oasis recorder service (UI process side).
 *
 * The UI process holds no recorder state of its own. Every page request is sent
 * to OasisService.exe over the named pipe "OasisServiceIPC" and the reply is
 * forwarded back. Events the recorder pushes (Data Saver notices, rule changes)
 * travel on the same connection.
 *
 * Wire format: one JSON object per line.
 *   UI -> service:  { "id": 7, "request": { "id": ..., "method": "...", "params": {...} } }
 *   service -> UI:  { "id": 7, "reply": { ...bridge reply... } }
 *                  { "event": "...", "payload": { ... } }
 */
#pragma once

#include <QByteArray>
#include <QHash>
#include <QJsonObject>
#include <QLocalSocket>
#include <QObject>
#include <QTimer>

#include <functional>

class ServiceClient final : public QObject
{
    Q_OBJECT
public:
    explicit ServiceClient(QObject *parent = nullptr);
    ~ServiceClient() override;

    // Starts connecting and keeps retrying while the service is unavailable.
    void start();
    void stop();
    bool isConnected() const;

    // Sends one bridge request on behalf of the page. The reply is emitted
    // through pageReply().
    void sendPageRequest(const QJsonObject &request);
    // Sends one bridge request and delivers the reply to `callback` instead of
    // the page (used by the tray menu actions).
    void call(const QJsonObject &request, std::function<void(const QJsonObject &)> callback);
    // Delivers a page-only event locally, e.g. the Inspect request from the tray.
    void postLocalEvent(const QJsonObject &eventMessage);

signals:
    void pageReply(const QJsonObject &reply);
    void eventReceived(const QJsonObject &eventMessage);
    void connectionChanged(bool connected);

private slots:
    void tryConnect();
    void onConnected();
    void onReadyRead();
    void onDisconnected();

private:
    void writeEnvelope(const QJsonObject &envelope);
    bool ensureConnected();
    static QJsonObject unavailableReply();

    QLocalSocket m_socket;
    QTimer m_retryTimer;
    QByteArray m_buffer;
    quint64 m_nextId = 1;
    bool m_wasConnected = false;
    QHash<quint64, std::function<void(const QJsonObject &)>> m_callbacks;
};
