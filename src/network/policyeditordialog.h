/**
 * @file   policyeditordialog.h
 * @brief  Create or edit one application policy.
 *
 * The editor works on exactly one application (an executable path), one of
 * Allow, Block, or Throttle, an optional throttle rate, an enabled switch, and
 * an optional one-time expiration. There is no scope, direction, or recurring
 * schedule to choose.
 *
 * @author Codebuff
 */

#pragma once

#include <QDateTime>
#include <QDialog>
#include <QString>

#include "network/policy.h"
#include "network/policyruleform.h"

class PolicyRuleForm;

class PolicyEditorDialog : public QDialog
{
    Q_OBJECT
public:
    explicit PolicyEditorDialog(const PolicyTarget &target, QWidget *parent = nullptr);
    // Edit an existing policy: the id and source are kept, so editing a user
    // policy cannot quietly turn it into something emergency restore removes.
    explicit PolicyEditorDialog(const NetworkPolicy &policy, QWidget *parent = nullptr);

    // Valid once the dialog has been accepted.
    NetworkPolicy policy() const { return m_policy; }

    void accept() override;

private:
    void buildUi(const QString &title, const PolicyTarget &target);

    PolicyRuleForm *m_form = nullptr;
    NetworkPolicy m_policy;
    bool m_editing = false;
    QString m_policyId;
    QString m_policySource;
};
