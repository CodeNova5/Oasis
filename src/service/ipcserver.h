/**
 * @file    ipcserver.h
 * @brief   Local named-pipe server in the recorder process.
 *
 * The pipe is created by the service (running as LocalSystem) with a security
 * descriptor that lets authenticated users connect, so the non-admin UI process
 * can talk to the recorder.
 *
 * Wire format: one JSON object per line.
 *   UI -> service: { "id": 7, "request": <bridge request> }
 *   service -> UI: { "id": 7, "reply": <bridge reply> }
 *                  { "event": "...", "payload": { ... } }
 *
 * Requests are handed to the Qt main thread (where ServiceHost lives) and
 * answered there; the pipe thread only moves bytes, so a slow request never
 * blocks the service control handler.
 */
#pragma once

#include <QByteArray>
#include <QJsonObject>
#include <QObject>

#include <atomic>
#include <mutex>
#include <thread>

class ServiceHost;

class IpcServer final : public QObject
{
    Q_OBJECT
public:
    explicit IpcServer(ServiceHost *services);
    ~IpcServer() override;

    bool start();
    void stop();
    // Sends one event message to the connected UI client, when there is one.
    void pushEvent(const QJsonObject &eventMessage);

private:
    void serveLoop();
    bool acceptClient(void *pipeHandle);
    bool readPipe(void *pipeHandle, char *buffer, unsigned long size,
                  unsigned long *bytesRead);
    void handleRequestLine(const QByteArray &line);
    bool writeLine(const QByteArray &line);

    ServiceHost *m_services = nullptr;
    std::thread m_thread;
    std::mutex m_pipeMutex;
    void *m_pipe = nullptr; // HANDLE to the connected pipe instance
    std::atomic<bool> m_stopping{false};
};
