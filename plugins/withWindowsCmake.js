const { withAppBuildGradle } = require('expo/config-plugins');

const PREFERRED_CMAKE_VERSION = '3.31.6';
const MARKER = '// [withWindowsCmake] Prefer CMake 3.31.6+';

/**
 * Configures Android `:app` to use CMake 3.31.6 (Ninja 1.12+, Windows long-path aware)
 * whenever it is installed in the local Android SDK, preventing Windows 260-char
 * MAX_PATH failures during React Native C++ codegen builds.
 */
module.exports = function withWindowsCmake(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      return mod;
    }

    const contents = mod.modResults.contents;
    if (contents.includes(MARKER)) {
      return mod;
    }

    const snippet = [
      `    ${MARKER}`,
      `    if (android.sdkDirectory != null && new File(android.sdkDirectory, "cmake/${PREFERRED_CMAKE_VERSION}").exists()) {`,
      `        externalNativeBuild {`,
      `            cmake {`,
      `                version "${PREFERRED_CMAKE_VERSION}"`,
      `            }`,
      `        }`,
      `    }`,
    ].join('\n');

    mod.modResults.contents = contents.replace(
      /(\bandroid\s*\{\s*\r?\n)/,
      `$1${snippet}\n`
    );

    return mod;
  });
};
