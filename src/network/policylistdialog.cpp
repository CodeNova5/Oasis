/**
 * @file   policylistdialog.cpp
 * @brief  Saved application rules at a glance, with edit and delete.
 *
 * @author Codebuff
 */

#include "policylistdialog.h"

#include "policyschedule.h"
#include "policyscope.h"

#include <QAbstractItemView>
#include <QDateTime>
#include <QDialogButtonBox>
#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QMessageBox>
#include <QPushButton>
#include <QTableWidget>
#include <QTableWidgetItem>
#include <QVBoxLayout>

namespace {

QString stateName(PolicyActivationState state)
{
    QString name = policyActivationName(state);
    if (!name.isEmpty()) name[0] = name.at(0).toUpper();
    return name;
}

QString rateName(const NetworkPolicy &policy)
{
    if (policy.action != NetworkPolicy::Action::Throttle)
        return QStringLiteral("—");
    if (policy.rateBitsPerSecond == 0)
        return QStringLiteral("No limit set");
    return policyRateText(policy.rateBitsPerSecond);
}

QString expirationName(const NetworkPolicy &policy, const QDateTime &now)
{
    if (!policy.expiration.isValid()) return QStringLiteral("Permanent");
    return policyExpirationSummary(policy.expiration, now);
}

} // namespace

PolicyListDialog::PolicyListDialog(QWidget *parent)
    : QDialog(parent)
{
    setWindowTitle(QStringLiteral("Rules"));
    resize(900, 420);

    auto *layout = new QVBoxLayout(this);

    m_summary = new QLabel(this);
    m_summary->setWordWrap(true);
    layout->addWidget(m_summary);

    m_table = new QTableWidget(this);
    m_table->setColumnCount(6);
    m_table->setHorizontalHeaderLabels({
        QStringLiteral("Rule"), QStringLiteral("Application"),
        QStringLiteral("Action"), QStringLiteral("Limit"),
        QStringLiteral("State"), QStringLiteral("Expires")
    });
    m_table->setEditTriggers(QAbstractItemView::NoEditTriggers);
    m_table->setSelectionBehavior(QAbstractItemView::SelectRows);
    m_table->setSelectionMode(QAbstractItemView::SingleSelection);
    m_table->verticalHeader()->setVisible(false);
    m_table->horizontalHeader()->setSectionResizeMode(0, QHeaderView::Stretch);
    m_table->horizontalHeader()->setSectionResizeMode(1, QHeaderView::Stretch);
    for (int column = 2; column < 6; ++column)
        m_table->horizontalHeader()->setSectionResizeMode(column, QHeaderView::ResizeToContents);
    layout->addWidget(m_table);

    auto *buttons = new QDialogButtonBox(this);
    m_editButton = buttons->addButton(QStringLiteral("Edit..."), QDialogButtonBox::ActionRole);
    m_deleteButton = buttons->addButton(QStringLiteral("Delete"), QDialogButtonBox::DestructiveRole);
    m_verifyButton = buttons->addButton(QStringLiteral("Verify"), QDialogButtonBox::ActionRole);
    buttons->addButton(QDialogButtonBox::Close);
    layout->addWidget(buttons);

    connect(m_table, &QTableWidget::itemSelectionChanged,
            this, &PolicyListDialog::updateButtons);
    connect(m_table, &QTableWidget::cellDoubleClicked,
            this, [this](int, int) { editSelected(); });
    connect(m_editButton, &QPushButton::clicked, this, &PolicyListDialog::editSelected);
    connect(m_deleteButton, &QPushButton::clicked, this, &PolicyListDialog::deleteSelected);
    connect(m_verifyButton, &QPushButton::clicked, this, &PolicyListDialog::verifyRequested);
    connect(buttons, &QDialogButtonBox::rejected, this, &QDialog::reject);

    reload();
}

void PolicyListDialog::reload()
{
    refresh();
}

void PolicyListDialog::refresh()
{
    m_policies = PolicyStore::loadPolicies();
    m_table->setRowCount(0);

    const QDateTime now = QDateTime::currentDateTime();
    for (const NetworkPolicy &policy : m_policies) {
        const int row = m_table->rowCount();
        m_table->insertRow(row);
        const QString label = policy.description.trimmed().isEmpty()
            ? policy.id : policy.description.trimmed();
        const PolicyActivationState state = policyActivationAt(policy, now);
        m_table->setItem(row, 0, new QTableWidgetItem(label));
        m_table->setItem(row, 1, new QTableWidgetItem(policy.targetId));
        m_table->setItem(row, 2, new QTableWidgetItem(
            policyActionDisplayName(policy.action)));
        m_table->setItem(row, 3, new QTableWidgetItem(rateName(policy)));
        m_table->setItem(row, 4, new QTableWidgetItem(stateName(state)));
        m_table->setItem(row, 5, new QTableWidgetItem(expirationName(policy, now)));
    }

    if (m_policies.isEmpty()) {
        m_summary->setText(QStringLiteral(
            "No rules are stored. Create one from an application to add it here."));
    } else {
        m_summary->setText(QStringLiteral(
            "%1 stored %2. A rule covers one application and both traffic directions.")
                .arg(m_policies.size())
                .arg(m_policies.size() == 1 ? QStringLiteral("rule")
                                            : QStringLiteral("rules")));
    }
    updateButtons();
}

int PolicyListDialog::selectedRow() const
{
    if (!m_table) return -1;
    const QList<QTableWidgetItem *> selected = m_table->selectedItems();
    if (selected.isEmpty()) return -1;
    return selected.first()->row();
}

void PolicyListDialog::updateButtons()
{
    const bool hasSelection = selectedRow() >= 0;
    m_editButton->setEnabled(hasSelection);
    m_deleteButton->setEnabled(hasSelection);
    m_verifyButton->setEnabled(!m_policies.isEmpty());
}

void PolicyListDialog::editSelected()
{
    const int row = selectedRow();
    if (row < 0 || row >= m_policies.size()) return;
    emit editRequested(m_policies.at(row).id);
}

void PolicyListDialog::deleteSelected()
{
    const int row = selectedRow();
    if (row < 0 || row >= m_policies.size()) return;

    const NetworkPolicy policy = m_policies.at(row);
    const QString target = policy.targetId.trimmed().isEmpty()
        ? policy.id : policy.targetId;
    const QMessageBox::StandardButton answer = QMessageBox::question(
        this, QStringLiteral("Delete rule"),
        QStringLiteral("Delete this rule for %1?\n\nThe firewall rule or limit "
                       "attributed to it is withdrawn. This cannot be undone.")
            .arg(target),
        QMessageBox::Yes | QMessageBox::No, QMessageBox::No);
    if (answer != QMessageBox::Yes) return;

    QList<NetworkPolicy> remaining = PolicyStore::loadPolicies();
    for (int index = 0; index < remaining.size(); ++index) {
        if (remaining.at(index).id == policy.id) {
            remaining.removeAt(index);
            break;
        }
    }
    if (!PolicyStore::savePolicies(remaining)) {
        QMessageBox::warning(this, QStringLiteral("Rules"),
                             QStringLiteral("The rule could not be deleted."));
        return;
    }
    m_changed = true;
    reload();
}
