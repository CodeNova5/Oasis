#!/usr/bin/env bash
# Builds and launches Oasis with a Qt kit and the MinGW toolchain
# that belong together. Override the automatic selection with QT_ROOT (the Qt
# kit) or MINGW_ROOT (the toolchain root, i.e. the folder containing bin/).
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_FILE="$SCRIPT_DIR/Oasis.pro"
APP_FILE="$SCRIPT_DIR/bin/Oasis.exe"

# ─── Qt kit ─────────────────────────────────────────────────────────────────
# Newest MinGW kit under /c/Qt unless QT_ROOT says otherwise.
find_kit() {
    if [[ -n "${QT_ROOT:-}" ]]; then
        printf '%s\n' "${QT_ROOT%/}"
        return 0
    fi
    local kit
    for kit in /c/Qt/*/mingw_64; do
        [[ -f "$kit/bin/qmake.exe" ]] && printf '%s\n' "$kit"
    done | sort -V | tail -n 1
}

# The GCC version Qt itself was built with. A toolchain with another version
# still compiles but fails at link time (undefined reference to
# __stack_chk_fail), so the toolchain is matched against this rather than
# picked by folder name.
required_gcc_version() {
    local qconfig="$1/mkspecs/qconfig.pri"
    [[ -f "$qconfig" ]] || return 0
    local major minor
    major="$(sed -n 's/^QT_GCC_MAJOR_VERSION *= *\([0-9][0-9]*\).*/\1/p' "$qconfig" | head -n 1)"
    minor="$(sed -n 's/^QT_GCC_MINOR_VERSION *= *\([0-9][0-9]*\).*/\1/p' "$qconfig" | head -n 1)"
    [[ -n "$major" ]] && printf '%s.%s\n' "$major" "${minor:-0}"
}

toolchain_gcc_version() {
    [[ -f "$1/g++.exe" ]] || return 0
    "$1/g++.exe" -dumpversion 2>/dev/null | tr -d '\r'
}

find_toolchain_bin() {
    local kit="$1"
    local required version bin
    required="$(required_gcc_version "$kit")"

    local candidates=()
    if [[ -n "${MINGW_ROOT:-}" ]]; then
        candidates=("${MINGW_ROOT%/}/bin")
    else
        for bin in /c/Qt/Tools/mingw*/bin; do
            [[ -f "$bin/mingw32-make.exe" ]] && candidates+=("$bin")
        done
    fi
    [[ ${#candidates[@]} -gt 0 ]] || return 0

    if [[ -n "$required" ]]; then
        for bin in "${candidates[@]}"; do
            version="$(toolchain_gcc_version "$bin")"
            if [[ -n "$version" && "${version%.*}" == "$required" ]]; then
                printf '%s\n' "$bin"
                return 0
            fi
        done
        echo "Warning: no MinGW with GCC $required was found; Qt was built with it." >&2
    fi

    # Compiler not recorded, or no exact match: take the newest toolchain.
    for bin in "${candidates[@]}"; do
        printf '%s %s\n' "$(toolchain_gcc_version "$bin")" "$bin"
    done | sort -V | tail -n 1 | cut -d' ' -f2-
}

KIT="$(find_kit)"
if [[ -z "$KIT" || ! -f "$KIT/bin/qmake.exe" ]]; then
    echo "Qt for MinGW was not found under ${QT_ROOT:-/c/Qt/*/mingw_64}." >&2
    echo "Install the Qt 6 MinGW 64-bit kit, or point QT_ROOT at it:" >&2
    echo "  QT_ROOT=/c/Qt/6.11.1/mingw_64 bash run.sh" >&2
    exit 1
fi
QMAKE="$KIT/bin/qmake.exe"

TOOLCHAIN_BIN="$(find_toolchain_bin "$KIT")"
if [[ -z "$TOOLCHAIN_BIN" || ! -f "$TOOLCHAIN_BIN/mingw32-make.exe" ]]; then
    echo "No MinGW toolchain was found. Install the one that belongs to $KIT" >&2
    echo "(its bin/qtenv2.bat names it) or set MINGW_ROOT:" >&2
    echo "  MINGW_ROOT=/c/Qt/Tools/mingw1310_64 bash run.sh" >&2
    exit 1
fi

MAKE="$TOOLCHAIN_BIN/mingw32-make.exe"
export PATH="$TOOLCHAIN_BIN:$KIT/bin:$PATH"

QT_VERSION="$("$QMAKE" -query QT_VERSION | tr -d '\r')"
REQUIRED_GCC="$(required_gcc_version "$KIT")"
GCC_VERSION="$(toolchain_gcc_version "$TOOLCHAIN_BIN")"

echo "Using Qt $QT_VERSION: $KIT"
echo "Using MinGW GCC ${GCC_VERSION:-unknown}: $TOOLCHAIN_BIN"

if [[ -n "$REQUIRED_GCC" && -n "$GCC_VERSION" && "${GCC_VERSION%.*}" != "$REQUIRED_GCC" ]]; then
    echo "MinGW GCC $GCC_VERSION does not match GCC $REQUIRED_GCC, which Qt $QT_VERSION was built with." >&2
    echo "Point MINGW_ROOT at a matching toolchain." >&2
    exit 1
fi

cd "$SCRIPT_DIR"

# ─── Web UI assets ─────────────────────────────────────────────────────────
# The frontend is one React app (web/ui) built by Vite into web/ui/dist, which
# qmake's post-link rule copies to bin/web/ui/dist. Neither folder is committed,
# so the bundle has to be rebuilt here whenever its sources change; otherwise
# the app runs the old UI. The build also writes bin/web/ui/dist directly, so a
# web-only change is picked up even when an incremental make does not relink.
rebuild_web_page() {
    local page="$1"
    local web_dir="$SCRIPT_DIR/web/$page"
    local bundle="$web_dir/dist/app.js"

    [[ -f "$web_dir/package.json" ]] || return 0

    local sources=("$web_dir/package.json" "$web_dir/vite.config.js")
    local source stale=0 found

    if [[ ! -f "$bundle" ]]; then
        stale=1
    else
        for source in "${sources[@]}"; do
            [[ -f "$source" ]] || continue
            if [[ "$source" -nt "$bundle" ]]; then
                stale=1
                break
            fi
        done
        if [[ $stale -eq 0 ]]; then
            found="$(find "$web_dir/src" -type f -newer "$bundle" -print -quit 2>/dev/null || true)"
            [[ -n "$found" ]] && stale=1
        fi
    fi

    [[ $stale -eq 1 ]] || return 0

    if ! command -v npm >/dev/null 2>&1; then
        echo "The $page assets are out of date, but npm was not found on PATH." >&2
        echo "Install Node.js, or rebuild them manually:" >&2
        echo "  cd web/$page && npm install && npm run build" >&2
        exit 1
    fi

    if [[ ! -d "$web_dir/node_modules" ]]; then
        echo "Installing $page dependencies..."
        ( cd "$web_dir" && npm install --no-audit --no-fund )
    fi

    echo "Rebuilding $page assets..."
    ( cd "$web_dir" && npm run build )
}

rebuild_web_assets() {
    rebuild_web_page "ui"
}

rebuild_web_assets

echo "Generating release Makefile..."
"$QMAKE" "$PROJECT_FILE" CONFIG+=release

if command -v nproc >/dev/null 2>&1; then
    JOBS="$(nproc)"
else
    JOBS="${NUMBER_OF_PROCESSORS:-4}"
fi

BUILD_LOG="$(mktemp)"
echo "Building with $JOBS parallel jobs..."
set +e
"$MAKE" -j"$JOBS" 2>&1 | tee "$BUILD_LOG"
BUILD_STATUS="${PIPESTATUS[0]}"
set -e

if [[ $BUILD_STATUS -ne 0 ]]; then
    if grep -q "__stack_chk_fail" "$BUILD_LOG"; then
        echo
        echo "The link failed because the compiler does not match this Qt build." >&2
        echo "Qt $QT_VERSION uses MinGW GCC ${REQUIRED_GCC:-from its own kit}; set MINGW_ROOT accordingly." >&2
    fi
    rm -f "$BUILD_LOG"
    exit "$BUILD_STATUS"
fi
rm -f "$BUILD_LOG"

if [[ ! -f "$APP_FILE" ]]; then
    echo "Build completed, but $APP_FILE was not created." >&2
    exit 1
fi

# Build the recorder service. It shares backend.pri with the UI and is built
# out of source so both targets can live in the same project folder.
echo "Building the recorder service..."
SERVICE_BUILD_DIR="$SCRIPT_DIR/.service-build"
mkdir -p "$SERVICE_BUILD_DIR"
if ! ( cd "$SERVICE_BUILD_DIR" && "$QMAKE" "$SCRIPT_DIR/OasisService.pro" CONFIG+=release && "$MAKE" -j"$JOBS" ); then
    echo "The recorder service (OasisService.exe) failed to build." >&2
    exit 1
fi
if [[ ! -f "$SCRIPT_DIR/bin/OasisService.exe" ]]; then
    echo "Build completed, but $SCRIPT_DIR/bin/OasisService.exe was not created." >&2
    exit 1
fi

# Put the Qt runtime and plugins next to both executables. The recorder service
# runs as LocalSystem and does not see the user's PATH, so it needs its own copy.
WINDEPLOYQT="$KIT/bin/windeployqt.exe"
if [[ -x "$WINDEPLOYQT" ]]; then
    echo "Deploying the Qt runtime..."
    "$WINDEPLOYQT" --release --no-translations --compiler-runtime \
        "$SCRIPT_DIR/bin/Oasis.exe" "$SCRIPT_DIR/bin/OasisService.exe" >/dev/null || {
        echo "windeployqt failed." >&2
        exit 1
    }
    # The service runs without a desktop session, so it uses the minimal
    # platform plugin instead of the Windows display plugin.
    if [[ -f "$KIT/plugins/platforms/qminimal.dll" ]]; then
        cp -f "$KIT/plugins/platforms/qminimal.dll" "$SCRIPT_DIR/bin/platforms/"
    fi
fi

# Keep the installed copy in sync with the build output. The installer also
# repairs these files, but this makes the normal local run path deterministic.
INSTALL_DIR="/c/Program Files/Oasis"
if [[ -f "$SCRIPT_DIR/bin/WebView2Loader.dll" ]]; then
    cp -f "$SCRIPT_DIR/bin/WebView2Loader.dll" "$INSTALL_DIR/WebView2Loader.dll" ||
        echo "WebView2Loader.dll is locked by a running Oasis process; keeping the installed copy."
fi
if [[ -d "$SCRIPT_DIR/bin/web/ui/dist" ]]; then
    mkdir -p "$INSTALL_DIR/web/ui/dist"
    cp -f "$SCRIPT_DIR/bin/web/ui/dist/"* "$INSTALL_DIR/web/ui/dist/"
fi

echo "Launching Oasis as administrator..."
if command -v cygpath >/dev/null 2>&1; then
    APP_WINDOWS_PATH="$(cygpath -w "$APP_FILE")"
else
    APP_WINDOWS_PATH="$APP_FILE"
fi

powershell.exe -NoProfile -Command "Start-Process -FilePath '$APP_WINDOWS_PATH' -Verb RunAs"
echo "Done."
