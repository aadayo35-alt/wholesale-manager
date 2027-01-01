/**
 * Loads the `.env` files of the project.
 *
 * The project has two `.env` files: one in the root of the repository and one
 * in `apps/server`. The file of the server wins over the file of the root,
 * because the file of the server holds the values of the installation.
 *
 * Some values can be protected. A protected value that is already in the
 * environment is never replaced by a file. The tests use that for
 * `DATABASE_URL`: the test bootstrap puts the URL of the test database into
 * the environment, and the `apps/server/.env` of the shop cannot take it away
 * again.
 *
 * The file is CommonJS on purpose: the TypeScript of the server, the Node
 * scripts of the tests and the browser verification scripts all read it.
 */
const { parse } = require('dotenv');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');

/**
 * The values of one `.env` file.
 *
 * A file that does not exist or cannot be read gives an empty result, so the
 * server can also run without any `.env` file at all.
 *
 * @param {string} file
 * @returns {Record<string, string>}
 */
function readEnvFile(file) {
  if (!existsSync(file)) return {};
  try {
    return parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Fills the environment with the values of the `.env` files.
 *
 * The order of the precedence is: the `.env` of the server wins over the
 * `.env` of the root, and a value that is already in the environment wins
 * over the `.env` of the root. A protected value in the environment wins over
 * every file.
 *
 * @param {{ repoRoot: string, serverRoot: string, env?: Record<string, string | undefined>, protect?: string[] }} options
 * @returns {Record<string, string | undefined>}
 */
function loadEnvironmentFiles(options) {
  const env = options.env ?? process.env;
  const protect = options.protect ?? [];

  const rootValues = readEnvFile(path.join(options.repoRoot, '.env'));
  const serverValues = readEnvFile(path.join(options.serverRoot, '.env'));

  const keys = new Set([
    ...Object.keys(rootValues),
    ...Object.keys(serverValues),
    ...Object.keys(env),
  ]);

  for (const key of keys) {
    const fromEnvironment = env[key];
    const fromServer = serverValues[key];
    const fromRoot = rootValues[key];

    if (protect.includes(key) && fromEnvironment !== undefined) {
      env[key] = fromEnvironment;
    } else if (fromServer !== undefined) {
      env[key] = fromServer;
    } else if (fromEnvironment !== undefined) {
      env[key] = fromEnvironment;
    } else if (fromRoot !== undefined) {
      env[key] = fromRoot;
    }
  }

  return env;
}

module.exports = { loadEnvironmentFiles, readEnvFile };
