/**
 * @file    webuibridge.cpp
 * @author  Oasis
 */

#include "webuibridge.h"

#include <QBuffer>
#include <QByteArray>
#include <QDate>
#include <QDebug>
#include <QElapsedTimer>
#include <QHash>
#include <QIcon>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QPair>
#include <QPixmap>
#include <QPointer>
#include <QSet>
#include <QStringList>
#include <QTime>
#include <QTimer>
#include <QTimeZone>

#include <algorithm>
#include <string>

#include "activity/activityservice.h"
#include "core/servicehost.h"
#include "core/version.h"
#include "network/applicationsnapshot.h"
#include "network/auditeventstore.h"
#include "network/datasavernotification.h"
#include "network/datasavermode.h"
#include "network/networkmonitor.h"
#include "network/networkwidget.h"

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

QJsonObject okReply(const QJsonValue &id, const QJsonObject &result)
{
    QJsonObject reply;
    reply.insert(QStringLiteral("id"), id);
    reply.insert(QStringLiteral("ok"), true);
    reply.insert(QStringLiteral("result"), result);
    return reply;
}

// The automation contract exposes only Off and Enforce. An invalid stored mode
// has already failed closed to Off by the time the bridge reads it, so a
// "monitor" label can no longer be produced.
QString dataSaverModeLabel(DataSaverMode::Mode mode)
{
    return DataSaverMode::token(mode);
}

QJsonObject appStatus(ServiceHost *services)
{
    QJsonObject capture;
    capture.insert(QStringLiteral("running"), services && services->isCapturing());
    capture.insert(QStringLiteral("adapter"),
                   services ? services->activeAdapterDescription() : QString());

    QJsonObject notifications;
    if (services) {
        const NotificationSettings settings = services->notificationSettings();
        notifications.insert(QStringLiteral("cooldownMs"), settings.cooldownMs);
        notifications.insert(QStringLiteral("windowMs"), settings.windowMs);
        notifications.insert(QStringLiteral("maxDeliveriesPerWindow"),
                             settings.maxDeliveriesPerWindow);
    }

    QJsonObject result;
    result.insert(QStringLiteral("schemaVersion"), 1);
    result.insert(QStringLiteral("name"), QStringLiteral(APP_NAME));
    result.insert(QStringLiteral("version"), QStringLiteral(APP_VERSION_STR));
    result.insert(QStringLiteral("servicesAvailable"), services != nullptr);
    result.insert(QStringLiteral("servicesStarted"), services && services->isStarted());
    result.insert(QStringLiteral("capture"), capture);
    result.insert(QStringLiteral("notifications"), notifications);
    return result;
}

// Process icons are the executable's own 32 px shell image. They change only
// when Windows re-resolves the file, so the encoded data URI is cached by
// executable name instead of being re-encoded on every one-second beat.
QString overviewIcon(const TopConsumers::Consumer &consumer)
{
    if (consumer.icon.isNull())
        return QString();

    static QHash<QString, QPair<qint64, QString>> cache;
    const QString key = consumer.name.trimmed().isEmpty()
        ? QStringLiteral("pid:%1").arg(consumer.pid)
        : consumer.name.trimmed().toLower();
    const qint64 cacheKey = consumer.icon.cacheKey();
    const auto found = cache.constFind(key);
    if (found != cache.constEnd() && found->first == cacheKey)
        return found->second;

    const QPixmap pixmap = consumer.icon.pixmap(32, 32);
    if (pixmap.isNull())
        return QString();

    QByteArray png;
    QBuffer buffer(&png);
    if (!buffer.open(QIODevice::WriteOnly)
        || !pixmap.toImage().save(&buffer, "PNG")) {
        return QString();
    }
    buffer.close();

    if (cache.size() >= 256)
        cache.clear();
    const QString uri = QStringLiteral("data:image/png;base64,")
        + QString::fromLatin1(png.toBase64());
    cache.insert(key, qMakePair(cacheKey, uri));
    return uri;
}

QJsonObject overviewProcess(const TopConsumers::Consumer &consumer, const QString &name)
{
    QJsonObject row;
    row.insert(QStringLiteral("id"),
               QStringLiteral("%1-%2").arg(consumer.name).arg(consumer.pid));
    row.insert(QStringLiteral("name"), name);
    row.insert(QStringLiteral("pid"), static_cast<int>(consumer.pid));
    // Only advertise an icon that is already resolved; the page fetches the
    // pixels separately so the once-a-second status stays small.
    if (!consumer.icon.isNull() && !consumer.name.trimmed().isEmpty())
        row.insert(QStringLiteral("iconKey"), consumer.name);
    row.insert(QStringLiteral("downBps"),
               QJsonValue(static_cast<qint64>(consumer.rxBytesPerSecond)));
    row.insert(QStringLiteral("upBps"),
               QJsonValue(static_cast<qint64>(consumer.txBytesPerSecond)));
    row.insert(QStringLiteral("totalBytes"),
               QJsonValue(static_cast<qint64>(consumer.totalBytes())));
    return row;
}

// Fetches one executable's icon by the key advertised in overview.status.
// Names are matched case-insensitively because the row carries the model's
// spelling while the page echoes the key back verbatim.
QJsonObject overviewIconReply(ServiceHost *services, const QString &name)
{
    QJsonObject result;
    NetworkWidget *network = services ? services->network() : nullptr;
    if (!network)
        return result;

    const TopConsumers::Summary summary = network->dashboardSummary();
    for (const TopConsumers::Consumer &consumer : summary.consumers) {
        if (consumer.icon.isNull()
            || consumer.name.compare(name, Qt::CaseInsensitive) != 0) {
            continue;
        }

        const QString icon = overviewIcon(consumer);
        if (!icon.isEmpty()) {
            result.insert(QStringLiteral("icon"), icon);
            break;
        }
    }
    return result;
}

// The Overview page renders the same once-a-second beat the native dashboard
// already builds. Consumers are grouped under their real parent PID so the
// table can show one application row with its children nested underneath; a
// process whose parent is not consuming on this beat becomes a root row.
QJsonObject overviewStatus(ServiceHost *services)
{
    NetworkWidget *network = services ? services->network() : nullptr;
    const TopConsumers::Summary summary =
        network ? network->dashboardSummary() : TopConsumers::Summary();

    QJsonObject summaryObject;
    summaryObject.insert(QStringLiteral("totalBytes"),
                         QJsonValue(static_cast<qint64>(summary.totalRxBytes + summary.totalTxBytes)));
    summaryObject.insert(QStringLiteral("uploadBytes"),
                         QJsonValue(static_cast<qint64>(summary.totalTxBytes)));
    summaryObject.insert(QStringLiteral("downloadBytes"),
                         QJsonValue(static_cast<qint64>(summary.totalRxBytes)));

    QJsonObject realtime;
    realtime.insert(QStringLiteral("timestamp"),
                    QTime::currentTime().toString(QStringLiteral("HH:mm:ss")));
    realtime.insert(QStringLiteral("downBps"),
                    QJsonValue(static_cast<qint64>(summary.totalRxBytesPerSecond)));
    realtime.insert(QStringLiteral("upBps"),
                    QJsonValue(static_cast<qint64>(summary.totalTxBytesPerSecond)));

    // Only real rows with a name are shown; the model can carry an empty
    // placeholder row before the first process is resolved.
    QList<const TopConsumers::Consumer *> consumers;
    consumers.reserve(summary.consumers.size());
    for (const TopConsumers::Consumer &consumer : summary.consumers) {
        if (consumer.name.trimmed().isEmpty() && consumer.pid == 0)
            continue;
        consumers.append(&consumer);
    }

    QHash<quint32, int> byPid;
    for (int index = 0; index < consumers.size(); ++index) {
        const quint32 pid = consumers.at(index)->pid;
        if (pid != 0 && !byPid.contains(pid))
            byPid.insert(pid, index);
    }

    // Resolve each row to the topmost ancestor that is also present. The table
    // renders one level of children, so deeper descendants are flattened under
    // that ancestor rather than dropped. A parent that has no traffic yet is
    // not in the consumer list, which makes the row a root until it appears.
    QList<int> roots;
    QHash<int, QList<int>> children;
    for (int index = 0; index < consumers.size(); ++index) {
        int root = index;
        QSet<int> visited;
        visited.insert(index);
        bool cycle = false;
        quint32 parent = consumers.at(index)->parentPid;

        while (parent != 0) {
            const auto found = byPid.constFind(parent);
            if (found == byPid.constEnd())
                break;

            const int parentIndex = found.value();
            if (visited.contains(parentIndex)) {
                cycle = true;
                break;
            }
            visited.insert(parentIndex);
            root = parentIndex;
            parent = consumers.at(parentIndex)->parentPid;
        }

        // A recycled PID can produce a cycle; show that row as its own root
        // rather than nesting it under something indefinite.
        if (cycle)
            root = index;

        if (root == index)
            roots.append(index);
        else
            children[root].append(index);
    }

    QJsonArray processes;
    for (int rootIndex : roots) {
        const TopConsumers::Consumer &lead = *consumers.at(rootIndex);
        const QString displayName = lead.identity.trimmed().isEmpty()
            ? lead.name : lead.identity.trimmed();
        QJsonObject parent = overviewProcess(lead, displayName);

        QJsonArray subprocesses;
        for (int childIndex : children.value(rootIndex)) {
            const TopConsumers::Consumer &child = *consumers.at(childIndex);
            subprocesses.append(overviewProcess(child, child.name));
        }
        parent.insert(QStringLiteral("subprocesses"), subprocesses);
        processes.append(parent);
    }

    QJsonObject result;
    result.insert(QStringLiteral("schemaVersion"), 1);
    result.insert(QStringLiteral("summary"), summaryObject);
    result.insert(QStringLiteral("realtime"), realtime);
    result.insert(QStringLiteral("processes"), processes);
    return result;
}

QJsonObject applicationsStatus(const QJsonValue &id, const QJsonObject &params,
                               ServiceHost *services)
{
    QElapsedTimer timer;
    timer.start();

    const bool hasFrom = params.contains(QStringLiteral("from"));
    const bool hasTo = params.contains(QStringLiteral("to"));
    if (hasFrom != hasTo
        || (hasFrom && (!params.value(QStringLiteral("from")).isString()
                        || !params.value(QStringLiteral("to")).isString()))) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("Applications history requires both "
                                         "\"from\" and \"to\" as ISO dates."));
    }

    const QString fromText = params.value(QStringLiteral("from")).toString();
    const QString toText = params.value(QStringLiteral("to")).toString();
    const QDate today = QDate::currentDate();
    const QDate from = fromText.isEmpty() && toText.isEmpty()
        ? today : QDate::fromString(fromText, Qt::ISODate);
    const QDate to = fromText.isEmpty() && toText.isEmpty()
        ? today : QDate::fromString(toText, Qt::ISODate);
    if (!from.isValid() || !to.isValid()
        || (hasFrom && (from.toString(Qt::ISODate) != fromText
                        || to.toString(Qt::ISODate) != toText))
        || from > to || from.daysTo(to) >= 35) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("Applications history needs a valid ISO date range of at most 35 days."));
    }

    NetworkWidget *network = services ? services->network() : nullptr;
    ActivityService *activity = services ? services->activity() : nullptr;
    if (!network || !activity) {
        return errorReply(id, QStringLiteral("services_unavailable"),
                          QStringLiteral("The Applications services are not running."));
    }

    struct ApplicationRow
    {
        QString key;
        QString executable;
        QString name;
        QString status = QStringLiteral("Background");
        quint32 pid = 0;
        quint64 downBps = 0;
        quint64 upBps = 0;
        bool hasLiveSnapshot = false;
    };

    QList<ApplicationRow> rows;
    QHash<QString, int> rowByName;
    const auto ensureRow = [&rows, &rowByName](const QString &executable) {
        const QString name = executable.trimmed();
        const QString key = name.toCaseFolded();
        const auto found = rowByName.constFind(key);
        if (found != rowByName.constEnd())
            return found.value();
        ApplicationRow row;
        row.key = key;
        row.executable = name;
        row.name = name;
        const int index = rows.size();
        rows.append(row);
        rowByName.insert(key, index);
        return index;
    };

    for (const Applications::Snapshot &snapshot : network->applicationSnapshots()) {
        const QString executable = snapshot.name.trimmed();
        if (executable.isEmpty())
            continue;
        ApplicationRow &row = rows[ensureRow(executable)];
        row.hasLiveSnapshot = true;
        // The detail request needs a live pid; the first one seen for the
        // executable is enough to resolve its identity metadata.
        if (row.pid == 0 && snapshot.pid != 0)
            row.pid = snapshot.pid;
        if (!snapshot.displayName.trimmed().isEmpty())
            row.name = snapshot.displayName.trimmed();
        row.downBps += snapshot.rxBytesPerSecond;
        row.upBps += snapshot.txBytesPerSecond;
        if (snapshot.activity == QLatin1String("System")) {
            row.status = QStringLiteral("System");
        } else if (row.status != QLatin1String("System") && snapshot.isActive()) {
            row.status = QStringLiteral("Active");
        }
    }

    const QStringList historicalNames = activity->calendarApplications(from, to);
    for (const QString &name : historicalNames)
        ensureRow(name);

    const Activity::SeriesTotals rangeTotals = activity->calendarTotals(from, to);
    const QDateTime rangeStart(from, QTime(0, 0), QTimeZone::systemTimeZone());
    const QDateTime rangeEnd(to.addDays(1), QTime(0, 0), QTimeZone::systemTimeZone());

    QJsonArray applications;
    int activeCount = 0;
    for (const ApplicationRow &row : rows) {
        const Activity::SeriesTotals appTotals =
            activity->calendarTotals(from, to, row.executable);
        QJsonObject value;
        value.insert(QStringLiteral("executable"), row.executable);
        value.insert(QStringLiteral("name"), row.name);
        value.insert(QStringLiteral("status"), row.status);
        value.insert(QStringLiteral("pid"), static_cast<int>(row.pid));
        value.insert(QStringLiteral("active"), row.hasLiveSnapshot
                         && row.downBps + row.upBps > 0);
        value.insert(QStringLiteral("iconKey"), row.executable);
        value.insert(QStringLiteral("downBps"), QJsonValue(static_cast<qint64>(row.downBps)));
        value.insert(QStringLiteral("upBps"), QJsonValue(static_cast<qint64>(row.upBps)));
        if (appTotals.available) {
            value.insert(QStringLiteral("downloadedBytes"),
                         QJsonValue(static_cast<qint64>(appTotals.rxBytes)));
            value.insert(QStringLiteral("uploadedBytes"),
                         QJsonValue(static_cast<qint64>(appTotals.txBytes)));
        } else {
            value.insert(QStringLiteral("downloadedBytes"), QJsonValue());
            value.insert(QStringLiteral("uploadedBytes"), QJsonValue());
        }
        applications.append(value);
        if (row.hasLiveSnapshot && row.downBps + row.upBps > 0)
            ++activeCount;
    }

    QHash<QString, QString> latestOutcome;
    AuditEventStore *audit = services->auditStore();
    if (audit) {
        for (const AuditEvent &event : audit->events()) {
            if (event.type == AuditEvent::EventType::EnforcementResult
                && !event.relatedPolicyId.trimmed().isEmpty()) {
                latestOutcome.insert(event.relatedPolicyId, event.result.trimmed().toLower());
            }
        }
    }

    const TopConsumers::Summary summary = network->dashboardSummary();
    int enforcedCount = 0;
    for (const TopConsumers::Control &control : summary.controls) {
        if (latestOutcome.value(control.policyId) == QLatin1String("applied"))
            ++enforcedCount;
    }

    QJsonObject summaryObject;
    summaryObject.insert(QStringLiteral("activeApplications"), activeCount);
    summaryObject.insert(QStringLiteral("downBps"),
                         QJsonValue(static_cast<qint64>(summary.totalRxBytesPerSecond)));
    summaryObject.insert(QStringLiteral("upBps"),
                         QJsonValue(static_cast<qint64>(summary.totalTxBytesPerSecond)));
    summaryObject.insert(QStringLiteral("policiesEnforced"), enforcedCount);

    QJsonObject history;
    history.insert(QStringLiteral("available"), rangeTotals.available);
    history.insert(QStringLiteral("from"), rangeStart.toString(Qt::ISODate));
    history.insert(QStringLiteral("to"), rangeEnd.toString(Qt::ISODate));

    QJsonObject result;
    result.insert(QStringLiteral("schemaVersion"), 1);
    result.insert(QStringLiteral("summary"), summaryObject);
    result.insert(QStringLiteral("history"), history);
    result.insert(QStringLiteral("applications"), applications);
    if (timer.elapsed() > 1000) {
        // A status read that crosses a second is on its way to the page's old
        // timeout, so leave a breadcrumb naming the size of the work.
        qWarning() << "applications.status took" << timer.elapsed() << "ms for"
                   << applications.size() << "applications";
    }
    // Every reply needs its request id and `ok` flag; the page correlates on
    // the id and ignores an object that has neither. The error paths above
    // already return a complete envelope.
    return okReply(id, result);
}

// DS-015: the flow/decision list reads the committed records instead of keeping
// a second history in the widget. Every committed decision is already audited
// with its enforcement result, so one bounded scan of the newest decision
// events supplies the page. `AutomaticDecision` and `UserDecision` are shared
// with policy-restore records, so a candidate must also parse as a DecisionAudit
// payload (schema, decision id, observation id, tier, action).
constexpr int kMaxDecisionRows = 20;
// A long history of non-decision events of the same type cannot make the page's
// two-second poll unbounded; only the newest candidates are inspected.
constexpr int kMaxDecisionScan = 400;

bool dataSaverDecisionDetails(const AuditEvent &event, QJsonObject *details)
{
    if (event.type != AuditEvent::EventType::AutomaticDecision
        && event.type != AuditEvent::EventType::UserDecision) {
        return false;
    }

    QJsonParseError parseError;
    const QJsonDocument document = QJsonDocument::fromJson(event.details.toUtf8(), &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isObject())
        return false;

    const QJsonObject object = document.object();
    if (object.value(QStringLiteral("schemaVersion")).toInt() != 1)
        return false;
    if (object.value(QStringLiteral("decisionId")).toString().isEmpty()
        || object.value(QStringLiteral("observationId")).toString().isEmpty())
        return false;
    if (!object.value(QStringLiteral("tier")).isDouble()
        || !object.value(QStringLiteral("action")).isString())
        return false;

    *details = object;
    return true;
}

QJsonObject dataSaverDecisionRow(const AuditEvent &event, const QJsonObject &details)
{
    // Values are copied from the bounded DecisionAudit payload; the row adds the
    // commit time from the event and groups the milestone fields.
    QJsonObject row;
    row.insert(QStringLiteral("timestamp"),
               event.timestamp.toUTC().toString(Qt::ISODate));
    const char *const keys[] = {"decisionId", "observationId", "flowId", "origin",
                                "tier", "action", "scope", "direction",
                                "rateBitsPerSecond", "until", "confidence",
                                "targetExecutable", "identityId", "domain",
                                "matchedRuleId", "reason", "resolverDiagnostic"};
    for (const char *key : keys) {
        const QString name = QString::fromLatin1(key);
        if (details.contains(name))
            row.insert(name, details.value(name));
    }

    QJsonObject milestone;
    milestone.insert(QStringLiteral("index"),
                     details.value(QStringLiteral("milestoneIndex")));
    milestone.insert(QStringLiteral("bytes"),
                     details.value(QStringLiteral("milestoneBytes")));
    row.insert(QStringLiteral("milestone"), milestone);

    row.insert(QStringLiteral("evidence"), details.value(QStringLiteral("evidence")));
    row.insert(QStringLiteral("enforcement"),
               details.value(QStringLiteral("enforcement")));
    row.insert(QStringLiteral("nextSteps"), details.value(QStringLiteral("nextSteps")));
    if (details.value(QStringLiteral("conflict")).isObject())
        row.insert(QStringLiteral("conflict"), details.value(QStringLiteral("conflict")));
    return row;
}

QJsonArray dataSaverDecisions(ServiceHost *services)
{
    QJsonArray rows;
    AuditEventStore *audit = services ? services->auditStore() : nullptr;
    if (!audit) return rows;

    NetworkWidget *network = services->network();
    AuditQuery query;
    query.types << AuditEvent::EventType::AutomaticDecision
                << AuditEvent::EventType::UserDecision;
    query.limit = kMaxDecisionScan;
    const QList<AuditEvent> events = audit->query(query);
    // Newest first, so the page lists the most recent decision at the top.
    for (int index = events.size() - 1;
         index >= 0 && rows.size() < kMaxDecisionRows; --index) {
        QJsonObject details;
        if (!dataSaverDecisionDetails(events.at(index), &details)) continue;
        QJsonObject row = dataSaverDecisionRow(events.at(index), details);
        // DS-015: a decision whose notice evidence is still retained can offer
        // the same reversal actions as the notification card. Evicted evidence
        // simply omits the key, so the page hides the actions instead of
        // offering an action the native side would refuse.
        if (network) {
            const QString noticeKey = network->noticeKeyForDecision(
                row.value(QStringLiteral("decisionId")).toString());
            if (!noticeKey.isEmpty())
                row.insert(QStringLiteral("noticeKey"), noticeKey);
        }
        rows.append(row);
    }
    return rows;
}

QJsonObject dataSaverStatus(ServiceHost *services)
{
    NetworkWidget *network = services ? services->network() : nullptr;
    const DataSaverMode::Mode mode = network ? network->dataSaverMode()
                                             : DataSaverMode::Mode::Off;
    const bool enforcing = mode == DataSaverMode::Mode::Enforce;

    QJsonObject modeObject;
    // `token` is canonical; `value` is the deprecated legacy encoding and never
    // reports the old Monitor state.
    modeObject.insert(QStringLiteral("token"), DataSaverMode::token(mode));
    modeObject.insert(QStringLiteral("value"), enforcing ? 2 : 0);
    modeObject.insert(QStringLiteral("label"), dataSaverModeLabel(mode));

    QJsonArray throttled;
    if (network) {
        const QStringList paths = network->throttledPaths();
        for (const QString &path : paths)
            throttled.append(path);
    }

    AuditEventStore *audit = services ? services->auditStore() : nullptr;

    QJsonObject capture;
    capture.insert(QStringLiteral("running"), network && network->isCapturing());
    capture.insert(QStringLiteral("adapter"),
                   network ? network->activeAdapterDescription() : QString());

    QJsonObject result;
    result.insert(QStringLiteral("schemaVersion"), 1);
    result.insert(QStringLiteral("servicesAvailable"), services != nullptr);
    result.insert(QStringLiteral("mode"), modeObject);
    result.insert(QStringLiteral("enforcing"), enforcing);
    result.insert(QStringLiteral("throttledExecutables"), throttled);
    result.insert(QStringLiteral("auditEvents"), audit ? audit->count() : 0);
    // DS-011: the page formats the Allow once label and confirmation from this
    // window instead of repeating the duration in its own copy.
    result.insert(QStringLiteral("allowOnceTtlMinutes"),
                  DataSaverNotifications::kAllowOnceTtlSeconds / 60);
    result.insert(QStringLiteral("capture"), capture);
    // DS-015: newest-first decision history for the flow list and inspector.
    // Each row carries the committed decision, its evidence, and its real
    // enforcement result, so the page never reconstructs any of it.
    result.insert(QStringLiteral("decisions"), dataSaverDecisions(services));
    return result;
}

// DS-015: one snapshot for the page's optional-AI panel. `available` reports a
// usable provider configuration (the page shows the panel only then), and
// `ready` adds the environment credential, which is what switching on requires.
// The credential's value is never read here, only whether the variable is set.
bool dataSaverAiCredentialPresent()
{
    const QByteArray variable = AiProviderSettings::apiKeyEnvironmentVariable().toUtf8();
    return !variable.isEmpty() && qEnvironmentVariableIsSet(variable.constData());
}

QJsonObject dataSaverAiStatus(ServiceHost *services)
{
    NetworkWidget *network = services ? services->network() : nullptr;

    QJsonObject result;
    result.insert(QStringLiteral("schemaVersion"), 1);
    result.insert(QStringLiteral("servicesAvailable"), network != nullptr);
    result.insert(QStringLiteral("preview"), QJsonValue::Null);

    if (!network) {
        result.insert(QStringLiteral("available"), false);
        result.insert(QStringLiteral("configured"), false);
        result.insert(QStringLiteral("ready"), false);
        result.insert(QStringLiteral("optIn"), false);
        result.insert(QStringLiteral("enforcing"), false);
        return result;
    }

    const AiProviderSettings settings = network->dataSaverAiProviderSettings();
    const bool configured = network->dataSaverAiConfigured();
    const bool credentialPresent = dataSaverAiCredentialPresent();

    result.insert(QStringLiteral("available"), configured);
    result.insert(QStringLiteral("configured"), configured);
    result.insert(QStringLiteral("ready"), configured && credentialPresent);
    result.insert(QStringLiteral("optIn"), network->dataSaverAiOptIn());
    result.insert(QStringLiteral("enforcing"),
                  network->dataSaverMode() == DataSaverMode::Mode::Enforce);
    result.insert(QStringLiteral("provider"), settings.provider.trimmed().toLower());
    result.insert(QStringLiteral("providerLabel"),
                  AiProviderSettings::providerDisplayName(settings.provider));
    result.insert(QStringLiteral("model"), settings.model.trimmed());
    result.insert(QStringLiteral("endpoint"), settings.endpoint.trimmed());
    result.insert(QStringLiteral("keyVariable"),
                  AiProviderSettings::apiKeyEnvironmentVariable());
    result.insert(QStringLiteral("keyPresent"), credentialPresent);

    // The exact body the classifier would post for the newest eligible
    // observation, built by the same helper the sender uses. It carries no
    // credential and no bare path, address, or packet field.
    AiProviderRequest preview;
    QString reason;
    if (network->dataSaverAiPreviewRequest(&preview, &reason)) {
        QJsonObject object;
        object.insert(QStringLiteral("endpoint"), preview.endpoint);
        object.insert(QStringLiteral("model"), preview.model);
        object.insert(QStringLiteral("bytes"), preview.bytes());
        object.insert(QStringLiteral("limitBytes"), AiProviderRequest::kMaxBytes);
        object.insert(QStringLiteral("body"), QString::fromUtf8(preview.body));
        result.insert(QStringLiteral("preview"), object);
    } else {
        result.insert(QStringLiteral("previewUnavailableReason"), reason);
    }
    return result;
}

// The Inspect page renders the same evidence the native application drawer
// shows. This is a local view, so it may carry the executable path and the
// observed destinations; the pushed notice payload still carries neither.
QJsonObject applicationDetailJson(const Applications::Details &details)
{
    QJsonObject result;
    result.insert(QStringLiteral("pid"), static_cast<int>(details.pid));
    result.insert(QStringLiteral("name"), details.name);
    result.insert(QStringLiteral("displayName"), details.displayName);
    result.insert(QStringLiteral("publisher"), details.publisher);
    result.insert(QStringLiteral("version"), details.version);
    result.insert(QStringLiteral("path"), details.path);
    result.insert(QStringLiteral("rule"), details.rule);
    if (details.installedAt.isValid())
        result.insert(QStringLiteral("installedAt"),
                      details.installedAt.toString(Qt::ISODate));
    result.insert(QStringLiteral("uploadedBytes"),
                  QJsonValue(static_cast<qint64>(details.uploadedBytes)));
    result.insert(QStringLiteral("downloadedBytes"),
                  QJsonValue(static_cast<qint64>(details.downloadedBytes)));
    result.insert(QStringLiteral("connectionCount"), details.connectionCount);
    result.insert(QStringLiteral("remoteAddressCount"), details.remoteAddressCount);
    result.insert(QStringLiteral("endpoints"),
                  QJsonArray::fromStringList(details.endpoints));

    // The Connections tab reads the sockets the live model holds, not the
    // de-duplicated destination list above. Values are copied from ConnectionStat
    // as-is; a state or last-seen time is not invented in the bridge.
    QJsonArray connections;
    for (const Applications::Connection &connection : details.connections) {
        QJsonObject row;
        row.insert(QStringLiteral("host"), connection.domain);
        row.insert(QStringLiteral("address"), connection.remoteAddress);
        row.insert(QStringLiteral("port"), static_cast<int>(connection.remotePort));
        row.insert(QStringLiteral("protocol"), connection.protocol);
        row.insert(QStringLiteral("downBps"),
                   QJsonValue(static_cast<qint64>(connection.rxBytesPerSecond)));
        row.insert(QStringLiteral("upBps"),
                   QJsonValue(static_cast<qint64>(connection.txBytesPerSecond)));
        row.insert(QStringLiteral("bytes"),
                   QJsonValue(static_cast<qint64>(connection.rxBytes
                                                 + connection.txBytes)));
        connections.append(row);
    }
    result.insert(QStringLiteral("connections"), connections);

    // Stored policies that target this application. The scheduler's activation
    // state is included, so the coverage list can separate in-force entries from
    // disabled or expired ones without re-deriving schedules in the page.
    QJsonArray policies;
    for (const Applications::Policy &policy : details.policies) {
        QJsonObject row;
        row.insert(QStringLiteral("id"), policy.id);
        row.insert(QStringLiteral("summary"), policy.summary);
        row.insert(QStringLiteral("scope"), policy.scope);
        row.insert(QStringLiteral("target"), policy.targetId);
        row.insert(QStringLiteral("action"), policy.action);
        row.insert(QStringLiteral("direction"), policy.direction);
        row.insert(QStringLiteral("state"), policy.state);
        row.insert(QStringLiteral("inForce"), policy.inForce);
        // Local time, like the native policy list: converting to UTC could
        // shift a midnight expiry onto the previous day for the reader.
        if (policy.expiration.isValid())
            row.insert(QStringLiteral("expiration"),
                       policy.expiration.toString(Qt::ISODate));
        policies.append(row);
    }
    result.insert(QStringLiteral("policies"), policies);
    return result;
}

// Screen 03's Recent activity tab shows the audit records that name this
// application. The retained trail is the source, so the tab never invents
// milestones and never grows a second log; this is only a bounded, newest-first
// sample read with the detail.
constexpr int kMaxApplicationEvents = 20;

struct ApplicationEventBadge
{
    QString label;
    QString tone;
};

ApplicationEventBadge applicationEventBadge(const AuditEvent &event)
{
    const QString result = event.result.trimmed().toLower();
    switch (event.type) {
    case AuditEvent::EventType::Detection:
        return { QStringLiteral("Detection"), QStringLiteral("observe") };
    case AuditEvent::EventType::Classification:
        return { QStringLiteral("Classified"), QStringLiteral("observe") };
    case AuditEvent::EventType::Recommendation:
        return { QStringLiteral("Recommendation"), QStringLiteral("observe") };
    case AuditEvent::EventType::UserDecision:
        return { QStringLiteral("Your decision"), QStringLiteral("observe") };
    case AuditEvent::EventType::AutomaticDecision:
        return { QStringLiteral("Auto decision"), QStringLiteral("ask") };
    case AuditEvent::EventType::EnforcementRequest:
        return { QStringLiteral("Enforcement"), QStringLiteral("observe") };
    case AuditEvent::EventType::EnforcementResult:
        if (result.contains(QLatin1String("fail")))
            return { QStringLiteral("Enforcement failed"), QStringLiteral("ask") };
        if (result.contains(QLatin1String("partial")))
            return { QStringLiteral("Enforcement partial"), QStringLiteral("ask") };
        return { QStringLiteral("Enforcement applied"), QStringLiteral("allow") };
    case AuditEvent::EventType::PolicyChange:
        return { QStringLiteral("Policy changed"), QStringLiteral("observe") };
    case AuditEvent::EventType::ProcessGroupMembershipChange:
        return { QStringLiteral("Respawn handled"), QStringLiteral("observe") };
    }
    return { QStringLiteral("Recorded"), QStringLiteral("observe") };
}

// One sentence-like line per record: the reason when the writer supplied one,
// else the outcome, else the type. The tab shows it as the event title.
QString applicationEventTitle(const AuditEvent &event)
{
    if (!event.reason.trimmed().isEmpty()) return event.reason.trimmed();
    if (!event.result.trimmed().isEmpty()) return event.result.trimmed();
    return auditEventTypeName(event.type);
}

// Result and free text below the title. Decision records keep a versioned JSON
// payload in `details`; that is evidence, not a sentence, so the tab does not
// print it.
QString applicationEventDetail(const AuditEvent &event)
{
    QStringList parts;
    if (!event.result.trimmed().isEmpty())
        parts << event.result.trimmed();
    const QString details = event.details.trimmed();
    if (!details.isEmpty() && !details.startsWith(QLatin1Char('{'))
        && details.compare(event.reason.trimmed(), Qt::CaseInsensitive) != 0)
        parts << details;
    if (!event.errorInfo.trimmed().isEmpty())
        parts << event.errorInfo.trimmed();
    return parts.join(QStringLiteral(" · "));
}

QJsonArray applicationActivityEvents(ServiceHost *services,
                                     const Applications::Details &details)
{
    QJsonArray rows;
    AuditEventStore *store = services ? services->auditStore() : nullptr;
    if (!store) return rows;

    // The same two searches the native detail view uses: the full path is the
    // durable link, and the executable name covers records stored without one
    // (a basename-only scope, for example). Both are substring searches, so an
    // event can match both; identical records are folded before rendering.
    QStringList searches;
    const QString path = details.path.trimmed();
    const QString name = details.name.trimmed();
    if (!path.isEmpty()) searches << path;
    if (!name.isEmpty() && name.compare(path, Qt::CaseInsensitive) != 0) searches << name;

    QList<AuditEvent> events;
    for (const QString &text : searches) {
        AuditQuery query;
        query.text = text;
        for (const AuditEvent &candidate : store->query(query)) {
            bool listed = false;
            for (const AuditEvent &event : events) {
                if (event.timestamp == candidate.timestamp
                    && event.type == candidate.type
                    && event.scope == candidate.scope
                    && event.reason == candidate.reason
                    && event.result == candidate.result) {
                    listed = true;
                    break;
                }
            }
            if (!listed) events.append(candidate);
        }
    }

    std::sort(events.begin(), events.end(), [](const AuditEvent &a, const AuditEvent &b) {
        if (a.timestamp != b.timestamp) return a.timestamp > b.timestamp;
        return a.reason < b.reason;
    });
    if (events.size() > kMaxApplicationEvents)
        events = events.mid(0, kMaxApplicationEvents);

    for (const AuditEvent &event : events) {
        if (!event.timestamp.isValid()) continue;
        const ApplicationEventBadge badge = applicationEventBadge(event);
        QJsonObject row;
        row.insert(QStringLiteral("at"),
                   event.timestamp.toUTC().toString(Qt::ISODate));
        row.insert(QStringLiteral("type"), auditEventTypeName(event.type));
        row.insert(QStringLiteral("action"), badge.tone);
        row.insert(QStringLiteral("label"), badge.label);
        row.insert(QStringLiteral("title"), applicationEventTitle(event));
        row.insert(QStringLiteral("detail"), applicationEventDetail(event));
        rows.append(row);
    }
    return rows;
}

// Screen 03 details: the Applications page opens one row and reads its static
// identity and the sockets the last beat observed. The pid is resolved by the native
// side, so the page cannot name an arbitrary file; a row that is not running
// still resolves its rule by executable name.
QJsonObject applicationDetailReply(const QJsonValue &id, const QJsonObject &params,
                                   ServiceHost *services)
{
    NetworkWidget *network = services ? services->network() : nullptr;
    if (!network) {
        return errorReply(id, QStringLiteral("services_unavailable"),
                          QStringLiteral("The application services are not running."));
    }

    const QJsonValue pidValue = params.value(QStringLiteral("pid"));
    if (!pidValue.isUndefined() && !pidValue.isNull() && !pidValue.isDouble()) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("\"pid\" must be a process id."));
    }

    const QString executable = params.value(QStringLiteral("executable")).toString().trimmed();
    const int pid = pidValue.isDouble() ? pidValue.toInt() : 0;
    if (pid < 0 || (pid == 0 && executable.isEmpty())) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("applications.detail needs a positive \"pid\" "
                                         "or an \"executable\"."));
    }

    const Applications::Details details =
        network->applicationDetails(static_cast<quint32>(pid), QString(), executable);
    QJsonObject result = applicationDetailJson(details);
    result.insert(QStringLiteral("events"), applicationActivityEvents(services, details));
    return okReply(id, result);
}

QJsonObject applicationRuleReply(const QJsonValue &id, const QJsonObject &params,
                                ServiceHost *services)
{
    NetworkWidget *network = services ? services->network() : nullptr;
    if (!network) {
        return errorReply(id, QStringLiteral("services_unavailable"),
                          QStringLiteral("The application services are not running."));
    }

    const QString rule = params.value(QStringLiteral("rule")).toString().trimmed().toLower();
    if (rule != QLatin1String("allow") && rule != QLatin1String("ask")
        && rule != QLatin1String("block")) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("\"rule\" must be allow, ask, or block."));
    }

    const QJsonValue pidValue = params.value(QStringLiteral("pid"));
    if (!pidValue.isUndefined() && !pidValue.isNull() && !pidValue.isDouble()) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("\"pid\" must be a process id."));
    }
    const int pid = pidValue.isDouble() ? pidValue.toInt() : 0;
    if (pid < 0) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("\"pid\" must not be negative."));
    }

    const QString executable = params.value(QStringLiteral("executable")).toString().trimmed();
    const QString name = params.value(QStringLiteral("name")).toString().trimmed();
    if (pid == 0 && executable.isEmpty()) {
        return errorReply(id, QStringLiteral("invalid_params"),
                          QStringLiteral("applications.rule needs a positive \"pid\" "
                                         "or an \"executable\"."));
    }

    const bool applied = network->applyApplicationRule(
        static_cast<quint32>(pid), executable, name, rule);

    QJsonObject result;
    result.insert(QStringLiteral("applied"), applied);
    result.insert(QStringLiteral("rule"), rule);
    return okReply(id, result);
}

} // namespace

WebUiBridge::WebUiBridge(ICoreWebView2 *webView, ServiceHost *services, QObject *parent)
    : QObject(parent)
    , m_webView(webView)
    , m_services(services)
{
    if (!m_webView)
        return;

    // DS-011: a delivered notice is pushed, not polled, so the page can show the
    // actionable card immediately. The connection is owned by the bridge, so a
    // page teardown stops the pushes without the host having to know about it.
    if (m_services) {
        connect(m_services, &ServiceHost::notificationPosted, this,
                [this](const AppNotification &notification, int suppressedCount) {
                    postToPage(WebUiBridge::noticeEvent(notification, suppressedCount));
                });

        // The tray's Inspect brings the window forward and asks the page to open
        // the application detail for that notice.
        connect(m_services, &ServiceHost::noticeInspectionRequested, this,
                [this](const QString &notificationKey) {
                    QJsonObject payload;
                    payload.insert(QStringLiteral("key"), notificationKey);
                    QJsonObject message;
                    message.insert(QStringLiteral("event"),
                                   QStringLiteral("datasaver.notice.inspect"));
                    message.insert(QStringLiteral("payload"), payload);
                    postToPage(message);
                });

        // A tray action applies the same reversal the page offers, so the page
        // is told to retire that card instead of showing it again.
        if (NetworkWidget *network = m_services->network()) {
            connect(network, &NetworkWidget::dataSaverNoticeResolved, this,
                    [this](const QString &notificationKey, const QString &actionToken) {
                        QJsonObject payload;
                        payload.insert(QStringLiteral("key"), notificationKey);
                        payload.insert(QStringLiteral("action"), actionToken);
                        QJsonObject message;
                        message.insert(QStringLiteral("event"), noticeResolvedEventName());
                        message.insert(QStringLiteral("payload"), payload);
                        postToPage(message);
                    });
        }
    }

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
    // The status read walks the process model and the activity store. Answer it
    // on the next event-loop turn, so this WebView2 callback returns at once and
    // a slow read cannot hold up the page's other requests. The page correlates
    // replies by id, so a later answer is still accepted in order.
    if (request.value(QStringLiteral("method")).toString()
        == QLatin1String("applications.status")) {
        const QJsonValue id = request.value(QStringLiteral("id"));
        const QJsonValue paramsValue = request.value(QStringLiteral("params"));
        if (!paramsValue.isUndefined() && !paramsValue.isNull()
            && !paramsValue.isObject()) {
            postToPage(errorReply(id, QStringLiteral("invalid_request"),
                                  QStringLiteral("\"params\" must be an object when present.")));
            return;
        }
        const QJsonObject params = paramsValue.toObject();
        QPointer<WebUiBridge> self(this);
        QTimer::singleShot(0, this, [self, id, params]() {
            if (self)
                self->postToPage(applicationsStatus(id, params, self->m_services));
        });
        return;
    }

    postToPage(dispatch(request, m_services));
}

QString WebUiBridge::noticeEventName()
{
    return QStringLiteral("datasaver.notice");
}

QString WebUiBridge::noticeResolvedEventName()
{
    return QStringLiteral("datasaver.notice.resolved");
}

QJsonObject WebUiBridge::noticeEvent(const AppNotification &notification, int suppressedCount)
{
    QJsonObject message;
    message.insert(QStringLiteral("event"), noticeEventName());
    message.insert(QStringLiteral("payload"),
                   DataSaverNotifications::eventPayload(notification, suppressedCount));
    return message;
}

void WebUiBridge::postToPage(const QJsonObject &message)
{
    if (!m_webView)
        return;

    const std::wstring payload =
        QString::fromUtf8(QJsonDocument(message).toJson(QJsonDocument::Compact)).toStdWString();
    m_webView->PostWebMessageAsJson(payload.c_str());
}

QJsonObject WebUiBridge::dispatch(const QJsonObject &request, ServiceHost *services)
{
    const QJsonValue id = request.value(QStringLiteral("id"));
    const QJsonValue methodValue = request.value(QStringLiteral("method"));
    if (!methodValue.isString() || methodValue.toString().isEmpty())
        return errorReply(id, QStringLiteral("invalid_request"),
                          QStringLiteral("A request needs a string \"method\"."));

    const QJsonValue paramsValue = request.value(QStringLiteral("params"));
    if (!paramsValue.isUndefined() && !paramsValue.isNull() && !paramsValue.isObject())
        return errorReply(id, QStringLiteral("invalid_request"),
                          QStringLiteral("\"params\" must be an object when present."));

    const QString method = methodValue.toString();
    if (method == QStringLiteral("app.status"))
        return okReply(id, appStatus(services));
    if (method == QStringLiteral("datasaver.status"))
        return okReply(id, dataSaverStatus(services));
    if (method == QStringLiteral("datasaver.mode.set")) {
        // The page may pick one of the two contract modes, nothing else: no
        // numeric modes, no policy objects, no raw enforcement instructions.
        const QJsonObject modeParams = paramsValue.toObject();
        const QString requested = modeParams.value(QStringLiteral("mode"))
                                      .toString()
                                      .trimmed();
        DataSaverMode::Mode mode = DataSaverMode::Mode::Off;
        if (!DataSaverMode::fromToken(requested, &mode)) {
            return errorReply(id, QStringLiteral("invalid_params"),
                              QStringLiteral("\"%1\" is not a Data Saver mode; use \"off\" "
                                             "or \"enforce\".")
                                  .arg(requested.left(40)));
        }

        if (!services || !services->network()) {
            return errorReply(id, QStringLiteral("services_unavailable"),
                              QStringLiteral("The Data Saver services are not running."));
        }

        // Persistence, control withdrawal, and the audit record are the
        // existing NetworkWidget path; repeating the current mode is a no-op.
        services->setDataSaverMode(mode);
        return okReply(id, dataSaverStatus(services));
    }
    if (method == QStringLiteral("datasaver.ai.status"))
        return okReply(id, dataSaverAiStatus(services));
    if (method == QStringLiteral("datasaver.ai.set")) {
        // The page may change only the opt-in flag. The provider configuration
        // itself stays in the native settings surface, and a command that
        // would enable an unusable path is refused instead of persisted.
        const QJsonValue optInValue =
            paramsValue.toObject().value(QStringLiteral("optIn"));
        if (!optInValue.isBool()) {
            return errorReply(id, QStringLiteral("invalid_params"),
                              QStringLiteral("\"optIn\" must be true or false."));
        }

        NetworkWidget *network = services ? services->network() : nullptr;
        if (!network) {
            return errorReply(id, QStringLiteral("services_unavailable"),
                              QStringLiteral("The Data Saver services are not running."));
        }

        const bool optIn = optInValue.toBool();
        if (optIn && (!network->dataSaverAiConfigured() || !dataSaverAiCredentialPresent())) {
            return errorReply(
                id, QStringLiteral("ai_unavailable"),
                QStringLiteral("The optional AI provider is not ready. Configure its endpoint "
                               "and model and set %1 in the environment first.")
                    .arg(AiProviderSettings::apiKeyEnvironmentVariable()));
        }

        network->setDataSaverAiOptIn(optIn);
        return okReply(id, dataSaverAiStatus(services));
    }
    if (method == QStringLiteral("overview.status"))
        return okReply(id, overviewStatus(services));
    if (method == QStringLiteral("applications.status"))
        return applicationsStatus(id, paramsValue.toObject(), services);
    if (method == QStringLiteral("applications.detail"))
        return applicationDetailReply(id, paramsValue.toObject(), services);
    if (method == QStringLiteral("applications.rule"))
        return applicationRuleReply(id, paramsValue.toObject(), services);
    if (method == QStringLiteral("overview.icon")) {
        const QString name = paramsValue.toObject()
                                 .value(QStringLiteral("name"))
                                 .toString()
                                 .trimmed();
        if (name.isEmpty()) {
            return errorReply(id, QStringLiteral("invalid_params"),
                              QStringLiteral("overview.icon needs a non-empty \"name\"."));
        }
        return okReply(id, overviewIconReply(services, name));
    }

    if (method == QStringLiteral("datasaver.notice.action")) {
        const QJsonObject noticeParams = paramsValue.toObject();
        const QString key = noticeParams.value(QStringLiteral("key"))
                                .toString()
                                .trimmed();
        const QString action = noticeParams.value(QStringLiteral("action"))
                                   .toString()
                                   .trimmed();
        if (key.isEmpty() || action.isEmpty()) {
            return errorReply(id, QStringLiteral("invalid_params"),
                              QStringLiteral("A notice action needs a non-empty \"key\" "
                                             "and \"action\"."));
        }

        NetworkWidget *network = services ? services->network() : nullptr;
        if (!network) {
            return errorReply(id, QStringLiteral("services_unavailable"),
                              QStringLiteral("The Data Saver services are not running."));
        }

        // Inspect answers with the retained evidence and the application detail
        // the page renders; it changes nothing.
        if (action == DataSaverNotifications::inspectActionToken()) {
            DataSaverNotifications::DecisionNotice evidence;
            if (!network->noticeEvidence(key, &evidence)) {
                return errorReply(id, QStringLiteral("notice_unavailable"),
                                  QStringLiteral("That notice is no longer available."));
            }
            QJsonObject result;
            result.insert(QStringLiteral("action"), action);
            result.insert(QStringLiteral("notice"),
                          DataSaverNotifications::evidenceSummary(evidence));
            result.insert(QStringLiteral("application"),
                          applicationDetailJson(network->applicationDetails(
                              evidence.observation.process.pid,
                              evidence.observation.process.exePath,
                              evidence.observation.process.exeName)));
            return okReply(id, result);
        }

        const bool confirmed = noticeParams.value(QStringLiteral("confirmed")).toBool(false);
        QString error;
        bool applied = false;
        if (action == DataSaverNotifications::allowOnceActionToken()) {
            applied = network->allowOnceForNotice(key, &error);
        } else if (action == DataSaverNotifications::alwaysAllowActionToken()) {
            applied = network->alwaysAllowForNotice(key, confirmed, &error);
        } else {
            return errorReply(id, QStringLiteral("unsupported_action"),
                              QStringLiteral("\"%1\" is not an action this build offers.")
                                  .arg(action));
        }
        if (!applied) {
            return errorReply(id, QStringLiteral("notice_action_failed"),
                              error.isEmpty()
                                  ? QStringLiteral("The action could not be applied.")
                                  : error);
        }

        QJsonObject result;
        result.insert(QStringLiteral("action"), action);
        result.insert(QStringLiteral("message"),
                      action == DataSaverNotifications::allowOnceActionToken()
                          ? QStringLiteral("Allowed for 60 minutes. This flow is paused; "
                                           "other transfers are still checked.")
                          : QStringLiteral("Always allowed. A pinned rule now covers this "
                                           "application."));
        return okReply(id, result);
    }

    return errorReply(id, QStringLiteral("unknown_method"),
                      QStringLiteral("No bridge method named \"%1\".").arg(method));
}
