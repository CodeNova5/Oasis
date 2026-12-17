/**

  * @file   policy.h
  * @brief  Telemetry contracts and Qt metatypes for observations, identities, attribution, policies, and audit events (NG-002).
  * @author Codebuff
  */

#pragma once

#include <QString>
#include <QStringList>
#include <QByteArray>
#include <QDateTime>
#include <QMetaType>
#include <QSettings>

// ─── Contract schema ────────────────────────────────────────────────────────
// Every payload below is a JSON object that carries this version under the
// "schemaVersion" key, so a reader can tell which contract it is looking at.
//
// Version 1 is the initial contract. Add an optional field without bumping:
// older readers ignore keys they do not know. Bump the version when a field is
// removed, renamed, or changes meaning, and teach fromJson* to migrate the
// previous version at the same time.
//
// Readers accept payloads that predate versioning (no "schemaVersion" key) and
// any version up to the current one. A payload written by a newer build is
// rejected as a whole rather than half-parsed, so a forward-compatibility gap
// shows up as an empty result instead of silently wrong fields.
//
// The structs are plain value types with no Qt UI dependency, and each is a
// registered metatype, so an observation or policy can cross a worker-thread
// boundary through a queued connection or a queued signal argument.
namespace PolicyContract {
// Version 2: an app policy is one executable path, one action (Allow, Block,
// or Throttle), an optional rate and one-time expiration, and a switch. Scope,
// direction, and recurring schedules are no longer part of the contract.
constexpr int kSchemaVersion = 2;
constexpr const char *kSchemaVersionKey = "schemaVersion";
}

// ─── Application identity ───────────────────────────────────────────────────
struct ApplicationIdentity
{
    QString id;                         // Unique identifier for this identity
    QString displayName;                // Human-readable display name
    QStringList executablePaths;        // Canonical executable paths
    QString publisher;                  // Authenticode publisher
    enum class SignerStatus { Unsigned, Signed, Invalid, Unknown };
    SignerStatus signerStatus = SignerStatus::Unknown;
    QString productName;                // Product name from metadata
    QString originalFileName;           // OriginalFilename version metadata (NG-010)
    QString fileVersion;                // FileVersion version metadata (NG-010)
    QString companyName;                // CompanyName version metadata (NG-010)
    QString packageFamilyName;          // AppX / UWP package family name
    QStringList services;               // Associated Windows services
    QStringList processNames;           // Process names
    QByteArray fingerprints;            // Hash fingerprints (Authenticode, version)
    enum class Confidence { Confirmed, StrongInference, WeakInference, Unknown };
    Confidence confidence = Confidence::Unknown;
};

Q_DECLARE_METATYPE(ApplicationIdentity)

// ─── Direction enum ─────────────────────────────────────────────────────────
enum class NetworkDirection : int {
    Download,  // Inbound (RX)
    Upload,    // Outbound (TX)
    Both       // Combined
};

// ─── Activity observation ───────────────────────────────────────────────────
struct ActivityObservation
{
    QDateTime timestamp;          // When the observation was captured
    QString identityId;           // Link to ApplicationIdentity
    quint32 pid = 0;              // Process ID
    NetworkDirection direction = NetworkDirection::Download;
    quint64 bytes = 0;            // Bytes transferred in this observation
    QString protocol;             // TCP, UDP, ICMP, etc.
    QString localEndpoint;        // e.g. "192.168.1.100:50000"
    QString remoteEndpoint;       // e.g. "93.184.216.34:443"
    QString domain;               // DNS domain or TLS SNI if available
    enum class AttributionSource { Confirmed, StrongInference, WeakInference, Unknown };
    AttributionSource attributionSource = AttributionSource::Unknown;
    enum class Classification { Confirmed, Likely, Possible, Unknown };
    Classification classification = Classification::Unknown;
    QString details;              // Free-form explanation/evidence
};

Q_DECLARE_METATYPE(ActivityObservation)

// ─── Network policy ─────────────────────────────────────────────────────────
// One rule for one application (executable path). Every rule covers all
// traffic from that application, both inbound and outbound. There is no
// selectable scope, direction, or recurring window.
//
// The action enumerators keep their historical numeric values so a stored
// version-1 payload still decodes to the same action. Only Allow, Block, and
// Throttle are part of the simplified model; stored records that use another
// action, another scope, or a schedule are legacy records and are preserved
// as they are, without being shown or enforced.
struct NetworkPolicy
{
    QString id;              // Unique policy identifier
    QString targetId;        // Executable path this policy applies to
    enum class Action { Allow, Notify, Ask, Throttle, Block, Schedule, NoAction };
    Action action = Action::Allow;
    quint64 rateBitsPerSecond = 0;  // Throttle rate in bits/sec (0 = unlimited)
    QDateTime expiration;    // Optional one-time expiration (invalid = persistent)
    QString source;          // e.g. "user", "automatic", "AI", "system"
    bool enabled = true;     // Whether the policy is currently active
    QString description;     // Human-readable explanation
};

// True for the three actions the simplified policy model offers: Allow, Block,
// and Throttle. Other historical actions are not canonical.
bool policyActionIsSupported(NetworkPolicy::Action action);

Q_DECLARE_METATYPE(NetworkPolicy)

// ─── Throttle result ────────────────────────────────────────────────────────
// Returned by enforcement coordinator to describe what happened with a policy.
struct NetworkPolicyThrottleResult
{
    enum class Status { NotApplied, Applied, Removed, Failed };
    Status status = Status::NotApplied;
    QString message;         // Human-readable result description
    QString policyId;        // The policy ID this result refers to
    QString executablePath;  // Path the policy was applied to
    bool  uploadLimited = false;
    bool  downloadLimited = false;
    QString uploadReason;    // Why upload shaping succeeded/fails
    QString downloadReason;  // Why download shaping succeeds/fails
};

Q_DECLARE_METATYPE(NetworkPolicyThrottleResult)

// ─── Audit event ────────────────────────────────────────────────────────────
// Persisted audit record for detection, classification, recommendation, decision, enforcement.
struct AuditEvent
{
    QDateTime timestamp;           // When the event occurred
    enum class EventType { Detection, Classification, Recommendation, UserDecision,
                           AutomaticDecision, EnforcementRequest, EnforcementResult,
                           PolicyChange, ProcessGroupMembershipChange };
    EventType type = EventType::Detection;
    QString scope;               // What the event applies to (path, pid, publisher, etc.)
    QString reason;              // Why this event was generated
    QString result;              // What happened (allowed, blocked, throttled, etc.)
    QString errorInfo;           // Error details if failed
    QString relatedIdentityId;   // Link to ApplicationIdentity if applicable
    QString relatedPolicyId;     // Link to NetworkPolicy if applicable
    QString details;             // Free-form structured details
    // NOTE: Packet payload content must NOT be stored - only metadata.
};


// ─── Policy reconciliation ──────────────────────────────────────────────────
// Reconcile stored policies against current format and validity.
// Returns a pair: (validPolicies, invalidPolicyIds) where invalidPolicyIds
// are those that are malformed, have missing required fields, or are from
// an unsupported old format that cannot be auto-migrated.
// After calling this, call savePolicies() to persist the cleaned set.
std::pair<QList<NetworkPolicy>, QList<QString>> reconcilePolicies();

Q_DECLARE_METATYPE(AuditEvent)

// ─── Serialization helpers ──────────────────────────────────────────────────
// Convert structs to JSON strings (for persistence, serialization, audit export)
QString toJson(const ApplicationIdentity &id);
ApplicationIdentity fromJsonApplicationIdentity(const QString &json);

QString toJson(const ActivityObservation &obs);
ActivityObservation fromJsonActivityObservation(const QString &json);

QString toJson(const NetworkPolicy &policy);
NetworkPolicy fromJsonNetworkPolicy(const QString &json);

QString toJson(const NetworkPolicyThrottleResult &result);
NetworkPolicyThrottleResult fromJsonNetworkPolicyThrottleResult(const QString &json);

QString toJson(const AuditEvent &event);
AuditEvent fromJsonAuditEvent(const QString &json);

// ─── Policy origin ──────────────────────────────────────────────────────────
// Who asked for a policy. Emergency restore (NG-026) may only take back what
// the application decided on its own; anything the user created must survive.
// The split is deliberately conservative: only a source the product itself
// writes ("automatic", "system", "ai") counts as automatic, so an unset or
// unrecognised source is preserved rather than silently removed.
enum class PolicyOrigin { User, Automatic, Unknown };

PolicyOrigin policyOrigin(const NetworkPolicy &policy);

// ─── Policy store ──────────────────────────────────────────────────────────────
// Persistent policy store with versioned persistence, migration, and JSON import/export.
// Policies are stored under QSettings group "Oasis/Policies".
// Version 1 format: QSettings map with key "policies" containing a QVariantMap per policy.
// Version 2 format: JSON array under "policies" key (introduced for NG-020).
// Malformed entries are rejected with a warning and omitted; the store never throws.
//
// Legacy records (a removed scope such as pid/publisher/service/group, a
// schedule, or an unsupported action) are kept verbatim in storage. loadPolicies
// does not return them, so no reader shows or enforces them, and savePolicies
// writes them back unchanged so a save never deletes or re-targets them.
struct PolicyStore
{
    static constexpr int kLegacyStoreVersion = 1; // QSettings map format
    static constexpr int kCurrentStoreVersion = 2; // JSON array format

    // Load the canonical policies from QSettings, migrating old formats
    // gracefully. Legacy records stay in storage and are not returned.
    static QList<NetworkPolicy> loadPolicies();

    // Save the given policies back to QSettings, overwriting the stored list.
    // Returns false when the settings backend reports an error, so a caller
    // such as emergency restore can report a real failure instead of assuming
    // the write landed.
    static bool savePolicies(const QList<NetworkPolicy> &policies);

    // Export all policies as a JSON array string (for backup / external editing).
    // Each policy is serialized with toJson(NetworkPolicy).
    static QString exportPoliciesJson();

    // Import policies from a JSON array string, merging with existing policies.
    // Policies whose "id" already exists replace the old one; new ids are appended.
    // Invalid JSON entries are skipped with a warning; the store never throws.
    static bool importPoliciesJson(const QString &json);

    // Internal: migration entry from old QSettings format to the new versioned format.
    static bool migrateOldFormat(QSettings &settings);
};

Q_DECLARE_METATYPE(PolicyStore)