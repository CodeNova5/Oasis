/**
 * @file   policyruleform.cpp
 * @brief  Rule-building portion of the network policy editor.
 *
 * @author Codebuff
 */

#include "policyruleform.h"

#include <QCheckBox>
#include <QComboBox>
#include <QDateTime>
#include <QDateTimeEdit>
#include <QFileDialog>
#include <QFileInfo>
#include <QFormLayout>
#include <QHBoxLayout>
#include <QLabel>
#include <QLineEdit>
#include <QPushButton>
#include <QSignalBlocker>
#include <QVBoxLayout>

PolicyRuleForm::PolicyRuleForm(const PolicyTarget &target, QWidget *parent)
    : QWidget(parent)
    , m_target(target)
{
    auto *layout = new QVBoxLayout(this);
    layout->setContentsMargins(0, 0, 0, 0);

    auto *form = new QFormLayout();

    // ── Application ──
    auto *pathRow = new QWidget(this);
    auto *pathLayout = new QHBoxLayout(pathRow);
    pathLayout->setContentsMargins(0, 0, 0, 0);
    m_pathEdit = new QLineEdit(pathRow);
    m_pathEdit->setPlaceholderText(QStringLiteral("C:\\Program Files\\App\\app.exe"));
    m_pathEdit->setText(target.executablePath);
    m_browseButton = new QPushButton(QStringLiteral("Browse..."), pathRow);
    pathLayout->addWidget(m_pathEdit, 1);
    pathLayout->addWidget(m_browseButton);
    form->addRow(QStringLiteral("Application executable:"), pathRow);

    auto *trafficNote = new QLabel(
        QStringLiteral("This rule covers all traffic from this application, "
                       "inbound and outbound."),
        this);
    trafficNote->setWordWrap(true);
    form->addRow(QString(), trafficNote);

    // ── Action ──
    m_actionCombo = new QComboBox(this);
    m_actionCombo->addItem(QStringLiteral("Allow"), static_cast<int>(NetworkPolicy::Action::Allow));
    m_actionCombo->addItem(QStringLiteral("Block"), static_cast<int>(NetworkPolicy::Action::Block));
    m_actionCombo->addItem(QStringLiteral("Throttle"), static_cast<int>(NetworkPolicy::Action::Throttle));
    form->addRow(QStringLiteral("Action:"), m_actionCombo);

    m_rateEdit = new QLineEdit(this);
    m_rateEdit->setPlaceholderText(QStringLiteral("e.g. 400"));
    form->addRow(QStringLiteral("Limit (Kbit/s):"), m_rateEdit);

    // ── Duration ──
    m_expiresCheck = new QCheckBox(QStringLiteral("Expire at a set time"), this);
    form->addRow(QString(), m_expiresCheck);

    m_expirationEdit = new QDateTimeEdit(this);
    m_expirationEdit->setCalendarPopup(true);
    m_expirationEdit->setDisplayFormat(QStringLiteral("yyyy-MM-dd HH:mm"));
    m_expirationEdit->setDateTime(QDateTime::currentDateTime().addSecs(3600));
    m_expirationEdit->setEnabled(false);
    form->addRow(QStringLiteral("Expiration:"), m_expirationEdit);

    // ── State and note ──
    m_enabledCheck = new QCheckBox(QStringLiteral("Enabled"), this);
    m_enabledCheck->setChecked(true);
    form->addRow(QString(), m_enabledCheck);

    m_descriptionEdit = new QLineEdit(this);
    m_descriptionEdit->setPlaceholderText(QStringLiteral("Why this rule exists (optional)"));
    form->addRow(QStringLiteral("Note:"), m_descriptionEdit);

    layout->addLayout(form);

    // ── Live impact preview ──
    auto *impactCaption = new QLabel(QStringLiteral("Impact"), this);
    impactCaption->setStyleSheet(QStringLiteral("font-weight: 600;"));
    layout->addWidget(impactCaption);

    m_impactLabel = new QLabel(this);
    m_impactLabel->setWordWrap(true);
    m_impactLabel->setTextFormat(Qt::PlainText);
    layout->addWidget(m_impactLabel);

    connect(m_browseButton, &QPushButton::clicked, this, &PolicyRuleForm::browseForExecutable);
    connect(m_pathEdit, &QLineEdit::textChanged, this, &PolicyRuleForm::updateImpactPreview);
    connect(m_actionCombo, &QComboBox::currentIndexChanged, this, [this]() {
        updateActionControls();
        updateImpactPreview();
    });
    connect(m_rateEdit, &QLineEdit::textChanged, this, &PolicyRuleForm::updateImpactPreview);
    connect(m_expiresCheck, &QCheckBox::toggled, this, [this](bool checked) {
        m_expirationEdit->setEnabled(checked);
        updateImpactPreview();
    });
    connect(m_expirationEdit, &QDateTimeEdit::dateTimeChanged, this,
            &PolicyRuleForm::updateImpactPreview);
    connect(m_enabledCheck, &QCheckBox::toggled, this, &PolicyRuleForm::updateImpactPreview);

    updateActionControls();
    updateImpactPreview();
}

void PolicyRuleForm::loadPolicy(const NetworkPolicy &policy)
{
    {
        const QSignalBlocker blockPath(m_pathEdit);
        const QSignalBlocker blockAction(m_actionCombo);
        const QSignalBlocker blockRate(m_rateEdit);
        const QSignalBlocker blockExpires(m_expiresCheck);
        const QSignalBlocker blockExpiration(m_expirationEdit);
        const QSignalBlocker blockEnabled(m_enabledCheck);
        const QSignalBlocker blockDescription(m_descriptionEdit);

        m_pathEdit->setText(policy.targetId);
        const int index = m_actionCombo->findData(static_cast<int>(policy.action));
        m_actionCombo->setCurrentIndex(index >= 0 ? index : 0);
        m_rateEdit->setText(policy.rateBitsPerSecond > 0
                                ? QString::number(policy.rateBitsPerSecond / 1000)
                                : QString());
        m_enabledCheck->setChecked(policy.enabled);
        m_expiresCheck->setChecked(policy.expiration.isValid());
        m_expirationEdit->setEnabled(policy.expiration.isValid());
        if (policy.expiration.isValid())
            m_expirationEdit->setDateTime(policy.expiration);
        m_descriptionEdit->setText(policy.description);
    }
    updateActionControls();
    updateImpactPreview();
}

void PolicyRuleForm::updateActionControls()
{
    const bool throttle = currentAction() == NetworkPolicy::Action::Throttle;
    m_rateEdit->setEnabled(throttle);
    if (!throttle) {
        const QSignalBlocker block(m_rateEdit);
        m_rateEdit->clear();
    }
}

void PolicyRuleForm::browseForExecutable()
{
    const QString current = m_pathEdit->text().trimmed();
    const QString startDir = current.isEmpty() ? QString()
                                               : QFileInfo(current).absolutePath();
    const QString chosen = QFileDialog::getOpenFileName(
        this, QStringLiteral("Choose an application"), startDir,
        QStringLiteral("Applications (*.exe);;All files (*)"));
    if (!chosen.isEmpty()) m_pathEdit->setText(chosen);
}

PolicyTarget PolicyRuleForm::currentTarget() const
{
    PolicyTarget target = m_target;
    target.executablePath = targetValue();
    if (target.processName.trimmed().isEmpty() && !target.executablePath.isEmpty())
        target.processName = QFileInfo(target.executablePath).fileName();
    return target;
}

QString PolicyRuleForm::targetValue() const
{
    return m_pathEdit->text().trimmed();
}

NetworkPolicy::Action PolicyRuleForm::currentAction() const
{
    return static_cast<NetworkPolicy::Action>(
        m_actionCombo->currentData().toInt());
}

void PolicyRuleForm::setAction(NetworkPolicy::Action action)
{
    const int index = m_actionCombo->findData(static_cast<int>(action));
    if (index >= 0) m_actionCombo->setCurrentIndex(index);
}

quint64 PolicyRuleForm::rateBitsPerSecond() const
{
    if (currentAction() != NetworkPolicy::Action::Throttle) return 0;
    bool ok = false;
    const qulonglong kbps = m_rateEdit->text().trimmed().toULongLong(&ok);
    return ok ? static_cast<quint64>(kbps) * 1000ULL : 0ULL;
}

bool PolicyRuleForm::expiresChecked() const
{
    return m_expiresCheck->isChecked();
}

QDateTime PolicyRuleForm::expiration() const
{
    return m_expiresCheck->isChecked() ? m_expirationEdit->dateTime() : QDateTime();
}

QString PolicyRuleForm::description() const
{
    return m_descriptionEdit->text().trimmed();
}

bool PolicyRuleForm::enabled() const
{
    return m_enabledCheck->isChecked();
}

PolicyImpact PolicyRuleForm::currentImpact() const
{
    PolicyImpact impact;
    impact.target = targetValue();
    impact.action = currentAction();
    impact.rateBitsPerSecond = rateBitsPerSecond();
    impact.expiration = expiration();
    impact.enabled = enabled();
    return impact;
}

void PolicyRuleForm::updateImpactPreview()
{
    if (m_impactLabel)
        m_impactLabel->setText(policyImpactSummary(currentImpact(), QDateTime::currentDateTime()));
}
