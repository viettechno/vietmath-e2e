import { expect, type Page } from '@playwright/test';
import { test } from '../support/fixtures';
import type { Api } from '../support/api';
import { adminSite, signIn, signInStaff } from '../support/pages/auth';

// Release Phase 6.6, personal and family plans (E2E-ORD-15): a parent buys for the profiles of the account on the
// student web, and the admin web shows whose plan it is. The API checks every rule (the blackbox suite, ORD-15).

const PIN = '2468';

/** Signs a parent in and opens the Parent area from the profile screen. */
async function openParentArea(page: Page, email: string, password: string) {
  await signIn(page, email, password);
  await expect(page.getByRole('heading', { name: 'Who is learning?' })).toBeVisible();
  await page.getByRole('button', { name: 'Parent area' }).click();
  await page.getByLabel('Parent PIN (4 digits)').fill(PIN);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My children' })).toBeVisible();
}

/** Pays the order on the page: proof on the student web, then the admin confirms it. */
async function pay(page: Page, admin: Api, amount: number) {
  await expect(page.getByRole('heading', { level: 1, name: /^Order / })).toBeVisible();
  const id = new URL(page.url()).pathname.split('/').pop()!;
  const form = page.getByRole('form', { name: 'Send proof' });
  await form.getByLabel('Sender name').fill('TRAN THI MAI');
  await form.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText('We have your proof and are checking the payment.')).toBeVisible();
  await admin.confirmOrder(id, amount);
  await page.reload();
  await expect(page.getByText('Payment confirmed. Your plan is ready.')).toBeVisible();
  return id;
}

test.describe('Family plans', () => {
  test('E2E-ORD-15 · A parent buys a personal plan, upgrades it, and gives a plan to another profile', async ({
    page,
    newBrowser,
    accounts,
    admin,
    buyablePack,
  }) => {
    const parent = await accounts.customer('PARENT');
    await parent.api.setPin(PIN);
    const bi = await parent.api.addProfile('Bi');
    await parent.api.addProfile('Na');
    await openParentArea(page, parent.email, parent.password);

    // A personal plan is for one profile.
    await page.goto(`/packs/${buyablePack.id}`);
    await expect(page.getByRole('radio', { name: /Personal plan · 499,000 VND/ })).toBeChecked();
    await expect(page.getByRole('radio', { name: /Family plan · 799,000 VND/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buy', exact: true })).toBeDisabled();
    await page.getByLabel('Who is it for?').selectOption('Bi');
    await page.getByRole('button', { name: 'Buy', exact: true }).click();
    await expect(page.getByText('Personal plan · Bi')).toBeVisible();
    await pay(page, admin, 499000);

    // The profile was deleted: the plan goes to another one, and stays there.
    await parent.api.deleteProfile(bi.id);
    await page.goto('/my-packs');
    await expect(page.getByText('The profile of this plan was deleted.')).toBeVisible();
    await page.getByLabel('Who is it for?').selectOption('Na');
    await page.getByRole('button', { name: 'Give the plan' }).click();
    await expect(page.getByText(/Personal plan · Na/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Give the plan' })).toHaveCount(0);

    // The upgrade costs the difference and gives every profile access.
    await page.goto(`/packs/${buyablePack.id}`);
    await expect(page.getByRole('button', { name: 'Renew for 499,000 VND' })).toBeVisible();
    await page.getByRole('button', { name: 'Upgrade to the family plan for 300,000 VND' }).click();
    await expect(page.getByText('Upgrade to the family plan')).toBeVisible();
    const upgrade = await pay(page, admin, 300000);
    await page.goto('/my-packs');
    await expect(page.getByText(/Family plan · Access until/)).toBeVisible();

    // A profile takes the exams, and is not offered a plan.
    await parent.api.addProfile('Lan');
    await page.getByRole('button', { name: 'Profile screen' }).click();
    await page.getByRole('button', { name: 'Lan', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Lan: change learner' })).toBeVisible();
    await page.goto(`/packs/${buyablePack.id}`);
    await expect(page.getByText(/You have access until/)).toBeVisible();
    await expect(page.getByText(/Family plan|Personal plan/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(Buy|Renew|Upgrade)/ })).toHaveCount(0);

    // The admin web names the account, the plan and the kind of order.
    const staff = await accounts.staff('SYSTEM_ADMIN');
    const adminPage = await newBrowser();
    await signInStaff(adminPage, staff.email, staff.password);
    await adminPage.goto(adminSite(`/orders/${upgrade}`));
    await expect(adminPage.getByText(parent.email)).toBeVisible();
    await expect(adminPage.getByText('Family plan')).toBeVisible();
    await expect(adminPage.getByText(/The end date does not change/)).toBeVisible();
    await adminPage.getByRole('link', { name: 'Entitlements of this account' }).click();
    await expect(adminPage.getByRole('cell', { name: 'Family plan' })).toBeVisible();
  });
});
