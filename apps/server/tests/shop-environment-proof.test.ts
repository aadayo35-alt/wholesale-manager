/**
 * Proof that the `.env` files cannot take the test database away.
 *
 * The proof runs the same preparation as the test bootstrap, but in a
 * separate process and in a folder that holds a copy of a `apps/server/.env`
 * with the URL of the shop. The result must be the URL of the test database.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const folders: string[] = [];

/** The URL of the shop, the way it stands in the `.env` of the server. */
const SHOP_URL = 'postgresql://postgres:secret@localhost:5432/wholesale_manager?schema=public';

/** The URL the tests have to end up at. */
const TEST_URL = 'postgresql://postgres:secret@localhost:5432/wholesale_manager_test?schema=public';

/** A folder that holds an `apps/server/.env` with the URL of the shop. */
function createShop(): { repoRoot: string; serverRoot: string } {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'wm-shop-'));
  folders.push(repoRoot);

  const serverRoot = path.join(repoRoot, 'apps', 'server');
  mkdirSync(serverRoot, { recursive: true });
  writeFileSync(path.join(serverRoot, '.env'), `DATABASE_URL=${SHOP_URL}\n`, 'utf8');

  return { repoRoot, serverRoot };
}

afterEach(() => {
  while (folders.length > 0) {
    rmSync(folders.pop() as string, { recursive: true, force: true });
  }
});

describe('the proof that the .env of the shop is harmless', () => {
  test('the bootstrap ends up at the test database', async () => {
    const { repoRoot, serverRoot } = createShop();

    const helper = path.resolve(import.meta.dir, '..', 'src', 'lib', 'test-database.cjs');
    const preparation = path.resolve(import.meta.dir, 'test-environment.ts');

    const script = `
      import guard from ${JSON.stringify(helper)};
      import { prepareTestEnvironment } from ${JSON.stringify(preparation)};

      const testUrl = prepareTestEnvironment({
        repoRoot: ${JSON.stringify(repoRoot)},
        serverRoot: ${JSON.stringify(serverRoot)},
      });
      guard.assertTestDatabaseUrl(testUrl);
      process.stdout.write(testUrl);
    `;

    // The child gets a clean environment. Without this the child would
    // inherit the `DATABASE_URL` of the test run, and the proof would show
    // the URL of the test run instead of the URL that comes from the `.env`
    // of the shop. The `.env` of the shop has to be the only source here.
    const childEnv = { ...process.env };
    delete childEnv.DATABASE_URL;

    // The child runs in the folder of the temporary shop. Bun reads the
    // `.env` files of the folder it runs in, so this keeps the `.env` of the
    // project (and the `.env.test` of the test run) out of the proof.
    const child = Bun.spawn(['bun', 'run', '-'], {
      stdin: new TextEncoder().encode(script),
      stdout: 'pipe',
      stderr: 'pipe',
      env: childEnv,
      cwd: repoRoot,
    });

    const output = await new Response(child.stdout).text();
    const errors = await new Response(child.stderr).text();
    const code = await child.exited;

    expect(errors).toBe('');
    expect(code).toBe(0);
    expect(output).toBe(TEST_URL);
  });
});
