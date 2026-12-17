/**
 * @file    aiapproval.cpp
 * @brief   AI approval flow (NG-046).
 * @author  Oasis
 */
#include "aiapproval.h"

#include <QUuid>

namespace {

bool targetLooksLikePath(const QString &target)
{
    return !target.trimmed().isEmpty();
}

bool isEnforceableAction(NetworkPolicy::Action action)
{
    return action == NetworkPolicy::Action::Throttle
        || action == NetworkPolicy::Action::Block;
}

bool isExecutablePathTarget(const QString &targetId)
{
    const QString target = targetId.trimmed();
    if (target.isEmpty()) return false;
    // A canonical policy target is a file path. A stored recommendation may
    // carry an old bare token (a PID, a group id, a publisher); approving that
    // would silently change its meaning, so it is refused.
    return target.contains(QLatin1Char('/')) || target.contains(QLatin1Char('\\'))
        || target.endsWith(QStringLiteral(".exe"), Qt::CaseInsensitive);
}

} // namespace

// ─── Duration ──────────────────────────────────────────────────────────────

QString aiApprovalDurationToken(AiApprovalDuration duration)
{
    switch (duration) {
    case AiApprovalDuration::OneHour:  return QStringLiteral("1h");
    case AiApprovalDuration::OneDay:   return QStringLiteral("1d");
    case AiApprovalDuration::OneWeek:  return QStringLiteral("1w");
    case AiApprovalDuration::UntilRemoved: return QStringLiteral("until-removed");
    }
    return QStringLiteral("until-removed");
}

QString aiApprovalDurationDisplayName(AiApprovalDuration duration)
{
    switch (duration) {
    case AiApprovalDuration::OneHour:
        return QStringLiteral("One hour");
    case AiApprovalDuration::OneDay:
        return QStringLiteral("One day");
    case AiApprovalDuration::OneWeek:
        return QStringLiteral("One week");
    case AiApprovalDuration::UntilRemoved:
        return QStringLiteral("Until I remove it");
    }
    return QString();
}

qint64 aiApprovalDurationSeconds(AiApprovalDuration duration)
{
    switch (duration) {
    case AiApprovalDuration::OneHour:  return 60 * 60;
    case AiApprovalDuration::OneDay:   return 24 * 60 * 60;
    case AiApprovalDuration::OneWeek:  return 7 * 24 * 60 * 60;
    case AiApprovalDuration::UntilRemoved: return 0;
    }
    return 0;
}

QDateTime aiApprovalExpiration(AiApprovalDuration duration, const QDateTime &nowUtc)
{
    const qint64 seconds = aiApprovalDurationSeconds(duration);
    if (seconds <= 0) return QDateTime();
    return nowUtc.addSecs(seconds);
}

QList<AiApprovalDuration> aiApprovalDurations()
{
    return {AiApprovalDuration::OneHour, AiApprovalDuration::OneDay,
            AiApprovalDuration::OneWeek, AiApprovalDuration::UntilRemoved};
}

// ─── Application target ────────────────────────────────────────────────────

QList<AiApprovalOption> aiApprovalOptions(const RecommendationContext &context,
                                          const Recommendation &recommendation)
{
    QList<AiApprovalOption> options;

    auto labelFor = [&context](const QString &targetId) {
        for (const ActivityPolicyTarget &target : context.activity.manualPolicyTargets) {
            if (target.targetId.compare(targetId, Qt::CaseInsensitive) == 0
                && !target.label.trimmed().isEmpty()) {
                return target.label.trimmed();
            }
        }
        return QStringLiteral("Executable \"%1\"").arg(targetId);
    };

    auto add = [&options, &labelFor](const QString &targetId) {
        const QString target = targetId.trimmed();
        if (!isExecutablePathTarget(target)) return;
        for (const AiApprovalOption &existing : options) {
            if (existing.targetId.compare(target, Qt::CaseInsensitive) == 0) return;
        }
        AiApprovalOption option;
        option.targetId = target;
        option.label = labelFor(target);
        options.append(option);
    };

    // The recommendation's own executable path comes first.
    if (recommendation.hasSuggestedPolicy())
        add(recommendation.suggestedPolicy.targetId);

    for (const ActivityPolicyTarget &target : context.activity.manualPolicyTargets) {
        if (target.scope.trimmed().toLower() == QLatin1String("path")
            || target.scope.trimmed().toLower() == QLatin1String("executable")) {
            add(target.targetId);
        }
    }

    return options;
}

AiApprovalDuration aiApprovalDefaultDuration(const Recommendation &recommendation,
                                             const QDateTime &nowUtc)
{
    const QDateTime expiration = recommendation.suggestedPolicy.expiration;
    if (!expiration.isValid()) return AiApprovalDuration::UntilRemoved;

    const qint64 remaining = nowUtc.secsTo(expiration.toUTC());
    if (remaining <= aiApprovalDurationSeconds(AiApprovalDuration::OneHour))
        return AiApprovalDuration::OneHour;
    if (remaining <= aiApprovalDurationSeconds(AiApprovalDuration::OneDay))
        return AiApprovalDuration::OneDay;
    return AiApprovalDuration::OneWeek;
}

// ─── Choice and approval ───────────────────────────────────────────────────

QStringList aiApprovalProblems(const Recommendation &recommendation,
                               const AiApprovalChoices &choices,
                               const QDateTime &nowUtc)
{
    QStringList problems;

    if (!recommendation.hasSuggestedPolicy()) {
        problems << QStringLiteral(
            "This recommendation does not propose a policy, so there is nothing to approve.");
    } else if (!isEnforceableAction(recommendation.suggestedPolicy.action)) {
        problems << QStringLiteral(
            "The suggested action is advisory only; it cannot be approved as a policy.");
    }

    if (choices.targetId.trimmed().isEmpty())
        problems << QStringLiteral("Choose the application the policy covers.");
    else if (!targetLooksLikePath(choices.targetId) || !isExecutablePathTarget(choices.targetId))
        problems << QStringLiteral("The selected application has no executable path.");

    if (recommendation.suggestedPolicy.action == NetworkPolicy::Action::Throttle
        && recommendation.suggestedPolicy.rateBitsPerSecond == 0) {
        problems << QStringLiteral("A throttle policy needs a rate above zero.");
    }

    if (recommendation.suggestedPolicy.action == NetworkPolicy::Action::Block
        && aiApprovalExpiration(choices.duration, nowUtc).isValid()
        && aiApprovalExpiration(choices.duration, nowUtc) <= nowUtc) {
        problems << QStringLiteral("The chosen duration has already expired.");
    }

    return problems;
}

NetworkPolicy aiApprovalBuildPolicy(const Recommendation &recommendation,
                                    const AiApprovalChoices &choices,
                                    const QDateTime &nowUtc)
{
    NetworkPolicy policy = recommendation.suggestedPolicy;

    policy.id = QStringLiteral("policy-")
        + QUuid::createUuid().toString(QUuid::WithoutBraces);
    policy.targetId = choices.targetId.trimmed();
    policy.enabled = true;

    // Approval never changes what the deterministic recommendation decided. The
    // provider's text can only be noted; an explanation cannot alter the action,
    // rate, or application.
    policy.source = QStringLiteral("user");

    QString note = policy.description.trimmed();
    if (note.isEmpty())
        note = QStringLiteral("Approved from recommendation: %1")
                   .arg(recommendation.title.trimmed().isEmpty()
                            ? QStringLiteral("data saver suggestion")
                            : recommendation.title.trimmed());
    if (choices.explanationReviewed)
        note += QStringLiteral(" (AI explanation reviewed; the policy itself is local)");
    note += QStringLiteral(" Approved %1, duration: %2.")
                .arg(nowUtc.toLocalTime().toString(Qt::ISODate),
                     aiApprovalDurationDisplayName(choices.duration).toLower());
    policy.description = note;

    policy.expiration = aiApprovalExpiration(choices.duration, nowUtc);
    return policy;
}

bool aiApprovalApprove(const NetworkPolicy &policy)
{
    if (policy.id.trimmed().isEmpty() || policy.targetId.trimmed().isEmpty()
        || !policyActionIsSupported(policy.action)) {
        return false;
    }

    QList<NetworkPolicy> policies = PolicyStore::loadPolicies();
    bool replaced = false;
    for (NetworkPolicy &existing : policies) {
        if (existing.id != policy.id) continue;
        existing = policy;
        replaced = true;
        break;
    }
    if (!replaced) policies.append(policy);
    return PolicyStore::savePolicies(policies);
}
