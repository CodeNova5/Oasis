##############################################################################
#   OasisService (recorder Windows service)
#   Copyright © 2026  Oasis  |  All Rights Reserved
#-----------------------------------------------------------------------------
#   GitHub   : https://github.com/CodeNova5/Oasis
#
#   OasisService.exe runs as the Windows service "OasisService" (LocalSystem,
#   automatic start). It records network usage and answers the UI process
#   (Oasis.exe) over the local pipe "OasisServiceIPC".
#
#   Build out of source so both targets can live in the same project folder:
#     mkdir -p .service-build && cd .service-build
#     qmake ../OasisService.pro CONFIG+=release && mingw32-make -j8
##############################################################################

include(backend.pri)

TARGET   = OasisService
TEMPLATE = app
VERSION  = 1.0.0
RC_FILE  = appicon.rc

# ─── Service entry point ────────────────────────────────────────────────────
SOURCES += \
    src/service/servicemain.cpp

# Console subsystem: the Service Control Manager expects a console-subsystem
# executable, and --console mode keeps stdout/stderr usable.
CONFIG += console
QMAKE_LFLAGS += -mconsole -Wl,-e,mainCRTStartup
