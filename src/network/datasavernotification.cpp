/**
 * @file    datasavernotification.cpp
 * @brief   Deduplicated, actionable Data Saver notices (DS-011).
 * @author  Oasis
 */
#include "datasavernotification.h"

#include <QFileInfo>
#include <QHostAddress>
#include <QSettings>

// The tray and the page render the window as whole minutes (`allowOnceTtlMinutes`).
// A TTL that is not a multiple of 60 would silently truncate in that division.
static_assert(DataSaverNotifications::kAllowOnceTtlSeconds % 60 == 0,
              "Allow once TTL must be a whole number of minutes");
#include <QJsonArray>
#include <QJsonObject>
#include <QStringList>

#include "activity/activityevent.h"
#include "datasavercache.h"

namespace {

const QString kThrottleToken = QStringLiteral("throttle");
const QString kAllowOnceToken = QStringLiteral("allow_once");
const QString kAlwaysAllowToken = QStringLiteral("always_allow");
const QString kInspectToken = QStringLiteral("inspect");
// Per-application first-detected registry. Values are ISO-8601 UTC dates.
const QString kFirstDetectedGroup = QStringLiteral("Oasis/DataSaver/FirstDetected");

QString bounded(const QString &text, int maximum)
{
    if (maximum <= 0) return QString();
    const QString value = text.simplified();
    if (value.size() <= maximum) return value;
    return value.left(maximum - 1) + QChar(0x2026);
}

/// Length-bounded but line-preserving: the notice body is a list of lines and
/// must not be flattened into one paragraph.
QString boundedBlock(const QString &text, int maximum)
{
    if (maximum <= 0) return QString();
    const QString value = text.trimmed();
    if (value.size() <= maximum) return value;
    return value.left(maximum - 1) + QChar(0x2026);
}

QString actionToken(NetworkPolicy::Action action)
{
    switch (action) {
    case NetworkPolicy::Action::Allow:    return QStringLiteral("allow");
    case NetworkPolicy::Action::Notify:   return QStringLiteral("notify");
    case NetworkPolicy::Action::Throttle: return QStringLiteral("throttle");
    case NetworkPolicy::Action::Block:    return QStringLiteral("block");
    case NetworkPolicy::Action::Ask:
    case NetworkPolicy::Action::Schedule:
    case NetworkPolicy::Action::NoAction:
        break;
    }
    return QStringLiteral("none");
}

QString directionToken(NetworkDirection direction)
{
    switch (direction) {
    case NetworkDirection::Download: return QStringLiteral("download");
    case NetworkDirection::Upload:   return QStringLiteral("upload");
    case NetworkDirection::Both:     return QStringLiteral("download and upload");
    }
    return QStringLiteral("download");
}

// Splits `ip:port` or `[ipv6]:port` into the remote address and port. Returns
// false for anything that is not a valid endpoint, so the page omits the
// destination instead of showing a broken value.
bool splitRemoteEndpoint(const QString &endpoint, QString *address, int *port)
{
    const QString text = endpoint.trimmed();
    QString host;
    QString portText;
    if (text.startsWith(QLatin1Char('['))) {
        const int close = text.indexOf(QLatin1Char(']'));
        if (close <= 1) return false;
        host = text.mid(1, close - 1);
        if (close + 1 >= text.size() || text.at(close + 1) != QLatin1Char(':')) return false;
        portText = text.mid(close + 2);
    } else {
        const int colon = text.lastIndexOf(QLatin1Char(':'));
        if (colon <= 0 || text.indexOf(QLatin1Char(':')) != colon) return false;
        host = text.left(colon);
        portText = text.mid(colon + 1);
    }
    bool portOk = false;
    const int parsedPort = portText.toInt(&portOk);
    if (!portOk || parsedPort < 0 || parsedPort > 65535) return false;
    QHostAddress parsed;
    if (!parsed.setAddress(host)) return false;
    if (address) *address = host;
    if (port) *port = parsedPort;
    return true;
}

QString statusToken(EnforcementResult::Status status)
{
    switch (status) {
    case EnforcementResult::Status::NotApplied: return QStringLiteral("not_applied");
    case EnforcementResult::Status::Requested:  return QStringLiteral("requested");
    case EnforcementResult::Status::Applied:    return QStringLiteral("applied");
    case EnforcementResult::Status::Partial:    return QStringLiteral("partial");
    case EnforcementResult::Status::Failed:     return QStringLiteral("failed");
    }
    return QStringLiteral("not_applied");
}

/// Base name only; a caller-supplied path never reaches the notice.
QString baseName(const QString &value)
{
    QString cleaned = value.trimmed();
    while (cleaned.endsWith(QLatin1Char('/')) || cleaned.endsWith(QLatin1Char(92)))
        cleaned.chop(1);
    if (cleaned.isEmpty()) return QString();
    const QString name = QFileInfo(cleaned).fileName();
    if (name.isEmpty() || name == QLatin1String(".") || name == QLatin1String(".."))
        return QString();
    return name;
}

QString executableFor(const DataSaverNotifications::DecisionNotice &notice)
{
    QString name = baseName(notice.executableName);
    if (name.isEmpty()) name = baseName(notice.decision.target.executable);
    if (name.isEmpty()) name = baseName(notice.observation.process.exeName);
    return bounded(name, 96);
}

/// The attributed domain, already reduced to a canonical form.
QString domainFor(const DataSaverNotifications::DecisionNotice &notice)
{
    QString domain = notice.decision.evidence.domain;
    if (domain.trimmed().isEmpty()) domain = notice.observation.flow.domain;
    return normalizeFlowDomain(domain);
}

QString volumeText(quint64 bytes)
{
    const double mib = static_cast<double>(bytes) / (1024.0 * 1024.0);
    const int precision = mib >= 10.0 ? 0 : 1;
    return QStringLiteral("%1 MiB").arg(mib, 0, 'f', precision);
}

/// The Activity event that triggered this evaluation, for the notice body.
QString triggerFor(const DataSaverNotifications::DecisionNotice &notice)
{
    QString key = notice.observation.trigger.activityCategory;
    if (key.isEmpty())
        key = notice.decision.evidence.activityCategory;
    if (key.isEmpty())
        return QString();

    Activity::Category category;
    const QString label = Activity::categoryFromKey(key, &category)
                              ? Activity::categoryLabel(category)
                              : key;
    const quint64 bytes = notice.observation.trigger.activityEventId.isEmpty()
                              ? notice.decision.evidence.activityVolumeBytes
                              : notice.observation.metrics.rxBytes;
    return bytes > 0 ? QStringLiteral("%1 (%2)").arg(label, volumeText(bytes)) : label;
}

QString rateText(quint64 bitsPerSecond)
{
    const quint64 kibPerSecond = bitsPerSecond / 8 / 1024;
    return QStringLiteral("%1 bits/s (%2 KiB/s)")
        .arg(bitsPerSecond)
        .arg(kibPerSecond);
}

/// Status-aware verbs. A requested control is never described as applied.
QString titleFor(const DataSaverNotifications::DecisionNotice &notice,
                 const QString &application)
{
    const QString app = application.isEmpty() ? QStringLiteral("an application")
                                               : application;
    if (notice.decision.action == NetworkPolicy::Action::Notify)
        return QStringLiteral("Data Saver notice: %1").arg(app);

    const bool blocking = notice.decision.action == NetworkPolicy::Action::Block;
    const QString verb = blocking ? QStringLiteral("block") : QStringLiteral("limit");
    const QString past = blocking ? QStringLiteral("blocked") : QStringLiteral("limited");
    switch (notice.status) {
    case EnforcementResult::Status::Applied:
        return QStringLiteral("Data Saver %1 %2").arg(past, app);
    case EnforcementResult::Status::Requested:
        return QStringLiteral("Data Saver requested a %1 for %2").arg(verb, app);
    case EnforcementResult::Status::Partial:
        return QStringLiteral("Data Saver partially %1 %2").arg(past, app);
    case EnforcementResult::Status::Failed:
    case EnforcementResult::Status::NotApplied:
        break;
    }
    return QStringLiteral("Data Saver could not %1 %2").arg(verb, app);
}

/// Domain naming uses the decision evidence first; the observation's own
/// confidence is the fallback when a caller built the decision without it.
bool noticeCanNameDomain(const DataSaverNotifications::DecisionNotice &notice)
{
    if (DataSaverNotifications::canNameDomain(notice.decision)) return true;
    if (!notice.decision.evidence.domainConfidence.trimmed().isEmpty()) return false;
    return notice.observation.flow.domainConfidence == FlowDomainConfidence::Confirmed
           || notice.observation.flow.domainConfidence == FlowDomainConfidence::StrongInference;
}

QString changeText(const DataSaverNotifications::DecisionNotice &notice)
{
    const PolicyDecision &decision = notice.decision;
    switch (decision.action) {
    case NetworkPolicy::Action::Throttle:
        return QStringLiteral("throttle %1 at %2")
            .arg(directionToken(decision.direction), rateText(decision.rateBitsPerSecond));
    case NetworkPolicy::Action::Block:
        return QStringLiteral("block %1").arg(directionToken(decision.direction));
    case NetworkPolicy::Action::Notify:
        return decision.continueAfterNotify ? QStringLiteral("advisory notice; traffic continues")
                                            : QStringLiteral("advisory notice");
    case NetworkPolicy::Action::Allow:
        return QStringLiteral("allow");
    case NetworkPolicy::Action::Ask:
    case NetworkPolicy::Action::Schedule:
    case NetworkPolicy::Action::NoAction:
        break;
    }
    return QStringLiteral("no change");
}

QString messageFor(const DataSaverNotifications::DecisionNotice &notice)
{
    const PolicyDecision &decision = notice.decision;
    QStringList lines;

    const QString application = executableFor(notice);
    if (!application.isEmpty())
        lines << QStringLiteral("Application: %1").arg(application);

    const QString domain = domainFor(notice);
    if (!domain.isEmpty() && noticeCanNameDomain(notice))
        lines << QStringLiteral("Domain: %1").arg(domain);

    const QString trigger = triggerFor(notice);
    if (!trigger.isEmpty())
        lines << QStringLiteral("Trigger: %1").arg(trigger);

    lines << QStringLiteral("Change: %1").arg(changeText(notice));
    const QString reason = bounded(decision.reasonShort,
                                   DataSaverNotifications::kMaxReasonChars);
    if (!reason.isEmpty())
        lines << QStringLiteral("Reason: %1").arg(reason);

    QString enforcement = QStringLiteral("Enforcement: %1").arg(statusToken(notice.status));
    if (!notice.enforcementChannels.trimmed().isEmpty())
        enforcement += QStringLiteral("; channels: %1")
                           .arg(bounded(notice.enforcementChannels, 96));
    lines << enforcement;
    if (!notice.enforcementMessage.trimmed().isEmpty())
        lines << QStringLiteral("Enforcement detail: %1")
                     .arg(bounded(notice.enforcementMessage, 200));

    if (!decision.nextSteps.isEmpty()) {
        const QString step = bounded(decision.nextSteps.first(),
                                     DataSaverNotifications::kMaxNextStepChars);
        if (!step.isEmpty())
            lines << QStringLiteral("Next step: %1").arg(step);
    }

    lines << QStringLiteral("Details: decision %1, observation %2")
                 .arg(bounded(decision.decisionId, 64),
                      bounded(decision.observationId.isEmpty()
                                  ? notice.observation.observationId
                                  : decision.observationId,
                              64));
    lines << QStringLiteral("Actions: Throttle now (limits traffic while you resolve "
                            "the issue); Allow for %1 minutes (this flow only); "
                            "Always allow (asks for confirmation); Inspect application")
                 .arg(DataSaverNotifications::kAllowOnceTtlSeconds / 60);

    return boundedBlock(lines.join(QLatin1Char('\n')),
                        DataSaverNotifications::kMaxMessageChars);
}

} // namespace

namespace DataSaverNotifications {

// Out-of-class definition so the bound can be passed by reference (the test
// harness' checkEqual takes its arguments by const reference).
constexpr int NoticeLedger::kMaxEntries;

QString throttleActionToken() { return kThrottleToken; }
QString allowOnceActionToken() { return kAllowOnceToken; }
QString alwaysAllowActionToken() { return kAlwaysAllowToken; }
QString inspectActionToken() { return kInspectToken; }

QString actionLabel(const QString &token)
{
    if (token == kThrottleToken) return QStringLiteral("Throttle now");
    if (token == kAllowOnceToken)
        return QStringLiteral("Allow for %1 minutes")
            .arg(kAllowOnceTtlSeconds / 60);
    if (token == kAlwaysAllowToken) return QStringLiteral("Always allow");
    if (token == kInspectToken) return QStringLiteral("Inspect application");
    return QString();
}

bool shouldNotify(const PolicyDecision &decision)
{
    return decision.action == NetworkPolicy::Action::Throttle
           || decision.action == NetworkPolicy::Action::Block
           || decision.action == NetworkPolicy::Action::Notify;
}

QString notificationKey(const FlowObservation &observation,
                        const PolicyDecision &decision)
{
    const QString executable = RuleResolver::normalizeExecutable(
        observation.process.exeName.isEmpty() ? decision.target.executable
                                              : observation.process.exeName);
    QString subject = normalizeFlowDomain(
        observation.flow.domain.isEmpty() ? decision.evidence.domain
                                          : observation.flow.domain);
    if (subject.isEmpty())
        subject = bounded(observation.flow.flowId, 64);
    if (subject.isEmpty())
        subject = QStringLiteral("unknown");
    QString trigger = observation.trigger.activityEventId;
    if (trigger.isEmpty())
        trigger = decision.evidence.activityEventId;
    return QStringLiteral("datasaver:%1:%2:%3:%4")
        .arg(actionToken(decision.action),
             executable.isEmpty() ? QStringLiteral("unknown") : executable,
             subject,
             trigger.isEmpty() ? QStringLiteral("event") : bounded(trigger, 64));
}

bool canNameDomain(const PolicyDecision &decision)
{
    const QString token = decision.evidence.domainConfidence.trimmed().toLower();
    return token == QStringLiteral("confirmed")
           || token == QStringLiteral("strong_inference");
}

AppNotification forDecision(const DecisionNotice &notice)
{
    AppNotification notification;
    notification.key = notificationKey(notice.observation, notice.decision);
    notification.identityId = notice.decision.target.identityId.isEmpty()
                                  ? notice.observation.process.identityId
                                  : notice.decision.target.identityId;
    const QString executable = RuleResolver::normalizeExecutable(
        notice.observation.process.exeName.isEmpty()
            ? notice.decision.target.executable
            : notice.observation.process.exeName);
    if (!notification.identityId.isEmpty()) {
        notification.coalescingKey = QStringLiteral("datasaver:application:%1")
                                         .arg(notification.identityId);
    } else if (!executable.isEmpty()) {
        notification.coalescingKey = QStringLiteral("datasaver:executable:%1")
                                         .arg(executable);
    }
    const QString application = executableFor(notice);
    notification.title = bounded(titleFor(notice, application), kMaxTitleChars);
    notification.message = messageFor(notice);
    notification.priority = notice.status == EnforcementResult::Status::Failed
                                ? NotificationPriority::Critical
                                : (notice.decision.action == NetworkPolicy::Action::Throttle
                                           || notice.decision.action == NetworkPolicy::Action::Block
                                       ? NotificationPriority::Warning
                                       : NotificationPriority::Info);
    notification.route = NotificationRoute::TrayAndApp;
    notification.policyId = notice.enforcementPolicyId.isEmpty()
                                ? notice.decision.decisionId
                                : notice.enforcementPolicyId;
    notification.actions = QStringList() << throttleActionToken()
                                         << allowOnceActionToken()
                                         << alwaysAllowActionToken()
                                         << inspectActionToken();
    return notification;
}

QJsonObject eventPayload(const AppNotification &notification, int suppressedCount,
                         const DecisionNotice *evidence)
{
    QJsonObject payload;
    payload.insert(QStringLiteral("key"), notification.key);
    payload.insert(QStringLiteral("title"), notification.title);
    payload.insert(QStringLiteral("message"), notification.message);
    payload.insert(QStringLiteral("priority"),
                   notification.priority == NotificationPriority::Critical
                       ? QStringLiteral("critical")
                       : (notification.priority == NotificationPriority::Warning
                              ? QStringLiteral("warning")
                              : QStringLiteral("info")));
    payload.insert(QStringLiteral("actions"), QJsonArray::fromStringList(notification.actions));
    payload.insert(QStringLiteral("suppressedCount"), suppressedCount < 0 ? 0 : suppressedCount);
    // The page labels the Allow once control from the same window the notice
    // body and the tray use, so the duration is never duplicated as copy.
    payload.insert(QStringLiteral("allowOnceTtlMinutes"), kAllowOnceTtlSeconds / 60);
    if (!notification.identityId.isEmpty())
        payload.insert(QStringLiteral("identityId"), notification.identityId);
    if (!notification.policyId.isEmpty())
        payload.insert(QStringLiteral("policyId"), notification.policyId);
    // Reuse the Inspect summary rather than recomputing category, volume, peak,
    // rate, or domain naming here. The key is additive, so an older page ignores
    // it and still resolves the evidence through Inspect.
    if (evidence)
        payload.insert(QStringLiteral("evidence"), evidenceSummary(*evidence));
    return payload;
}

QString registerFirstDetected(const DecisionNotice &notice, const QDateTime &now,
                              QSettings *settings)
{
    QString identity = notice.decision.target.identityId.trimmed();
    if (identity.isEmpty()) identity = notice.observation.process.identityId.trimmed();
    const QString executable = executableFor(notice);
    const QString key = !identity.isEmpty()
                            ? QStringLiteral("id:") + identity.toLower()
                            : (!executable.isEmpty()
                                   ? QStringLiteral("exe:") + executable.toLower()
                                   : QString());
    if (key.isEmpty()) return QString();

    QSettings local;
    QSettings &store = settings ? *settings : local;
    store.beginGroup(kFirstDetectedGroup);
    QString stored = store.value(key).toString().trimmed();
    if (stored.isEmpty()) {
        const QDateTime stamp = (now.isValid() ? now : QDateTime::currentDateTimeUtc()).toUTC();
        stored = stamp.toString(Qt::ISODate);
        store.setValue(key, stored);
    }
    store.endGroup();
    store.sync();
    return stored;
}

QJsonObject evidenceSummary(const DecisionNotice &notice)
{
    QJsonObject summary;
    summary.insert(QStringLiteral("executable"), executableFor(notice));
    // The domain is named only under the same rule as the notice body.
    if (canNameDomain(notice.decision)) {
        const QString domain = domainFor(notice);
        if (!domain.isEmpty()) summary.insert(QStringLiteral("domain"), domain);
    }
    // The remote destination only: the local endpoint and executable path stay
    // out of the summary. A missing or malformed endpoint is simply omitted.
    QString remoteAddress;
    int remotePort = 0;
    if (splitRemoteEndpoint(notice.observation.flow.remoteEndpoint,
                            &remoteAddress, &remotePort)) {
        summary.insert(QStringLiteral("remoteAddress"), remoteAddress);
        summary.insert(QStringLiteral("remotePort"), remotePort);
    }
    const QString protocol = notice.observation.flow.protocol.trimmed();
    if (!protocol.isEmpty()) summary.insert(QStringLiteral("protocol"), protocol);
    if (!notice.firstDetectedAt.trimmed().isEmpty())
        summary.insert(QStringLiteral("firstDetectedAt"), notice.firstDetectedAt.trimmed());
    summary.insert(QStringLiteral("activityCategory"),
                   notice.observation.trigger.activityCategory.isEmpty()
                       ? notice.decision.evidence.activityCategory
                       : notice.observation.trigger.activityCategory);
    summary.insert(QStringLiteral("activityEventId"),
                   notice.observation.trigger.activityEventId.isEmpty()
                       ? notice.decision.evidence.activityEventId
                       : notice.observation.trigger.activityEventId);
    summary.insert(QStringLiteral("activityVolumeBytes"),
                   static_cast<qint64>(notice.decision.evidence.activityVolumeBytes));
    summary.insert(QStringLiteral("activityPeakBytesPerSecond"),
                   static_cast<qint64>(notice.decision.evidence.activityPeakBytesPerSecond));
    summary.insert(QStringLiteral("action"), actionToken(notice.decision.action));
    summary.insert(QStringLiteral("direction"), directionToken(notice.decision.direction));
    summary.insert(QStringLiteral("rateBitsPerSecond"),
                   static_cast<qint64>(notice.decision.rateBitsPerSecond));
    summary.insert(QStringLiteral("reason"), notice.decision.reasonShort);
    summary.insert(QStringLiteral("status"), statusToken(notice.status));
    if (!notice.enforcementMessage.isEmpty())
        summary.insert(QStringLiteral("enforcementMessage"), notice.enforcementMessage);
    if (!notice.enforcementChannels.isEmpty())
        summary.insert(QStringLiteral("enforcementChannels"), notice.enforcementChannels);
    summary.insert(QStringLiteral("policyId"), notice.enforcementPolicyId);
    summary.insert(QStringLiteral("identityId"),
                   notice.decision.target.identityId.isEmpty()
                       ? notice.observation.process.identityId
                       : notice.decision.target.identityId);
    summary.insert(QStringLiteral("decisionId"), notice.decision.decisionId);
    summary.insert(QStringLiteral("observationId"), notice.observation.observationId);
    summary.insert(QStringLiteral("flowId"), notice.observation.flow.flowId);
    QJsonArray steps;
    for (const QString &step : notice.decision.nextSteps)
        steps.append(step);
    summary.insert(QStringLiteral("nextSteps"), steps);
    return summary;
}

void NoticeLedger::retain(const QString &notificationKey, const DecisionNotice &notice)
{
    if (notificationKey.isEmpty())
        return;

    // A repeat of the same key replaces the evidence without growing the order
    // list, so the entry keeps its position and is evicted last.
    if (!m_evidence.contains(notificationKey))
        m_order.append(notificationKey);
    m_evidence.insert(notificationKey, notice);

    while (m_order.size() > kMaxEntries)
        m_evidence.remove(m_order.takeFirst());
}

bool NoticeLedger::evidence(const QString &notificationKey, DecisionNotice *notice) const
{
    if (notificationKey.isEmpty())
        return false;

    const auto found = m_evidence.constFind(notificationKey);
    if (found == m_evidence.constEnd())
        return false;

    if (notice)
        *notice = found.value();
    return true;
}

QString NoticeLedger::keyForDecision(const QString &decisionId) const
{
    if (decisionId.isEmpty())
        return QString();

    // Newest first, so two retained notices for the same decision cannot return
    // an older key.
    for (auto it = m_order.crbegin(); it != m_order.crend(); ++it) {
        const auto found = m_evidence.constFind(*it);
        if (found == m_evidence.constEnd())
            continue;
        if (found->decision.decisionId == decisionId)
            return *it;
    }
    return QString();
}

void NoticeLedger::forget(const QString &notificationKey)
{
    if (notificationKey.isEmpty())
        return;
    m_evidence.remove(notificationKey);
    m_order.removeAll(notificationKey);
}

void NoticeLedger::clear()
{
    m_evidence.clear();
    m_order.clear();
}

bool allowOnce(const FlowObservation &observation, const PolicyDecision &decision,
               SessionOverrideStore *store, const QDateTime &now,
               SessionOverride *created, QString *error)
{
    if (!store) {
        if (error) *error = QStringLiteral("no session override store");
        return false;
    }

    const QDateTime reference = now.isValid() ? now.toUTC() : QDateTime::currentDateTimeUtc();
    const QString executableKey = RuleResolver::normalizeExecutable(
        observation.process.exeName.isEmpty() ? decision.target.executable
                                              : observation.process.exeName);
    SessionOverride override;
    override.action = NetworkPolicy::Action::Allow;
    override.direction = NetworkDirection::Both;
    override.createdAt = reference;
    override.expiresAt = reference.addSecs(kAllowOnceTtlSeconds);

    const QString flowId = observation.flow.flowId;
    if (isFlowIdentifier(flowId, QStringLiteral("flow_"))) {
        override.scope = SessionScope::Flow;
        override.flowId = flowId;
    } else {
        override.scope = SessionScope::ExecutableDomain;
        override.executable = executableKey;
        if (override.executable.isEmpty()) {
            if (error) *error = QStringLiteral("the observation has no executable identity");
            return false;
        }
        DecisionNotice lookup;
        lookup.observation = observation;
        lookup.decision = decision;
        const QString pattern = domainFor(lookup);
        override.domainPattern = pattern.isEmpty() ? QStringLiteral("*") : pattern;
    }

    // The latest chosen state wins: replace a matching Allow override so its
    // window refreshes, and drop an application-wide Throttle override that
    // would otherwise sit at the same tier.
    const QList<SessionOverride> existing = store->all();
    for (const SessionOverride &present : existing) {
        if (present.action == NetworkPolicy::Action::Throttle
            && present.scope != SessionScope::Flow
            && RuleResolver::normalizeExecutable(present.executable) == executableKey) {
            store->remove(present.id);
            continue;
        }
        if (present.action != NetworkPolicy::Action::Allow) continue;
        const bool sameTarget =
            override.scope == SessionScope::Flow
                ? (present.scope == SessionScope::Flow
                   && present.flowId == override.flowId)
                : (present.scope != SessionScope::Flow
                   && RuleResolver::normalizeExecutable(present.executable) == executableKey
                   && RuleResolver::normalizeDomainPattern(present.domainPattern)
                          == RuleResolver::normalizeDomainPattern(override.domainPattern));
        if (sameTarget) store->remove(present.id);
    }

    if (!store->add(override, error))
        return false;
    if (created) *created = override;
    return true;
}

bool throttleNow(const FlowObservation &observation, const PolicyDecision &decision,
                 SessionOverrideStore *store, const QDateTime &now,
                 SessionOverride *created, QString *error)
{
    if (!store) {
        if (error) *error = QStringLiteral("no session override store");
        return false;
    }

    const QDateTime reference = now.isValid() ? now.toUTC() : QDateTime::currentDateTimeUtc();
    const QString executableKey = RuleResolver::normalizeExecutable(
        observation.process.exeName.isEmpty() ? decision.target.executable
                                              : observation.process.exeName);
    if (executableKey.isEmpty()) {
        if (error) *error = QStringLiteral("the observation has no executable identity");
        return false;
    }

    // Application-wide (`*`), so an Allow Once override stays more specific and
    // a pinned Allow rule still wins. Any earlier Allow or Throttle session
    // override for this application is replaced by the newly chosen state.
    const QList<SessionOverride> existing = store->all();
    for (const SessionOverride &present : existing) {
        const bool sameApplication =
            (present.scope == SessionScope::Flow
             && !observation.flow.flowId.isEmpty()
             && present.flowId == observation.flow.flowId)
            || (present.scope != SessionScope::Flow
                && RuleResolver::normalizeExecutable(present.executable) == executableKey);
        if (!sameApplication) continue;
        if (present.action == NetworkPolicy::Action::Allow
            || present.action == NetworkPolicy::Action::Throttle)
            store->remove(present.id);
    }

    SessionOverride override;
    override.action = NetworkPolicy::Action::Throttle;
    override.direction = NetworkDirection::Both;
    override.createdAt = reference;
    override.expiresAt = QDateTime();
    override.scope = SessionScope::ExecutableDomain;
    override.executable = executableKey;
    override.domainPattern = QStringLiteral("*");
    override.rateBitsPerSecond = DataSaverDecision::kGentleThrottleBitsPerSecond;

    if (!store->add(override, error))
        return false;
    if (created) *created = override;
    return true;
}

bool alwaysAllow(const FlowObservation &observation, const PolicyDecision &decision,
                 bool confirmed, const QDateTime &now, PinnedRule *created,
                 QString *error)
{
    const QDateTime reference = now.isValid() ? now.toUTC() : QDateTime::currentDateTimeUtc();

    PinnedRule rule;
    rule.action = NetworkPolicy::Action::Allow;
    rule.direction = NetworkDirection::Both;
    rule.createdAt = reference;
    rule.executable = RuleResolver::normalizeExecutable(
        observation.process.exeName.isEmpty() ? decision.target.executable
                                              : observation.process.exeName);
    if (rule.executable.isEmpty()) {
        if (error) *error = QStringLiteral("the observation has no executable identity");
        return false;
    }
    DecisionNotice lookup;
    lookup.observation = observation;
    lookup.decision = decision;
    const QString domain = domainFor(lookup);
    rule.domainPattern = domain.isEmpty() ? QStringLiteral("*") : domain;
    rule.description = bounded(
        QStringLiteral("Always allow %1 from a Data Saver notice").arg(rule.executable),
        160);

    if (!PinnedRuleStore::add(rule, confirmed, error))
        return false;
    if (created) *created = rule;
    return true;
}

bool applyAllowOnce(NoticeLedger *ledger, const QString &notificationKey,
                    SessionOverrideStore *store, const QDateTime &now,
                    QString *actionToken, QString *appliedId, QString *error)
{
    if (!ledger) {
        if (error) *error = QStringLiteral("no retained notice ledger");
        return false;
    }

    DecisionNotice notice;
    if (!ledger->evidence(notificationKey, &notice)) {
        if (error) *error = QStringLiteral("the notice is no longer available");
        return false;
    }

    SessionOverride created;
    if (!allowOnce(notice.observation, notice.decision, store, now, &created, error))
        return false;

    if (actionToken) *actionToken = allowOnceActionToken();
    if (appliedId) *appliedId = created.id;
    // The evidence stays in the ledger so another state can still be chosen for
    // this notice until retention evicts it or the surface dismisses it.
    return true;
}

bool applyAlwaysAllow(NoticeLedger *ledger, const QString &notificationKey,
                      bool confirmed, const QDateTime &now,
                      QString *actionToken, QString *appliedId, QString *error)
{
    if (!ledger) {
        if (error) *error = QStringLiteral("no retained notice ledger");
        return false;
    }

    DecisionNotice notice;
    if (!ledger->evidence(notificationKey, &notice)) {
        if (error) *error = QStringLiteral("the notice is no longer available");
        return false;
    }

    PinnedRule created;
    if (!alwaysAllow(notice.observation, notice.decision, confirmed, now, &created, error))
        return false;

    if (actionToken) *actionToken = alwaysAllowActionToken();
    if (appliedId) *appliedId = created.id;
    return true;
}

bool applyThrottle(NoticeLedger *ledger, const QString &notificationKey,
                   SessionOverrideStore *store, const QDateTime &now,
                   QString *actionToken, QString *appliedId, QString *error)
{
    if (!ledger) {
        if (error) *error = QStringLiteral("no retained notice ledger");
        return false;
    }

    DecisionNotice notice;
    if (!ledger->evidence(notificationKey, &notice)) {
        if (error) *error = QStringLiteral("the notice is no longer available");
        return false;
    }

    SessionOverride created;
    if (!throttleNow(notice.observation, notice.decision, store, now, &created, error))
        return false;

    if (actionToken) *actionToken = throttleActionToken();
    if (appliedId) *appliedId = created.id;
    return true;
}

} // namespace DataSaverNotifications
