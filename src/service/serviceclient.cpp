/**
 * @file    serviceclient.cpp
 */
#include "serviceclient.h"

#include <QJsonDocument>
#include <QJsonParseError>

namespace {
const QString kPipeName = QStringLiteral("OasisServiceIPC");
}

ServiceClient::ServiceClient(QObject *parent)
    : QObject(parent)
{
    m_retryTimer.setInterval(1500);
    connect(&m_retryTimer, &QTimer::timeout, this, &ServiceClient::tryConnect);
    connect(&m_socket, &QLocalSocket::connected, this, &ServiceClient::onConnected);
    connect(&m_socket, &QLocalSocket::readyRead, this, &ServiceClient::onReadyRead);
    connect(&m_socket, &QLocalSocket::disconnected, this, &ServiceClient::onDisconnected);
}

ServiceClient::~ServiceClient()
{
    stop();
}

void ServiceClient::start()
{
    tryConnect();
    if (!isConnected())
        m_retryTimer.start();
}

void ServiceClient::stop()
{
    m_retryTimer.stop();
    m_callbacks.clear();
    m_socket.abort();
}

bool ServiceClient::isConnected() const
{
    return m_socket.state() == QLocalSocket::ConnectedState;
}

QJsonObject ServiceClient::unavailableReply()
{
    QJsonObject error;
    error.insert(QStringLiteral("code"), QStringLiteral("services_unavailable"));
    error.insert(QStringLiteral("message"),
                 QStringLiteral("The Oasis recorder service is not running."));
    QJsonObject reply;
    reply.insert(QStringLiteral("ok"), false);
    reply.insert(QStringLiteral("error"), error);
    return reply;
}

void ServiceClient::tryConnect()
{
    if (m_socket.state() != QLocalSocket::UnconnectedState)
        return;
    m_socket.connectToServer(kPipeName);
    // A short wait lets a request made right after start go out in the same
    // turn. The retry timer keeps trying while the service is not running.
    m_socket.waitForConnected(200);
}

void ServiceClient::onConnected()
{
    m_retryTimer.stop();
    if (!m_wasConnected) {
        m_wasConnected = true;
        emit connectionChanged(true);
    }
}

void ServiceClient::onDisconnected()
{
    m_buffer.clear();
    if (m_wasConnected) {
        m_wasConnected = false;
        emit connectionChanged(false);
    }
    if (!m_retryTimer.isActive())
        m_retryTimer.start();
}

bool ServiceClient::ensureConnected()
{
    if (isConnected())
        return true;
    tryConnect();
    return isConnected();
}

void ServiceClient::writeEnvelope(const QJsonObject &envelope)
{
    if (!isConnected())
        return;
    m_socket.write(QJsonDocument(envelope).toJson(QJsonDocument::Compact) + '\n');
    m_socket.flush();
}

void ServiceClient::sendPageRequest(const QJsonObject &request)
{
    if (!ensureConnected())
        return;
    QJsonObject envelope;
    envelope.insert(QStringLiteral("id"), static_cast<qint64>(m_nextId++));
    envelope.insert(QStringLiteral("request"), request);
    writeEnvelope(envelope);
}

void ServiceClient::call(const QJsonObject &request,
                         std::function<void(const QJsonObject &)> callback)
{
    if (!ensureConnected()) {
        if (callback)
            callback(unavailableReply());
        return;
    }
    const quint64 id = m_nextId++;
    if (callback)
        m_callbacks.insert(id, callback);
    QJsonObject envelope;
    envelope.insert(QStringLiteral("id"), static_cast<qint64>(id));
    envelope.insert(QStringLiteral("request"), request);
    writeEnvelope(envelope);
}

void ServiceClient::postLocalEvent(const QJsonObject &eventMessage)
{
    emit eventReceived(eventMessage);
}

void ServiceClient::onReadyRead()
{
    m_buffer.append(m_socket.readAll());
    int newline = -1;
    while ((newline = m_buffer.indexOf('\n')) >= 0) {
        const QByteArray line = m_buffer.left(newline).trimmed();
        m_buffer.remove(0, newline + 1);
        if (line.isEmpty())
            continue;

        QJsonParseError parseError;
        const QJsonDocument document = QJsonDocument::fromJson(line, &parseError);
        if (parseError.error != QJsonParseError::NoError || !document.isObject())
            continue;
        const QJsonObject message = document.object();

        if (message.contains(QStringLiteral("reply"))) {
            const quint64 id =
                static_cast<quint64>(message.value(QStringLiteral("id")).toDouble());
            const auto it = m_callbacks.find(id);
            if (it != m_callbacks.end()) {
                const auto callback = it.value();
                m_callbacks.erase(it);
                if (callback)
                    callback(message.value(QStringLiteral("reply")).toObject());
            } else {
                emit pageReply(message.value(QStringLiteral("reply")).toObject());
            }
        } else if (message.contains(QStringLiteral("event"))) {
            emit eventReceived(message);
        }
    }
}
