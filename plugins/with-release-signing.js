/**
 * Signs release builds with Vault's private key instead of the shared debug key.
 *
 * The key + passwords live OUTSIDE the project, in the user-level
 * ~/.gradle/gradle.properties:
 *   vault.storeFile, vault.storePassword, vault.keyAlias, vault.keyPassword
 * If those are missing the release build FAILS (rather than silently using the debug key).
 * Note: the regexes below assume the `}` closing `debug {}` comes before any nested braces.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// vault-release-signing';

const SIGNING = `
        release { ${MARK}
            // Missing keys => release build stops with "missing storeFile"; debug builds unaffected.
            if (project.hasProperty('vault.storeFile')) {
                storeFile file(project.property('vault.storeFile'))
                storePassword project.property('vault.storePassword')
                keyAlias project.property('vault.keyAlias')
                keyPassword project.property('vault.keyPassword')
            }
        }`;

function applySigning(src) {
  if (src.includes(MARK)) return src;
  // 1. add a `release` signing config after the debug one
  src = src.replace(/(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/, `$1${SIGNING}`);
  // 2. point the release build type at it
  src = src.replace(
    /(release\s*\{[^{}]*?)signingConfig signingConfigs\.debug/,
    '$1signingConfig signingConfigs.release'
  );
  if (!src.includes('signingConfig signingConfigs.release')) {
    throw new Error('with-release-signing: could not patch android/app/build.gradle');
  }
  return src;
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    c.modResults.contents = applySigning(c.modResults.contents);
    return c;
  });
};
module.exports.applySigning = applySigning;
