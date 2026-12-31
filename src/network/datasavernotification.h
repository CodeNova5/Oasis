/**
 * @file    datasavernotification.h
 * @brief   Deduplicated, actionable Data Saver notices (DS-011).
 *
 * Every committed throttle, block, or advisory notice becomes one
 * `AppNotification` for the shared `NotificationCoordinator` (NG-051), which
 * owns dedupe, cooldown folding, the rolling delivery cap, and the critical
 * bypass. This module only shapes the notice and routes the two reversal
 * actions; it never shows anything and never applies enforcement.
 *
 * The notice is metadata only. It names the application by base name, includes
 * the attributed domain only when the evidence confidence allows naming it,
 * and carries the Activity trigger, reason, direction/rate, and the real enforcement
 * status. Copy is status-aware: a `requested` throttle is never described as
 * applied, and a failure says the control could not be applied.
 *
 * Actions offered by a notice:
 *  - Throttle: a tier-2 `SessionOverride` that holds the application at the
 *    canonical gentle cap until session end or another state replaces it;
 *  - Allow Once: a tier-2 `SessionOverride` that expires after
 *    `kAllowOnceTtlSeconds` even if the application keeps running;
 *  - Always Allow: a tier-1 `PinnedRule`, created only after explicit
 *    confirmation (the DS-005 gate the store enforces);
 *  - Inspect: the application/evidence details, identified by the decision and
 *    observation ids carried in the message.
 *
 * @author  Oasis
 */
#pragma once

#include <QDateTime>
#include <QHash>
#include <QJsonObject>
#include <QString>
#include <QStringList>

#include "datasaverdecision.h"
#include "datasaverrules.h"
#include "enforcementcoordinator.h"
#include "flowobservation.h"
#include "notificationcoordinator.h"

class QSettings;

namespace DataSaverNotifications {
constexpr int kMaxTitleChars = 96;
constexpr int kMaxMessageChars = 600;
constexpr int kMaxReasonChars = 200;
constexpr int kMaxNextStepChars = 160;
/// Allow Once must expire on its own; the user confirms again after this.
constexpr int kAllowOnceTtlSeconds = 60 * 60;

/// Stable action tokens carried by `AppNotification::actions`, so a tray or
/// WebView surface can bind a control without parsing the message.
QString throttleActionToken();
QString allowOnceActionToken();
QString alwaysAllowActionToken();
QString inspectActionToken();

/// Display label for an action token. Empty for a token this build does not
/// offer, so a surface can skip it instead of rendering a dead control.
QString actionLabel(const QString &token);

/// One committed decision plus its enforcement outcome.
struct DecisionNotice
{
    FlowObservation observation;
    PolicyDecision decision;
    EnforcementResult::Status status = EnforcementResult::Status::NotApplied;
    QString enforcementMessage;
    QString enforcementChannels;
    QString enforcementPolicyId;
    /// Base name from the enforcement target; `decision.target.executable` and
    /// then the observation are used when it is empty. A directory path is
    /// reduced to its base name and never recorded.
    QString executableName;
    /// ISO-8601 UTC time the application was first detected, from the persisted
    /// per-application registry. Empty until registered.
    QString firstDetectedAt;
};

/// Bounded retention of the evidence behind delivered notices (DS-011), so a
/// surface can act on a notice minutes after it was shown. Keyed by the
/// notification key; a repeat replaces the evidence without creating a second
/// slot, and the oldest entry is evicted past the cap. `keyForDecision()` is the
/// bridge's route from a committed decision (DS-015) back to the live notice.
class NoticeLedger
{
public:
    static constexpr int kMaxEntries = 24;

    void retain(const QString &notificationKey, const DecisionNotice &notice);
    bool evidence(const QString &notificationKey,
                  DecisionNotice *notice = nullptr) const;
    /// The newest retained key for `decisionId`, empty when none is retained.
    QString keyForDecision(const QString &decisionId) const;
    /// Drops one entry. A resolved notice must not be offered again.
    void forget(const QString &notificationKey);
    int size() const { return static_cast<int>(m_evidence.size()); }
    void clear();

private:
    QHash<QString, DecisionNotice> m_evidence;
    QStringList m_order;
};

/// True for decisions the user should see: throttle, block, or an advisory
/// notice. An allow decision is silent.
bool shouldNotify(const PolicyDecision &decision);

/// Contract §6 mapping:
/// `datasaver:<action>:<executableKey>:<domainKey or flowId>:<activityEventId>`.
QString notificationKey(const FlowObservation &observation,
                        const PolicyDecision &decision);

/// A domain may be named only when the evidence confidence is confirmed or
/// strong. Weak inference and unknown stay anonymous.
bool canNameDomain(const PolicyDecision &decision);

/// Builds the notice. Priority is critical for failed enforcement, warning for
/// throttle/block, and info for an advisory notice; the route is TrayAndApp.
AppNotification forDecision(const DecisionNotice &notice);

/// Payload a surface receives for one delivered notice. Carries the key, copy,
/// priority token, action tokens, folded count, and the evidence links; it never
/// adds anything the notice body does not already carry.
///
/// When `evidence` is supplied, the payload also carries the same summary the
/// Inspect action returns under `evidence`, so a live surface can render the
/// full intervention without a second round-trip. The key is additive and
/// optional: a reader that does not know it keeps working unchanged.
QJsonObject eventPayload(const AppNotification &notification, int suppressedCount,
                         const DecisionNotice *evidence = nullptr);

/// Registers the first time Data Saver sees this application and returns the
/// stored ISO-8601 UTC date. The record is kept per application (identity id
/// when known, otherwise the executable base name) in QSettings, so it survives
/// restarts and later issues for the same application reuse the first date.
/// An empty key (no identity and no executable) returns an empty string and
/// writes nothing.
QString registerFirstDetected(const DecisionNotice &notice,
                              const QDateTime &now = QDateTime(),
                              QSettings *settings = nullptr);

/// Evidence behind a notice, for the Inspect action: the application, the
/// attributed domain only when it may be named, the remote destination address,
/// port, and transport protocol, the first-detected date, the Activity trigger,
/// the decision's action/direction/rate/reason, the real enforcement status, and
/// the ids a reader can correlate with the audit log. Never a path or the local
/// endpoint.
QJsonObject evidenceSummary(const DecisionNotice &notice);

/// Adds a tier-2 session override that allows the flow (or, when the flow id is
/// unusable, the executable and attributed domain) until it expires. Returns
/// false with `error` when the store rejects the override. Matching Allow and
/// Throttle session overrides for the same target are replaced so the latest
/// chosen state wins.
bool allowOnce(const FlowObservation &observation, const PolicyDecision &decision,
               SessionOverrideStore *store, const QDateTime &now = QDateTime(),
               SessionOverride *created = nullptr, QString *error = nullptr);

/// Adds a tier-2 session override that throttles the application to the
/// canonical gentle cap until session end. It is application-wide (`*`), so an
/// Allow Once flow or executable/domain override stays more specific and a
/// pinned Allow rule still wins. Returns false when the store rejects it.
bool throttleNow(const FlowObservation &observation, const PolicyDecision &decision,
                 SessionOverrideStore *store, const QDateTime &now = QDateTime(),
                 SessionOverride *created = nullptr, QString *error = nullptr);

/// Adds a tier-1 pinned allow rule. `confirmed` must be true; the pinned store
/// refuses the write otherwise. Returns false with `error` when it cannot be
/// stored.
bool alwaysAllow(const FlowObservation &observation, const PolicyDecision &decision,
                 bool confirmed, const QDateTime &now = QDateTime(),
                 PinnedRule *created = nullptr, QString *error = nullptr);

/// The state actions applied to a retained notice. On success `actionToken`
/// receives the token a surface treats as resolved and `appliedId` is the
/// session-override or pinned-rule id the action wrote, so an audit record can
/// link the result. The evidence stays in the ledger so another state can be
/// chosen for the same notice until it is evicted or dismissed. Any refusal
/// leaves the evidence in place for a retry or an inspection.
bool applyThrottle(NoticeLedger *ledger, const QString &notificationKey,
                   SessionOverrideStore *store, const QDateTime &now = QDateTime(),
                   QString *actionToken = nullptr, QString *appliedId = nullptr,
                   QString *error = nullptr);

bool applyAllowOnce(NoticeLedger *ledger, const QString &notificationKey,
                    SessionOverrideStore *store, const QDateTime &now = QDateTime(),
                    QString *actionToken = nullptr, QString *appliedId = nullptr,
                    QString *error = nullptr);

bool applyAlwaysAllow(NoticeLedger *ledger, const QString &notificationKey,
                      bool confirmed, const QDateTime &now = QDateTime(),
                      QString *actionToken = nullptr, QString *appliedId = nullptr,
                      QString *error = nullptr);
} // namespace DataSaverNotifications
