/**
  * @file   policy.cpp
  * @brief  Telemetry contracts and Qt metatypes implementation for observations, identities, attribution, policies, and audit events (NG-002).
  * @author Codebuff
  */

#include "policy.h"

#include <QJsonDocument>
#include <QJsonObject>
#include <QJsonArray>
#include <QDebug>
#include <QMutex>
#include <QMutexLocker>
#include <QSettings>
#include <QSet>
#include <QVariantMap>

namespace {

// A payload with no version predates versioning and is read as version 1. A
// payload from a newer build is rejected rather than half-parsed, so new field
// meanings can never be mistaken for current ones.
bool schemaVersionOk(const QJsonObject &object)
{
    const QLatin1String key(PolicyContract::kSchemaVersionKey);
    if (!object.contains(key)) return true;

    const int version = object.value(key).toInt(-1);
    if (version >= 1 && version <= PolicyContract::kSchemaVersion) return true;

    qWarning() << "policy: rejecting payload with unsupported contract schema version"
               << version;
    return false;
}

// ─── Canonical vs legacy policy records ────────────────────────────────────
// Version 1 records carried a scope, a direction, and a schedule. The
// simplified model only knows one application target (path), the three
// canonical actions, an optional rate, and a one-time expiration. A record
// that uses a removed concept is legacy: it stays in storage untouched, but
// the simplified system must never show it or enforce it, and must never widen
// it into an app-wide rule.
bool actionIsCanonical(int actionValue)
{
    switch (static_cast<NetworkPolicy::Action>(actionValue)) {
    case NetworkPolicy::Action::Allow:
    case NetworkPolicy::Action::Block:
    case NetworkPolicy::Action::Throttle:
        return true;
    default:
        return false;
    }
}

bool rawObjectIsLegacy(const QJsonObject &obj)
{
    const QString scope = obj.value(QStringLiteral("scope")).toString().trimmed().toLower();
    if (!scope.isEmpty() && scope != QLatin1String("path")
        && scope != QLatin1String("executable")) {
        return true;
    }

    // ScheduleType in version 1: 0 None, 1 Recurring, 2 Expiration, 3 Both.
    const int scheduleType = obj.value(QStringLiteral("scheduleType")).toInt(0);
    if (scheduleType == 1 || scheduleType == 3) return true;

    const QString schedule = obj.value(QStringLiteral("schedule")).toString().trimmed().toLower();
    if (!schedule.isEmpty() && schedule != QLatin1String("always")
        && schedule != QLatin1String("*")) {
        return true;
    }

    if (obj.contains(QStringLiteral("action"))) {
        const QJsonValue action = obj.value(QStringLiteral("action"));
        if (!action.isDouble() || !actionIsCanonical(action.toInt(-1))) return true;
    } else {
        // No action means the record cannot be a usable policy.
        return true;
    }

    return false;
}

NetworkPolicy canonicalPolicyFromObject(const QJsonObject &obj)
{
    NetworkPolicy policy;
    policy.id = obj.value(QStringLiteral("id")).toString();
    policy.targetId = obj.value(QStringLiteral("targetId")).toString();
    policy.action = static_cast<NetworkPolicy::Action>(
        obj.value(QStringLiteral("action")).toInt(
            static_cast<int>(NetworkPolicy::Action::Allow)));
    policy.rateBitsPerSecond = static_cast<quint64>(
        obj.value(QStringLiteral("rateBitsPerSecond")).toDouble());
    policy.expiration = QDateTime::fromString(
        obj.value(QStringLiteral("expiration")).toString(), Qt::ISODate);
    policy.source = obj.value(QStringLiteral("source")).toString();
    policy.enabled = obj.value(QStringLiteral("enabled")).toBool(true);
    policy.description = obj.value(QStringLiteral("description")).toString();
    return policy;
}

bool canonicalPolicyIsValid(const NetworkPolicy &policy)
{
    return !policy.id.trimmed().isEmpty()
        && !policy.targetId.trimmed().isEmpty()
        && policyActionIsSupported(policy.action);
}

QJsonObject policyObjectFromMap(const QVariantMap &fields)
{
    return QJsonObject::fromVariantMap(fields);
}

// Reads the raw records currently stored, separating canonical candidates from
// legacy records that must be preserved verbatim. Version 1 stores a map keyed
// by policy id; version 2 stores a JSON array.
void readStoredRecords(const QString &jsonOrMapKey, const QVariantMap &legacyMap,
                       bool legacyMapFormat,
                       QList<QJsonObject> *canonical,
                       QJsonArray *legacy)
{
    Q_UNUSED(jsonOrMapKey);
    if (legacyMapFormat) {
        for (auto it = legacyMap.constBegin(); it != legacyMap.constEnd(); ++it) {
            const QJsonObject obj = policyObjectFromMap(it.value().toMap());
            if (rawObjectIsLegacy(obj)) {
                legacy->append(obj);
            } else {
                canonical->append(obj);
            }
        }
        return;
    }

    const QJsonDocument doc = QJsonDocument::fromJson(jsonOrMapKey.toUtf8());
    if (!doc.isArray()) return;
    for (const QJsonValue &value : doc.array()) {
        if (!value.isObject()) continue;
        const QJsonObject obj = value.toObject();
        if (rawObjectIsLegacy(obj)) {
            legacy->append(obj);
        } else {
            canonical->append(obj);
        }
    }
}

// ─── Parsed policy cache ───────────────────────────────────────────────────
// Every screen re-reads the policy set on its once-a-second beat, and a few
// callers read it once per row. Constructing QSettings and parsing the stored
// JSON are pure overhead once the set has been read, so the parsed list is
// memoized and invalidated by savePolicies(). The application is
// single-instance, so an in-process write is the only way the stored set can
// change. The cache is mutex-guarded because the reconciler reads policies
// from its worker thread.
struct PolicyCache
{
    QMutex               mutex;
    bool                 valid = false;
    QList<NetworkPolicy> policies;
};

PolicyCache &policyCache()
{
    static PolicyCache cache;
    return cache;
}

void invalidatePolicyCache()
{
    PolicyCache &cache = policyCache();
    QMutexLocker locker(&cache.mutex);
    cache.valid = false;
    cache.policies.clear();
}

} // namespace

bool policyActionIsSupported(NetworkPolicy::Action action)
{
    return action == NetworkPolicy::Action::Allow
        || action == NetworkPolicy::Action::Block
        || action == NetworkPolicy::Action::Throttle;
}

// ─── Application Identity serialization ─────────────────────────────────────

QString toJson(const ApplicationIdentity &id)
{
    QJsonObject obj;
    obj[QLatin1String(PolicyContract::kSchemaVersionKey)] = PolicyContract::kSchemaVersion;
    obj[QStringLiteral("id")] = id.id;
    obj[QStringLiteral("displayName")] = id.displayName;
    QJsonArray paths;
    for (const QString &p : id.executablePaths)
        paths.append(p);
    obj[QStringLiteral("executablePaths")] = paths;
    obj[QStringLiteral("publisher")] = id.publisher;
    obj[QStringLiteral("signerStatus")] = static_cast<int>(id.signerStatus);
    obj[QStringLiteral("productName")] = id.productName;
    obj[QStringLiteral("originalFileName")] = id.originalFileName;
    obj[QStringLiteral("fileVersion")] = id.fileVersion;
    obj[QStringLiteral("companyName")] = id.companyName;
    obj[QStringLiteral("packageFamilyName")] = id.packageFamilyName;
    QJsonArray svcs;
    for (const QString &s : id.services)
        svcs.append(s);
    obj[QStringLiteral("services")] = svcs;
    QJsonArray pnames;
    for (const QString &n : id.processNames)
        pnames.append(n);
    obj[QStringLiteral("processNames")] = pnames;
    obj[QStringLiteral("fingerprints")] = QString::fromLatin1(id.fingerprints.toBase64());
    obj[QStringLiteral("confidence")] = static_cast<int>(id.confidence);
    QJsonDocument doc(obj);
    return QString::fromUtf8(doc.toJson(QJsonDocument::Compact));
}

ApplicationIdentity fromJsonApplicationIdentity(const QString &json)
{
    ApplicationIdentity id;
    QJsonDocument doc = QJsonDocument::fromJson(json.toUtf8());
    if (doc.isNull() || !doc.isObject() || !schemaVersionOk(doc.object())) {
        qWarning() << "Invalid JSON for ApplicationIdentity";
        return id;
    }
    QJsonObject obj = doc.object();
    id.id = obj.value("id").toString();
    id.displayName = obj.value("displayName").toString();
    QJsonArray paths = obj.value("executablePaths").toArray();
    for (const QJsonValue &v : paths)
        id.executablePaths.append(v.toString());
    id.publisher = obj.value("publisher").toString();
    id.signerStatus = static_cast<ApplicationIdentity::SignerStatus>(
        obj.value("signerStatus").toInt());
    id.productName = obj.value("productName").toString();
    id.originalFileName = obj.value("originalFileName").toString();
    id.fileVersion = obj.value("fileVersion").toString();
    id.companyName = obj.value("companyName").toString();
    id.packageFamilyName = obj.value("packageFamilyName").toString();
    QJsonArray svcs = obj.value("services").toArray();
    for (const QJsonValue &v : svcs)
        id.services.append(v.toString());
    QJsonArray pnames = obj.value("processNames").toArray();
    for (const QJsonValue &v : pnames)
        id.processNames.append(v.toString());
    id.fingerprints = QByteArray::fromBase64(
        obj.value("fingerprints").toString().toLatin1());
    id.confidence = static_cast<ApplicationIdentity::Confidence>(
        obj.value("confidence").toInt());
    return id;
}

// ─── Activity Observation serialization ─────────────────────────────────────

QString toJson(const ActivityObservation &obs)
{
    QJsonObject obj;
    obj[QLatin1String(PolicyContract::kSchemaVersionKey)] = PolicyContract::kSchemaVersion;
    obj[QStringLiteral("timestamp")] = obs.timestamp.toString(Qt::ISODate);
    obj[QStringLiteral("identityId")] = obs.identityId;
    obj[QStringLiteral("pid")] = static_cast<qint64>(obs.pid);
    obj[QStringLiteral("direction")] = static_cast<int>(obs.direction);
    obj[QStringLiteral("bytes")] = static_cast<qint64>(obs.bytes);
    obj[QStringLiteral("protocol")] = obs.protocol;
    obj[QStringLiteral("localEndpoint")] = obs.localEndpoint;
    obj[QStringLiteral("remoteEndpoint")] = obs.remoteEndpoint;
    obj[QStringLiteral("domain")] = obs.domain;
    obj[QStringLiteral("attributionSource")] = static_cast<int>(obs.attributionSource);
    obj[QStringLiteral("classification")] = static_cast<int>(obs.classification);
    obj[QStringLiteral("details")] = obs.details;
    QJsonDocument doc(obj);
    return QString::fromUtf8(doc.toJson(QJsonDocument::Compact));
}

ActivityObservation fromJsonActivityObservation(const QString &json)
{
    ActivityObservation obs;
    QJsonDocument doc = QJsonDocument::fromJson(json.toUtf8());
    if (doc.isNull() || !doc.isObject() || !schemaVersionOk(doc.object())) {
        qWarning() << "Invalid JSON for ActivityObservation";
        return obs;
    }
    QJsonObject obj = doc.object();
    obs.timestamp = QDateTime::fromString(
        obj.value("timestamp").toString(), Qt::ISODate);
    obs.identityId = obj.value("identityId").toString();
    obs.pid = static_cast<quint32>(obj.value("pid").toDouble());
    obs.direction = static_cast<NetworkDirection>(
        obj.value("direction").toInt());
    obs.bytes = static_cast<quint64>(obj.value("bytes").toDouble());
    obs.protocol = obj.value("protocol").toString();
    obs.localEndpoint = obj.value("localEndpoint").toString();
    obs.remoteEndpoint = obj.value("remoteEndpoint").toString();
    obs.domain = obj.value("domain").toString();
    obs.attributionSource = static_cast<ActivityObservation::AttributionSource>(
        obj.value("attributionSource").toInt());
    obs.classification = static_cast<ActivityObservation::Classification>(
        obj.value("classification").toInt());
    obs.details = obj.value("details").toString();
    return obs;
}

// ─── Network Policy serialization ───────────────────────────────────────────

QString toJson(const NetworkPolicy &policy)
{
    QJsonObject obj;
    obj[QLatin1String(PolicyContract::kSchemaVersionKey)] = PolicyContract::kSchemaVersion;
    obj[QStringLiteral("id")] = policy.id;
    obj[QStringLiteral("targetId")] = policy.targetId;
    obj[QStringLiteral("action")] = static_cast<int>(policy.action);
    obj[QStringLiteral("rateBitsPerSecond")] = static_cast<qint64>(policy.rateBitsPerSecond);
    obj[QStringLiteral("expiration")] = policy.expiration.toString(Qt::ISODate);
    obj[QStringLiteral("source")] = policy.source;
    obj[QStringLiteral("enabled")] = policy.enabled;
    obj[QStringLiteral("description")] = policy.description;
    QJsonDocument doc(obj);
    return QString::fromUtf8(doc.toJson(QJsonDocument::Compact));
}

NetworkPolicy fromJsonNetworkPolicy(const QString &json)
{
    NetworkPolicy policy;
    QJsonDocument doc = QJsonDocument::fromJson(json.toUtf8());
    if (doc.isNull() || !doc.isObject() || !schemaVersionOk(doc.object())) {
        qWarning() << "Invalid JSON for NetworkPolicy";
        return policy;
    }
    return canonicalPolicyFromObject(doc.object());
}

// ─── Policy reconciliation ─────────────────────────────────────────────────────
// Reconcile stored canonical policies against current format and validity.
// Returns a pair: (validPolicies, invalidPolicyIds) where invalidPolicyIds
// are canonical entries that are malformed. Legacy records are preserved in
// the store by savePolicies(), so they are neither returned nor reported as
// invalid here.
std::pair<QList<NetworkPolicy>, QList<QString>> reconcilePolicies()
{
    QList<NetworkPolicy> valid;
    QList<QString> invalid;
    QSettings settings;
    const int version = settings.value("Oasis/Policies/formatVersion", 1).toInt();
    settings.beginGroup("Oasis/Policies");

    QList<QJsonObject> canonical;
    QJsonArray legacy;
    if (version == PolicyStore::kLegacyStoreVersion) {
        const QVariantMap store = settings.value("policies").toMap();
        readStoredRecords(QString(), store, true, &canonical, &legacy);
    } else {
        const QString json = settings.value("policies").toString();
        readStoredRecords(json, QVariantMap(), false, &canonical, &legacy);
    }
    settings.endGroup();

    for (const QJsonObject &obj : canonical) {
        NetworkPolicy policy = canonicalPolicyFromObject(obj);
        if (canonicalPolicyIsValid(policy)) {
            valid.append(policy);
        } else {
            const QString id = obj.value(QStringLiteral("id")).toString();
            if (!id.isEmpty()) invalid.append(id);
        }
    }
    return {valid, invalid};
}

// ─── Throttle Result serialization ──────────────────────────────────────────

QString toJson(const NetworkPolicyThrottleResult &result)
{
    QJsonObject obj;
    obj[QLatin1String(PolicyContract::kSchemaVersionKey)] = PolicyContract::kSchemaVersion;
    obj[QStringLiteral("status")] = static_cast<int>(result.status);
    obj[QStringLiteral("message")] = result.message;
    obj[QStringLiteral("policyId")] = result.policyId;
    obj[QStringLiteral("executablePath")] = result.executablePath;
    obj[QStringLiteral("uploadLimited")] = result.uploadLimited;
    obj[QStringLiteral("downloadLimited")] = result.downloadLimited;
    obj[QStringLiteral("uploadReason")] = result.uploadReason;
    obj[QStringLiteral("downloadReason")] = result.downloadReason;
    QJsonDocument doc(obj);
    return QString::fromUtf8(doc.toJson(QJsonDocument::Compact));
}

NetworkPolicyThrottleResult fromJsonNetworkPolicyThrottleResult(const QString &json)
{
    NetworkPolicyThrottleResult result;
    QJsonDocument doc = QJsonDocument::fromJson(json.toUtf8());
    if (doc.isNull() || !doc.isObject() || !schemaVersionOk(doc.object())) {
        qWarning() << "Invalid JSON for NetworkPolicyThrottleResult";
        return result;
    }
    QJsonObject obj = doc.object();
    result.status = static_cast<NetworkPolicyThrottleResult::Status>(
        obj.value("status").toInt());
    result.message = obj.value("message").toString();
    result.policyId = obj.value("policyId").toString();
    result.executablePath = obj.value("executablePath").toString();
    result.uploadLimited = obj.value("uploadLimited").toBool();
    result.downloadLimited = obj.value("downloadLimited").toBool();
    result.uploadReason = obj.value("uploadReason").toString();

    result.downloadReason = obj.value("downloadReason").toString();
    return result;
}

// ─── Audit Event serialization ──────────────────────────────────────────────

QString toJson(const AuditEvent &event)
{
    QJsonObject obj;
    obj[QLatin1String(PolicyContract::kSchemaVersionKey)] = PolicyContract::kSchemaVersion;
    obj[QStringLiteral("timestamp")] = event.timestamp.toString(Qt::ISODate);
    obj[QStringLiteral("type")] = static_cast<int>(event.type);
    obj[QStringLiteral("scope")] = event.scope;
    obj[QStringLiteral("reason")] = event.reason;
    obj[QStringLiteral("result")] = event.result;
    obj[QStringLiteral("errorInfo")] = event.errorInfo;
    obj[QStringLiteral("relatedIdentityId")] = event.relatedIdentityId;
    obj[QStringLiteral("relatedPolicyId")] = event.relatedPolicyId;
    obj[QStringLiteral("details")] = event.details;
    QJsonDocument doc(obj);
    return QString::fromUtf8(doc.toJson(QJsonDocument::Compact));
}

AuditEvent fromJsonAuditEvent(const QString &json)
{
    AuditEvent event;
    QJsonDocument doc = QJsonDocument::fromJson(json.toUtf8());
    if (doc.isNull() || !doc.isObject() || !schemaVersionOk(doc.object())) {
        qWarning() << "Invalid JSON for AuditEvent";
        return event;
    }
    QJsonObject obj = doc.object();
    event.timestamp = QDateTime::fromString(
        obj.value("timestamp").toString(), Qt::ISODate);
    event.type = static_cast<AuditEvent::EventType>(
        obj.value("type").toInt());
    event.scope = obj.value("scope").toString();
    event.reason = obj.value("reason").toString();
    event.result = obj.value("result").toString();
    event.errorInfo = obj.value("errorInfo").toString();
    event.relatedIdentityId = obj.value("relatedIdentityId").toString();
    event.relatedPolicyId = obj.value("relatedPolicyId").toString();
    event.details = obj.value("details").toString();
    return event;
}

// ─── Policy store ──────────────────────────────────────────────────────────────
// Persistent policy store with versioned persistence, migration, and JSON import/export.
// Policies are stored under QSettings group "Oasis/Policies".
// Version 1 format: QSettings map with key "policies" containing a QVariantMap per policy.
// Version 2 format: JSON array under "policies" key (introduced for NG-020).
// Malformed entries are rejected with a warning and omitted; the store never throws.


// ─── Policy origin ─────────────────────────────────────────────────────────

PolicyOrigin policyOrigin(const NetworkPolicy &policy)
{
    const QString source = policy.source.trimmed().toLower();
    if (source == QStringLiteral("user")) return PolicyOrigin::User;
    if (source == QStringLiteral("automatic") || source == QStringLiteral("auto") ||
        source == QStringLiteral("system") || source == QStringLiteral("ai")) {
        return PolicyOrigin::Automatic;
    }
    return PolicyOrigin::Unknown;
}

QList<NetworkPolicy> PolicyStore::loadPolicies()
{
    PolicyCache &cache = policyCache();
    {
        QMutexLocker locker(&cache.mutex);
        // Implicitly shared: the copy costs a refcount bump, and a caller that
        // mutates the list detaches without disturbing the memo.
        if (cache.valid)
            return cache.policies;
    }

    QList<NetworkPolicy> result;
    QSettings settings;
    const int version = settings.value("Oasis/Policies/formatVersion", 1).toInt();
    settings.beginGroup("Oasis/Policies");

    QList<QJsonObject> rawCanonical;
    QJsonArray legacy;
    if (version == PolicyStore::kLegacyStoreVersion) {
        const QVariantMap store = settings.value("policies").toMap();
        readStoredRecords(QString(), store, true, &rawCanonical, &legacy);
    } else {
        const QString json = settings.value("policies").toString();
        readStoredRecords(json, QVariantMap(), false, &rawCanonical, &legacy);
    }
    settings.endGroup();

    for (const QJsonObject &obj : rawCanonical) {
        NetworkPolicy p = canonicalPolicyFromObject(obj);
        if (canonicalPolicyIsValid(p)) {
            result.append(p);
        } else {
            qWarning() << "PolicyStore: skipping malformed policy from storage";
        }
    }
    // Legacy records stay in storage (savePolicies writes them back) but are
    // deliberately not returned, shown, or enforced by the simplified model.

    {
        QMutexLocker locker(&cache.mutex);
        cache.policies = result;
        cache.valid = true;
    }
    return result;
}

bool PolicyStore::savePolicies(const QList<NetworkPolicy> &policies)
{
    // Format version 2 is a JSON array, which is what loadPolicies() and
    // exportPoliciesJson() read. Writing a QVariantMap here would make every
    // saved policy unreadable.
    QSettings settings;
    settings.beginGroup("Oasis/Policies");

    // Keep every legacy record that is in storage right now, verbatim. A save
    // only manages canonical policies; it never deletes a legacy record or
    // re-targets it into an app-wide rule.
    QJsonArray legacy;
    const int currentVersion = settings.value("formatVersion", 1).toInt();
    if (currentVersion == kLegacyStoreVersion) {
        const QVariantMap store = settings.value("policies").toMap();
        for (auto it = store.constBegin(); it != store.constEnd(); ++it) {
            QJsonObject obj = policyObjectFromMap(it.value().toMap());
            if (rawObjectIsLegacy(obj)) {
                if (obj.value(QStringLiteral("id")).toString().trimmed().isEmpty())
                    obj[QStringLiteral("id")] = it.key();
                legacy.append(obj);
            }
        }
    } else {
        const QJsonDocument doc = QJsonDocument::fromJson(
            settings.value("policies").toString().toUtf8());
        if (doc.isArray()) {
            for (const QJsonValue &value : doc.array()) {
                if (!value.isObject()) continue;
                const QJsonObject obj = value.toObject();
                if (rawObjectIsLegacy(obj)) legacy.append(obj);
            }
        }
    }

    QJsonArray array;
    QSet<QString> writtenIds;
    for (const NetworkPolicy &p : policies) {
        // The simplified model only stores canonical app-path policies. A form
        // that uses a removed action is refused rather than written as an
        // active rule; legacy records already in storage are preserved below.
        if (!canonicalPolicyIsValid(p)) {
            qWarning() << "PolicyStore: refusing to store a non-canonical policy";
            continue;
        }
        array.append(QJsonDocument::fromJson(toJson(p).toUtf8()).object());
        if (!p.id.isEmpty()) writtenIds.insert(p.id);
    }
    // Preserve legacy records, but never duplicate a canonical id if one now
    // uses the same id.
    for (const QJsonValue &value : legacy) {
        const QJsonObject obj = value.toObject();
        const QString id = obj.value(QStringLiteral("id")).toString();
        if (!id.isEmpty() && writtenIds.contains(id)) continue;
        array.append(obj);
    }

    settings.setValue("formatVersion", kCurrentStoreVersion);
    settings.setValue("policies",
                      QString::fromUtf8(QJsonDocument(array).toJson(QJsonDocument::Compact)));
    settings.endGroup();
    settings.sync();

    // A write is the only way the stored set can change, so the memo is dropped
    // here. This happens even when the sync reports an error: a partial write
    // must be re-read rather than hidden behind a stale list.
    invalidatePolicyCache();

    return settings.status() == QSettings::NoError;
}

QString PolicyStore::exportPoliciesJson()
{
    QSettings settings;
    settings.beginGroup("Oasis/Policies");
    const QString json = settings.value("policies").toString();
    settings.endGroup();
    return json; // return empty string if none stored
}

bool PolicyStore::importPoliciesJson(const QString &json)
{
    bool changed = false;
    QJsonDocument doc = QJsonDocument::fromJson(json.toUtf8());
    if (!doc.isArray()) return false;

    QList<NetworkPolicy> existing = loadPolicies();
    for (const QJsonValue &val : doc.array()) {
        if (!val.isObject()) continue;
        const QJsonObject obj = val.toObject();
        if (rawObjectIsLegacy(obj)) {
            qWarning() << "PolicyStore: refusing to import a legacy policy form";
            continue;
        }
        const NetworkPolicy p = canonicalPolicyFromObject(obj);
        if (p.id.isEmpty()) {
            qWarning() << "PolicyStore: cannot import policy without id";
            continue;
        }
        if (!canonicalPolicyIsValid(p)) {
            qWarning() << "PolicyStore: refusing to import an incomplete policy";
            continue;
        }
        bool found = false;
        for (NetworkPolicy &ep : existing) {
            if (ep.id == p.id) {
                ep = p; // replace
                found = true;
                break;
            }
        }
        if (!found) existing.append(p);
        changed = true;
    }

    if (!changed) return false;
    return savePolicies(existing);
}

bool PolicyStore::migrateOldFormat(QSettings &settings)
{
    // Check if we already migrated
    if (settings.value("Oasis/Policies/migrated").toBool()) return false;
    settings.beginGroup("Oasis/Policies");
    int version = settings.value("formatVersion", 1).toInt();
    if (version >= PolicyStore::kCurrentStoreVersion) {
        settings.endGroup();
        return false;
    }

    // Legacy format: QVariantMap under "policies" key, keyed by policy id.
    // Canonical path policies are migrated; everything else is kept verbatim in
    // the new JSON array so it is never lost or widened.
    const QVariantMap legacy = settings.value(QStringLiteral("policies")).toMap();

    // savePolicies() writes canonical policies in the new format and keeps
    // every legacy record from the old map verbatim, so nothing is deleted or
    // widened into an app-wide rule.
    QList<NetworkPolicy> canonical;
    for (auto it = legacy.constBegin(); it != legacy.constEnd(); ++it) {
        const QString policyId = it.key();
        const QJsonObject obj = policyObjectFromMap(it.value().toMap());
        if (rawObjectIsLegacy(obj)) continue;
        const NetworkPolicy p = canonicalPolicyFromObject(obj);
        if (canonicalPolicyIsValid(p)) {
            canonical.append(p);
        } else {
            qWarning() << "PolicyStore: skipping malformed policy during migration id" << policyId;
        }
    }
    settings.endGroup();

    savePolicies(canonical);

    QSettings flagSettings;
    flagSettings.setValue("Oasis/Policies/migrated", true);
    return true;
}
