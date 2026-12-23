/**
 * @file    datasaverresolutionhistory.cpp
 * @brief   Persisted issues the user marked as resolved in Data Saver.
 * @author  Oasis
 */
#include "datasaverresolutionhistory.h"

#include <QJsonDocument>
#include <QJsonParseError>
#include <QSettings>

namespace {

const QString kGroup = QStringLiteral("Oasis/DataSaver/ResolutionHistory");
const QString kEntriesKey = QStringLiteral("entries");

QString cleanText(const QString &value)
{
    return value.trimmed();
}

QString bounded(const QString &value, int maximum)
{
    const QString text = value.simplified();
    if (maximum <= 0) return QString();
    if (text.size() <= maximum) return text;
    return text.left(maximum - 1) + QChar(0x2026);
}

QSettings &storeFor(QSettings *settings, QSettings *local)
{
    return settings ? *settings : *local;
}

bool saveEntries(const QList<DataSaverResolutionHistory::Entry> &list, QSettings *settings,
                 QString *error)
{
    QSettings local;
    QSettings &store = storeFor(settings, &local);
    const QJsonArray array = DataSaverResolutionHistory::toJson(list);
    const QByteArray payload = QJsonDocument(array).toJson(QJsonDocument::Compact);

    store.beginGroup(kGroup);
    store.setValue(kEntriesKey, QString::fromUtf8(payload));
    store.endGroup();
    store.sync();
    if (store.status() != QSettings::NoError) {
        if (error) *error = QStringLiteral("the resolution history could not be saved");
        return false;
    }
    return true;
}

} // namespace

namespace DataSaverResolutionHistory {

QList<Entry> entries(QSettings *settings)
{
    QSettings local;
    QSettings &store = storeFor(settings, &local);
    store.beginGroup(kGroup);
    const QString raw = store.value(kEntriesKey).toString();
    store.endGroup();
    if (raw.trimmed().isEmpty()) return QList<Entry>();

    QJsonParseError parseError;
    const QJsonDocument document = QJsonDocument::fromJson(raw.toUtf8(), &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isArray())
        return QList<Entry>();

    QList<Entry> list;
    QList<QString> seen;
    const QJsonArray array = document.array();
    for (const QJsonValue &value : array) {
        if (!value.isObject()) continue;
        const QJsonObject object = value.toObject();
        Entry entry;
        entry.key = cleanText(object.value(QStringLiteral("key")).toString());
        if (entry.key.isEmpty() || entry.key.size() > 256 || seen.contains(entry.key))
            continue;
        entry.title = cleanText(object.value(QStringLiteral("title")).toString());
        if (entry.title.isEmpty()) continue;
        entry.resolvedAt =
            cleanText(object.value(QStringLiteral("resolvedAt")).toString());
        const QDateTime stamp = QDateTime::fromString(entry.resolvedAt, Qt::ISODate);
        if (!stamp.isValid()) continue;
        entry.resolvedAt = stamp.toUTC().toString(Qt::ISODate);
        entry.identityId =
            bounded(object.value(QStringLiteral("identityId")).toString(), 128);
        entry.executable =
            bounded(object.value(QStringLiteral("executable")).toString(), 128);
        entry.domain = bounded(object.value(QStringLiteral("domain")).toString(), 255);
        entry.detail = bounded(object.value(QStringLiteral("detail")).toString(), 400);
        list.append(entry);
        seen.append(entry.key);
        if (list.size() >= kMaxEntries) break;
    }
    return list;
}

bool mark(const Entry &entry, const QDateTime &now, QSettings *settings, Entry *stored,
          QString *error)
{
    if (error) error->clear();
    const QString key = cleanText(entry.key);
    const QString title = cleanText(entry.title);
    if (key.isEmpty() || key.size() > 256) {
        if (error) *error = QStringLiteral("a resolution needs a key of at most 256 characters");
        return false;
    }
    if (title.isEmpty()) {
        if (error) *error = QStringLiteral("a resolution needs an issue title");
        return false;
    }

    const QDateTime stamp = (now.isValid() ? now : QDateTime::currentDateTimeUtc()).toUTC();
    Entry next;
    next.key = key;
    next.identityId = bounded(entry.identityId, 128);
    next.executable = bounded(entry.executable, 128);
    next.domain = bounded(entry.domain, 255);
    next.title = bounded(title, 160);
    next.detail = bounded(entry.detail, 400);
    next.resolvedAt = stamp.toString(Qt::ISODate);

    QSettings local;
    QSettings &store = storeFor(settings, &local);
    QList<Entry> list = entries(&store);
    for (int index = list.size() - 1; index >= 0; --index) {
        if (list.at(index).key == key) list.removeAt(index);
    }
    list.prepend(next);
    while (list.size() > kMaxEntries) list.removeLast();
    if (!saveEntries(list, &store, error)) return false;
    if (stored) *stored = next;
    return true;
}

bool reopen(const QString &key, QSettings *settings, QString *error)
{
    if (error) error->clear();
    const QString cleaned = cleanText(key);
    if (cleaned.isEmpty()) {
        if (error) *error = QStringLiteral("a reopen needs a non-empty key");
        return false;
    }
    QSettings local;
    QSettings &store = storeFor(settings, &local);
    QList<Entry> list = entries(&store);
    bool found = false;
    for (int index = list.size() - 1; index >= 0; --index) {
        if (list.at(index).key == cleaned) {
            list.removeAt(index);
            found = true;
        }
    }
    if (!found) return true;
    return saveEntries(list, &store, error);
}

QJsonObject toJson(const Entry &entry)
{
    QJsonObject object;
    object.insert(QStringLiteral("key"), entry.key);
    object.insert(QStringLiteral("identityId"), entry.identityId);
    object.insert(QStringLiteral("executable"), entry.executable);
    object.insert(QStringLiteral("domain"), entry.domain);
    object.insert(QStringLiteral("title"), entry.title);
    object.insert(QStringLiteral("detail"), entry.detail);
    object.insert(QStringLiteral("resolvedAt"), entry.resolvedAt);
    return object;
}

QJsonArray toJson(const QList<Entry> &list)
{
    QJsonArray array;
    for (const Entry &entry : list) array.append(toJson(entry));
    return array;
}

} // namespace DataSaverResolutionHistory
