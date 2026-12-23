/**
 * @file    datasaverresolutionhistory.h
 * @brief   Persisted issues the user marked as resolved in Data Saver.
 *
 * Resolution history is a user record, not an enforcement decision. Each entry
 * is keyed by the live notice key it resolved, so the same issue stays resolved
 * while the notice is retained and a later notice is a new issue. Entries are
 * bounded, stored as versioned JSON in QSettings, and never carry paths,
 * endpoints, or payloads.
 */
#pragma once

#include <QDateTime>
#include <QJsonArray>
#include <QJsonObject>
#include <QList>
#include <QString>

class QSettings;

namespace DataSaverResolutionHistory {
constexpr int kMaxEntries = 200;

struct Entry
{
    QString key;
    QString identityId;
    QString executable;
    QString domain;
    QString title;
    QString detail;
    /// ISO-8601 UTC time the user marked the issue resolved.
    QString resolvedAt;
};

/// Newest first. Malformed or unreadable entries are skipped; a missing or
/// unreadable store is simply empty.
QList<Entry> entries(QSettings *settings = nullptr);

/// Records one resolved issue, replacing an entry with the same key and
/// keeping the newest kMaxEntries entries. Returns false with `error` when the
/// entry is invalid or the store cannot be written.
bool mark(const Entry &entry, const QDateTime &now = QDateTime(),
          QSettings *settings = nullptr, Entry *stored = nullptr,
          QString *error = nullptr);

/// Removes one entry by key. An absent key succeeds without writing.
bool reopen(const QString &key, QSettings *settings = nullptr,
            QString *error = nullptr);

/// JSON shapes used by the WebView bridge and tests.
QJsonObject toJson(const Entry &entry);
QJsonArray toJson(const QList<Entry> &entries);
} // namespace DataSaverResolutionHistory
