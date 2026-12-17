/**
 * @file   policyruleform.h
 * @brief  The editable portion of the policy editor: one application, one
 *         action, an optional throttle rate, and a one-time expiration.
 *
 * @author Codebuff
 */

#pragma once

#include <QDateTime>
#include <QString>
#include <QWidget>

#include "network/policy.h"
#include "network/policyscope.h"

class QCheckBox;
class QComboBox;
class QDateTimeEdit;
class QLabel;
class QLineEdit;
class QPushButton;

// What a row or notification can prefill. Only the display name and the
// executable path exist: a rule always belongs to one application.
struct PolicyTarget
{
    QString processName;
    QString executablePath;
};

class PolicyRuleForm : public QWidget
{
    Q_OBJECT
public:
    explicit PolicyRuleForm(const PolicyTarget &target, QWidget *parent = nullptr);

    /// Copy the fields of an existing policy into the form (edit mode).
    void loadPolicy(const NetworkPolicy &policy);

    /// Rebuild the impact preview.
    void updateImpactPreview();

    PolicyTarget currentTarget() const;
    NetworkPolicy::Action currentAction() const;
    PolicyImpact currentImpact() const;
    void setAction(NetworkPolicy::Action action);

    quint64 rateBitsPerSecond() const;
    bool expiresChecked() const;
    QDateTime expiration() const;
    QString targetValue() const;
    QString description() const;
    bool enabled() const;

signals:
    void layoutChanged();

private:
    void browseForExecutable();
    void updateActionControls();

    PolicyTarget m_target;
    QLineEdit *m_pathEdit = nullptr;
    QPushButton *m_browseButton = nullptr;
    QComboBox *m_actionCombo = nullptr;
    QLineEdit *m_rateEdit = nullptr;
    QCheckBox *m_enabledCheck = nullptr;
    QCheckBox *m_expiresCheck = nullptr;
    QDateTimeEdit *m_expirationEdit = nullptr;
    QLineEdit *m_descriptionEdit = nullptr;
    QLabel *m_impactLabel = nullptr;
};
