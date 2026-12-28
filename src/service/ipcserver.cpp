/**
 * @file    ipcserver.cpp
 */
#include "ipcserver.h"

#include <QJsonDocument>
#include <QJsonParseError>

#include <string>

#include <windows.h>
#include <sddl.h>

#include "api/backendapi.h"

namespace {
const wchar_t *kPipePath = L"\\\\.\\pipe\\OasisServiceIPC";
// Authenticated users, LocalSystem and Administrators may use the pipe.
const wchar_t *kPipeSecurity =
    L"D:(A;;GA;;;AU)(A;;GA;;;SY)(A;;GA;;;BA)";
constexpr size_t kMaxPendingBytes = 4 * 1024 * 1024;
}

IpcServer::IpcServer(ServiceHost *services)
    : m_services(services)
{
}

IpcServer::~IpcServer()
{
    stop();
}

bool IpcServer::start()
{
    if (m_thread.joinable())
        return true;
    m_stopping = false;
    m_thread = std::thread([this]() { serveLoop(); });
    return true;
}

void IpcServer::stop()
{
    if (!m_thread.joinable())
        return;

    m_stopping = true;
    {
        std::lock_guard<std::mutex> lock(m_pipeMutex);
        // Cancels a pending ConnectNamedPipe / ReadFile / WriteFile so the
        // pipe thread leaves the loop at once.
        if (m_pipe)
            CancelIoEx(static_cast<HANDLE>(m_pipe), nullptr);
    }

    m_thread.join();
}

void IpcServer::serveLoop()
{
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    ConvertStringSecurityDescriptorToSecurityDescriptorW(
        kPipeSecurity, SDDL_REVISION_1, &descriptor, nullptr);
    SECURITY_ATTRIBUTES attributes = {};
    attributes.nLength = sizeof(attributes);
    attributes.lpSecurityDescriptor = descriptor;
    attributes.bInheritHandle = FALSE;

    // The pipe is opened for overlapped I/O: a blocking ReadFile and a
    // WriteFile on the same synchronous handle would serialize, so a reply
    // could not be written while the reader waits for the next request.
    while (!m_stopping) {
        HANDLE pipe = CreateNamedPipeW(
            kPipePath, PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
            PIPE_UNLIMITED_INSTANCES, 64 * 1024, 64 * 1024, 0,
            descriptor ? &attributes : nullptr);
        if (pipe == INVALID_HANDLE_VALUE) {
            Sleep(300);
            continue;
        }

        {
            std::lock_guard<std::mutex> lock(m_pipeMutex);
            if (m_stopping) {
                CloseHandle(pipe);
                break;
            }
            m_pipe = pipe;
        }

        const bool connected = acceptClient(pipe);
        if (!connected || m_stopping) {
            {
                std::lock_guard<std::mutex> lock(m_pipeMutex);
                if (m_pipe == pipe)
                    m_pipe = nullptr;
            }
            CloseHandle(pipe);
            continue;
        }

        std::string pending;
        char buffer[8192];
        while (!m_stopping) {
            DWORD bytesRead = 0;
            if (!readPipe(pipe, buffer, sizeof(buffer), &bytesRead) || bytesRead == 0)
                break;
            pending.append(buffer, bytesRead);
            if (pending.size() > kMaxPendingBytes)
                break;

            size_t newline = std::string::npos;
            while ((newline = pending.find('\n')) != std::string::npos) {
                handleRequestLine(QByteArray::fromStdString(pending.substr(0, newline)));
                pending.erase(0, newline + 1);
            }
        }

        {
            std::lock_guard<std::mutex> lock(m_pipeMutex);
            if (m_pipe == pipe)
                m_pipe = nullptr;
        }
        CloseHandle(pipe);
    }

    if (descriptor)
        LocalFree(descriptor);
}

bool IpcServer::acceptClient(void *pipeHandle)
{
    HANDLE pipe = static_cast<HANDLE>(pipeHandle);
    HANDLE event = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    if (!event)
        return false;

    OVERLAPPED overlapped = {};
    overlapped.hEvent = event;
    BOOL ok = ConnectNamedPipe(pipe, &overlapped);
    if (!ok) {
        const DWORD error = GetLastError();
        if (error == ERROR_IO_PENDING) {
            while (WaitForSingleObject(event, 100) != WAIT_OBJECT_0) {
                if (m_stopping)
                    break;
            }
            DWORD transferred = 0;
            ok = GetOverlappedResult(pipe, &overlapped, &transferred, FALSE);
        } else if (error == ERROR_PIPE_CONNECTED) {
            ok = TRUE;
        }
    }
    CloseHandle(event);
    return ok == TRUE;
}

bool IpcServer::readPipe(void *pipeHandle, char *buffer, DWORD size, DWORD *bytesRead)
{
    HANDLE pipe = static_cast<HANDLE>(pipeHandle);
    HANDLE event = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    if (!event)
        return false;

    OVERLAPPED overlapped = {};
    overlapped.hEvent = event;
    BOOL ok = ReadFile(pipe, buffer, size, bytesRead, &overlapped);
    if (!ok && GetLastError() == ERROR_IO_PENDING) {
        while (WaitForSingleObject(event, 100) != WAIT_OBJECT_0) {
            if (m_stopping)
                break;
        }
        DWORD transferred = 0;
        ok = GetOverlappedResult(pipe, &overlapped, &transferred, FALSE);
        *bytesRead = transferred;
    }
    CloseHandle(event);
    return ok == TRUE;
}

void IpcServer::handleRequestLine(const QByteArray &line)
{
    const QByteArray trimmed = line.trimmed();
    if (trimmed.isEmpty())
        return;

    QJsonParseError parseError;
    const QJsonDocument document = QJsonDocument::fromJson(trimmed, &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isObject())
        return;

    const QJsonObject envelope = document.object();
    const QJsonValue requestValue = envelope.value(QStringLiteral("request"));
    if (!requestValue.isObject())
        return;

    const QJsonValue id = envelope.value(QStringLiteral("id"));
    const QJsonObject request = requestValue.toObject();

    // The backend API touches the capture model, so it only runs on the thread
    // that owns ServiceHost. The reply is written back from that thread.
    QMetaObject::invokeMethod(
        this,
        [this, id, request]() {
            const QJsonObject reply = BackendApi::dispatch(request, m_services);
            QJsonObject envelope;
            envelope.insert(QStringLiteral("id"), id);
            envelope.insert(QStringLiteral("reply"), reply);
            writeLine(QJsonDocument(envelope).toJson(QJsonDocument::Compact) + '\n');
        },
        Qt::QueuedConnection);
}

bool IpcServer::writeLine(const QByteArray &line)
{
    std::lock_guard<std::mutex> lock(m_pipeMutex);
    HANDLE pipe = static_cast<HANDLE>(m_pipe);
    if (!pipe)
        return false;

    HANDLE event = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    if (!event)
        return false;
    OVERLAPPED overlapped = {};
    overlapped.hEvent = event;

    DWORD written = 0;
    BOOL ok = WriteFile(pipe, line.constData(), static_cast<DWORD>(line.size()),
                        &written, &overlapped);
    if (!ok && GetLastError() == ERROR_IO_PENDING) {
        if (WaitForSingleObject(event, 2000) == WAIT_OBJECT_0) {
            DWORD transferred = 0;
            ok = GetOverlappedResult(pipe, &overlapped, &transferred, FALSE);
            written = transferred;
        } else {
            CancelIoEx(pipe, &overlapped);
            ok = FALSE;
        }
    }
    CloseHandle(event);
    return ok == TRUE && written == static_cast<DWORD>(line.size());
}

void IpcServer::pushEvent(const QJsonObject &eventMessage)
{
    const QByteArray line =
        QJsonDocument(eventMessage).toJson(QJsonDocument::Compact) + '\n';
    writeLine(line);
}
