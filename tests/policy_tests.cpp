/**
 * @file   policy_tests.cpp
 * @brief  Policy restore and reconciliation tests (NG-024, NG-026).
 */

#include "testharness.h"
#include "testdeclarations.h"

// ─── NG-026 / NG-027 helpers ──────────────────────────────────────────────
// The store tests below run under their own application name, so they never
// touch a real Oasis policy set.
NetworkPolicy makePolicy(const QString &id, const QString &source,
                         NetworkPolicy::Action action = NetworkPolicy::Action::Allow)
{
    NetworkPolicy policy;
    policy.id = id;
    policy.targetId = QStringLiteral("C:/Apps/%1.exe").arg(id);
    policy.action = action;
    policy.source = source;
    return policy;
}

// ─── NG-026: emergency restore only removes the product's own policies ─────
void testPolicyOriginClassification()
{
    NetworkPolicy policy;
    check(policyOrigin(policy) == PolicyOrigin::Unknown,
          QStringLiteral("an unrecorded source is not treated as automatic"));

    policy.source = QStringLiteral("user");
    check(policyOrigin(policy) == PolicyOrigin::User,
          QStringLiteral("a user policy is recognised as the user's"));
    policy.source = QStringLiteral(" USER ");
    check(policyOrigin(policy) == PolicyOrigin::User,
          QStringLiteral("origin matching ignores case and padding"));

    for (const QString &source : {QStringLiteral("automatic"), QStringLiteral("AUTO"),
                                  QStringLiteral("system"), QStringLiteral("ai")}) {
        policy.source = source;
        check(policyOrigin(policy) == PolicyOrigin::Automatic,
              QStringLiteral("source '%1' counts as automatic").arg(source));
    }

    for (const QString &source : {QString(), QStringLiteral("unknown"),
                                  QStringLiteral("user-created"),
                                  QStringLiteral("administrator")}) {
        policy.source = source;
        check(policyOrigin(policy) == PolicyOrigin::Unknown,
              QStringLiteral("source '%1' is preserved rather than guessed at").arg(source));
    }
}

void testEmergencyRestorePlan()
{
    const QList<NetworkPolicy> policies{
        makePolicy(QStringLiteral("auto-1"), QStringLiteral("automatic"),
                   NetworkPolicy::Action::Throttle),
        makePolicy(QStringLiteral("user-1"), QStringLiteral("user"),
                   NetworkPolicy::Action::Block),
        makePolicy(QStringLiteral("system-1"), QStringLiteral("system"),
                   NetworkPolicy::Action::Throttle),
        makePolicy(QStringLiteral("unknown-1"), QString(), NetworkPolicy::Action::Allow),
        makePolicy(QStringLiteral("ai-1"), QStringLiteral("ai"),
                   NetworkPolicy::Action::Throttle),
        makePolicy(QStringLiteral("auto-2"), QStringLiteral("auto"),
                   NetworkPolicy::Action::Block)
    };

    const EmergencyRestorePlan plan = buildEmergencyRestorePlan(policies);
    check(plan.automatic.size() == 4, QStringLiteral("the plan removes the automatic policies"));
    check(plan.preserved.size() == 2, QStringLiteral("the plan preserves user and unknown origin"));
    checkEqual(plan.automatic.at(0).id, QStringLiteral("auto-1"),
               QStringLiteral("plan removal keeps the stored order"));
    checkEqual(plan.automatic.at(2).id, QStringLiteral("ai-1"),
               QStringLiteral("plan removal keeps its order across automatic sources"));
    checkEqual(plan.automatic.at(3).id, QStringLiteral("auto-2"),
               QStringLiteral("plan removal covers every automatic source"));
    checkEqual(plan.preserved.at(0).id, QStringLiteral("user-1"),
               QStringLiteral("plan preservation keeps the stored order"));
    checkEqual(plan.preserved.at(1).id, QStringLiteral("unknown-1"),
               QStringLiteral("a policy without a source is preserved"));

    const EmergencyRestorePlan empty = buildEmergencyRestorePlan({});
    check(empty.automatic.isEmpty() && empty.preserved.isEmpty(),
          QStringLiteral("an empty store produces an empty plan"));
}

void testEmergencyRestoreReport()
{
    EmergencyRestorePlan plan;
    plan.automatic << makePolicy(QStringLiteral("auto-1"), QStringLiteral("automatic"),
                                 NetworkPolicy::Action::Throttle);
    plan.automatic << makePolicy(QStringLiteral("auto-2"), QStringLiteral("system"),
                                 NetworkPolicy::Action::Block);
    plan.preserved << makePolicy(QStringLiteral("user-1"), QStringLiteral("user"),
                                 NetworkPolicy::Action::Block);
    plan.preserved << makePolicy(QStringLiteral("unknown-1"), QStringLiteral("mystery"),
                                 NetworkPolicy::Action::Allow);

    const EmergencyRestoreReport report =
        applyEmergencyRestorePlan(plan, true, QStringLiteral("worker asked"));

    checkEqual(report.removed, 2, QStringLiteral("report counts removed policies"));
    checkEqual(report.preserved, 2, QStringLiteral("report counts preserved policies"));
    checkEqual(report.failed, 0, QStringLiteral("a successful write reports no failure"));
    check(report.ok(), QStringLiteral("the report is ok when nothing failed"));
    check(report.throttleRestoreRequested, QStringLiteral("report records the throttle request"));
    checkEqual(report.removedIds, QStringList{QStringLiteral("auto-1"), QStringLiteral("auto-2")},
               QStringLiteral("report lists the removed policy ids"));
    checkEqual(report.preservedIds,
               QStringList{QStringLiteral("user-1"), QStringLiteral("unknown-1")},
               QStringLiteral("report lists the preserved policy ids"));
    check(report.entries.size() == 5,
          QStringLiteral("report has one entry per policy plus the throttle channel"));

    checkEqual(report.entries.at(0).channel, QStringLiteral("policy store"),
               QStringLiteral("policy actions name the store channel"));
    checkEqual(report.entries.at(0).outcome, QStringLiteral("removed"),
               QStringLiteral("an automatic policy is reported as removed"));
    check(report.entries.at(0).message.contains(QStringLiteral("automatic enforcement")),
          QStringLiteral("a removal says why it was allowed"));
    checkEqual(report.entries.at(2).outcome, QStringLiteral("preserved"),
               QStringLiteral("a user policy is reported as preserved"));
    checkEqual(report.entries.at(2).message, QStringLiteral("Kept: created by the user"),
               QStringLiteral("a user policy says who created it"));
    checkEqual(report.entries.at(3).message,
               QStringLiteral("Kept: origin not recorded, so it was not removed"),
               QStringLiteral("an unknown origin says why it was kept"));

    const EmergencyRestoreEntry &throttle = report.entries.last();
    checkEqual(throttle.channel, QStringLiteral("throttle"),
               QStringLiteral("the last entry covers the throttle channel"));
    checkEqual(throttle.outcome, QStringLiteral("requested"),
               QStringLiteral("an attached throttle worker reports a request, not a result"));
    checkEqual(throttle.message, QStringLiteral("worker asked"),
               QStringLiteral("the throttle message is passed through"));

    const QString summary = report.summary();
    check(summary.contains(QStringLiteral("Removed 2 automatic policies")),
          QStringLiteral("summary counts the removals"));
    check(summary.contains(QStringLiteral("kept 2 policies")),
          QStringLiteral("summary counts the preserved policies"));
    check(summary.contains(QStringLiteral("bandwidth limits being restored")),
          QStringLiteral("summary mentions the throttle restore"));

    const QStringList lines = report.lines();
    check(lines.size() == 5, QStringLiteral("the dialog gets one line per entry"));
    check(lines.at(0).contains(QStringLiteral("C:/Apps/auto-1.exe")),
          QStringLiteral("a line names the policy target"));
    check(lines.last().contains(QStringLiteral("throttle")),
          QStringLiteral("the throttle line names its channel"));

    // Wording and the throttle-skipped path.
    EmergencyRestorePlan single;
    single.automatic << makePolicy(QStringLiteral("auto-1"), QStringLiteral("automatic"),
                                   NetworkPolicy::Action::Block);
    const EmergencyRestoreReport one =
        applyEmergencyRestorePlan(single, false, QStringLiteral("no limits"));
    checkEqual(one.summary(),
               QStringLiteral("Removed 1 automatic policy; no bandwidth limits to restore"),
               QStringLiteral("summary uses the singular and reports a skipped throttle"));
    checkEqual(one.entries.last().outcome, QStringLiteral("skipped"),
               QStringLiteral("an unattached throttle channel is reported as skipped"));

    const EmergencyRestoreReport none =
        applyEmergencyRestorePlan(EmergencyRestorePlan{}, false, QStringLiteral("no limits"));
    checkEqual(none.summary(),
               QStringLiteral("No automatic policies to remove; no bandwidth limits to restore"),
               QStringLiteral("an empty store reports nothing to remove"));
    check(none.ok(), QStringLiteral("nothing to remove is not a failure"));
    check(none.entries.size() == 1,
          QStringLiteral("an empty plan still reports the throttle channel"));

    // A failed store write must be reported, not counted as removed.
    const EmergencyRestoreReport failed =
        applyEmergencyRestorePlan(plan, true, QStringLiteral("worker asked"), false);
    checkEqual(failed.removed, 0, QStringLiteral("a failed write removes nothing"));
    checkEqual(failed.failed, 2, QStringLiteral("a failed write reports one failure per policy"));
    checkEqual(failed.preserved, 2, QStringLiteral("a failed write does not lose the preserved count"));
    check(!failed.ok(), QStringLiteral("a failed write makes the report not ok"));
    check(failed.removedIds.isEmpty(), QStringLiteral("a failed write lists no removed id"));
    checkEqual(failed.entries.at(0).outcome, QStringLiteral("failed"),
               QStringLiteral("a failed store entry is reported as failed"));
    check(failed.entries.at(0).message.contains(QStringLiteral("store write failed")),
          QStringLiteral("the failure explains that the store write failed"));
    check(failed.summary().contains(QStringLiteral("2 failed")),
          QStringLiteral("summary counts the failures"));

    // A policy with no usable target still produces an attributable line.
    EmergencyRestorePlan noTarget;
    NetworkPolicy bare = makePolicy(QStringLiteral("bare-id"), QStringLiteral("automatic"),
                                    NetworkPolicy::Action::Block);
    bare.targetId.clear();
    noTarget.automatic << bare;
    check(applyEmergencyRestorePlan(noTarget, false, QString()).lines().first()
              .contains(QStringLiteral("bare-id")),
          QStringLiteral("a missing target falls back to the policy id"));
}

// ─── NG-026: what is left behind actually reloads ─────────────────────────
void testEmergencyRestoreStoreRoundTrip()
{
    QSettings().clear();

    QList<NetworkPolicy> policies;
    policies << makePolicy(QStringLiteral("auto-1"), QStringLiteral("automatic"),
                           NetworkPolicy::Action::Throttle);
    policies << makePolicy(QStringLiteral("user-1"), QStringLiteral("user"),
                           NetworkPolicy::Action::Block);
    policies << makePolicy(QStringLiteral("system-1"), QStringLiteral("system"),
                           NetworkPolicy::Action::Allow);
    policies << makePolicy(QStringLiteral("unknown-1"), QString(),
                           NetworkPolicy::Action::Allow);
    policies[1].rateBitsPerSecond = 123456;
    policies[1].description = QStringLiteral("keep me");

    check(PolicyStore::savePolicies(policies),
          QStringLiteral("the seeded policy set is written"));
    check(PolicyStore::loadPolicies().size() == 4,
          QStringLiteral("the seeded policy set loads back"));

    const EmergencyRestorePlan plan = buildEmergencyRestorePlan(PolicyStore::loadPolicies());
    const EmergencyRestoreReport report =
        applyEmergencyRestorePlan(plan, true, QStringLiteral("worker asked"));
    check(report.ok(), QStringLiteral("restoring the stored set succeeds"));

    // This is the coordinator's store step: write back only the preserved set.
    check(PolicyStore::savePolicies(plan.preserved),
          QStringLiteral("the preserved set is written back"));

    const QList<NetworkPolicy> remaining = PolicyStore::loadPolicies();
    check(remaining.size() == 2,
          QStringLiteral("only the preserved policies survive the restore"));

    QStringList ids;
    for (const NetworkPolicy &policy : remaining) ids << policy.id;
    checkEqual(ids, QStringList{QStringLiteral("user-1"), QStringLiteral("unknown-1")},
               QStringLiteral("user and unknown-origin policies survive the restore"));

    for (const NetworkPolicy &policy : remaining) {
        if (policy.id != QStringLiteral("user-1")) continue;
        checkEqual(policy.source, QStringLiteral("user"),
                   QStringLiteral("the preserved policy keeps its source"));
        checkEqual(policy.rateBitsPerSecond, static_cast<quint64>(123456),
                   QStringLiteral("the preserved policy keeps its rate"));
        checkEqual(policy.description, QStringLiteral("keep me"),
                   QStringLiteral("the preserved policy keeps its description"));
        check(policy.action == NetworkPolicy::Action::Block,
              QStringLiteral("the preserved policy keeps its action"));
    }

    check(PolicyStore::savePolicies({}), QStringLiteral("clearing the store succeeds"));
    check(PolicyStore::loadPolicies().isEmpty(),
          QStringLiteral("a cleared store loads no policies"));
    QSettings().clear();
}

// ─── NG-024: attribution and reconciliation planning ───────────────────────
QString normPath(const QString &path)
{
    return QDir::cleanPath(QDir::toNativeSeparators(path)).toLower();
}

FirewallObservation observedRule(const QString &name, const QString &path, bool block,
                                 bool inbound, const QString &policyId,
                                 bool enabled = true)
{
    FirewallObservation rule;
    rule.name = name;
    rule.path = path;
    rule.block = block;
    rule.inbound = inbound;
    rule.enabled = enabled;
    rule.policyId = policyId;
    return rule;
}

int actionCount(const ReconciliationReport &report, ReconciliationAction::Kind kind)
{
    int count = 0;
    for (const ReconciliationAction &action : report.actions) {
        if (action.kind == kind) ++count;
    }
    return count;
}

const ReconciliationAction *firstAction(const ReconciliationReport &report,
                                        ReconciliationAction::Kind kind)
{
    for (const ReconciliationAction &action : report.actions) {
        if (action.kind == kind) return &action;
    }
    return nullptr;
}

void testReconciledPolicyId()
{
    const QString id = QStringLiteral("policy-42");
    checkEqual(reconciledPolicyId(QStringLiteral("Oasis policy %1").arg(id)), id,
               QStringLiteral("a rule description written by a policy yields its id"));
    checkEqual(reconciledPolicyId(QStringLiteral("  oasis POLICY   policy-42  ")), id,
               QStringLiteral("attribution ignores case and padding"));
    checkEqual(reconciledPolicyId(QStringLiteral("Oasis policy")), QString(),
               QStringLiteral("a description without an id yields nothing"));
    checkEqual(reconciledPolicyId(QString()), QString(),
               QStringLiteral("an empty description is not attributed"));
    checkEqual(reconciledPolicyId(QStringLiteral("Oasis")), QString(),
               QStringLiteral("a rule from the Firewall tab is not attributed"));
}

void testReconciliationFirewall()
{
    const QDateTime now(QDate(2026, 11, 9), QTime(12, 0));
    const QString blockedPath = QStringLiteral("C:/Apps/Blocked.exe");

    NetworkPolicy block = makePolicy(QStringLiteral("p-block"), QStringLiteral("user"),
                                     NetworkPolicy::Action::Block);
    block.targetId = blockedPath;

    ReconciliationReport report =
        planPolicyReconciliation({block}, PolicyObservation(), now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 1,
               QStringLiteral("an active block policy with no rules creates them"));
    const ReconciliationAction *create =
        firstAction(report, ReconciliationAction::Kind::CreateFirewallRule);
    if (create) {
        checkEqual(create->path, blockedPath,
                   QStringLiteral("the repaired rule uses the policy's target"));
        check(create->block, QStringLiteral("a block policy repairs a block rule"));
        checkEqual(create->policyId, QStringLiteral("p-block"),
                   QStringLiteral("the repaired rule carries the policy id"));
    }

    // Both directions, attributed to this policy: nothing to do.
    PolicyObservation covered;
    covered.firewallRules << observedRule(QStringLiteral("Oasis_Blocked_BLOCK_OUT"),
                                          blockedPath, true, false, QStringLiteral("p-block"))
                          << observedRule(QStringLiteral("Oasis_Blocked_BLOCK_IN"),
                                          blockedPath, true, true, QStringLiteral("p-block"));
    report = planPolicyReconciliation({block}, covered, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 0,
               QStringLiteral("attributed rules in both directions cover the policy"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveFirewallRule), 0,
               QStringLiteral("covering rules are not removed"));
    checkEqual(report.summary(),
               QStringLiteral("All stored policies match the enforced state."),
               QStringLiteral("a covered policy produces a clean report"));

    // A rule made from the Firewall tab is adopted rather than duplicated.
    PolicyObservation userRules;
    userRules.firewallRules << observedRule(QStringLiteral("Oasis_Blocked_BLOCK_OUT"),
                                            blockedPath, true, false, QString())
                            << observedRule(QStringLiteral("Oasis_Blocked_BLOCK_IN"),
                                            blockedPath, true, true, QString());
    report = planPolicyReconciliation({block}, userRules, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 1,
               QStringLiteral("an unattributed rule is rewritten with the policy id"));
    checkEqual(report.unattributed, 0,
               QStringLiteral("a rule that a policy adopts is not counted as left in place"));

    // One direction disabled is as good as missing.
    PolicyObservation half;
    half.firewallRules << observedRule(QStringLiteral("Oasis_Blocked_BLOCK_OUT"),
                                       blockedPath, true, false, QStringLiteral("p-block"))
                       << observedRule(QStringLiteral("Oasis_Blocked_BLOCK_IN"),
                                       blockedPath, true, true, QStringLiteral("p-block"), false);
    report = planPolicyReconciliation({block}, half, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 1,
               QStringLiteral("a disabled rule does not cover the policy"));
    create = firstAction(report, ReconciliationAction::Kind::CreateFirewallRule);
    if (create) {
        check(create->message.contains(QStringLiteral("inbound")),
              QStringLiteral("the report names the missing direction"));
    }

    // Attributed rules whose policy is gone are removed; the current policy is
    // still repaired, and unrelated user rules are left alone.
    NetworkPolicy other = makePolicy(QStringLiteral("p-other"), QStringLiteral("user"),
                                     NetworkPolicy::Action::Block);
    other.targetId = QStringLiteral("C:/Apps/Other.exe");
    PolicyObservation stale;
    stale.firewallRules << observedRule(QStringLiteral("Oasis_Gone_BLOCK_OUT"),
                                        QStringLiteral("C:/Apps/Gone.exe"), true, false,
                                        QStringLiteral("p-gone"))
                        << observedRule(QStringLiteral("Oasis_Gone_BLOCK_IN"),
                                        QStringLiteral("C:/Apps/Gone.exe"), true, true,
                                        QStringLiteral("p-gone"))
                        << observedRule(QStringLiteral("Oasis_Custom_BLOCK_OUT"),
                                        QStringLiteral("C:/Apps/Custom.exe"), true, false,
                                        QString());
    report = planPolicyReconciliation({other}, stale, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveFirewallRule), 2,
               QStringLiteral("both directions of a stale attributed rule are removed"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 1,
               QStringLiteral("the current policy is still repaired"));
    checkEqual(report.unattributed, 1,
               QStringLiteral("an unrelated user rule is left in place and reported"));
    check(report.actions.last().kind == ReconciliationAction::Kind::Report,
          QStringLiteral("the plan ends with the left-in-place summary"));
    checkEqual(report.summary(), QStringLiteral("0 repaired, 0 removed, 1 left in place"),
               QStringLiteral("left-in-place controls appear in the summary"));

    // Changing the action withdraws the old rules and creates the new ones.
    NetworkPolicy allow = makePolicy(QStringLiteral("p-same"), QStringLiteral("user"),
                                     NetworkPolicy::Action::Allow);
    allow.targetId = QStringLiteral("C:/Apps/Same.exe");
    PolicyObservation wasBlocked;
    wasBlocked.firewallRules << observedRule(QStringLiteral("Oasis_Same_BLOCK_OUT"),
                                             allow.targetId, true, false, QStringLiteral("p-same"))
                             << observedRule(QStringLiteral("Oasis_Same_BLOCK_IN"),
                                             allow.targetId, true, true, QStringLiteral("p-same"));
    report = planPolicyReconciliation({allow}, wasBlocked, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 1,
               QStringLiteral("switching to allow creates an allow rule"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveFirewallRule), 2,
               QStringLiteral("switching to allow removes both block rules"));
    create = firstAction(report, ReconciliationAction::Kind::CreateFirewallRule);
    check(!create || !create->block,
          QStringLiteral("the created rule matches the new action"));

    // Disabled and expired policies want nothing; their rules are withdrawn.
    NetworkPolicy disabled = block;
    disabled.enabled = false;
    report = planPolicyReconciliation({disabled}, covered, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 0,
               QStringLiteral("a disabled policy creates no rules"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveFirewallRule), 2,
               QStringLiteral("disabling a policy withdraws its attributed rules"));

    NetworkPolicy expired = block;
    expired.expiration = now.addSecs(-60);
    report = planPolicyReconciliation({expired}, covered, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 0,
               QStringLiteral("an expired policy creates no rules"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveFirewallRule), 2,
               QStringLiteral("expiring a policy withdraws its attributed rules"));

    // Two policies wanting the same action agree; the first keeps ownership.
    NetworkPolicy second = block;
    second.id = QStringLiteral("p-block-2");
    report = planPolicyReconciliation({block, second}, PolicyObservation(), now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 1,
               QStringLiteral("policies that agree need only one rule"));
    create = firstAction(report, ReconciliationAction::Kind::CreateFirewallRule);
    checkEqual(create ? create->policyId : QString(), QStringLiteral("p-block"),
               QStringLiteral("the first policy keeps ownership"));

    // Two policies disagreeing about the same target are not guessed at.
    NetworkPolicy opposite = block;
    opposite.id = QStringLiteral("p-opposite");
    opposite.action = NetworkPolicy::Action::Allow;
    report = planPolicyReconciliation({block, opposite}, PolicyObservation(), now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::CreateFirewallRule), 0,
               QStringLiteral("a conflict creates no rule"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveFirewallRule), 0,
               QStringLiteral("a conflict removes no rule"));
    checkEqual(report.unresolved, 1, QStringLiteral("a conflict is reported as unresolved"));

    // The rendered report mentions the created rule.
    report = planPolicyReconciliation({block}, PolicyObservation(), now);
    checkEqual(static_cast<int>(report.lines().size()), 1,
               QStringLiteral("one line per action"));
    check(!report.lines().isEmpty() &&
              report.lines().first().contains(QStringLiteral("created block")),
          QStringLiteral("the rendered line describes the created block rule"));
}

void testReconciliationThrottle()
{
    const QDateTime now(QDate(2026, 11, 9), QTime(12, 0));

    NetworkPolicy throttle = makePolicy(QStringLiteral("p-throttle"), QStringLiteral("user"),
                                        NetworkPolicy::Action::Throttle);
    throttle.rateBitsPerSecond = 1000000;

    ReconciliationReport report =
        planPolicyReconciliation({throttle}, PolicyObservation(), now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::ApplyThrottle), 1,
               QStringLiteral("an active throttle policy requests a limit"));
    const ReconciliationAction *apply =
        firstAction(report, ReconciliationAction::Kind::ApplyThrottle);
    if (apply) {
        checkEqual(apply->path, throttle.targetId,
                   QStringLiteral("the limit uses the policy's target"));
        checkEqual(apply->policyId, QStringLiteral("p-throttle"),
                   QStringLiteral("the request carries the policy id"));
        check(!apply->automatic,
              QStringLiteral("a user policy's limit is not marked automatic"));
        checkEqual(apply->limitBitsPerSecond, throttle.rateBitsPerSecond,
                   QStringLiteral("the request carries the policy's own rate"));
    }

    const QString key = normPath(throttle.targetId);

    PolicyObservation limited;
    limited.throttledPaths.insert(key);
    limited.downloadLimits.insert(key, 1000000);
    report = planPolicyReconciliation({throttle}, limited, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::ApplyThrottle), 0,
               QStringLiteral("an existing upload and download limit covers the policy"));

    PolicyObservation throttledOnly;
    throttledOnly.throttledPaths.insert(key);
    report = planPolicyReconciliation({throttle}, throttledOnly, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::ApplyThrottle), 1,
               QStringLiteral("a missing download limit is requested again"));
    apply = firstAction(report, ReconciliationAction::Kind::ApplyThrottle);
    check(apply && apply->message.contains(QStringLiteral("download")),
          QStringLiteral("the request names the missing download limit"));

    // The policy decides the rate, so a limit at the old rate is re-applied.
    PolicyObservation staleRate;
    staleRate.throttledPaths.insert(key);
    staleRate.downloadLimits.insert(key, 409600);
    report = planPolicyReconciliation({throttle}, staleRate, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::ApplyThrottle), 1,
               QStringLiteral("a limit at a different rate is requested again"));
    apply = firstAction(report, ReconciliationAction::Kind::ApplyThrottle);
    checkEqual(apply ? apply->limitBitsPerSecond : 0, throttle.rateBitsPerSecond,
               QStringLiteral("the re-apply carries the policy's rate, not the old one"));
    check(apply && apply->message.contains(QStringLiteral("rate differs")),
          QStringLiteral("the re-apply explains that the enforced rate changed"));

    NetworkPolicy automatic = makePolicy(QStringLiteral("p-auto"),
                                         QStringLiteral("automatic"),
                                         NetworkPolicy::Action::Throttle);
    report = planPolicyReconciliation({automatic}, PolicyObservation(), now);
    apply = firstAction(report, ReconciliationAction::Kind::ApplyThrottle);
    check(apply && apply->automatic,
          QStringLiteral("an automatically created policy's limit may be withdrawn later"));

    const QString automaticKey = normPath(automatic.targetId);

    // A limit the product applied for a policy that is gone is withdrawn.
    PolicyObservation staleAuto;
    staleAuto.throttledPaths.insert(automaticKey);
    staleAuto.autoAppliedPaths.insert(automaticKey);
    report = planPolicyReconciliation({}, staleAuto, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveThrottle), 1,
               QStringLiteral("a stale automatic limit is removed"));
    checkEqual(report.unattributed, 0,
               QStringLiteral("an automatic limit is attributed to the product"));

    // A limit attributed to a policy that no longer exists is withdrawn.
    PolicyObservation attributedGone;
    attributedGone.throttledPaths.insert(key);
    attributedGone.throttlePolicyIds.insert(key, QStringLiteral("p-gone"));
    report = planPolicyReconciliation({}, attributedGone, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveThrottle), 1,
               QStringLiteral("a limit attributed to a deleted policy is removed"));
    checkEqual(report.unattributed, 0,
               QStringLiteral("an attributed limit is not counted as left in place"));
    const ReconciliationAction *removed =
        firstAction(report, ReconciliationAction::Kind::RemoveThrottle);
    checkEqual(removed ? removed->policyId : QString(), QStringLiteral("p-gone"),
               QStringLiteral("the removal reports the owning policy"));
    check(removed && removed->message.contains(QStringLiteral("no longer active")),
          QStringLiteral("the removal explains why the limit goes"));

    // A policy that still exists but is disabled no longer wants its limit.
    NetworkPolicy paused = throttle;
    paused.enabled = false;
    PolicyObservation attributedPaused;
    attributedPaused.throttledPaths.insert(key);
    attributedPaused.throttlePolicyIds.insert(key, QStringLiteral("p-throttle"));
    report = planPolicyReconciliation({paused}, attributedPaused, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::ApplyThrottle), 0,
               QStringLiteral("a disabled throttle policy does not request a limit"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveThrottle), 1,
               QStringLiteral("disabling a throttle policy withdraws its limit"));

    // A still-wanted path keeps its limit; only its owner is handed over.
    PolicyObservation otherOwner;
    otherOwner.throttledPaths.insert(key);
    otherOwner.downloadLimits.insert(key, 1000000);
    otherOwner.throttlePolicyIds.insert(key, QStringLiteral("p-old-owner"));
    report = planPolicyReconciliation({throttle}, otherOwner, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveThrottle), 0,
               QStringLiteral("a still-wanted path keeps its limit"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::ApplyThrottle), 0,
               QStringLiteral("a still-wanted path is not re-applied"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::ReassignThrottle), 1,
               QStringLiteral("a limit owned by an older policy is handed over"));
    const ReconciliationAction *reassign =
        firstAction(report, ReconciliationAction::Kind::ReassignThrottle);
    checkEqual(reassign ? reassign->policyId : QString(), QStringLiteral("p-throttle"),
               QStringLiteral("the new owner is the active policy"));
    check(reassign && !reassign->automatic,
          QStringLiteral("a user policy takes over without becoming automatic"));

    PolicyObservation sameOwner;
    sameOwner.throttledPaths.insert(key);
    sameOwner.downloadLimits.insert(key, 1000000);
    sameOwner.throttlePolicyIds.insert(key, QStringLiteral("p-throttle"));
    report = planPolicyReconciliation({throttle}, sameOwner, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::ReassignThrottle), 0,
               QStringLiteral("a limit already owned by the active policy is left alone"));

    // A limit with no owner stays manual; a policy does not quietly adopt it.
    PolicyObservation manualLimit;
    manualLimit.throttledPaths.insert(key);
    manualLimit.downloadLimits.insert(key, 1000000);
    report = planPolicyReconciliation({throttle}, manualLimit, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::ReassignThrottle), 0,
               QStringLiteral("a manual limit is not adopted by a policy"));
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveThrottle), 0,
               QStringLiteral("a manual limit is not removed by the planner"));

    // An automatic policy taking over marks the limit as automatic.
    PolicyObservation automaticOwner;
    automaticOwner.throttledPaths.insert(automaticKey);
    automaticOwner.downloadLimits.insert(automaticKey, 1000000);
    automaticOwner.throttlePolicyIds.insert(automaticKey, QStringLiteral("p-old-owner"));
    report = planPolicyReconciliation({automatic}, automaticOwner, now);
    reassign = firstAction(report, ReconciliationAction::Kind::ReassignThrottle);
    check(reassign && reassign->automatic,
          QStringLiteral("an automatic policy takes over the limit as automatic"));

    // A limit that cannot be attributed is reported, not removed.
    PolicyObservation unattributedLimit;
    unattributedLimit.throttledPaths.insert(key);
    report = planPolicyReconciliation({}, unattributedLimit, now);
    checkEqual(actionCount(report, ReconciliationAction::Kind::RemoveThrottle), 0,
               QStringLiteral("an unattributed limit is not removed"));
    checkEqual(report.unattributed, 1,
               QStringLiteral("an unattributed limit is counted as left in place"));
    checkEqual(report.summary(), QStringLiteral("0 repaired, 0 removed, 1 left in place"),
               QStringLiteral("the unattributed limit appears in the summary"));
}

// ─── Firewall rule names are unique per executable path ────────────────────
void testFirewallRuleNames()
{
    const QString installed = QStringLiteral("C:/Program Files/App/app.exe");
    const QString portable = QStringLiteral("D:/Portable/App/app.exe");

    // The old naming collided; the new naming must not.
    checkEqual(legacyFirewallRuleName(installed, QStringLiteral("BLOCK_OUT")),
               legacyFirewallRuleName(portable, QStringLiteral("BLOCK_OUT")),
               QStringLiteral("the legacy name only used the base name"));
    checkEqual(legacyFirewallRuleName(installed, QStringLiteral("BLOCK_OUT")),
               QStringLiteral("Oasis_app_BLOCK_OUT"),
               QStringLiteral("the legacy format is still recognised"));

    const QString installedName = firewallRuleName(installed, QStringLiteral("BLOCK_OUT"));
    const QString portableName = firewallRuleName(portable, QStringLiteral("BLOCK_OUT"));
    check(installedName != portableName,
          QStringLiteral("same base name in different folders gets distinct rule names"));
    check(installedName.startsWith(QStringLiteral("Oasis_app_")),
          QStringLiteral("the rule name keeps the executable base name readable"));
    check(installedName.endsWith(QStringLiteral("_BLOCK_OUT")),
          QStringLiteral("the rule name keeps its action/direction suffix"));
    checkEqual(firewallRuleName(installed, QStringLiteral("BLOCK_OUT")), installedName,
               QStringLiteral("the same path always yields the same rule name"));
    checkEqual(firewallRuleName(QStringLiteral("C:\\Program Files\\App\\APP.EXE"),
                                QStringLiteral("BLOCK_OUT")),
               installedName,
               QStringLiteral("case and separator style do not change the rule name"));
    checkEqual(firewallRuleName(QStringLiteral("C:/Program Files/App/./app.exe"),
                                QStringLiteral("BLOCK_OUT")),
               installedName,
               QStringLiteral("redundant path segments do not change the rule name"));
    check(firewallRuleName(installed, QStringLiteral("BLOCK_IN")) != installedName,
          QStringLiteral("the inbound and outbound rules have distinct names"));
    check(firewallRuleName(installed, QStringLiteral("ALLOW_OUT")) != installedName,
          QStringLiteral("the block and allow rules have distinct names"));

    const QString longPath = QStringLiteral("C:/") + QString(100, QLatin1Char('x')) +
                             QStringLiteral("/tool.exe");
    check(firewallRuleName(longPath, QStringLiteral("BLOCK_OUT")).size() < 100,
          QStringLiteral("a long folder name still fits the firewall name limit"));

    const QString longBase = QStringLiteral("C:/Tools/") + QString(200, QLatin1Char('n')) +
                             QStringLiteral(".exe");
    const QString longBaseName = firewallRuleName(longBase, QStringLiteral("BLOCK_OUT"));
    check(longBaseName.size() < 100,
          QStringLiteral("a very long executable name is shortened"));
    check(longBaseName != firewallRuleName(QStringLiteral("C:/Other/") +
                                               QString(200, QLatin1Char('n')) +
                                               QStringLiteral(".exe"),
                                           QStringLiteral("BLOCK_OUT")),
          QStringLiteral("shortening the base name keeps distinct paths distinct"));
}

// ─── Canonical app-path policies and preserved legacy records ──────────────
void testCanonicalPolicyContractAndStore()
{
    QSettings().clear();

    NetworkPolicy allow = makePolicy(QStringLiteral("p-allow"), QStringLiteral("user"),
                                     NetworkPolicy::Action::Allow);
    allow.targetId = QStringLiteral("C:/Apps/allow.exe");
    NetworkPolicy block = makePolicy(QStringLiteral("p-block"), QStringLiteral("user"),
                                     NetworkPolicy::Action::Block);
    block.targetId = QStringLiteral("C:/Apps/block.exe");
    NetworkPolicy throttle = makePolicy(QStringLiteral("p-throttle"), QStringLiteral("user"),
                                        NetworkPolicy::Action::Throttle);
    throttle.targetId = QStringLiteral("C:/Apps/throttle.exe");
    throttle.rateBitsPerSecond = 400000;
    throttle.expiration = QDateTime(QDate(2026, 12, 1), QTime(12, 0), QTimeZone::UTC);

    check(PolicyStore::savePolicies({allow, block, throttle}),
          QStringLiteral("canonical app-path policies are saved"));
    const QList<NetworkPolicy> loaded = PolicyStore::loadPolicies();
    checkEqual(static_cast<int>(loaded.size()), 3,
               QStringLiteral("allow, block, and throttle all round-trip"));
    for (const NetworkPolicy &policy : loaded) {
        if (policy.id == QStringLiteral("p-allow")) {
            check(policy.action == NetworkPolicy::Action::Allow,
                  QStringLiteral("the allow action is stored"));
        } else if (policy.id == QStringLiteral("p-block")) {
            check(policy.action == NetworkPolicy::Action::Block,
                  QStringLiteral("the block action is stored"));
        } else if (policy.id == QStringLiteral("p-throttle")) {
            check(policy.action == NetworkPolicy::Action::Throttle,
                  QStringLiteral("the throttle action is stored"));
            checkEqual(policy.rateBitsPerSecond, static_cast<quint64>(400000),
                       QStringLiteral("the throttle rate is stored"));
            checkEqual(policy.expiration,
                       QDateTime(QDate(2026, 12, 1), QTime(12, 0), QTimeZone::UTC),
                       QStringLiteral("the one-time expiration is stored"));
        }
    }

    // The stored form has no removed fields and cannot hold an unsupported action.
    const QString rawBefore = PolicyStore::exportPoliciesJson();
    check(!rawBefore.contains(QStringLiteral("\"scope\""))
              && !rawBefore.contains(QStringLiteral("\"direction\""))
              && !rawBefore.contains(QStringLiteral("\"scheduleType\"")),
          QStringLiteral("the stored policy shape has no scope, direction, or schedule"));
    NetworkPolicy ask = makePolicy(QStringLiteral("p-ask"), QStringLiteral("user"),
                                   NetworkPolicy::Action::Ask);
    check(PolicyStore::savePolicies({ask, allow}),
          QStringLiteral("a save with an unsupported action succeeds for the valid entries"));
    const QList<NetworkPolicy> afterAsk = PolicyStore::loadPolicies();
    checkEqual(static_cast<int>(afterAsk.size()), 1,
               QStringLiteral("an unsupported action is never written as an active policy"));
    checkEqual(afterAsk.value(0).id, QStringLiteral("p-allow"),
               QStringLiteral("the canonical policy survives the refused entry"));
    check(!PolicyStore::exportPoliciesJson().contains(QStringLiteral("p-ask")),
          QStringLiteral("the refused policy is absent from storage"));

    // Import refuses removed forms and leaves the store unchanged.
    QJsonObject publisher;
    publisher[QStringLiteral("id")] = QStringLiteral("legacy-import");
    publisher[QStringLiteral("scope")] = QStringLiteral("publisher");
    publisher[QStringLiteral("targetId")] = QStringLiteral("Google LLC");
    publisher[QStringLiteral("action")] = static_cast<int>(NetworkPolicy::Action::Block);
    QJsonArray legacyImport;
    legacyImport.append(publisher);
    check(!PolicyStore::importPoliciesJson(
              QString::fromUtf8(QJsonDocument(legacyImport).toJson(QJsonDocument::Compact))),
          QStringLiteral("a legacy publisher record cannot be imported as a rule"));
    checkEqual(static_cast<int>(PolicyStore::loadPolicies().size()), 1,
               QStringLiteral("a refused import leaves canonical policies unchanged"));

    QSettings().clear();
}

void testLegacyPoliciesStayHiddenAndPreserved()
{
    QSettings().clear();

    NetworkPolicy canonical = makePolicy(QStringLiteral("p-canonical"), QStringLiteral("user"),
                                         NetworkPolicy::Action::Block);
    canonical.targetId = QStringLiteral("C:/Apps/canonical.exe");

    auto legacyObject = [](const QString &id, const QString &scope,
                           const QString &target, int action) {
        QJsonObject obj;
        obj[QStringLiteral("id")] = id;
        obj[QStringLiteral("scope")] = scope;
        obj[QStringLiteral("targetId")] = target;
        obj[QStringLiteral("action")] = action;
        obj[QStringLiteral("source")] = QStringLiteral("user");
        obj[QStringLiteral("enabled")] = true;
        return obj;
    };

    QJsonObject legacyPublisher = legacyObject(QStringLiteral("legacy-publisher"),
                                               QStringLiteral("publisher"),
                                               QStringLiteral("Google LLC"),
                                               static_cast<int>(NetworkPolicy::Action::Block));
    QJsonObject legacyPid = legacyObject(QStringLiteral("legacy-pid"),
                                         QStringLiteral("pid"), QStringLiteral("4321"),
                                         static_cast<int>(NetworkPolicy::Action::Block));
    QJsonObject legacySchedule = legacyObject(QStringLiteral("legacy-schedule"),
                                              QStringLiteral("path"),
                                              QStringLiteral("C:/Apps/scheduled.exe"),
                                              static_cast<int>(NetworkPolicy::Action::Block));
    legacySchedule[QStringLiteral("scheduleType")] = 1;
    legacySchedule[QStringLiteral("schedule")] = QStringLiteral("overnight");
    QJsonObject legacyAction = legacyObject(QStringLiteral("legacy-action"),
                                            QStringLiteral("path"),
                                            QStringLiteral("C:/Apps/legacyaction.exe"),
                                            static_cast<int>(NetworkPolicy::Action::Schedule));

    QJsonArray seeded;
    seeded.append(QJsonDocument::fromJson(toJson(canonical).toUtf8()).object());
    seeded << legacyPublisher << legacyPid << legacySchedule << legacyAction;
    QSettings seed;
    seed.setValue(QStringLiteral("Oasis/Policies/formatVersion"), 2);
    seed.setValue(QStringLiteral("Oasis/Policies/policies"),
                  QString::fromUtf8(QJsonDocument(seeded).toJson(QJsonDocument::Compact)));
    seed.sync();

    // A save writes canonical policies, drops the replaced canonical entry, and
    // preserves every legacy record verbatim.
    NetworkPolicy replacement = canonical;
    replacement.description = QStringLiteral("updated");
    check(PolicyStore::savePolicies({replacement}),
          QStringLiteral("saving mixed storage succeeds"));
    const QList<NetworkPolicy> visible = PolicyStore::loadPolicies();
    checkEqual(static_cast<int>(visible.size()), 1,
               QStringLiteral("legacy records are never returned by the store"));
    checkEqual(visible.value(0).id, QStringLiteral("p-canonical"),
               QStringLiteral("the canonical policy is still loaded"));

    auto storedArray = []() {
        QSettings s;
        return QJsonDocument::fromJson(
            s.value(QStringLiteral("Oasis/Policies/policies")).toString().toUtf8()).array();
    };
    QJsonArray stored = storedArray();
    checkEqual(static_cast<int>(stored.size()), 5,
               QStringLiteral("the replacement plus four legacy records are stored"));
    auto findById = [&stored](const QString &id) {
        for (const QJsonValue &value : stored) {
            if (value.toObject().value(QStringLiteral("id")).toString() == id)
                return value.toObject();
        }
        return QJsonObject();
    };
    checkEqual(findById(QStringLiteral("legacy-publisher")).value(QStringLiteral("scope")).toString(),
               QStringLiteral("publisher"),
               QStringLiteral("the legacy publisher record keeps its scope"));
    checkEqual(findById(QStringLiteral("legacy-pid")).value(QStringLiteral("targetId")).toString(),
               QStringLiteral("4321"),
               QStringLiteral("the legacy pid record keeps its target"));
    checkEqual(findById(QStringLiteral("legacy-schedule")).value(QStringLiteral("schedule")).toString(),
               QStringLiteral("overnight"),
               QStringLiteral("the legacy schedule record keeps its window"));
    checkEqual(findById(QStringLiteral("legacy-action")).value(QStringLiteral("action")).toInt(),
               static_cast<int>(NetworkPolicy::Action::Schedule),
               QStringLiteral("the legacy action record is not rewritten"));

    // Clearing all canonical policies still never deletes or widens legacy ones.
    check(PolicyStore::savePolicies({}), QStringLiteral("clearing canonical policies succeeds"));
    check(PolicyStore::loadPolicies().isEmpty(),
          QStringLiteral("no legacy record becomes visible after the clear"));
    stored = storedArray();
    checkEqual(static_cast<int>(stored.size()), 4,
               QStringLiteral("all four legacy records remain after clearing"));
    checkEqual(findById(QStringLiteral("legacy-publisher")).value(QStringLiteral("targetId")).toString(),
               QStringLiteral("Google LLC"),
               QStringLiteral("a legacy publisher target is never turned into a path or app-wide rule"));
    checkEqual(findById(QStringLiteral("legacy-schedule")).value(QStringLiteral("targetId")).toString(),
               QStringLiteral("C:/Apps/scheduled.exe"),
               QStringLiteral("a legacy scheduled record is not re-targeted"));

    // Importing a legacy record is refused even when storage is otherwise empty.
    QJsonArray legacyImport;
    legacyImport.append(legacyPublisher);
    check(!PolicyStore::importPoliciesJson(
              QString::fromUtf8(QJsonDocument(legacyImport).toJson(QJsonDocument::Compact))),
          QStringLiteral("a legacy record cannot be re-imported into the active set"));
    check(PolicyStore::loadPolicies().isEmpty(),
          QStringLiteral("the refused import leaves the active set empty"));

    QSettings().clear();
}

void testLegacyMapMigrationPreservesRecords()
{
    QSettings().clear();
    QSettings seed;
    seed.beginGroup(QStringLiteral("Oasis/Policies"));
    seed.setValue(QStringLiteral("formatVersion"), 1);

    QVariantMap pathFields;
    pathFields[QStringLiteral("id")] = QStringLiteral("m-path");
    pathFields[QStringLiteral("scope")] = QStringLiteral("path");
    pathFields[QStringLiteral("targetId")] = QStringLiteral("C:/Apps/Path.exe");
    pathFields[QStringLiteral("action")] = static_cast<int>(NetworkPolicy::Action::Block);
    pathFields[QStringLiteral("source")] = QStringLiteral("user");
    pathFields[QStringLiteral("enabled")] = true;

    QVariantMap publisherFields;
    publisherFields[QStringLiteral("id")] = QStringLiteral("m-publisher");
    publisherFields[QStringLiteral("scope")] = QStringLiteral("publisher");
    publisherFields[QStringLiteral("targetId")] = QStringLiteral("Contoso Ltd.");
    publisherFields[QStringLiteral("action")] = static_cast<int>(NetworkPolicy::Action::Block);
    publisherFields[QStringLiteral("source")] = QStringLiteral("user");
    publisherFields[QStringLiteral("enabled")] = true;

    QVariantMap scheduleFields;
    scheduleFields[QStringLiteral("id")] = QStringLiteral("m-schedule");
    scheduleFields[QStringLiteral("scope")] = QStringLiteral("path");
    scheduleFields[QStringLiteral("targetId")] = QStringLiteral("C:/Apps/Scheduled.exe");
    scheduleFields[QStringLiteral("action")] = static_cast<int>(NetworkPolicy::Action::Block);
    scheduleFields[QStringLiteral("scheduleType")] = 1;
    scheduleFields[QStringLiteral("schedule")] = QStringLiteral("overnight");
    scheduleFields[QStringLiteral("source")] = QStringLiteral("user");
    scheduleFields[QStringLiteral("enabled")] = true;

    QVariantMap oldStore;
    oldStore[QStringLiteral("m-path")] = pathFields;
    oldStore[QStringLiteral("m-publisher")] = publisherFields;
    oldStore[QStringLiteral("m-schedule")] = scheduleFields;
    seed.setValue(QStringLiteral("policies"), oldStore);
    seed.endGroup();
    seed.sync();

    check(PolicyStore::migrateOldFormat(seed),
          QStringLiteral("the version 1 map migrates to the array format"));
    const QList<NetworkPolicy> visible = PolicyStore::loadPolicies();
    checkEqual(static_cast<int>(visible.size()), 1,
               QStringLiteral("only the canonical path policy becomes active"));
    checkEqual(visible.value(0).id, QStringLiteral("m-path"),
               QStringLiteral("the canonical path policy keeps its id"));
    checkEqual(visible.value(0).targetId, QStringLiteral("C:/Apps/Path.exe"),
               QStringLiteral("the canonical path policy keeps its target"));

    QSettings checkStore;
    checkEqual(checkStore.value(QStringLiteral("Oasis/Policies/formatVersion")).toInt(), 2,
               QStringLiteral("storage is now at format version 2"));
    const QJsonArray stored = QJsonDocument::fromJson(
        checkStore.value(QStringLiteral("Oasis/Policies/policies")).toString().toUtf8()).array();
    checkEqual(static_cast<int>(stored.size()), 3,
               QStringLiteral("migration writes the path policy and keeps two legacy records"));
    bool sawPublisher = false;
    bool sawSchedule = false;
    for (const QJsonValue &value : stored) {
        const QJsonObject obj = value.toObject();
        const QString id = obj.value(QStringLiteral("id")).toString();
        if (id == QStringLiteral("m-publisher")) {
            sawPublisher = true;
            checkEqual(obj.value(QStringLiteral("scope")).toString(),
                       QStringLiteral("publisher"),
                       QStringLiteral("the legacy publisher record keeps its scope"));
            checkEqual(obj.value(QStringLiteral("targetId")).toString(),
                       QStringLiteral("Contoso Ltd."),
                       QStringLiteral("the legacy publisher target is preserved verbatim"));
        }
        if (id == QStringLiteral("m-schedule")) {
            sawSchedule = true;
            checkEqual(obj.value(QStringLiteral("schedule")).toString(),
                       QStringLiteral("overnight"),
                       QStringLiteral("the legacy schedule window is preserved verbatim"));
        }
    }
    check(sawPublisher && sawSchedule,
          QStringLiteral("neither legacy record is deleted or re-targeted by migration"));

    QSettings().clear();
}

void testRulesViewSnapshot()
{
    const QDateTime now = QDateTime::fromString(QStringLiteral("2026-12-17T12:00:00"),
                                                Qt::ISODate);
    const QString path = QStringLiteral("C:/Apps/Browser.exe");
    const QString key = RulesView::normalizedPath(path);

    NetworkPolicy block;
    block.id = QStringLiteral("p-block");
    block.targetId = path;
    block.action = NetworkPolicy::Action::Block;
    block.source = QStringLiteral("user");

    NetworkPolicy throttle;
    throttle.id = QStringLiteral("p-throttle");
    throttle.targetId = QStringLiteral("C:/Apps/Backup.exe");
    throttle.action = NetworkPolicy::Action::Throttle;
    throttle.rateBitsPerSecond = 400000;
    throttle.source = QStringLiteral("user");
    const QString throttleKey = RulesView::normalizedPath(throttle.targetId);

    NetworkPolicy disabled = makePolicy(QStringLiteral("p-disabled"), QStringLiteral("user"),
                                        NetworkPolicy::Action::Allow);
    disabled.enabled = false;
    NetworkPolicy expired = makePolicy(QStringLiteral("p-expired"), QStringLiteral("user"),
                                       NetworkPolicy::Action::Allow);
    expired.expiration = now.addSecs(-60);
    NetworkPolicy noPath = makePolicy(QStringLiteral("p-nopath"), QStringLiteral("user"),
                                      NetworkPolicy::Action::Block);
    noPath.targetId = QStringLiteral("browser.exe");

    PolicyObservation observed;
    observed.firewallRules << FirewallObservation{ QStringLiteral("Oasis Block"), path, true,
                                                   false, true, block.id };
    observed.firewallRules << FirewallObservation{ QStringLiteral("Oasis Block"), path, true,
                                                   true, true, block.id };
    observed.throttledPaths.insert(throttleKey);
    observed.downloadLimits.insert(throttleKey, 400000);
    observed.throttlePolicyIds.insert(throttleKey, throttle.id);

    QHash<QString, QString> names;
    names.insert(key, QStringLiteral("Browser"));
    const RulesView::Snapshot good = RulesView::build(
        { block, throttle, disabled, expired, noPath }, observed, true, QString(), now, names);
    checkEqual(good.total, 5, QStringLiteral("the rules view lists every stored canonical policy"));
    checkEqual(good.allow, 2, QStringLiteral("the summary counts allow rules"));
    checkEqual(good.block, 2, QStringLiteral("the summary counts block rules"));
    checkEqual(good.throttle, 1, QStringLiteral("the summary counts throttle rules"));
    checkEqual(good.enabled, 4, QStringLiteral("the summary counts enabled rules"));
    checkEqual(good.verified, 2, QStringLiteral("both enforced rules are verified"));
    checkEqual(good.inactive, 2, QStringLiteral("disabled and expired rules are inactive"));
    checkEqual(good.unresolved, 1, QStringLiteral("a rule without an executable path is unresolved"));
    checkEqual(good.failed, 0, QStringLiteral("no enforced rule failed verification"));
    checkEqual(good.applications, 4, QStringLiteral("the summary counts distinct application paths"));
    checkEqual(good.rules.at(0).displayName, QStringLiteral("Browser"),
               QStringLiteral("a known path uses its friendly application name"));
    checkEqual(good.rules.at(0).verificationToken, QStringLiteral("verified"),
               QStringLiteral("a block rule with both firewall directions is verified"));
    checkEqual(good.rules.at(1).effectSummary, QStringLiteral("Throttle to 0.40 Mbit/s"),
               QStringLiteral("a throttle rule carries its effect summary"));
    checkEqual(good.rules.at(1).verificationToken, QStringLiteral("verified"),
               QStringLiteral("a throttle rule with both limits and ownership is verified"));
    checkEqual(good.rules.at(2).verificationToken, QStringLiteral("inactive"),
               QStringLiteral("a disabled rule is inactive"));
    checkEqual(good.rules.at(3).verificationToken, QStringLiteral("inactive"),
               QStringLiteral("an expired rule is inactive"));
    checkEqual(good.rules.at(4).verificationToken, QStringLiteral("unresolved"),
               QStringLiteral("a path without a directory is unresolved"));

    // Missing inbound firewall rule fails verification.
    PolicyObservation oneWay;
    oneWay.firewallRules << FirewallObservation{ QStringLiteral("Oasis Block"), path, true,
                                                 false, true, block.id };
    const RulesView::Snapshot missingInbound = RulesView::build(
        { block }, oneWay, true, QString(), now);
    checkEqual(missingInbound.rules.value(0).verificationToken, QStringLiteral("failed"),
               QStringLiteral("a block rule missing the inbound firewall rule fails verification"));
    check(!missingInbound.rules.value(0).reason.isEmpty(),
          QStringLiteral("a failed rule explains what is missing"));

    // Firewall unavailable fails a firewall rule.
    const RulesView::Snapshot noFirewall = RulesView::build(
        { block }, PolicyObservation(), false, QStringLiteral("Firewall unavailable"), now);
    checkEqual(noFirewall.rules.value(0).verificationToken, QStringLiteral("failed"),
               QStringLiteral("a firewall rule cannot be verified when the firewall is unavailable"));

    // Throttle rate mismatch and missing owner fail verification.
    PolicyObservation wrongRate = observed;
    wrongRate.downloadLimits.insert(throttleKey, 100000);
    const RulesView::Snapshot mismatch = RulesView::build(
        { throttle }, wrongRate, true, QString(), now);
    checkEqual(mismatch.rules.value(0).verificationToken, QStringLiteral("failed"),
               QStringLiteral("a throttle rule with a different enforced rate fails verification"));

    PolicyObservation wrongOwner = observed;
    wrongOwner.throttlePolicyIds.insert(throttleKey, QStringLiteral("other"));
    const RulesView::Snapshot owner = RulesView::build(
        { throttle }, wrongOwner, true, QString(), now);
    checkEqual(owner.rules.value(0).verificationToken, QStringLiteral("failed"),
               QStringLiteral("a throttle rule whose limit belongs to another policy fails verification"));

    // Two active rules for the same path with different actions conflict.
    NetworkPolicy allowSame;
    allowSame.id = QStringLiteral("p-allow");
    allowSame.targetId = path;
    allowSame.action = NetworkPolicy::Action::Allow;
    const RulesView::Snapshot conflict = RulesView::build(
        { block, allowSame }, observed, true, QString(), now);
    checkEqual(conflict.rules.value(0).verificationToken, QStringLiteral("unresolved"),
               QStringLiteral("conflicting active rules are unresolved"));
    checkEqual(conflict.rules.value(1).verificationToken, QStringLiteral("unresolved"),
               QStringLiteral("both sides of a conflict are unresolved"));
}

void runPolicyTests()
{
    testPolicyOriginClassification();
    testEmergencyRestorePlan();
    testEmergencyRestoreReport();
    testEmergencyRestoreStoreRoundTrip();
    testReconciledPolicyId();
    testReconciliationFirewall();
    testReconciliationThrottle();
    testFirewallRuleNames();
    testCanonicalPolicyContractAndStore();
    testLegacyPoliciesStayHiddenAndPreserved();
    testLegacyMapMigrationPreservesRecords();
    testRulesViewSnapshot();
}
