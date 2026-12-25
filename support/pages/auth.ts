import { expect, type Page } from '@playwright/test';
import type { Account } from '../fixtures';
import { env } from '../env';
import { SecondFactor } from '../mfa';

/** An address on the admin web (staff); plain paths are on the student web. */
export function adminSite(path = '/'): string {
  return env.adminURL + path;
}

/** Signs in on the student web's sign-in page and waits until the app moves on. */
export async function signIn(page: Page, email: string, password: string) {
  await enterPassword(page, '/login', email, password);
  await expect(page).not.toHaveURL(/\/login/);
}

/** Signs a staff account in on the admin web, with a code of its second factor. */
export async function signInStaff(page: Page, staff: Account) {
  await enterPassword(page, adminSite('/login'), staff.email, staff.password);
  await enterCode(page, await staff.api.code());
  await expect(page).not.toHaveURL(/\/login/);
}

/** The second step of a sign-in. */
export async function enterCode(page: Page, code: string) {
  await expect(page.getByRole('heading', { name: 'Two-factor sign-in' })).toBeVisible();
  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Adds the account that the page shows to an "authenticator app", and keeps the recovery codes. */
export async function setUpSecondFactor(page: Page): Promise<SecondFactor> {
  await expect(page.getByRole('img', { name: 'QR code for the authenticator app' })).toBeVisible();
  const key = await page.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).innerText();
  const mfa = new SecondFactor(key.replaceAll(' ', ''));
  await page.getByLabel('Code', { exact: true }).fill(await mfa.appCode());
  await page.getByRole('button', { name: 'Confirm' }).click();
  const codes = page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
  await expect(codes).toHaveCount(10);
  mfa.recoveryCodes = await codes.allInnerTexts();
  await page.getByRole('button', { name: 'I have saved them' }).click();
  return mfa;
}

/** The first step of a sign-in. */
export async function enterPassword(page: Page, loginURL: string, email: string, password: string) {
  await page.goto(loginURL);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Whether the browser is signed out: a signed-in-only page asks to sign in. */
export async function expectSignedOut(page: Page) {
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login\?next=%2Faccount/);
}

/** A success notice (role="status"; loading spinners share the role). */
export async function expectNotice(page: Page, text: string) {
  await expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();
}
