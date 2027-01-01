/**
 * Tests of the loading of the `.env` files.
 *
 * The rule that keeps the tests safe lives here: a protected value that is
 * already in the environment is never replaced by a `.env` file. So the
 * `apps/server/.env` of the shop cannot take the URL of the test database
 * away.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadEnvironmentFiles, readEnvFile } from '../src/config/environment-files.cjs';

const folders: string[] = [];

/** A folder with a root `.env` and an `apps/server/.env`. */
function createProject(rootEnv: string, serverEnv: string): { repoRoot: string; serverRoot: string } {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'wm-env-'));
  folders.push(repoRoot);

  const serverRoot = path.join(repoRoot, 'apps', 'server');
  mkdirSync(serverRoot, { recursive: true });

  writeFileSync(path.join(repoRoot, '.env'), rootEnv, 'utf8');
  writeFileSync(path.join(serverRoot, '.env'), serverEnv, 'utf8');

  return { repoRoot, serverRoot };
}

afterEach(() => {
  while (folders.length > 0) {
    rmSync(folders.pop() as string, { recursive: true, force: true });
  }
});

describe('a protected value', () => {
  test('is not replaced by the .env of the server', () => {
    const { repoRoot, serverRoot } = createProject(
      '',
      'DATABASE_URL=postgresql://server@localhost:5432/server_db\n',
    );

    const env: NodeJS.ProcessEnv = { DATABASE_URL: 'postgresql://given@localhost:5432/given_db' };
    loadEnvironmentFiles({ repoRoot, serverRoot, env, protect: ['DATABASE_URL'] });

    expect(env.DATABASE_URL).toBe('postgresql://given@localhost:5432/given_db');
  });

  test('is not replaced by the .env of the root', () => {
    const { repoRoot, serverRoot } = createProject(
      'DATABASE_URL=postgresql://root@localhost:5432/root_db\n',
      '',
    );

    const env: NodeJS.ProcessEnv = { DATABASE_URL: 'postgresql://given@localhost:5432/given_db' };
    loadEnvironmentFiles({ repoRoot, serverRoot, env, protect: ['DATABASE_URL'] });

    expect(env.DATABASE_URL).toBe('postgresql://given@localhost:5432/given_db');
  });

  test('comes from the files when the environment does not have it', () => {
    const { repoRoot, serverRoot } = createProject(
      '',
      'DATABASE_URL=postgresql://server@localhost:5432/server_db\n',
    );

    const env: NodeJS.ProcessEnv = {};
    loadEnvironmentFiles({ repoRoot, serverRoot, env, protect: ['DATABASE_URL'] });

    expect(env.DATABASE_URL).toBe('postgresql://server@localhost:5432/server_db');
  });

  test('keeps NODE_ENV of the test', () => {
    const { repoRoot, serverRoot } = createProject('', 'NODE_ENV=production\n');

    const env: NodeJS.ProcessEnv = { NODE_ENV: 'test' };
    loadEnvironmentFiles({ repoRoot, serverRoot, env, protect: ['NODE_ENV'] });

    expect(env.NODE_ENV).toBe('test');
  });
});

describe('a value that is not protected', () => {
  test('comes from the .env of the server', () => {
    const { repoRoot, serverRoot } = createProject(
      'DATABASE_URL=postgresql://root@localhost:5432/root_db\n',
      'DATABASE_URL=postgresql://server@localhost:5432/server_db\n',
    );

    const env: NodeJS.ProcessEnv = {};
    loadEnvironmentFiles({ repoRoot, serverRoot, env });

    expect(env.DATABASE_URL).toBe('postgresql://server@localhost:5432/server_db');
  });

  test('is taken from the environment when no file has it', () => {
    const { repoRoot, serverRoot } = createProject('', 'PORT=3000\n');

    const env: NodeJS.ProcessEnv = { HOST: '127.0.0.1' };
    loadEnvironmentFiles({ repoRoot, serverRoot, env });

    expect(env.HOST).toBe('127.0.0.1');
    expect(env.PORT).toBe('3000');
  });
});

describe('a .env file that cannot be read', () => {
  test('gives no values', () => {
    expect(readEnvFile(path.join(tmpdir(), 'wm-does-not-exist.env'))).toEqual({});
  });
});
