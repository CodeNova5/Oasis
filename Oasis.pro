##############################################################################
#   Oasis (UI process)
#   Copyright © 2026  Oasis  |  All Rights Reserved
#-----------------------------------------------------------------------------
#   GitHub   : https://github.com/CodeNova5/Oasis
#
#   Oasis.exe is the non-admin UI: tray icon plus WebView2 window. It records
#   nothing itself; OasisService.exe (the Windows service built from
#   OasisService.pro) is the always-on recorder.
##############################################################################

include(backend.pri)

TARGET   = Oasis
TEMPLATE = app
VERSION  = 1.0.0
RC_FILE  = appicon.rc

# ─── UI sources ─────────────────────────────────────────────────────────────
SOURCES += \
    src/main.cpp \
    src/core/updatechecker.cpp \
    src/core/appinstaller.cpp \
    src/ui/webview2/webuipage.cpp \
    src/ui/webview2/webuibridge.cpp \
    src/ui/webview2/webuiwindow.cpp \
    src/service/serviceclient.cpp \
    src/taskbar/systemtrayicon.cpp

HEADERS += \
    src/core/updatechecker.h \
    src/core/appinstaller.h \
    src/taskbar/systemtrayicon.h \
    src/ui/webview2/webuipage.h \
    src/ui/webview2/webuibridge.h \
    src/ui/webview2/webuiwindow.h \
    src/service/serviceclient.h

# ─── Runtime bundling (WebView2 assets next to the executable) ───────────────
# Copies each frontend bundle (one web/ project per page) next to the
# executable after linking.
# Every path is wrapped in $$shell_quote(): the project root can contain spaces
# (e.g. ".../Documents/Next Js/...") and make would otherwise split the path
# into separate arguments. Escaped \" quotes do not survive into the Makefile.
win32 {
    for(web_page, ui) {
        WEB_ASSET_DIR = $$shell_quote($$shell_path($$DESTDIR/web/$$web_page/dist))
        QMAKE_POST_LINK += $$QMAKE_MKDIR $$WEB_ASSET_DIR $$escape_expand(\\n\\t)
        WEB_ASSET_BUNDLE = $$files($$PWD/web/$$web_page/dist/*)
        for(web_asset, WEB_ASSET_BUNDLE) {
            QMAKE_POST_LINK += $$QMAKE_COPY $$shell_quote($$shell_path($$web_asset)) $$WEB_ASSET_DIR $$escape_expand(\\n\\t)
        }
    }
}
