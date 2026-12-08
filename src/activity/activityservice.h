/**
 * @file    activityservice.h
 * @brief   Collects and retains Activity data independently of any UI.
 */
#pragma once

#include <QDateTime>
#include <QList>
#include <QObject>
#include <QSet>
#include <QStringList>
#include <QTimer>
#include <QVector>

#include "activity/activitydetector.h"
#include "activity/activityevent.h"
#include "activity/activityseries.h"

class NetworkWidget;

namespace TopConsumers {
struct Summary;
}

class ActivityService final : public QObject
{
    Q_OBJECT
public:
    explicit ActivityService(NetworkWidget *network, QObject *parent = nullptr);
    ~ActivityService() override;

    QVector<Activity::SeriesPoint> series(Activity::Range range,
                                           const QString &application = QString()) const;
    Activity::SeriesTotals totals(Activity::Range range,
                                  const QString &application = QString()) const;
    Activity::SeriesTotals calendarTotals(const QDate &from, const QDate &to,
                                          const QString &application = QString()) const;
    Activity::SeriesTotals partialCalendarTotals(const QDate &from, const QDate &to,
                                                 const QString &application = QString()) const;
    QStringList calendarApplications(const QDate &from, const QDate &to) const;
    QStringList appNames(Activity::Range range) const;
    QVector<Activity::SeriesPoint> calendarSeries(int days) const;
    Activity::SeriesTotals previousTotals(Activity::Range range) const;
    QList<Activity::Event> events() const { return m_events; }
    QStringList applications() const { return m_applications; }
    QDateTime lastUpdated() const { return m_lastBeat; }

    void save();

signals:
    void updated();
    void eventsChanged();
    /// One newly accepted detector event. Activity owns the thresholds; this is
    /// the trigger other services consume instead of running their own volume
    /// accounting. Audit-derived Policy/Respawn cards are not emitted here.
    void notableEvent(const Activity::Event &event);

private slots:
    void onDashboardUpdated(const TopConsumers::Summary &summary);
    void refreshAuditEvents();

private:
    bool appendEvent(const Activity::Event &event);

    NetworkWidget *m_network = nullptr;
    Activity::SeriesStore m_series;
    Activity::Detector m_detector;
    QList<Activity::Event> m_events;
    QSet<QString> m_eventIds;
    QString m_seriesFilePath;
    QDateTime m_lastBeat;
    QStringList m_applications;
    QTimer m_saveTimer;
};