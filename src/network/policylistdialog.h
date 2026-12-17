/**
 * @file   policylistdialog.h
 * @brief  Saved application rules at a glance, with edit and delete.
 *
 * The list reads PolicyStore on open and after every change, shows the
 * executable path, action, rate, activation state, and expiration of each
 * canonical policy, and routes edit through the same PolicyEditorDialog used
 * for creation. Legacy records are not returned by the store, so they never
 * appear here and cannot be edited or re-targeted from this list.
 *
 * @author Codebuff
 */

#pragma once

#include <QDialog>
#include <QList>

#include "network/policy.h"

class QLabel;
class QPushButton;
class QTableWidget;

class PolicyListDialog : public QDialog
{
    Q_OBJECT
public:
    explicit PolicyListDialog(QWidget *parent = nullptr);

    // True when a policy was deleted here, so the caller can re-evaluate
    // activation. Edits go through editRequested(), so the caller performs
    // and accounts for them.
    bool changed() const { return m_changed; }

    // Re-reads the store. Called by the host after an edit it performed, so the
    // table shows what was actually saved and keeps the selected row.
    void reload();

signals:
    void editRequested(const QString &policyId);
    void verifyRequested();

private slots:
    void editSelected();
    void deleteSelected();
    void updateButtons();

private:
    void refresh();
    int selectedRow() const;

    QTableWidget *m_table = nullptr;
    QLabel *m_summary = nullptr;
    QPushButton *m_editButton = nullptr;
    QPushButton *m_deleteButton = nullptr;
    QPushButton *m_verifyButton = nullptr;
    QList<NetworkPolicy> m_policies;
    bool m_changed = false;
};
