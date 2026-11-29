/**
 * @file    networkwidgetnotices.cpp
 * @brief   DS-011: retained notice evidence and the two reversal actions.
 * @author  Oasis
 *
 * A notice is delivered once, but the user may click its action minutes later,
 * possibly from the tray while the window is hidden. The decision and the
 * observation behind the notice are therefore kept, keyed by the coordinator
 * key the notice carried, until the bounded retention window drops the oldest
 * entry or the action is applied. Acting on a notice only writes a rule; the
 * next milestone crossing resolves it through the normal precedence path, so
 * no action here bypasses DS-008 or DS-009.
 *
 * The bounded map and both actions live in DataSaverNotifications so the
 * headless harness can test them without a NetworkWidget (DS-015); this file is
 * the widget-side wiring that emits the resolution the tray and page observe.
 */

#include "networkwidget.h"

#include "datasavernotification.h"

#include <QDateTime>

void NetworkWidget::retainNotice(
    const QString &notificationKey,
    const DataSaverNotifications::DecisionNotice &evidence)
{
    m_noticeLedger.retain(notificationKey, evidence);
}

bool NetworkWidget::noticeEvidence(
    const QString &notificationKey,
    DataSaverNotifications::DecisionNotice *evidence) const
{
    return m_noticeLedger.evidence(notificationKey, evidence);
}

QString NetworkWidget::noticeKeyForDecision(const QString &decisionId) const
{
    return m_noticeLedger.keyForDecision(decisionId);
}

bool NetworkWidget::allowOnceForNotice(const QString &notificationKey, QString *error)
{
    QString token;
    // Tier 2 only: a one-hour session override, flow-scoped when the observation
    // has a usable flow id. It never writes to disk and expires on its own.
    if (!DataSaverNotifications::applyAllowOnce(&m_noticeLedger, notificationKey,
                                                &m_sessionOverrides,
                                                QDateTime::currentDateTimeUtc(),
                                                &token, error)) {
        return false;
    }
    emit dataSaverNoticeResolved(notificationKey, token);
    return true;
}

bool NetworkWidget::alwaysAllowForNotice(const QString &notificationKey, bool confirmed,
                                         QString *error)
{
    QString token;
    // Tier 1: the pinned store refuses an unconfirmed Allow rule, which is the
    // DS-005 gate behind the Always Allow action.
    if (!DataSaverNotifications::applyAlwaysAllow(&m_noticeLedger, notificationKey, confirmed,
                                                  QDateTime::currentDateTimeUtc(),
                                                  &token, error)) {
        return false;
    }
    emit dataSaverNoticeResolved(notificationKey, token);
    return true;
}
