/**
 * @file    activityseries.h
 * @brief   Bounded bandwidth history for the Activity timeline.
 *
 * Four rolling levels are kept, one per range the screen offers:
 *
 *   Live   5 s buckets, 60 of them  (last 5 minutes)
 *   1 hour 1 min buckets, 60 of them
 *   24 h   1 h buckets, 24 of them
 *   7 d    1 day buckets, 7 displayed from a 35-day retained daily level
 *
 * Bytes are accumulated from one-second telemetry, both for the whole capture
 * and for each named application, so selecting an application can redraw the
 * chart for that application. Every level is bounded and small enough to
 * persist, so a restart keeps the pre-restart tail of each range.
 *
 * @author  Oasis
 */
#pragma once

#include <QDateTime>
#include <QDate>
#include <QHash>
#include <QJsonObject>
#include <QList>
#include <QMap>
#include <QString>
#include <QStringList>
#include <QVector>

namespace Activity {

enum class Range {
    Live,
    Hour,
    Day,
    Week
};

QString rangeKey(Range range);
QString rangeLabel(Range range);
QString rangeLongLabel(Range range);
int rangeBucketSeconds(Range range);
int rangeBucketCount(Range range);
/// Range used to filter the feed as well as the chart.
QDateTime rangeStart(Range range, const QDateTime &now);
bool rangeFromKey(const QString &key, Range *range);
QList<Range> allRanges();

struct SeriesPoint
{
    QDateTime start;
    quint64   rxBytes = 0;
    quint64   txBytes = 0;

    quint64 totalBytes() const { return rxBytes + txBytes; }
};

struct SeriesTotals
{
    quint64 rxBytes = 0;
    quint64 txBytes = 0;
    quint64 peakBucketBytes = 0;
    int     bucketSeconds = 0;
    bool    available = false;
    QDateTime from;
    QDateTime to;
};

/// One application's rate in a telemetry beat.
struct AppRate
{
    QString name;
    quint64 rxBytesPerSecond = 0;
    quint64 txBytesPerSecond = 0;
};

class SeriesStore
{
public:
    SeriesStore();

    /// Adds one telemetry beat. `elapsedSeconds` is the time since the previous
    /// beat, so a delayed beat does not under-count the transferred bytes.
    void addSample(const QDateTime &at, quint64 rxBytesPerSecond,
                   quint64 txBytesPerSecond, const QList<AppRate> &apps,
                   int elapsedSeconds = 1);

    void clear();
    bool isEmpty(Range range) const;

    /// Buckets for the requested range, ending at the current bucket. Empty
    /// slots are returned as zero so the x-axis is continuous. When `app` is
    /// not empty only that application's bytes are returned.
    QVector<SeriesPoint> series(Range range, const QString &app = QString()) const;
    SeriesTotals totals(Range range, const QString &app = QString()) const;
    SeriesTotals calendarTotals(const QDate &from, const QDate &to,
                                const QString &app = QString()) const;
    /// Per-application totals over the retained part of a date range. Unlike
    /// calendarTotals this does not require the full range to be retained, so a
    /// 35-day Traffic window that is still filling keeps its named rows.
    SeriesTotals partialCalendarTotals(const QDate &from, const QDate &to,
                                       const QString &app = QString()) const;
    QStringList calendarAppNames(const QDate &from, const QDate &to) const;

    /// The last `days` daily buckets ending today, zero-filled. Used by the
    /// Traffic history 35-day view, which keeps the week chart at seven points.
    QVector<SeriesPoint> calendarSeries(int days) const;

    /// Totals for the window immediately before the displayed range. The
    /// minute and hour levels retain one extra window so period-over-period
    /// comparison has real data once capture has run long enough; `available`
    /// stays false until the store reaches back that far.
    SeriesTotals previousTotals(Range range) const;

    /// Applications that moved bytes in the requested range.
    QStringList appNames(Range range) const;

    /// Persistence for every bounded level, including the live window. A reopened
    /// screen shows the stored tail and then continues from the new beat.
    QJsonObject toJson() const;
    bool fromJson(const QJsonObject &object);
    QString toJsonString() const;
    bool fromJsonString(const QString &json);

private:
    struct Bucket
    {
        quint64 rxBytes = 0;
        quint64 txBytes = 0;
        QHash<QString, QPair<quint64, quint64>> apps; // name -> (rx, tx)
    };

    static int levelFor(Range range);
    static qint64 bucketStartSecs(const QDateTime &at, int stepSeconds);
    static void prune(QMap<qint64, Bucket> *level, int capacity);
    QMap<qint64, Bucket> *levelMap(Range range);
    const QMap<qint64, Bucket> *levelMap(Range range) const;

    QMap<qint64, Bucket> m_live;
    QMap<qint64, Bucket> m_minute;
    QMap<qint64, Bucket> m_hour;
    QMap<qint64, Bucket> m_day;
};

} // namespace Activity
