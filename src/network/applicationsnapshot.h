/**
 * @file    applicationsnapshot.h
 * @brief   Screen 03 — Applications (SCREENS_SPEC.md): one display-ready row
 *          per process, assembled from evidence the capture and identity layers
 *          already produce.
 *
 * The snapshot is deliberately plain: no widget, no policy, no enforcement
 * path. NetworkWidget fills it once per one-second beat, and the Applications
 * page renders it. Classification helpers are pure so the vocabulary of the
 * screen (Foreground / Background / System) is decided in one place.
 *
 * @author  Oasis
 */
#pragma once

#include <QDateTime>
#include <QIcon>
#include <QString>
#include <QStringList>

namespace Applications {

struct Snapshot
{
    quint32 pid = 0;
    QIcon icon;                // the executable's own icon, empty until resolved
    QString name;              // executable, e.g. "chrome.exe"
    QString displayName;       // friendly identity, empty when unresolved
    QString path;              // executable path, empty when unresolved
    QString publisher;         // verified signer, empty when unknown
    QStringList services;      // Windows services hosted by this process

    // Display vocabulary from SCREENS_SPEC.md §Screen 03.
    QString activity;          // "Foreground", "Background" or "System"
    QString policy;            // "None", "Throttle (Active)", "Block (Active)"
    QString policyToken;       // "none", "restricted" or "blocked"
    QString rule;              // per-app rule: "allow", "ask" or "block"
    QString identity;          // "Confirmed", "Likely", "Possible", "Unknown"

    quint64 rxBytesPerSecond = 0;
    quint64 txBytesPerSecond = 0;
    quint64 totalBytes = 0;

    bool isActive() const { return rxBytesPerSecond + txBytesPerSecond > 0; }
    quint64 bytesPerSecond() const { return rxBytesPerSecond + txBytesPerSecond; }
    QString label() const
    {
        return displayName.trimmed().isEmpty() ? name : displayName;
    }
};

/// One socket the live model currently holds for the process. Only values the
/// packet model records are carried; a state or last-seen time is not inferred.
struct Connection
{
    QString remoteAddress;
    QString domain;            // empty when no name is attributed
    quint16 remotePort = 0;
    QString protocol;          // TCP or UDP
    quint64 rxBytes = 0;
    quint64 txBytes = 0;
    quint64 rxBytesPerSecond = 0;
    quint64 txBytesPerSecond = 0;
};

/// One stored policy whose target matches this application, including entries
/// that are disabled or outside their window, so the view can say why a stored
/// rule is not enforcing.
struct Policy
{
    QString id;
    QString summary;           // description when present, else scope: target
    QString scope;
    QString targetId;
    QString action;            // Allow, Throttle, Block, ...
    QString direction;         // Download, Upload, Both
    QString state;             // Active, Inactive, Expired, Disabled, Unsupported
    bool inForce = false;
    QDateTime expiration;
};

/// Everything the right-side details drawer shows for one application. The
/// snapshot is read when the drawer opens, not once per beat: version metadata
/// and file dates cost a file open and are static for the life of the image.
struct Details
{
    quint32 pid = 0;
    QIcon icon;
    QString name;
    QString displayName;
    QString publisher;
    QString version;
    QString path;
    QDateTime installedAt;
    QString rule;              // "allow", "ask" or "block"

    // Session usage; the drawer labels it "This session".
    quint64 uploadedBytes = 0;
    quint64 downloadedBytes = 0;

    // Seven-day history, filled by the host that owns the daily store.
    quint64 weeklyUploadedBytes = 0;
    quint64 weeklyDownloadedBytes = 0;

    int connectionCount = 0;
    int remoteAddressCount = 0;
    QStringList endpoints;     // "domain · address" or the direct address
    QList<Connection> connections;
    QList<Policy> policies;
};

/// A process that hosts Windows services is presented as a system service,
/// even when a foreground association exists. Otherwise the observed foreground
/// association wins, and everything else is background activity.
inline QString activityState(bool hostsServices, bool foreground)
{
    if (hostsServices)
        return QStringLiteral("System");
    if (foreground)
        return QStringLiteral("Foreground");
    return QStringLiteral("Background");
}

/// Only a state the shell can actually observe is named here. A stored-only
/// policy is not live enforcement, so it is never reported as active.
inline QString policyLabel(bool blocked, bool throttled)
{
    if (blocked)
        return QStringLiteral("Block (Active)");
    if (throttled)
        return QStringLiteral("Throttle (Active)");
    return QStringLiteral("None");
}

inline QString policyTokenFor(bool blocked, bool throttled)
{
    if (blocked)
        return QStringLiteral("blocked");
    if (throttled)
        return QStringLiteral("restricted");
    return QStringLiteral("none");
}

} // namespace Applications
