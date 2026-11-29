/**
 * @file   auditlogmodel.cpp
 * @brief  Filterable table model over the NG-050 audit event store.
 * @author Codebuff
 */

#include "auditlogmodel.h"

#include <QJsonDocument>
#include <QJsonObject>
#include <QVariantMap>

namespace {

// The Data Saver decision and notice-action payloads both carry `decisionId`;
// only a notice action additionally carries `actionToken`. Reading the two here
// keeps the view independent of the full DecisionAudit schema.
struct DetailsSummary
{
    QString decisionId;
    QString actionToken;
    QString appliedRuleId;

    bool isNoticeAction() const { return !actionToken.isEmpty(); }
};

DetailsSummary summaryFor(const QString &details)
{
    DetailsSummary summary;
    if (details.trimmed().isEmpty()) return summary;

    const QJsonDocument document = QJsonDocument::fromJson(details.toUtf8());
    if (!document.isObject()) return summary;

    const QJsonObject object = document.object();
    summary.decisionId = object.value(QStringLiteral("decisionId")).toString();
    summary.actionToken = object.value(QStringLiteral("actionToken")).toString();
    summary.appliedRuleId = object.value(QStringLiteral("appliedRuleId")).toString();
    return summary;
}

} // namespace

AuditLogModel::AuditLogModel(QObject *parent)
    : QAbstractTableModel(parent)
{
}

void AuditLogModel::setStore(AuditEventStore *store)
{
    if (m_store == store) return;
    if (m_store)
        disconnect(m_store, &AuditEventStore::changed, this, &AuditLogModel::reload);

    m_store = store;
    if (m_store)
        connect(m_store, &AuditEventStore::changed, this, &AuditLogModel::reload);

    reload();
}

void AuditLogModel::setFilters(int eventType, const QString &text, int windowHours)
{
    m_typeFilter = eventType;
    m_textFilter = text.trimmed();
    m_windowHours = windowHours > 0 ? windowHours : 0;
    reload();
}

AuditEvent AuditLogModel::eventAt(int row) const
{
    if (row < 0 || row >= m_events.size()) return AuditEvent();
    return m_events.at(row);
}

void AuditLogModel::reload()
{
    AuditQuery query;
    if (m_typeFilter >= 0)
        query.types << static_cast<AuditEvent::EventType>(m_typeFilter);
    query.text = m_textFilter;
    if (m_windowHours > 0)
        query.from = QDateTime::currentDateTime().addSecs(-m_windowHours * 3600);

    const QList<AuditEvent> events = m_store ? m_store->query(query) : QList<AuditEvent>();

    beginResetModel();
    m_events = events;
    endResetModel();
}

int AuditLogModel::rowCount(const QModelIndex &parent) const
{
    Q_UNUSED(parent);
    return m_events.size();
}

int AuditLogModel::columnCount(const QModelIndex &parent) const
{
    Q_UNUSED(parent);
    return ColumnCount;
}

QVariant AuditLogModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_events.size())
        return QVariant();

    const AuditEvent &event = m_events.at(index.row());
    // The details JSON is parsed only for the roles and the one column that use
    // it, so scrolling the other columns costs no parsing.
    const bool needsSummary =
        role == DecisionIdRole || role == NoticeActionRole || role == Qt::ToolTipRole
        || (role == Qt::DisplayRole && index.column() == DecisionColumn);
    const DetailsSummary summary =
        needsSummary ? summaryFor(event.details) : DetailsSummary();

    if (role == TimestampRole) return event.timestamp;
    if (role == TypeRole)      return static_cast<int>(event.type);
    if (role == ScopeRole)     return event.scope;
    if (role == ReasonRole)    return event.reason;
    if (role == ResultRole)    return event.result;
    if (role == ErrorInfoRole) return event.errorInfo;
    if (role == IdentityIdRole)return event.relatedIdentityId;
    if (role == PolicyIdRole)  return event.relatedPolicyId;
    if (role == DetailsRole)   return event.details;
    if (role == DecisionIdRole) return summary.decisionId;
    if (role == NoticeActionRole) {
        QVariantMap action;
        if (summary.isNoticeAction()) {
            action.insert(QStringLiteral("actionToken"), summary.actionToken);
            action.insert(QStringLiteral("decisionId"), summary.decisionId);
            action.insert(QStringLiteral("appliedRuleId"), summary.appliedRuleId);
        }
        return action;
    }

    if (role == Qt::ToolTipRole) {
        QStringList lines;
        lines << event.timestamp.toString(Qt::ISODateWithMs)
              << auditEventTypeName(event.type);
        if (!event.scope.isEmpty())
            lines << QStringLiteral("Scope: %1").arg(event.scope);
        if (!event.reason.isEmpty())
            lines << QStringLiteral("Reason: %1").arg(event.reason);
        if (!event.result.isEmpty())
            lines << QStringLiteral("Result: %1").arg(event.result);
        if (!event.errorInfo.isEmpty())
            lines << QStringLiteral("Error: %1").arg(event.errorInfo);
        if (!event.relatedIdentityId.isEmpty())
            lines << QStringLiteral("Identity: %1").arg(event.relatedIdentityId);
        if (!event.relatedPolicyId.isEmpty())
            lines << QStringLiteral("Policy: %1").arg(event.relatedPolicyId);
        if (summary.isNoticeAction()) {
            lines << QStringLiteral("Action: %1").arg(summary.actionToken);
            if (!summary.appliedRuleId.isEmpty())
                lines << QStringLiteral("Applied rule: %1").arg(summary.appliedRuleId);
        }
        if (!summary.decisionId.isEmpty())
            lines << QStringLiteral("Decision: %1").arg(summary.decisionId);
        if (!event.details.isEmpty())
            lines << QStringLiteral("Details: %1").arg(event.details);
        return lines.join(QLatin1Char('\n'));
    }

    if (role == Qt::DisplayRole) {
        switch (index.column()) {
        case TimeColumn:   return event.timestamp.toString(QStringLiteral("yyyy-MM-dd HH:mm:ss"));
        case TypeColumn:   return auditEventTypeName(event.type);
        case ScopeColumn:  return event.scope;
        case ReasonColumn: return event.reason;
        case ResultColumn: return event.result;
        case PolicyColumn: return event.relatedPolicyId;
        case DecisionColumn: return summary.decisionId;
        default: break;
        }
    }
    return QVariant();
}

QVariant AuditLogModel::headerData(int section, Qt::Orientation orientation, int role) const
{
    if (role != Qt::DisplayRole) return QVariant();
    if (orientation == Qt::Vertical) return section + 1;

    switch (section) {
    case TimeColumn:   return QStringLiteral("Time");
    case TypeColumn:   return QStringLiteral("Type");
    case ScopeColumn:  return QStringLiteral("Scope");
    case ReasonColumn: return QStringLiteral("Reason");
    case ResultColumn: return QStringLiteral("Result");
    case PolicyColumn: return QStringLiteral("Policy");
    case DecisionColumn: return QStringLiteral("Decision");
    default:           return QVariant();
    }
}

QHash<int, QByteArray> AuditLogModel::roleNames() const
{
    return {
        { TimestampRole, "timestamp" },
        { TypeRole,      "type" },
        { ScopeRole,     "scope" },
        { ReasonRole,    "reason" },
        { ResultRole,    "result" },
        { ErrorInfoRole, "errorInfo" },
        { IdentityIdRole,"identityId" },
        { PolicyIdRole,  "policyId" },
        { DetailsRole,   "details" },
        { DecisionIdRole, "decisionId" },
        { NoticeActionRole, "noticeAction" }
    };
}
