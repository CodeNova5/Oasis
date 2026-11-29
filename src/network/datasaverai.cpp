/**
 * @file    datasaverai.cpp
 * @brief   Optional, asynchronous AI classification for Data Saver (DS-013).
 * @author  Oasis
 */
#include "datasaverai.h"

#include <QFileInfo>
#include <QFutureWatcher>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QtConcurrent/QtConcurrentRun>

#include <cmath>

#include "attribution/attributionprivacy.h"

namespace {

constexpr quint64 kGentleRate = DataSaverDecision::kGentleThrottleBitsPerSecond;

QString boundedText(QString text, int limit)
{
    return text.simplified().left(limit);
}

bool fail(QString *error, const QString &message)
{
    if (error) *error = message;
    return false;
}

QString actionToken(NetworkPolicy::Action action)
{
    switch (action) {
    case NetworkPolicy::Action::Allow: return QStringLiteral("allow");
    case NetworkPolicy::Action::Notify: return QStringLiteral("notify");
    case NetworkPolicy::Action::Throttle: return QStringLiteral("throttle");
    case NetworkPolicy::Action::Block: return QStringLiteral("block");
    case NetworkPolicy::Action::Ask:
    case NetworkPolicy::Action::Schedule:
    case NetworkPolicy::Action::NoAction:
        break;
    }
    return QStringLiteral("notify");
}

bool actionFromToken(const QString &text, NetworkPolicy::Action *action,
                     bool *continueAfterNotify)
{
    const QString token = text.trimmed().toLower();
    bool continuation = false;
    NetworkPolicy::Action parsed = NetworkPolicy::Action::NoAction;
    if (token == QStringLiteral("allow")) {
        parsed = NetworkPolicy::Action::Allow;
    } else if (token == QStringLiteral("notify")) {
        parsed = NetworkPolicy::Action::Notify;
    } else if (token == QStringLiteral("notify_then_continue")) {
        parsed = NetworkPolicy::Action::Notify;
        continuation = true;
    } else if (token == QStringLiteral("throttle")) {
        parsed = NetworkPolicy::Action::Throttle;
    } else {
        return false;
    }
    if (action) *action = parsed;
    if (continueAfterNotify) *continueAfterNotify = continuation;
    return true;
}

bool readUnsigned(const QJsonValue &value, quint64 *number)
{
    if (!value.isDouble()) return false;
    const double raw = value.toDouble();
    if (raw < 0.0 || !std::isfinite(raw)) return false;
    *number = static_cast<quint64>(raw);
    return true;
}

QStringList allowedCandidateFields()
{
    return {QStringLiteral("schemaVersion"), QStringLiteral("action"),
            QStringLiteral("continueAfterNotify"), QStringLiteral("scope"),
            QStringLiteral("direction"), QStringLiteral("throttle"),
            QStringLiteral("confidence"), QStringLiteral("classification"),
            QStringLiteral("reasonShort"), QStringLiteral("nextSteps")};
}

/// True when the text is a JSON object at all. Used to tell a non-JSON answer
/// from a policy-shaped one only for the rejection token; both are refused.
bool isJsonObject(const QByteArray &text)
{
    return QJsonDocument::fromJson(text).isObject();
}

AiClassificationOutcome outcomeForFailure(AiFailure failure)
{
    switch (failure) {
    case AiFailure::None:                return AiClassificationOutcome::Accepted;
    case AiFailure::Disabled:            return AiClassificationOutcome::ProviderDisabled;
    case AiFailure::NotConfigured:       return AiClassificationOutcome::NotConfigured;
    case AiFailure::UnsupportedEndpoint: return AiClassificationOutcome::Unavailable;
    case AiFailure::RequestTooLarge:     return AiClassificationOutcome::TooLarge;
    case AiFailure::NoProvider:          return AiClassificationOutcome::Unavailable;
    case AiFailure::Timeout:             return AiClassificationOutcome::Timeout;
    case AiFailure::Network:             return AiClassificationOutcome::NetworkFailure;
    case AiFailure::HttpError:           return AiClassificationOutcome::HttpFailure;
    case AiFailure::MalformedResponse:   return AiClassificationOutcome::MalformedResponse;
    case AiFailure::EmptyResponse:       return AiClassificationOutcome::MalformedResponse;
    }
    return AiClassificationOutcome::Unavailable;
}

} // namespace

QStringList aiDecisionForbiddenFields()
{
    return {QStringLiteral("origin"), QStringLiteral("tier"),
            QStringLiteral("decisionId"), QStringLiteral("observationId"),
            QStringLiteral("policyId"), QStringLiteral("enforcement"),
            QStringLiteral("target"), QStringLiteral("conflict"),
            QStringLiteral("createdAt"), QStringLiteral("evidenceSummary")};
}

QString aiClassificationOutcomeToken(AiClassificationOutcome outcome)
{
    switch (outcome) {
    case AiClassificationOutcome::Accepted:         return QStringLiteral("accepted");
    case AiClassificationOutcome::OptedOut:          return QStringLiteral("opted-out");
    case AiClassificationOutcome::NotEnforcing:      return QStringLiteral("not-enforcing");
    case AiClassificationOutcome::KnownActivity:     return QStringLiteral("known-activity");
    case AiClassificationOutcome::QueueFull:         return QStringLiteral("queue-full");
    case AiClassificationOutcome::Unavailable:       return QStringLiteral("unavailable");
    case AiClassificationOutcome::ProviderDisabled:  return QStringLiteral("provider-disabled");
    case AiClassificationOutcome::NotConfigured:     return QStringLiteral("not-configured");
    case AiClassificationOutcome::Timeout:           return QStringLiteral("timeout");
    case AiClassificationOutcome::NetworkFailure:    return QStringLiteral("network-failure");
    case AiClassificationOutcome::HttpFailure:       return QStringLiteral("http-failure");
    case AiClassificationOutcome::MalformedResponse: return QStringLiteral("malformed-response");
    case AiClassificationOutcome::UnsafeDecision:    return QStringLiteral("unsafe-decision");
    case AiClassificationOutcome::TooLarge:          return QStringLiteral("too-large");
    case AiClassificationOutcome::Stale:             return QStringLiteral("stale");
    case AiClassificationOutcome::Cancelled:         return QStringLiteral("cancelled");
    }
    return QStringLiteral("unavailable");
}

QString aiClassificationOutcomeMessage(AiClassificationOutcome outcome)
{
    switch (outcome) {
    case AiClassificationOutcome::Accepted:
        return QStringLiteral("The provider returned a validated recommendation.");
    case AiClassificationOutcome::OptedOut:
        return QStringLiteral("AI classification is turned off.");
    case AiClassificationOutcome::NotEnforcing:
        return QStringLiteral("Data Saver is off, so no classification was queued.");
    case AiClassificationOutcome::KnownActivity:
        return QStringLiteral("Local evidence already decided this activity.");
    case AiClassificationOutcome::QueueFull:
        return QStringLiteral("The classification queue is full; the local decision stands.");
    case AiClassificationOutcome::Unavailable:
        return QStringLiteral("No usable AI provider is configured.");
    case AiClassificationOutcome::ProviderDisabled:
        return QStringLiteral("The AI provider is disabled.");
    case AiClassificationOutcome::NotConfigured:
        return QStringLiteral("The AI provider is missing its endpoint, model, or key.");
    case AiClassificationOutcome::Timeout:
        return QStringLiteral("The AI provider did not answer in time.");
    case AiClassificationOutcome::NetworkFailure:
        return QStringLiteral("The AI provider could not be reached.");
    case AiClassificationOutcome::HttpFailure:
        return QStringLiteral("The AI provider returned an error response.");
    case AiClassificationOutcome::MalformedResponse:
        return QStringLiteral("The AI provider did not return one JSON object.");
    case AiClassificationOutcome::UnsafeDecision:
        return QStringLiteral("The AI recommendation failed local validation.");
    case AiClassificationOutcome::TooLarge:
        return QStringLiteral("The AI response or request exceeded its size limit.");
    case AiClassificationOutcome::Stale:
        return QStringLiteral("The evidence changed before the answer arrived.");
    case AiClassificationOutcome::Cancelled:
        return QStringLiteral("The classification request was cancelled.");
    }
    return QString();
}

bool parseAiDecisionCandidate(const QByteArray &text, AiDecisionCandidate *candidate,
                              QString *error)
{
    if (!candidate)
        return fail(error, QStringLiteral("no candidate destination"));
    if (text.size() > DataSaverAi::kMaxResponseBytes) {
        return fail(error, QStringLiteral("the AI response is larger than %1 bytes")
                               .arg(DataSaverAi::kMaxResponseBytes));
    }

    QJsonParseError parseError;
    const QJsonDocument document = QJsonDocument::fromJson(text, &parseError);
    if (!document.isObject()) {
        return fail(error, QStringLiteral("the AI response is not one JSON object"));
    }
    const QJsonObject object = document.object();

    const QStringList allowed = allowedCandidateFields();
    const QStringList forbidden = aiDecisionForbiddenFields();
    for (const QString &key : object.keys()) {
        if (allowed.contains(key)) continue;
        if (forbidden.contains(key)) {
            return fail(error,
                        QStringLiteral("the AI response tries to set %1, which is assigned locally")
                            .arg(key));
        }
        return fail(error, QStringLiteral("the AI response has an unknown field %1").arg(key));
    }

    if (object.contains(QStringLiteral("schemaVersion"))) {
        const QJsonValue version = object.value(QStringLiteral("schemaVersion"));
        if (!version.isDouble())
            return fail(error, QStringLiteral("the AI response schema version is not a number"));
        const int number = version.toInt();
        if (number < 1)
            return fail(error, QStringLiteral("the AI response has an invalid schema version"));
        if (number > DataSaverAi::kSchemaVersion) {
            return fail(error, QStringLiteral("the AI response uses newer schema version %1")
                                   .arg(number));
        }
    }

    AiDecisionCandidate parsed;

    const QJsonValue actionValue = object.value(QStringLiteral("action"));
    if (!actionValue.isString())
        return fail(error, QStringLiteral("the AI response is missing action"));
    const QString actionText = actionValue.toString().trimmed().toLower();
    if (actionText == QStringLiteral("block")) {
        // §4.4: a hard block is reserved for pinned and profile rules.
        return fail(error, QStringLiteral("AI cannot recommend a hard block"));
    }
    if (!actionFromToken(actionText, &parsed.action, &parsed.continueAfterNotify))
        return fail(error, QStringLiteral("the AI response has an unknown action"));

    if (object.contains(QStringLiteral("continueAfterNotify"))) {
        const QJsonValue continuation = object.value(QStringLiteral("continueAfterNotify"));
        if (!continuation.isBool())
            return fail(error, QStringLiteral("continueAfterNotify is not a boolean"));
        if (parsed.action != NetworkPolicy::Action::Notify)
            return fail(error, QStringLiteral("only a notice may continue after notify"));
        if (continuation.toBool() != parsed.continueAfterNotify) {
            return fail(error,
                        QStringLiteral("the AI response's action and continueAfterNotify disagree"));
        }
    }

    if (object.contains(QStringLiteral("scope"))) {
        const QJsonValue scopeValue = object.value(QStringLiteral("scope"));
        if (!scopeValue.isString())
            return fail(error, QStringLiteral("the AI response's scope is not a string"));
        if (!decisionScopeFromToken(scopeValue.toString(), &parsed.scope))
            return fail(error, QStringLiteral("the AI response has an unknown scope"));
    }

    if (object.contains(QStringLiteral("direction"))) {
        const QJsonValue directionValue = object.value(QStringLiteral("direction"));
        const QString token = directionValue.toString().trimmed().toLower();
        if (token == QStringLiteral("download")) {
            parsed.direction = NetworkDirection::Download;
        } else if (token == QStringLiteral("upload")) {
            parsed.direction = NetworkDirection::Upload;
        } else if (token == QStringLiteral("both")) {
            parsed.direction = NetworkDirection::Both;
        } else {
            return fail(error, QStringLiteral("the AI response has an unknown direction"));
        }
    }

    const QJsonValue confidenceValue = object.value(QStringLiteral("confidence"));
    if (!confidenceValue.isDouble())
        return fail(error, QStringLiteral("the AI response is missing confidence"));
    parsed.confidence = confidenceValue.toDouble();
    if (parsed.confidence < 0.0 || parsed.confidence > 1.0
        || !std::isfinite(parsed.confidence)) {
        return fail(error, QStringLiteral("the AI response confidence is outside 0.0-1.0"));
    }

    const QJsonValue classificationValue = object.value(QStringLiteral("classification"));
    if (!classificationValue.isString())
        return fail(error, QStringLiteral("the AI response is missing classification"));
    if (!signatureClassificationFromToken(classificationValue.toString(),
                                          &parsed.classification)) {
        return fail(error, QStringLiteral("the AI response has an unknown classification"));
    }

    if (object.contains(QStringLiteral("throttle"))) {
        if (parsed.action != NetworkPolicy::Action::Throttle) {
            return fail(error,
                        QStringLiteral("a non-throttle AI response carries a throttle block"));
        }
        const QJsonValue throttleValue = object.value(QStringLiteral("throttle"));
        if (!throttleValue.isObject())
            return fail(error, QStringLiteral("the AI response's throttle block is not an object"));
        const QJsonObject throttle = throttleValue.toObject();
        for (const QString &key : throttle.keys()) {
            if (key != QStringLiteral("rxBitsPerSecond")
                && key != QStringLiteral("txBitsPerSecond")
                && key != QStringLiteral("until")) {
                return fail(error, QStringLiteral("the AI throttle block has an unknown field %1")
                                       .arg(key));
            }
        }
        // Both directions are optional; an omitted one is zero, which the
        // contract's "at least one non-zero" rule then checks below.
        quint64 rx = 0;
        quint64 tx = 0;
        const QJsonValue rxValue = throttle.value(QStringLiteral("rxBitsPerSecond"));
        const QJsonValue txValue = throttle.value(QStringLiteral("txBitsPerSecond"));
        if ((!rxValue.isUndefined() && !readUnsigned(rxValue, &rx))
            || (!txValue.isUndefined() && !readUnsigned(txValue, &tx))) {
            return fail(error,
                        QStringLiteral("the AI throttle rates are not non-negative integers"));
        }
        if (rx > 0 && tx > 0 && rx != tx) {
            return fail(error,
                        QStringLiteral("the AI throttle asks for different RX and TX rates"));
        }
        const quint64 rate = rx > 0 ? rx : tx;
        if (rate == 0)
            return fail(error, QStringLiteral("the AI throttle has no rate"));
        if (rate < kGentleRate) {
            return fail(error, QStringLiteral("an AI throttle below 50 KiB/s is a de facto block"));
        }
        // §4.2: a higher automatic rate is capped rather than refused.
        parsed.rateBitsPerSecond = qMin<quint64>(rate, kGentleRate);
        if (throttle.contains(QStringLiteral("until"))) {
            ThrottleUntil until = ThrottleUntil::MilestoneNext;
            if (!throttleUntilFromToken(throttle.value(QStringLiteral("until")).toString(),
                                        &until)) {
                return fail(error, QStringLiteral("the AI throttle has an unknown until value"));
            }
        }
    } else if (parsed.action == NetworkPolicy::Action::Throttle) {
        return fail(error, QStringLiteral("the AI throttle response has no throttle block"));
    }

    if (parsed.action == NetworkPolicy::Action::Throttle
        && parsed.confidence + 1e-9 < 0.70) {
        return fail(error, QStringLiteral("an AI throttle needs confidence of at least 0.70"));
    }

    const QJsonValue reasonValue = object.value(QStringLiteral("reasonShort"));
    if (!reasonValue.isString() || reasonValue.toString().trimmed().isEmpty())
        return fail(error, QStringLiteral("the AI response is missing reasonShort"));
    parsed.reason = boundedText(reasonValue.toString(), DataSaverAi::kMaxReasonLength);

    if (object.contains(QStringLiteral("nextSteps"))) {
        const QJsonValue stepsValue = object.value(QStringLiteral("nextSteps"));
        if (!stepsValue.isArray())
            return fail(error, QStringLiteral("the AI response's nextSteps is not an array"));
        const QJsonArray steps = stepsValue.toArray();
        if (steps.size() > DataSaverAi::kMaxNextSteps) {
            return fail(error, QStringLiteral("the AI response has too many nextSteps entries"));
        }
        for (const QJsonValue &step : steps) {
            if (!step.isString())
                return fail(error, QStringLiteral("an AI nextSteps entry is not a string"));
            const QString text = boundedText(step.toString(),
                                             DataSaverAi::kMaxNextStepLength);
            if (text.isEmpty())
                return fail(error, QStringLiteral("an AI nextSteps entry is empty"));
            parsed.nextSteps.append(text);
        }
    }

    *candidate = parsed;
    return true;
}

bool isUnknownActivity(const SignatureResult &signature)
{
    return signature.profileRuleId.isEmpty()
           && (!signature.matched
               || signature.classification == SignatureClassification::Unknown);
}

QString aiClassificationSystemPrompt()
{
    return QStringLiteral(
        "You classify one redacted network observation for a Windows bandwidth "
        "manager. Reply with exactly one JSON object and nothing else: no prose, "
        "no Markdown, no code fences. Use only these keys. "
        "\"action\": \"allow\", \"notify\", \"notify_then_continue\", or \"throttle\". "
        "\"confidence\": a number from 0 to 1. "
        "\"classification\": \"app_update\", \"extension_update\", "
        "\"package_install\", \"ai_inference\", \"media_stream\", \"telemetry\", "
        "\"policy_action\", or \"unknown\". "
        "\"reasonShort\": one sentence of at most 200 characters. "
        "\"nextSteps\": an array of at most five short strings. "
        "\"scope\": \"executable\", the only accepted scope. "
        "\"direction\": \"download\", \"upload\", or \"both\". "
        "\"continueAfterNotify\": a boolean, only with notify_then_continue. "
        "\"throttle\": only when action is throttle: an object with "
        "\"rxBitsPerSecond\" and/or \"txBitsPerSecond\" in bits per second, at "
        "least 409600, and an optional \"until\" of \"milestone_next\". "
        "Never include origin, tier, decisionId, observationId, target, policyId, "
        "enforcement, conflict, createdAt, or evidenceSummary; the application "
        "assigns those. Never recommend a block: only a pinned or profile rule may "
        "block. Do not invent hosts, addresses, rules, or evidence the record does "
        "not contain, and do not claim that anything was applied.");
}

bool aiContextForRequest(const AiClassificationRequest &request,
                         const QDateTime &now, AiContext *context)
{
    if (!context) return false;
    const FlowObservation &observation = request.input.signature.observation;

    AiContext out;
    out.executableName = QFileInfo(observation.process.exeName).fileName().toLower();
    if (out.executableName.isEmpty()) return false;

    out.identityId = observation.process.identityId;
    out.displayName = observation.process.exeName;
    out.categoryToken = signatureClassificationToken(request.signature.classification);
    out.confidenceToken = QString::number(request.signature.confidence, 'f', 2);
    out.confidenceIsCertain = request.signature.confidence + 1e-9 >= 0.85;
    out.matchedRuleIds = request.signature.matchedSignatureIds;
    for (const QString &line : request.signature.evidence) {
        const QString redacted = AttributionPrivacy::redactDestinationText(line);
        if (!redacted.trimmed().isEmpty()) out.evidence.append(redacted);
    }
    out.bytesPerSecond = observation.metrics.rateRxBitsPerSecond;
    out.foreground = observation.process.foregroundState == FlowForegroundState::ForegroundActive;
    out.destination = AttributionPrivacy::redactDestination(observation.flow.domain);
    out.recommendedAction = actionToken(request.signature.action);
    out.suggestedRateBitsPerSecond = request.signature.rateBitsPerSecond;
    out.policyScope = request.signature.scope;
    out.generatedAt = now.isValid() ? now.toUTC() : QDateTime::currentDateTimeUtc();
    *context = out;
    return true;
}

PolicyDecision buildAiDecision(const AiDecisionCandidate &candidate,
                               const ResolverInput &input,
                               const SignatureResult &signature,
                               const QDateTime &now,
                               QStringList *notes)
{
    const FlowObservation &observation = input.signature.observation;

    PolicyDecision decision = decisionBaseFor(observation, DecisionOrigin::Ai, now,
                                              QStringLiteral("ai_classification"));
    decision.action = candidate.action;
    decision.continueAfterNotify =
        candidate.action == NetworkPolicy::Action::Notify ? candidate.continueAfterNotify : false;
    // Enforcement is keyed by executable path, so a provider cannot widen or
    // narrow the scope; §4.4.5 applies the same normalisation to every tier.
    decision.scope = DecisionScope::Executable;
    decision.direction = candidate.action == NetworkPolicy::Action::Throttle
                             ? NetworkDirection::Download
                             : candidate.direction;
    decision.rateBitsPerSecond =
        candidate.action == NetworkPolicy::Action::Throttle ? candidate.rateBitsPerSecond : 0;
    decision.confidence = candidate.confidence;
    decision.classification = candidate.classification;
    decision.reasonShort = boundedText(candidate.reason, DataSaverAi::kMaxReasonLength);
    if (decision.reasonShort.isEmpty())
        decision.reasonShort = QStringLiteral("The optional AI classifier returned this outcome.");
    decision.nextSteps = candidate.nextSteps;
    if (decision.nextSteps.isEmpty())
        decision.nextSteps << QStringLiteral("Review the activity or create a rule to change it.");

    if (decision.action == NetworkPolicy::Action::Throttle
        && !input.gentleThrottleAvailable) {
        decision.action = NetworkPolicy::Action::Notify;
        decision.continueAfterNotify = true;
        decision.rateBitsPerSecond = 0;
        if (notes) notes->append(QStringLiteral("no throttle channel is available"));
    }

    applyAutomaticGuards(&decision, input, signature, notes);
    return decision;
}

AiClassificationOutcome acceptAiResponse(const AiClassificationRequest &request,
                                         const AiProviderResponse &response,
                                         const QDateTime &now,
                                         PolicyDecision *decision, QString *detail)
{
    auto refuse = [detail](AiClassificationOutcome outcome, const QString &why) {
        if (detail) *detail = boundedText(why, DataSaverAi::kMaxReasonLength);
        return outcome;
    };

    const QDateTime reference = now.isValid() ? now.toUTC() : QDateTime::currentDateTimeUtc();
    if (request.queuedAt.isValid()
        && request.queuedAt.secsTo(reference) > DataSaverAi::kStaleEvidenceSeconds) {
        return refuse(AiClassificationOutcome::Stale,
                      QStringLiteral("the queued evidence is older than %1 minutes")
                          .arg(DataSaverAi::kStaleEvidenceSeconds / 60));
    }

    if (!response.ok) {
        return refuse(outcomeForFailure(response.failure),
                      response.detail.isEmpty() ? aiFailureMessage(response.failure)
                                               : response.detail);
    }

    const QByteArray text = response.text.toUtf8();
    if (text.size() > DataSaverAi::kMaxResponseBytes) {
        return refuse(AiClassificationOutcome::TooLarge,
                      QStringLiteral("the AI response is larger than %1 bytes")
                          .arg(DataSaverAi::kMaxResponseBytes));
    }
    if (!isJsonObject(text)) {
        return refuse(AiClassificationOutcome::MalformedResponse,
                      QStringLiteral("the AI response is not one JSON object"));
    }

    AiDecisionCandidate candidate;
    QString parseError;
    if (!parseAiDecisionCandidate(text, &candidate, &parseError)) {
        return refuse(AiClassificationOutcome::UnsafeDecision, parseError);
    }

    PolicyDecision built = buildAiDecision(candidate, request.input, request.signature, reference);
    QString validationError;
    if (!built.validate(&validationError)) {
        return refuse(AiClassificationOutcome::UnsafeDecision, validationError);
    }

    if (decision) *decision = built;
    return AiClassificationOutcome::Accepted;
}

// ─── Asynchronous queue ────────────────────────────────────────────────────

DataSaverAiClassifier::DataSaverAiClassifier(QObject *parent)
    : QObject(parent)
{
}

void DataSaverAiClassifier::setAssistant(AiAssistant *assistant)
{
    m_assistant = assistant;
    if (m_assistant) m_optIn = m_assistant->settings().enabled;
}

void DataSaverAiClassifier::setCache(DecisionCache *cache, const CacheContext &context)
{
    m_cache = cache;
    m_cacheContext = context;
}

void DataSaverAiClassifier::setOptIn(bool optIn)
{
    m_optIn = optIn;
    if (!m_optIn) cancelAll();
}

bool DataSaverAiClassifier::enqueue(const AiClassificationRequest &request,
                                    AiClassificationOutcome *outcome)
{
    auto refuse = [outcome](AiClassificationOutcome value) {
        if (outcome) *outcome = value;
        return false;
    };

    if (!m_optIn) return refuse(AiClassificationOutcome::OptedOut);
    if (request.input.mode != DataSaverMode::Mode::Enforce)
        return refuse(AiClassificationOutcome::NotEnforcing);
    if (request.hasHigherTierWinner || !isUnknownActivity(request.signature))
        return refuse(AiClassificationOutcome::KnownActivity);
    if (!m_assistant || !m_assistant->provider()
        || !m_assistant->settings().isUsable()) {
        return refuse(AiClassificationOutcome::Unavailable);
    }
    if (m_pending.size() + m_running.size() >= DataSaverAi::kMaxQueued)
        return refuse(AiClassificationOutcome::QueueFull);

    // New evidence for the same observation supersedes an older request; the
    // worker result for the old one is dropped when it arrives.
    cancel(request.observationId);

    AiClassificationRequest stored = request;
    stored.observationId = stored.observationId.trimmed();
    if (stored.observationId.isEmpty())
        stored.observationId = stored.input.signature.observation.observationId;
    if (!stored.queuedAt.isValid())
        stored.queuedAt = QDateTime::currentDateTimeUtc();

    m_pending.insert(stored.observationId, stored);
    m_order.append(stored.observationId);
    startNext();

    if (outcome) *outcome = AiClassificationOutcome::Accepted;
    return true;
}

void DataSaverAiClassifier::cancel(const QString &observationId)
{
    m_order.removeAll(observationId);
    m_pending.remove(observationId);
    // A running worker is not interrupted. It keeps its slot until the result
    // arrives; `finish` then drops the result and starts the next request.
    m_running.remove(observationId);
}

void DataSaverAiClassifier::cancelAll()
{
    m_order.clear();
    m_pending.clear();
    // A running worker is not interrupted; its result is discarded because the
    // request is gone from `m_running`.
    m_running.clear();
}

void DataSaverAiClassifier::startNext()
{
    while (m_running.size() < DataSaverAi::kMaxInFlight && !m_order.isEmpty()) {
        const QString observationId = m_order.takeFirst();
        if (!m_pending.contains(observationId)) continue;
        const AiClassificationRequest request = m_pending.take(observationId);

        AiContext context;
        const QDateTime now = QDateTime::currentDateTimeUtc();
        if (!aiContextForRequest(request, now, &context)) {
            emit classificationRejected(
                observationId,
                aiClassificationOutcomeToken(AiClassificationOutcome::Unavailable));
            continue;
        }

        AiProvider *provider = m_assistant ? m_assistant->provider() : nullptr;
        const AiProviderSettings settings =
            m_assistant ? m_assistant->settings() : AiProviderSettings();
        m_running.insert(observationId, request);

        auto *watcher = new QFutureWatcher<AiProviderResponse>(this);
        connect(watcher, &QFutureWatcher<AiProviderResponse>::finished, this,
                [this, watcher, observationId]() {
                    const AiProviderResponse response = watcher->result();
                    watcher->deleteLater();
                    finish(observationId, response);
                });
        watcher->setFuture(QtConcurrent::run([provider, settings, context]() {
            AiProviderResponse response;
            if (!provider) {
                response.failure = AiFailure::NoProvider;
                response.detail = aiFailureMessage(AiFailure::NoProvider);
                return response;
            }
            return provider->answerWithInstructions(
                context.boundedJson(), settings, aiClassificationSystemPrompt());
        }));
    }
}

void DataSaverAiClassifier::finish(const QString &observationId,
                                   const AiProviderResponse &response)
{
    auto it = m_running.find(observationId);
    if (it == m_running.end()) {
        // Cancelled or superseded while the worker was running.
        startNext();
        return;
    }
    const AiClassificationRequest request = *it;
    m_running.erase(it);

    const QDateTime now = QDateTime::currentDateTimeUtc();
    PolicyDecision decision;
    QString detail;
    const AiClassificationOutcome outcome =
        acceptAiResponse(request, response, now, &decision, &detail);

    if (outcome == AiClassificationOutcome::Accepted) {
        if (m_cache) {
            // A cache write failure is only a miss for later evaluations; the
            // decision is still delivered to the caller.
            QString cacheError;
            m_cache->insert(request.input.signature.observation, m_cacheContext,
                            decision, QString(), now, &cacheError);
        }
        emit classificationAccepted(observationId, decision);
    } else {
        emit classificationRejected(observationId,
                                    aiClassificationOutcomeToken(outcome));
    }
    startNext();
}
