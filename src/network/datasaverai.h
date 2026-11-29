/**
 * @file    datasaverai.h
 * @brief   Optional, asynchronous AI classification for Data Saver (DS-013).
 *
 * The local path always decides first. Only when the resolver fell through to
 * the tier-5 fallback, Data Saver is enforcing, and the user opted in is one
 * bounded request queued. The request never waits on the provider: the
 * fallback is already applied and audited before any work leaves the process.
 *
 * A provider returns one JSON object that recommends an outcome. It may not
 * name an origin, tier, decision id, target, policy id, or enforcement; weights,
 * scope, target, ids, and evidence are assigned locally from the observation.
 * A payload that tries to set any of those is rejected whole, never sanitized.
 *
 * Accepted candidates pass the same §4.4 guards as every other automatic
 * origin, so an AI recommendation can never throttle foreground, protected,
 * latency-sensitive, or package-install traffic, and can never block. The
 * caller still re-resolves precedence before committing it, so a pin or session
 * override that appeared while the request was in flight still wins.
 *
 * @author  Oasis
 */
#pragma once

#include <QDateTime>
#include <QHash>
#include <QList>
#include <QObject>
#include <QSet>
#include <QString>
#include <QStringList>

#include "attribution/aiprovider.h"
#include "datasavercache.h"
#include "datasaverdecision.h"

namespace DataSaverAi {
constexpr int kSchemaVersion = 1;
/// Longest provider answer accepted, in bytes. A larger response is refused
/// rather than parsed, so a hostile or verbose model cannot grow the process.
constexpr int kMaxResponseBytes = 4 * 1024;
/// Bounded work: at most this many requests may wait or run at once.
constexpr int kMaxQueued = 8;
constexpr int kMaxInFlight = 2;
/// A result older than this is discarded: the evidence it was computed from is
/// no longer the activity Data Saver is evaluating.
constexpr qint64 kStaleEvidenceSeconds = 15 * 60;
constexpr int kMaxReasonLength = 200;
constexpr int kMaxNextSteps = 5;
constexpr int kMaxNextStepLength = 160;
} // namespace DataSaverAi

/// One provider recommendation. It deliberately has no origin, tier, decision
/// id, target, policy id, or enforcement field: those are assigned locally.
struct AiDecisionCandidate
{
    NetworkPolicy::Action action = NetworkPolicy::Action::Notify;
    bool continueAfterNotify = true;
    DecisionScope scope = DecisionScope::Executable;
    NetworkDirection direction = NetworkDirection::Download;
    quint64 rateBitsPerSecond = 0;
    double confidence = 0.0;
    SignatureClassification classification = SignatureClassification::Unknown;
    QString reason;
    QStringList nextSteps;
};

/// Fields a provider may not set. Kept public so tests and the review screen
/// can name the same list the parser enforces.
QStringList aiDecisionForbiddenFields();

/// Strict parse of one provider answer. The text must be a single JSON object
/// whose keys are all known; anything else is rejected with `error` set. A
/// hard block, a throttle below 50 KiB/s, a low-confidence throttle, a newer
/// schema version, and any locally-assigned field are refused here.
bool parseAiDecisionCandidate(const QByteArray &text, AiDecisionCandidate *candidate,
                              QString *error = nullptr);

/// Why a queued classification produced (or did not produce) a decision.
enum class AiClassificationOutcome {
    Accepted,
    OptedOut,          // AI is disabled by the user
    NotEnforcing,      // Data Saver is Off
    KnownActivity,     // a local signature, pin, session, or cache already decided
    QueueFull,
    Unavailable,       // no provider or no usable configuration
    ProviderDisabled,  // the adapter was told AI is off
    NotConfigured,     // missing key, endpoint, or model
    Timeout,
    NetworkFailure,
    HttpFailure,
    MalformedResponse,
    UnsafeDecision,    // parse, guard, or validation refused the candidate
    TooLarge,
    Stale,             // the evidence is older than kStaleEvidenceSeconds
    Cancelled
};

QString aiClassificationOutcomeToken(AiClassificationOutcome outcome);
QString aiClassificationOutcomeMessage(AiClassificationOutcome outcome);

/// Everything one asynchronous evaluation needs, captured at enqueue time.
struct AiClassificationRequest
{
    /// Mode, observation, and guard flags from the local resolution.
    ResolverInput input;
    /// The local classification the resolver already produced, reused for the
    /// guards and for the context so AI never re-derives evidence.
    SignatureResult signature;
    QString observationId;
    QDateTime queuedAt;
    /// True when a pin, session, profile, or cache tier already produced the
    /// committed decision, so there is nothing for AI to add.
    bool hasHigherTierWinner = false;
};

/// True when the local signature pass found nothing it could name. Only an
/// unknown activity is worth sending to a provider.
bool isUnknownActivity(const SignatureResult &signature);

/// The system prompt sent with a classification request. It lists exactly the
/// keys the parser accepts, forbids every locally-assigned field and a hard
/// block, and requires one JSON object with no prose. The page's request
/// preview shows it verbatim, so it must stay in step with the parser.
QString aiClassificationSystemPrompt();

/// The redacted, bounded context for one request. `ok` is false when the
/// observation has nothing safe to describe.
bool aiContextForRequest(const AiClassificationRequest &request,
                         const QDateTime &now, AiContext *context);

/// Build a tier-4 `ai` decision from a parsed candidate. Ids, target, and
/// evidence come from `input`; the §4.4 guards run last so a candidate cannot
/// escape them. The caller validates the result before committing it.
PolicyDecision buildAiDecision(const AiDecisionCandidate &candidate,
                               const ResolverInput &input,
                               const SignatureResult &signature,
                               const QDateTime &now,
                               QStringList *notes = nullptr);

/// Pure acceptance path: staleness check, strict parse, local build, guards,
/// and validation. Never touches storage, enforcement, or policy.
AiClassificationOutcome acceptAiResponse(const AiClassificationRequest &request,
                                         const AiProviderResponse &response,
                                         const QDateTime &now,
                                         PolicyDecision *decision = nullptr,
                                         QString *detail = nullptr);

/**
 * Bounded, single-owner queue for provider calls.
 *
 * Results are delivered on the object's thread. A provider call runs in a
 * worker, so neither capture nor the UI waits for it. Requests are capped
 * (`kMaxQueued`) and only the first `kMaxInFlight` run; the rest wait in FIFO
 * order. A new request for the same evidence supersedes an older one, and
 * `cancel`/`cancelAll` drop results that are no longer wanted.
 *
 * The assistant and its provider must outlive the queued work; the classifier
 * does not own them and a result from a destroyed provider is never applied.
 */
class DataSaverAiClassifier : public QObject
{
    Q_OBJECT
public:
    explicit DataSaverAiClassifier(QObject *parent = nullptr);

    void setAssistant(AiAssistant *assistant);
    AiAssistant *assistant() const { return m_assistant; }

    /// Optional evidence cache for accepted results (DS-007). Never required.
    void setCache(DecisionCache *cache, const CacheContext &context);

    /// The user's opt-in. Off by default; nothing is sent while it is false.
    void setOptIn(bool optIn);
    bool isOptIn() const { return m_optIn; }

    /// Queue one unknown-activity evaluation. Refuses with the outcome when the
    /// request is ineligible, the configuration is unusable, or the queue is
    /// full. An eligible request that is queued costs the caller no network work.
    bool enqueue(const AiClassificationRequest &request,
                 AiClassificationOutcome *outcome = nullptr);

    /// Drop a pending or running request for `observationId`. A running call
    /// still completes in its worker; its result is discarded.
    void cancel(const QString &observationId);
    void cancelAll();

    /// Requests waiting for a slot, and requests currently running.
    int queuedCount() const { return m_pending.size(); }
    int inFlightCount() const { return m_running.size(); }

signals:
    void classificationAccepted(const QString &observationId,
                                const PolicyDecision &decision);
    void classificationRejected(const QString &observationId,
                                const QString &outcomeToken);

private:
    void startNext();
    void finish(const QString &observationId, const AiProviderResponse &response);

    AiAssistant *m_assistant = nullptr;
    DecisionCache *m_cache = nullptr;
    CacheContext m_cacheContext;
    bool m_optIn = false;

    QHash<QString, AiClassificationRequest> m_pending;
    QStringList m_order;
    QHash<QString, AiClassificationRequest> m_running;
};
