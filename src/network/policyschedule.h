/**
 * @file   policyschedule.h
 * @brief  When a stored policy is currently in force.
 *
 * Activation is derived, never persisted: a policy's stored `enabled` flag is
 * the user's switch, and its optional one-time expiration decides whether a
 * policy that is switched on has already lapsed. Recurring schedules are not
 * part of the simplified model.
 *
 * @author Codebuff
 */

#pragma once

#include <QDateTime>
#include <QHash>
#include <QList>
#include <QMetaType>
#include <QObject>
#include <QSet>
#include <QString>

#include "network/policy.h"

class QTimer;

// ─── Activation ─────────────────────────────────────────────────────────────
enum class PolicyActivationState {
    Active,       // enabled and not expired
    Expired,      // its one-time expiration has passed
    Disabled      // the user's switch is off
};

QString policyActivationName(PolicyActivationState state);

PolicyActivationState policyActivationAt(const NetworkPolicy &policy, const QDateTime &now);

// "45 s", "5 min", "2 h 10 min", "1 d 3 h" — coarse on purpose: a policy's
// remaining lifetime does not need to read like a stopwatch.
QString humanizedPolicyDuration(qint64 seconds);

// How long a temporary policy has left, with the absolute time so the reader
// can check it against a calendar: "Expires in 3 h 12 min (2026-11-12 18:00)",
// "Expired 5 min ago (...)", or "No expiration" when the policy is persistent.
QString policyExpirationSummary(const QDateTime &expiration, const QDateTime &now);

struct PolicyActivation
{
    NetworkPolicy policy;
    PolicyActivationState state = PolicyActivationState::Active;
    QString reason;             // human-readable reason for the state
};

Q_DECLARE_METATYPE(PolicyActivationState)
Q_DECLARE_METATYPE(PolicyActivation)

// ─── Expiration watcher ─────────────────────────────────────────────────────
// Re-evaluates the stored policies on a timer so a policy that expired while
// the application was closed or running is reported straight away.
// `activationChanged` is emitted only when a policy's state actually moved
// (and for every policy on the first evaluation, because nothing was known
// before it).
class PolicyScheduler : public QObject
{
    Q_OBJECT
public:
    static constexpr int kDefaultIntervalMs = 15000;

    explicit PolicyScheduler(QObject *parent = nullptr);
    ~PolicyScheduler() override;

    void setIntervalMs(int intervalMs);
    int intervalMs() const;

    // Evaluates once, then keeps evaluating every interval.
    void start();
    void stop();
    bool isRunning() const;

    // Evaluates the stored policies at the current time, emits the changes, and
    // returns the new snapshot. Safe to call while the timer is running.
    QList<PolicyActivation> evaluateNow();

    // The most recent evaluation, in store order.
    const QList<PolicyActivation> &snapshot() const { return m_snapshot; }

signals:
    void activationChanged(const NetworkPolicy &policy, PolicyActivationState state,
                           const QString &reason);
    void evaluationFinished(int active, int expired, int disabled);

private:
    QTimer *m_timer = nullptr;
    QHash<QString, PolicyActivation> m_states;
    QList<PolicyActivation> m_snapshot;
};
