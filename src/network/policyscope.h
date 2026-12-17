/**
 * @file   policyscope.h
 * @brief  What an application policy does and whether this build enforces it.
 *
 * A policy is always for one application (one executable path), and it covers
 * all traffic from that application, both inbound and outbound. There is no
 * selectable scope or direction and no recurring schedule. These helpers keep
 * the wording in one place so the editor, the policy list, and the dashboard
 * cannot drift apart.
 *
 * @author Codebuff
 */

#pragma once

#include <QDateTime>
#include <QString>

#include "network/policy.h"

QString policyActionDisplayName(NetworkPolicy::Action action);
// "0.40 Mbit/s"
QString policyRateText(quint64 bitsPerSecond);

// One phrase for the policy's effect: Allow → "Allow all traffic",
// Block → "Block all traffic", Throttle → "Throttle to 0.40 Mbit/s".
QString policyEffectSummary(NetworkPolicy::Action action, quint64 rateBitsPerSecond);

// Everything the editor has chosen, before it becomes a NetworkPolicy.
struct PolicyImpact
{
    QString target;
    NetworkPolicy::Action action = NetworkPolicy::Action::Allow;
    quint64 rateBitsPerSecond = 0;
    QDateTime expiration;
    bool enabled = true;
};

// Multi-line preview: target, effect, duration, state, and enforcement.
// Deterministic for a given `now`.
QString policyImpactSummary(const PolicyImpact &impact, const QDateTime &now);

// One line for the policy list: "Enforced" or why the policy is stored only.
QString policyEnforcementSummary(const NetworkPolicy &policy);
