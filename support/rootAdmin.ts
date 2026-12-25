import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Api } from './api';
import { env } from './env';
import { withLock } from './lock';
import { SecondFactor } from './mfa';

// Kept between runs: the workers share the account, and a stack that is still up has its second factor.
const id = createHash('sha256').update(`${env.baseURL} ${env.adminEmail}`).digest('hex');
const FILE = join('.auth', `root-admin-${id.slice(0, 12)}.json`);

async function savedFactor(): Promise<SecondFactor | undefined> {
  const saved = await readFile(FILE, 'utf8').then(
    (text) => JSON.parse(text) as SecondFactor,
    () => undefined,
  );
  if (env.adminTOTPSecret && saved?.secret !== env.adminTOTPSecret) {
    return new SecondFactor(env.adminTOTPSecret);
  }
  return saved && new SecondFactor(saved.secret, saved.recoveryCodes, saved.lastStep);
}

async function save(factor: SecondFactor) {
  await mkdir('.auth', { recursive: true });
  await writeFile(FILE, JSON.stringify(factor), { mode: 0o600 });
}

/**
 * Checks the account before the tests. On a shared site (E2E_ADMIN_TOTP_SECRET) another run may have replaced the
 * recovery codes since, so this run gets its own, here, where waiting for a new app code takes no test's time.
 */
export async function prepareRootAdmin(): Promise<void> {
  if (!env.adminTOTPSecret) return asRootAdmin(async () => {});
  const factor = await savedFactor();
  if (factor) await save(new SecondFactor(factor.secret, [], factor.lastStep));
  await asRootAdmin((root) => root.code());
}

/**
 * Runs fn as the System Admin of E2E_ADMIN_EMAIL, one worker at a time: each sign-in ends the account's
 * previous session. The first sign-in on a fresh stack sets up its second factor.
 */
export function asRootAdmin<T>(fn: (root: Api) => Promise<T>): Promise<T> {
  return withLock('root-admin', async () => {
    const factor = await savedFactor();
    let root: Api | undefined;
    try {
      root = await Api.login(env.adminEmail, env.adminPassword, 'MOBILE', factor);
      return await fn(root);
    } finally {
      const used = root?.mfa ?? factor; // a code is spent, whatever came of it
      if (used) await save(used);
    }
  });
}
