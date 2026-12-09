#!/usr/bin/env bash
# Build YourMaps Android APK locally inside WSL (Ubuntu/Debian).
#
# Why this copies to ~/yourmaps-android-build:
#   Building Gradle + node_modules directly on /mnt/c is 5-10x slower and mixes
#   Windows binaries with Linux ELF binaries. Syncing to WSL's native ext4
#   filesystem keeps builds fast and copies the finished .apk back to Windows
#   at C:\Users\Zeed\YourMaps\dist\.
#
# Usage (inside WSL):
#   First-time environment setup (JDK 17 + Android SDK):
#     bash /mnt/c/Users/Zeed/YourMaps/scripts/build-apk-wsl.sh --setup
#
#   Build standalone Release APK (install directly on phone, no Metro needed):
#     bash /mnt/c/Users/Zeed/YourMaps/scripts/build-apk-wsl.sh
#
#   Build fast arm64-v8a Release APK (2x faster for modern Android phones):
#     bash /mnt/c/Users/Zeed/YourMaps/scripts/build-apk-wsl.sh --fast
#
#   Build Expo Dev Client Debug APK (hot reload with `npx expo start`):
#     bash /mnt/c/Users/Zeed/YourMaps/scripts/build-apk-wsl.sh --debug
#
#   Force clean npm + prebuild:
#     bash /mnt/c/Users/Zeed/YourMaps/scripts/build-apk-wsl.sh --clean

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WIN_PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
WSL_BUILD_DIR="${WSL_BUILD_DIR:-${HOME}/yourmaps-android-build}"
ANDROID_SDK_DEFAULT="${HOME}/android-sdk"
OUT_DIR="${WIN_PROJECT_DIR}/dist"

VARIANT="release"
DO_SETUP=false
DO_CLEAN=false
FAST_ARM64=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --setup)
      DO_SETUP=true
      shift
      ;;
    --debug)
      VARIANT="debug"
      shift
      ;;
    --release)
      VARIANT="release"
      shift
      ;;
    --clean)
      DO_CLEAN=true
      shift
      ;;
    --fast)
      FAST_ARM64=true
      shift
      ;;
    -h|--help)
      sed -n '2,28p' "$0"
      exit 0
      ;;
    *)
      echo "[wsl-apk] Unknown option: $1 (use --help)" >&2
      exit 1
      ;;
  esac
done

log() {
  echo ""
  echo ">>> [yourmaps-wsl] $*"
}

setup_wsl_toolchain() {
  log "Installing WSL Android build prerequisites (JDK 17, rsync, unzip, curl)..."
  sudo apt-get update -qq
  sudo apt-get install -y -qq openjdk-17-jdk rsync unzip curl ca-certificates git

  # Check Node.js (recommend Node 20 or 22 LTS)
  if ! command -v node >/dev/null 2>&1; then
    log "Node.js not found in WSL — installing Node 22 LTS via NodeSource..."
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y -qq nodejs
  fi
  echo "Node: $(node -v) | npm: $(npm -v)"

  local sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-${ANDROID_SDK_DEFAULT}}}"
  local cmdline_dir="${sdk_root}/cmdline-tools/latest"

  if [[ ! -x "${cmdline_dir}/bin/sdkmanager" ]]; then
    log "Downloading Android Command-Line Tools into ${sdk_root}..."
    mkdir -p "${sdk_root}/cmdline-tools"
    local tmp_zip="/tmp/android-cmdline-tools.zip"
    # Official Google Android cmdline-tools Linux package
    curl -fL "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip" -o "${tmp_zip}"
    rm -rf /tmp/cmdline-unpack
    unzip -q "${tmp_zip}" -d /tmp/cmdline-unpack
    rm -rf "${cmdline_dir}"
    mv /tmp/cmdline-unpack/cmdline-tools "${cmdline_dir}"
    rm -rf "${tmp_zip}" /tmp/cmdline-unpack
  fi

  export ANDROID_HOME="${sdk_root}"
  export ANDROID_SDK_ROOT="${sdk_root}"
  export PATH="${cmdline_dir}/bin:${sdk_root}/platform-tools:${PATH}"

  log "Accepting Android SDK licenses & installing platform-tools..."
  set +o pipefail
  yes | "${cmdline_dir}/bin/sdkmanager" --sdk_root="${sdk_root}" --licenses >/dev/null
  set -o pipefail
  "${cmdline_dir}/bin/sdkmanager" --sdk_root="${sdk_root}" "platform-tools"

  # Persist environment exports in ~/.bashrc idempotently
  if ! grep -q "YOURMAPS_ANDROID_ENV" "${HOME}/.bashrc" 2>/dev/null; then
    cat >> "${HOME}/.bashrc" <<EOF

# >>> YOURMAPS_ANDROID_ENV >>>
export JAVA_HOME="/usr/lib/jvm/java-17-openjdk-amd64"
export ANDROID_HOME="${sdk_root}"
export ANDROID_SDK_ROOT="${sdk_root}"
export PATH="\${JAVA_HOME}/bin:\${ANDROID_HOME}/cmdline-tools/latest/bin:\${ANDROID_HOME}/platform-tools:\${PATH}"
# <<< YOURMAPS_ANDROID_ENV <<<
EOF
    log "Added JAVA_HOME and ANDROID_HOME to ~/.bashrc"
  fi

  log "WSL Android toolchain setup complete! You can now run this script without --setup."
}

if [[ "${DO_SETUP}" == "true" ]]; then
  setup_wsl_toolchain
  exit 0
fi

# --- 1. Resolve JAVA_HOME & ANDROID_HOME ---
if [[ -z "${JAVA_HOME:-}" && -d "/usr/lib/jvm/java-17-openjdk-amd64" ]]; then
  export JAVA_HOME="/usr/lib/jvm/java-17-openjdk-amd64"
fi
if [[ -z "${ANDROID_HOME:-}" ]]; then
  if [[ -n "${ANDROID_SDK_ROOT:-}" ]]; then
    export ANDROID_HOME="${ANDROID_SDK_ROOT}"
  elif [[ -d "${ANDROID_SDK_DEFAULT}" ]]; then
    export ANDROID_HOME="${ANDROID_SDK_DEFAULT}"
  fi
fi
export ANDROID_SDK_ROOT="${ANDROID_HOME:-}"

for cmd in node npm java rsync; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo "[yourmaps-wsl] ERROR: '${cmd}' is not installed in WSL." >&2
    echo "Run first-time setup: bash ${WIN_PROJECT_DIR}/scripts/build-apk-wsl.sh --setup" >&2
    exit 1
  fi
done

if [[ -z "${ANDROID_HOME:-}" || ! -d "${ANDROID_HOME}" ]]; then
  echo "[yourmaps-wsl] ERROR: ANDROID_HOME is not configured in WSL." >&2
  echo "Run first-time setup: bash ${WIN_PROJECT_DIR}/scripts/build-apk-wsl.sh --setup" >&2
  exit 1
fi

export PATH="${JAVA_HOME:+${JAVA_HOME}/bin:}${ANDROID_HOME}/cmdline-tools/latest/bin:${ANDROID_HOME}/platform-tools:${PATH}"

log "Toolchain verified:"
echo "  Node:         $(node -v)"
echo "  Java:         $(java -version 2>&1 | head -n 1)"
echo "  ANDROID_HOME: ${ANDROID_HOME}"
echo "  Variant:      ${VARIANT} (fast arm64-only: ${FAST_ARM64})"

# --- 2. Sync project from Windows into fast WSL ext4 workspace ---
if [[ "${DO_CLEAN}" == "true" ]]; then
  log "Cleaning ${WSL_BUILD_DIR}..."
  rm -rf "${WSL_BUILD_DIR}"
fi

mkdir -p "${WSL_BUILD_DIR}"
log "Syncing ${WIN_PROJECT_DIR} -> ${WSL_BUILD_DIR}..."
# IMPORTANT: Leading `/` anchors exclusions to the project root so nested module
# directories like `modules/yourmaps-native/android` are NEVER excluded.
rsync -a --delete \
  --exclude '/node_modules' \
  --exclude '/.git' \
  --exclude '/.expo' \
  --exclude '/android' \
  --exclude '/ios' \
  --exclude '/dist' \
  --exclude '/web-build' \
  --exclude '/pipeline' \
  --exclude '/tests' \
  --exclude '/work' \
  --exclude '/output' \
  --exclude '/tools' \
  --exclude '/public/map-assets' \
  --exclude '/assets/map-assets/glyphs' \
  --exclude '/assets/map-assets/sprites' \
  --exclude 'modules/*/android/.gradle' \
  --exclude 'modules/*/android/build' \
  --exclude '*.osm.pbf' \
  --exclude '*.pmtiles' \
  --exclude '*.sqlite*' \
  "${WIN_PROJECT_DIR}/" "${WSL_BUILD_DIR}/"

if [[ ! -f "${WSL_BUILD_DIR}/modules/yourmaps-native/android/build.gradle" ]]; then
  echo "[yourmaps-wsl] ERROR: modules/yourmaps-native/android/build.gradle missing after sync!" >&2
  exit 1
fi

cd "${WSL_BUILD_DIR}"

# --- 3. Load EXPO_PUBLIC_* variables from .env ---
if [[ -f "${WIN_PROJECT_DIR}/.env" ]]; then
  log "Loading environment variables from .env..."
  set -a
  # Strip Windows CRLF if present before sourcing
  # shellcheck disable=SC1090
  source <(tr -d '\r' < "${WIN_PROJECT_DIR}/.env")
  set +a
fi

export EXPO_PUBLIC_PACK_MANIFEST_URL="${EXPO_PUBLIC_PACK_MANIFEST_URL:-https://github.com/Zeed111/YourMaps/releases/latest/download/manifest.json}"
echo "  EXPO_PUBLIC_PACK_MANIFEST_URL=${EXPO_PUBLIC_PACK_MANIFEST_URL}"

# --- 4. Install Linux node_modules (skip full reinstall if lockfile unchanged) ---
LOCK_HASH="$(sha256sum package-lock.json | awk '{print $1}')"
LOCK_MARKER="${WSL_BUILD_DIR}/node_modules/.yourmaps-lock-sha"

if [[ "${DO_CLEAN}" == "true" || ! -d node_modules || ! -f "${LOCK_MARKER}" || "$(cat "${LOCK_MARKER}")" != "${LOCK_HASH}" ]]; then
  log "Installing Linux npm dependencies (npm ci)..."
  npm ci --no-audit --no-fund
  echo "${LOCK_HASH}" > "${LOCK_MARKER}"
else
  log "Linux node_modules up to date (skipping npm ci)."
fi

# --- 5. Expo CNG Prebuild for Android ---
log "Running Expo CNG prebuild (android)..."
if [[ "${DO_CLEAN}" == "true" || ! -d android ]]; then
  npx expo prebuild --platform android --clean --no-install
else
  npx expo prebuild --platform android --no-install
fi

# Ensure sdk.dir points to WSL ANDROID_HOME
printf "sdk.dir=%s\n" "${ANDROID_HOME}" > android/local.properties

# --- 6. Compile APK with Gradle ---
GRADLE_TASK="assembleRelease"
APK_SUBPATH="app/build/outputs/apk/release/app-release.apk"
if [[ "${VARIANT}" == "debug" ]]; then
  GRADLE_TASK="assembleDebug"
  APK_SUBPATH="app/build/outputs/apk/debug/app-debug.apk"
fi

GRADLE_ARGS=(
  "${GRADLE_TASK}"
  "--no-daemon"
)

if [[ "${FAST_ARM64}" == "true" ]]; then
  GRADLE_ARGS+=("-PreactNativeArchitectures=arm64-v8a")
fi

# Optional custom release signing via env vars
if [[ -n "${YOURMAPS_KEYSTORE_PATH:-}" ]]; then
  GRADLE_ARGS+=(
    "-PMYAPP_UPLOAD_STORE_FILE=${YOURMAPS_KEYSTORE_PATH}"
    "-PMYAPP_UPLOAD_KEY_ALIAS=${YOURMAPS_KEY_ALIAS:-yourmaps}"
    "-PMYAPP_UPLOAD_STORE_PASSWORD=${YOURMAPS_KEYSTORE_PASSWORD:-}"
    "-PMYAPP_UPLOAD_KEY_PASSWORD=${YOURMAPS_KEY_PASSWORD:-${YOURMAPS_KEYSTORE_PASSWORD:-}}"
  )
fi

log "Building Android APK (./gradlew ${GRADLE_ARGS[*]})..."
cd "${WSL_BUILD_DIR}/android"
chmod +x ./gradlew
./gradlew "${GRADLE_ARGS[@]}"

BUILT_APK="${WSL_BUILD_DIR}/android/${APK_SUBPATH}"
if [[ ! -f "${BUILT_APK}" ]]; then
  echo "[yourmaps-wsl] ERROR: Expected APK not found at ${BUILT_APK}" >&2
  exit 1
fi

# --- 7. Copy finished APK back to Windows dist/ folder ---
mkdir -p "${OUT_DIR}"
TIMESTAMP="$(date +%Y%m%d-%H%M)"
SUFFIX="${VARIANT}"
if [[ "${FAST_ARM64}" == "true" ]]; then
  SUFFIX="${VARIANT}-arm64"
fi
DEST_APK="${OUT_DIR}/yourmaps-${SUFFIX}-${TIMESTAMP}.apk"
cp -f "${BUILT_APK}" "${DEST_APK}"

APK_SIZE="$(ls -lh "${DEST_APK}" | awk '{print $5}')"
log "APK build succeeded!"
echo "  WSL path:     ${DEST_APK}"
echo "  Windows path: C:\\Users\\Zeed\\YourMaps\\dist\\$(basename "${DEST_APK}")"
echo "  Size:         ${APK_SIZE}"
echo ""
echo "Install on a connected phone from Windows PowerShell:"
echo "  adb install -r \"C:\\Users\\Zeed\\YourMaps\\dist\\$(basename "${DEST_APK}")\""
