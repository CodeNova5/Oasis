/**
 * @file   rulesview.h
 * @brief  Read-only, truthful view of the stored app-path policies.
 *
 * The Rules page shows durable network policies only. Each row is one stored
 * canonical policy (one executable path, Allow/Block/Throttle, optional rate
 * and one-time expiration). Legacy records are already hidden by PolicyStore
 * and never reach this view. Data Saver rules live in their own store and are
 * not included.
 *
 * Verification is derived from the same enforcement observation the
 * reconciler uses: firewall rules attributed to the policy and active shaping
 * limits at the policy's rate. A rule is never called Verified unless every
 * channel it needs is actually present.
 *
 * @author Codebuff
 */

#pragma once

#include <QDateTime>
#include <QHash>
#include <QList>
#include <QString>

#include "network/policy.h"
#include "network/policyreconcile.h"
#include "network/policyschedule.h"

namespace RulesView {

enum class Verification {
    Verified,     // every required channel is present and attributed
    Unresolved,   // no usable executable path, unsupported action, or conflict
    Failed,       // a required channel is missing, disabled, or cannot be checked
    Inactive      // disabled or expired; not expected to be enforced
};

struct Rule
{
    QString id;
    QString targetId;
    QString executable;          // file name, e.g. "chrome.exe"
    QString displayName;         // friendly identity when known, else executable
    NetworkPolicy::Action action = NetworkPolicy::Action::Allow;
    QString actionToken;         // "allow", "block", or "throttle"
    QString actionLabel;         // "Allow", "Block", or "Throttle"
    quint64 rateBitsPerSecond = 0;
    QString rateText;            // "0.40 Mbit/s" when throttled, else empty
    QString effectSummary;       // "Block all traffic", "Throttle to 0.40 Mbit/s", ...
    QDateTime expiration;
    QString description;
    QString source;
    bool enabled = true;
    PolicyActivationState activation = PolicyActivationState::Active;
    QString activationLabel;     // "Active", "Expired", or "Disabled"
    Verification verification = Verification::Inactive;
    QString verificationToken;   // "verified", "unresolved", "failed", "inactive"
    QString verificationLabel;   // "Verified", "Unresolved", "Failed", "Inactive"
    QString reason;              // why it is not verified; empty when verified
};

struct Snapshot
{
    QList<Rule> rules;
    int total = 0;
    int allow = 0;
    int block = 0;
    int throttle = 0;
    int enabled = 0;
    int verified = 0;
    int unresolved = 0;
    int failed = 0;
    int inactive = 0;
    int applications = 0;
    bool firewallAvailable = false;
};

QString normalizedPath(const QString &path);
QString actionToken(NetworkPolicy::Action action);
QString verificationToken(Verification verification);
QString verificationLabel(Verification verification);
QString activationLabel(PolicyActivationState state);

/// Builds the read-only snapshot. `displayNames` maps a normalized executable
/// path to a friendly application name; an unknown path falls back to the
/// executable file name.
Snapshot build(const QList<NetworkPolicy> &policies,
               const PolicyObservation &observed,
               bool firewallAvailable,
               const QString &firewallProblem,
               const QDateTime &now,
               const QHash<QString, QString> &displayNames = QHash<QString, QString>());

} // namespace RulesView
