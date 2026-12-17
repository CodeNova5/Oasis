/**
 * @file   policyscope.cpp
 * @brief  Effect, duration, and enforcement wording for application policies.
 * @author Codebuff
 */

#include "policyscope.h"

#include "policyschedule.h"

#include <QStringList>

namespace {

QString enforcementSummaryAt(const NetworkPolicy &policy, const QDateTime &now)
{
    if (!policy.enabled) return QStringLiteral("Not enforced (disabled)");

    if (!policyActionIsSupported(policy.action)) {
        return QStringLiteral("Stored only — action \"%1\" is not supported")
            .arg(policyActionDisplayName(policy.action));
    }
    if (policy.targetId.trimmed().isEmpty()) {
        return QStringLiteral("Stored only — no executable path");
    }
    if (policyActivationAt(policy, now) == PolicyActivationState::Expired) {
        return QStringLiteral("Not enforced (expired)");
    }
    return QStringLiteral("Enforced");
}

} // namespace

// ─── Effect ─────────────────────────────────────────────────────────────────

QString policyActionDisplayName(NetworkPolicy::Action action)
{
    switch (action) {
    case NetworkPolicy::Action::Allow: return QStringLiteral("Allow");
    case NetworkPolicy::Action::Throttle: return QStringLiteral("Throttle");
    case NetworkPolicy::Action::Block: return QStringLiteral("Block");
    case NetworkPolicy::Action::Notify: return QStringLiteral("Notify");
    case NetworkPolicy::Action::Ask: return QStringLiteral("Ask");
    case NetworkPolicy::Action::Schedule: return QStringLiteral("Schedule");
    case NetworkPolicy::Action::NoAction: return QStringLiteral("No action");
    }
    return QStringLiteral("Unknown");
}

QString policyRateText(quint64 bitsPerSecond)
{
    return QStringLiteral("%1 Mbit/s")
        .arg(static_cast<double>(bitsPerSecond) / 1000000.0, 0, 'f', 2);
}

QString policyEffectSummary(NetworkPolicy::Action action, quint64 rateBitsPerSecond)
{
    switch (action) {
    case NetworkPolicy::Action::Allow:
        return QStringLiteral("Allow all traffic");
    case NetworkPolicy::Action::Block:
        return QStringLiteral("Block all traffic");
    case NetworkPolicy::Action::Throttle:
        return QStringLiteral("Throttle to %1").arg(policyRateText(rateBitsPerSecond));
    default:
        break;
    }
    return QStringLiteral("No effect");
}

QString policyImpactSummary(const PolicyImpact &impact, const QDateTime &now)
{
    const QString target = impact.target.trimmed().isEmpty()
        ? QStringLiteral("(no executable chosen)") : impact.target.trimmed();

    QStringList lines;
    lines << QStringLiteral("Application: %1").arg(target);
    lines << QStringLiteral("Traffic: inbound and outbound");
    lines << QStringLiteral("Effect: %1.")
                 .arg(policyEffectSummary(impact.action, impact.rateBitsPerSecond));
    lines << QStringLiteral("Duration: %1.")
                 .arg(policyExpirationSummary(impact.expiration, now));
    lines << (impact.enabled
                  ? QStringLiteral("State: enabled.")
                  : QStringLiteral("State: disabled by the user — stored but not enforced."));

    NetworkPolicy policy;
    policy.targetId = impact.target;
    policy.action = impact.action;
    policy.rateBitsPerSecond = impact.rateBitsPerSecond;
    policy.expiration = impact.expiration;
    policy.enabled = impact.enabled;
    // Evaluate expiry against the caller's `now`, so the preview is deterministic.
    lines << QStringLiteral("Enforcement: %1").arg(enforcementSummaryAt(policy, now));
    return lines.join(QStringLiteral("\n"));
}

QString policyEnforcementSummary(const NetworkPolicy &policy)
{
    return enforcementSummaryAt(policy, QDateTime::currentDateTime());
}
