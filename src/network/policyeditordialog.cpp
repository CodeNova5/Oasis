/**
 * @file   policyeditordialog.cpp
 * @brief  Create or edit one application policy.
 *
 * @author author
 */

#include "policyeditordialog.h"

#include <QDialogButtonBox>
#include <QFileInfo>
#include <QMessageBox>
#include <QPushButton>
#include <QUuid>
#include <QVBoxLayout>

PolicyEditorDialog::PolicyEditorDialog(const PolicyTarget &target, QWidget *parent)
    : QDialog(parent)
{
    buildUi(QStringLiteral("New rule"), target);
}

PolicyEditorDialog::PolicyEditorDialog(const NetworkPolicy &policy, QWidget *parent)
    : QDialog(parent)
    , m_editing(true)
    , m_policyId(policy.id)
    , m_policySource(policy.source)
{
    PolicyTarget target;
    target.executablePath = policy.targetId;
    target.processName = policy.targetId.isEmpty()
        ? QString() : QFileInfo(policy.targetId).fileName();
    buildUi(QStringLiteral("Edit rule"), target);
    m_form->loadPolicy(policy);
}

void PolicyEditorDialog::buildUi(const QString &title, const PolicyTarget &target)
{
    setWindowTitle(title);
    setMinimumWidth(540);

    auto *layout = new QVBoxLayout(this);

    m_form = new PolicyRuleForm(target, this);
    layout->addWidget(m_form);

    auto *buttons = new QDialogButtonBox(
        QDialogButtonBox::Ok | QDialogButtonBox::Cancel, this);
    if (QPushButton *ok = buttons->button(QDialogButtonBox::Ok))
        ok->setText(QStringLiteral("Save rule"));
    layout->addWidget(buttons);

    connect(buttons, &QDialogButtonBox::accepted, this, &PolicyEditorDialog::accept);
    connect(buttons, &QDialogButtonBox::rejected, this, &PolicyEditorDialog::reject);
}

void PolicyEditorDialog::accept()
{
    const PolicyImpact impact = m_form->currentImpact();
    const QString path = impact.target.trimmed();
    if (path.isEmpty()) {
        QMessageBox::warning(this, QStringLiteral("Rule not saved"),
                             QStringLiteral("Choose an application executable path."));
        return;
    }
    if (!policyActionIsSupported(impact.action)) {
        QMessageBox::warning(this, QStringLiteral("Rule not saved"),
                             QStringLiteral("Choose Allow, Block, or Throttle."));
        return;
    }
    if (impact.action == NetworkPolicy::Action::Throttle
        && impact.rateBitsPerSecond == 0) {
        QMessageBox::warning(this, QStringLiteral("Rule not saved"),
                             QStringLiteral("Enter a throttle limit above zero."));
        return;
    }

    NetworkPolicy policy;
    if (m_editing) {
        policy.id = m_policyId;
        policy.source = m_policySource;
    } else {
        policy.id = QStringLiteral("policy-")
            + QUuid::createUuid().toString(QUuid::WithoutBraces);
        policy.source = QStringLiteral("user");
    }
    policy.targetId = QFileInfo(path).absoluteFilePath();
    policy.action = impact.action;
    policy.rateBitsPerSecond = impact.rateBitsPerSecond;
    policy.expiration = impact.expiration;
    policy.enabled = impact.enabled;
    policy.description = m_form->description();

    m_policy = policy;
    QDialog::accept();
}
