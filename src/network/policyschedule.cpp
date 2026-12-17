/**
 * @file   policyschedule.cpp
 * @brief  One-time expiration and activation tracking.
 * @author Codebuff
 */

#include "policyschedule.h"

#include <QTimer>

namespace {

QString activationReason(const NetworkPolicy &policy, PolicyActivationState state)
{
    switch (state) {
    case PolicyActivationState::Active:
        if (policy.expiration.isValid()) {
            return QStringLiteral("In force until %1")
                .arg(policy.expiration.toString(Qt::ISODate));
        }
        return QStringLiteral("In force");
    case PolicyActivationState::Expired:
        return QStringLiteral("Expired at %1").arg(policy.expiration.toString(Qt::ISODate));
    case PolicyActivationState::Disabled:
        return QStringLiteral("Policy is disabled");
    }
    return QString();
}

} // namespace

// ─── Activation ─────────────────────────────────────────────────────────────

QString policyActivationName(PolicyActivationState state)
{
    switch (state) {
    case PolicyActivationState::Active: return QStringLiteral("active");
    case PolicyActivationState::Expired: return QStringLiteral("expired");
    case PolicyActivationState::Disabled: return QStringLiteral("disabled");
    }
    return QStringLiteral("unknown");
}

PolicyActivationState policyActivationAt(const NetworkPolicy &policy, const QDateTime &now)
{
    if (!policy.enabled) return PolicyActivationState::Disabled;

    if (policy.expiration.isValid() && now >= policy.expiration)
        return PolicyActivationState::Expired;

    return PolicyActivationState::Active;
}

QString humanizedPolicyDuration(qint64 seconds)
{
    const qint64 secs = seconds < 0 ? -seconds : seconds;
    if (secs >= 86400) {
        const qint64 days = secs / 86400;
        const qint64 hours = (secs % 86400) / 3600;
        return hours > 0
            ? QStringLiteral("%1 d %2 h").arg(days).arg(hours)
            : QStringLiteral("%1 d").arg(days);
    }
    if (secs >= 3600) {
        const qint64 hours = secs / 3600;
        const qint64 minutes = (secs % 3600) / 60;
        return minutes > 0
            ? QStringLiteral("%1 h %2 min").arg(hours).arg(minutes)
            : QStringLiteral("%1 h").arg(hours);
    }
    if (secs >= 60)
        return QStringLiteral("%1 min").arg(secs / 60);
    return QStringLiteral("%1 s").arg(secs);
}

QString policyExpirationSummary(const QDateTime &expiration, const QDateTime &now)
{
    if (!expiration.isValid()) return QStringLiteral("No expiration");

    const QString stamp = expiration.toString(QStringLiteral("yyyy-MM-dd HH:mm"));
    const qint64 secs = now.secsTo(expiration);
    if (secs <= 0) {
        return QStringLiteral("Expired %1 ago (%2)")
            .arg(humanizedPolicyDuration(-secs), stamp);
    }
    return QStringLiteral("Expires in %1 (%2)")
        .arg(humanizedPolicyDuration(secs), stamp);
}

// ─── Expiration watcher ─────────────────────────────────────────────────────

PolicyScheduler::PolicyScheduler(QObject *parent)
    : QObject(parent)
    , m_timer(new QTimer(this))
{
    m_timer->setInterval(kDefaultIntervalMs);
    connect(m_timer, &QTimer::timeout, this, &PolicyScheduler::evaluateNow);
}

PolicyScheduler::~PolicyScheduler() = default;

void PolicyScheduler::setIntervalMs(int intervalMs)
{
    if (intervalMs <= 0 || intervalMs == m_timer->interval()) return;
    m_timer->setInterval(intervalMs);
    if (m_timer->isActive()) m_timer->start();
}

int PolicyScheduler::intervalMs() const
{
    return m_timer->interval();
}

void PolicyScheduler::start()
{
    if (m_timer->isActive()) return;
    evaluateNow();
    m_timer->start();
}

void PolicyScheduler::stop()
{
    m_timer->stop();
}

bool PolicyScheduler::isRunning() const
{
    return m_timer->isActive();
}

QList<PolicyActivation> PolicyScheduler::evaluateNow()
{
    const QDateTime now = QDateTime::currentDateTime();
    const QList<NetworkPolicy> policies = PolicyStore::loadPolicies();

    QList<PolicyActivation> current;
    current.reserve(policies.size());
    QSet<QString> seen;

    int active = 0;
    int expired = 0;
    int disabled = 0;

    for (const NetworkPolicy &policy : policies) {
        PolicyActivation activation;
        activation.policy = policy;
        activation.state = policyActivationAt(policy, now);
        activation.reason = activationReason(policy, activation.state);
        current.append(activation);

        switch (activation.state) {
        case PolicyActivationState::Active: ++active; break;
        case PolicyActivationState::Expired: ++expired; break;
        case PolicyActivationState::Disabled: ++disabled; break;
        }

        if (policy.id.isEmpty()) continue;
        seen.insert(policy.id);

        const auto known = m_states.constFind(policy.id);
        if (known != m_states.constEnd() && known->state == activation.state) continue;

        m_states.insert(policy.id, activation);
        emit activationChanged(activation.policy, activation.state, activation.reason);
    }

    // A policy removed from the store stops being tracked, so re-adding it
    // later is treated as a fresh decision rather than a no-op.
    for (auto it = m_states.begin(); it != m_states.end();) {
        if (seen.contains(it.key())) {
            ++it;
        } else {
            it = m_states.erase(it);
        }
    }

    m_snapshot = current;
    emit evaluationFinished(active, expired, disabled);
    return current;
}
