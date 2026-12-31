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
 * next notable Activity event resolves it through the normal precedence path, so
 * no action here bypasses DS-008 or DS-009.
 *
 * The bounded map and both actions live in DataSaverNotifications so the
 * headless harness can test them without a NetworkWidget (DS-015); this file is
 * the widget-side wiring that emits the resolution the tray and page observe.
 */

#include "networkwidget.h"

#include "datasaveraudit.h"
#include "datasavernotification.h"

#include <QDateTime>

void NetworkWidget::recordNoticeAction(
    const DataSaverNotifications::DecisionNotice &notice,
    const QString &actionToken, const QString &appliedRuleId)
{
    DataSaverAudit::NoticeActionRecord record;
    record.actionToken = actionToken;
    record.decisionId = notice.decision.decisionId;
    record.observationId = notice.decision.observationId.isEmpty()
                               ? notice.observation.observationId
                               : notice.decision.observationId;
    record.executableName = notice.executableName.isEmpty()
                                ? notice.decision.target.executable
                                : notice.executableName;
    record.identityId = notice.decision.target.identityId.isEmpty()
                            ? notice.observation.process.identityId
                            : notice.decision.target.identityId;
    record.appliedRuleId = appliedRuleId;
    record.reason = notice.decision.reasonShort;
    m_auditStore.append(DataSaverAudit::eventForNoticeAction(
        record, QDateTime::currentDateTimeUtc()));
}

void NetworkWidget::retainNotice(
    const QString &notificationKey,
    const DataSaverNotifications::DecisionNotice &evidence)
{
    DataSaverNotifications::DecisionNotice stored = evidence;
    if (stored.firstDetectedAt.isEmpty())
        stored.firstDetectedAt = DataSaverNotifications::registerFirstDetected(stored);
    m_noticeLedger.retain(notificationKey, stored);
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

bool NetworkWidget::throttleForNotice(const QString &notificationKey, QString *error)
{
    DataSaverNotifications::DecisionNotice evidence;
    if (!noticeEvidence(notificationKey, &evidence)) {
        if (error) *error = QStringLiteral("the notice is no longer available");
        return false;
    }

    const QDateTime now = QDateTime::currentDateTimeUtc();
    // A pinned Allow rule is tier 1 and always wins, so a throttle chosen below
    // it would not change traffic. Refuse instead of claiming a state that is
    // not in force.
    const RuleResolution pinned = RuleResolver::resolve(
        evidence.observation, PinnedRuleStore::load().rules,
        QList<SessionOverride>(), now);
    if (pinned.matched && pinned.winner.tier == 1
        && pinned.winner.action == NetworkPolicy::Action::Allow) {
        if (error)
            *error = QStringLiteral("A pinned allow rule covers this application. "
                                    "Remove it in Rules first.");
        return false;
    }

    QString token;
    QString appliedId;
    // Tier 2: an application-wide throttle at the canonical gentle cap until
    // session end. Allow Once stays more specific and replaces it when chosen.
    if (!DataSaverNotifications::applyThrottle(&m_noticeLedger, notificationKey,
                                               &m_sessionOverrides, now, &token,
                                               &appliedId, error)) {
        return false;
    }
    recordNoticeAction(evidence, token, appliedId);
    emit dataSaverNoticeResolved(notificationKey, token);
    return true;
}

bool NetworkWidget::allowOnceForNotice(const QString &notificationKey, QString *error)
{
    // The evidence is read before the action forgets it, so the audit record can
    // still name the decision the user reversed.
    DataSaverNotifications::DecisionNotice evidence;
    if (!noticeEvidence(notificationKey, &evidence)) {
        if (error) *error = QStringLiteral("the notice is no longer available");
        return false;
    }

    QString token;
    QString appliedId;
    // Tier 2 only: a one-hour session override, flow-scoped when the observation
    // has a usable flow id. It never writes to disk and expires on its own.
    if (!DataSaverNotifications::applyAllowOnce(&m_noticeLedger, notificationKey,
                                                &m_sessionOverrides,
                                                QDateTime::currentDateTimeUtc(),
                                                &token, &appliedId, error)) {
        return false;
    }
    recordNoticeAction(evidence, token, appliedId);
    emit dataSaverNoticeResolved(notificationKey, token);
    return true;
}

bool NetworkWidget::alwaysAllowForNotice(const QString &notificationKey, bool confirmed,
                                         QString *error)
{
    DataSaverNotifications::DecisionNotice evidence;
    if (!noticeEvidence(notificationKey, &evidence)) {
        if (error) *error = QStringLiteral("the notice is no longer available");
        return false;
    }

    QString token;
    QString appliedId;
    // Tier 1: the pinned store refuses an unconfirmed Allow rule, which is the
    // DS-005 gate behind the Always Allow action.
    if (!DataSaverNotifications::applyAlwaysAllow(&m_noticeLedger, notificationKey, confirmed,
                                                  QDateTime::currentDateTimeUtc(),
                                                  &token, &appliedId, error)) {
        return false;
    }
    recordNoticeAction(evidence, token, appliedId);
    emit dataSaverNoticeResolved(notificationKey, token);
    return true;
}
