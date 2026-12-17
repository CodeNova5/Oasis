/**
 * @file   rulesview.cpp
 * @brief  Read-only, truthful view of the stored app-path policies.
 * @author Codebuff
 */

#include "rulesview.h"

#include "enforcementrestore.h"
#include "policyscope.h"

#include <QDir>
#include <QFileInfo>
#include <QSet>
#include <QStringList>

namespace RulesView {

namespace {

bool isSupportedAction(NetworkPolicy::Action action)
{
    return action == NetworkPolicy::Action::Allow || action == NetworkPolicy::Action::Block
        || action == NetworkPolicy::Action::Throttle;
}

bool pathLooksExecutable(const QString &path)
{
    const QString trimmed = path.trimmed();
    if (trimmed.isEmpty()) return false;
    // A full executable path has a directory component. A bare file name is
    // not enough to locate and verify one application.
    return trimmed.contains(QLatin1Char('/')) || trimmed.contains(QLatin1Char('\\'));
}

QString titleCase(const QString &token)
{
    if (token.isEmpty()) return token;
    QString result = token;
    result[0] = result.at(0).toUpper();
    return result;
}

} // namespace

QString normalizedPath(const QString &path)
{
    const QString trimmed = path.trimmed();
    if (trimmed.isEmpty()) return QString();
    return QDir::cleanPath(QDir::toNativeSeparators(trimmed)).toLower();
}

QString actionToken(NetworkPolicy::Action action)
{
    switch (action) {
    case NetworkPolicy::Action::Allow: return QStringLiteral("allow");
    case NetworkPolicy::Action::Block: return QStringLiteral("block");
    case NetworkPolicy::Action::Throttle: return QStringLiteral("throttle");
    default: break;
    }
    return QStringLiteral("unsupported");
}

QString verificationToken(Verification verification)
{
    switch (verification) {
    case Verification::Verified: return QStringLiteral("verified");
    case Verification::Unresolved: return QStringLiteral("unresolved");
    case Verification::Failed: return QStringLiteral("failed");
    case Verification::Inactive: return QStringLiteral("inactive");
    }
    return QStringLiteral("inactive");
}

QString verificationLabel(Verification verification)
{
    return titleCase(verificationToken(verification));
}

QString activationLabel(PolicyActivationState state)
{
    return titleCase(policyActivationName(state));
}

Snapshot build(const QList<NetworkPolicy> &policies,
               const PolicyObservation &observed,
               bool firewallAvailable,
               const QString &firewallProblem,
               const QDateTime &now,
               const QHash<QString, QString> &displayNames)
{
    Snapshot snapshot;
    snapshot.firewallAvailable = firewallAvailable;

    // Two active rules that disagree about one executable cannot both be
    // verified; the reconciler refuses to guess, and so does this view.
    QHash<QString, QSet<QString>> activeActions;
    for (const NetworkPolicy &policy : policies) {
        if (policyActivationAt(policy, now) != PolicyActivationState::Active) continue;
        const QString key = normalizedPath(policy.targetId);
        if (key.isEmpty()) continue;
        activeActions[key].insert(actionToken(policy.action));
    }

    QSet<QString> applications;

    for (const NetworkPolicy &policy : policies) {
        Rule rule;
        rule.id = policy.id;
        rule.targetId = policy.targetId.trimmed();
        rule.executable = QFileInfo(rule.targetId).fileName();
        const QString key = normalizedPath(rule.targetId);
        const QString friendly = displayNames.value(key).trimmed();
        rule.displayName = friendly.isEmpty() ? rule.executable : friendly;
        rule.action = policy.action;
        rule.actionToken = actionToken(policy.action);
        rule.actionLabel = policyActionDisplayName(policy.action);
        rule.rateBitsPerSecond = policy.rateBitsPerSecond;
        rule.rateText = policy.action == NetworkPolicy::Action::Throttle
            ? policyRateText(policy.rateBitsPerSecond) : QString();
        rule.effectSummary = policyEffectSummary(policy.action, policy.rateBitsPerSecond);
        rule.expiration = policy.expiration;
        rule.description = policy.description;
        rule.source = policy.source;
        rule.enabled = policy.enabled;
        rule.activation = policyActivationAt(policy, now);
        rule.activationLabel = activationLabel(rule.activation);

        if (!key.isEmpty() && pathLooksExecutable(rule.targetId)) applications.insert(key);

        if (rule.activation == PolicyActivationState::Disabled) {
            rule.verification = Verification::Inactive;
            rule.reason = QStringLiteral("Disabled by the user.");
        } else if (rule.activation == PolicyActivationState::Expired) {
            rule.verification = Verification::Inactive;
            rule.reason = QStringLiteral("The rule has expired.");
        } else if (!isSupportedAction(policy.action)) {
            rule.verification = Verification::Unresolved;
            rule.reason = QStringLiteral("The rule action is not supported.");
        } else if (!pathLooksExecutable(rule.targetId)) {
            rule.verification = Verification::Unresolved;
            rule.reason = QStringLiteral("The rule has no executable path to enforce.");
        } else if (activeActions.value(key).size() > 1) {
            rule.verification = Verification::Unresolved;
            rule.reason = QStringLiteral(
                "Another active rule targets this application with a different action.");
        } else {
            const PolicyChannels channels = plannedChannels(policy);
            QStringList problems;

            if (!channels.any()) {
                problems << QStringLiteral("The rule has no enforcement channel.");
            }

            if (channels.firewall) {
                if (!firewallAvailable) {
                    problems << (firewallProblem.trimmed().isEmpty()
                                     ? QStringLiteral("Windows Firewall is unavailable, so this "
                                                      "rule could not be verified.")
                                     : firewallProblem.trimmed());
                } else {
                    const bool wantsBlock = policy.action == NetworkPolicy::Action::Block;
                    bool haveInbound = false;
                    bool haveOutbound = false;
                    bool haveOtherAction = false;
                    for (const FirewallObservation &observedRule : observed.firewallRules) {
                        if (normalizedPath(observedRule.path) != key) continue;
                        if (observedRule.policyId != policy.id) continue;
                        if (!observedRule.enabled) continue;
                        if (observedRule.block != wantsBlock) {
                            haveOtherAction = true;
                            continue;
                        }
                        if (observedRule.inbound)
                            haveInbound = true;
                        else
                            haveOutbound = true;
                    }
                    if (haveOtherAction) {
                        problems << QStringLiteral(
                            "The firewall rule has a different action than the rule.");
                    }
                    if (!haveInbound || !haveOutbound) {
                        problems << QStringLiteral(
                            "The firewall rule is missing or disabled for inbound or outbound "
                            "traffic.");
                    }
                }
            }

            if (channels.throttle) {
                const bool uploadActive = observed.throttledPaths.contains(key);
                const bool downloadActive = observed.downloadLimits.contains(key);
                if (!uploadActive)
                    problems << QStringLiteral("The upload limit is not active.");
                if (!downloadActive) {
                    problems << QStringLiteral("The download limit is not active.");
                } else if (policy.rateBitsPerSecond > 0
                           && observed.downloadLimits.value(key) != policy.rateBitsPerSecond) {
                    problems << QStringLiteral(
                        "The enforced rate differs from the rule's rate.");
                }
                const QString owner = observed.throttlePolicyIds.value(key);
                if (owner != policy.id) {
                    problems << QStringLiteral(
                        "The active limit is not owned by this rule.");
                }
            }

            if (problems.isEmpty()) {
                rule.verification = Verification::Verified;
            } else {
                rule.verification = Verification::Failed;
                rule.reason = problems.join(QStringLiteral(" "));
            }
        }

        rule.verificationToken = verificationToken(rule.verification);
        rule.verificationLabel = verificationLabel(rule.verification);

        snapshot.rules.append(rule);
        ++snapshot.total;
        if (rule.action == NetworkPolicy::Action::Allow) ++snapshot.allow;
        if (rule.action == NetworkPolicy::Action::Block) ++snapshot.block;
        if (rule.action == NetworkPolicy::Action::Throttle) ++snapshot.throttle;
        if (rule.enabled) ++snapshot.enabled;
        switch (rule.verification) {
        case Verification::Verified: ++snapshot.verified; break;
        case Verification::Unresolved: ++snapshot.unresolved; break;
        case Verification::Failed: ++snapshot.failed; break;
        case Verification::Inactive: ++snapshot.inactive; break;
        }
    }

    snapshot.applications = applications.size();
    return snapshot;
}

} // namespace RulesView
