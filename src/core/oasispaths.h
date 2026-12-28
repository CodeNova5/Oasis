/**
 * @file    oasispaths.h
 * @brief   Where the backend reads and writes its data files.
 *
 * The recorder service runs as LocalSystem, whose per-user AppData folder is
 * not the user's. The service therefore redirects its data directory to
 * %ProgramData%\Oasis; any process that does not set an override keeps the
 * normal per-user AppData path (used by tools and tests).
 */
#pragma once

#include <QDir>
#include <QStandardPaths>
#include <QString>

namespace OasisPaths {

inline QString &dataDirOverride()
{
    static QString dir;
    return dir;
}

inline void setDataDir(const QString &dir)
{
    dataDirOverride() = dir;
}

inline QString dataDir()
{
    const QString &override = dataDirOverride();
    if (!override.isEmpty())
        return override;
    return QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
}

inline QString serviceDataDir()
{
    const QString base = qEnvironmentVariable("ProgramData", QStringLiteral("C:\\ProgramData"));
    return QDir(base).filePath(QStringLiteral("Oasis"));
}

} // namespace OasisPaths
