/**
 * @file    backendapi.h
 * @brief   JSON API of the Oasis recorder service.
 *
 * The API is a pure function of one request and the running ServiceHost: the
 * recorder process calls dispatch() locally, and the UI process reaches the
 * same function over the local service pipe.
 *
 * Request:  { "id": <any>, "method": "<name>", "params": { ... } }
 * Reply:    { "id": <same>, "ok": true,  "result": { ... } }
 *        or { "id": <same>, "ok": false, "error": { "code": "...", "message": "..." } }
 */
#pragma once

#include <QJsonObject>
#include <QString>

#include "network/notificationcoordinator.h"

class ServiceHost;

namespace DataSaverNotifications {
struct DecisionNotice;
}

namespace BackendApi {

QJsonObject dispatch(const QJsonObject &request, ServiceHost *services);

// Event messages the recorder pushes to connected UI clients.
QJsonObject noticeEvent(
    const AppNotification &notification, int suppressedCount,
    const DataSaverNotifications::DecisionNotice *evidence = nullptr);
QJsonObject noticeInspectionEvent(const QString &notificationKey);
QJsonObject noticeResolvedEvent(const QString &notificationKey,
                                const QString &actionToken);
QJsonObject rulesChangedEvent();

} // namespace BackendApi
