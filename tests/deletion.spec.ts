import { expect } from '@playwright/test';
import { publicApi } from '../support/api';
import { test } from '../support/fixtures';
import { Inbox } from '../support/mailpit';
import { adminSite, enterPassword, signIn, signInStaff } from '../support/pages/auth';

// Deleting one's own account (E2E-DEL-01 to 03): what the browser shows, and what a System Admin sees afterwards.
// The API checks every rule (the blackbox suite).

const PIN = '2468';

test.describe('Deleting an account', () => {
  test('E2E-DEL-01 · A parent finds the public page, deletes the account and is signed out', async ({
    page,
    newBrowser,
    accounts,
  }) => {
    const parent = await accounts.customer('PARENT');
    await parent.api.setPin(PIN);
    await parent.api.addProfile('Bi');
    const inbox = new Inbox(parent.email);
    await inbox.mark();

    // The page the app stores link to, for whoever is not signed in.
    await page.goto('/delete-account');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Delete your VietMath account',
    );
    await expect(
      page.getByRole('link', { name: (await publicApi.appConfig()).supportEmail }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Sign in and delete the account' }).click();
    await page.getByLabel('Email').fill(parent.email);
    await page.getByLabel('Password', { exact: true }).fill(parent.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    // Only the parent does it, not a child who holds the device.
    await page.getByRole('button', { name: 'Parent area' }).click();
    await page.getByLabel('Parent PIN (4 digits)').fill(PIN);
    await page.getByRole('button', { name: 'Open', exact: true }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Delete account' })).toBeVisible();
    await expect(page.getByText(`Account: ${parent.email}`)).toBeVisible();
    await expect(page.getByText('Child profiles deleted with all their results: 1.')).toBeVisible();
    const submit = page.getByRole('button', { name: 'Delete for good' });
    await page.getByLabel('Current password').fill(parent.password);
    await expect(submit).toBeDisabled();
    await page.getByRole('checkbox', { name: /I understand/ }).check();
    await submit.click();

    await expect(page.getByText('Your account has been deleted.')).toBeVisible();
    await expect(page).toHaveURL(/\/delete-account$/);
    expect((await inbox.nextMessage()).Subject).toContain('deleted');

    await enterPassword(page, '/login', parent.email, parent.password);
    await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');

    // The admin web keeps an empty shell that cannot be changed.
    const staff = await accounts.staff('SYSTEM_ADMIN');
    const adminPage = await newBrowser();
    await signInStaff(adminPage, staff);
    await adminPage.goto(adminSite(`/users/${parent.id}`));
    await expect(adminPage.getByRole('heading', { name: 'Deleted account' })).toBeVisible();
    await expect(adminPage.getByText(/This account was deleted on/)).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  });

  test('E2E-DEL-02, E2E-DEL-03 · A paid order comes first; money that arrives afterwards can go back', async ({
    page,
    newBrowser,
    accounts,
    admin,
    buyablePack,
  }) => {
    const student = await accounts.customer();
    const order = await student.api.buy(buyablePack.id);
    await signIn(page, student.email, student.password);

    // Open without a proof: deleting would cancel it.
    await page.goto('/account');
    await page.getByRole('link', { name: 'Delete my account' }).click();
    await expect(page.getByText(/Unpaid orders are cancelled/)).toBeVisible();
    await expect(page.getByRole('link', { name: order.code })).toBeVisible();

    await student.api.sendProof(order.id);
    await page.reload();
    await expect(page.getByText(/The account cannot be deleted yet/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete for good' })).toHaveCount(0);

    // On a phone, where the end of the form is far below what the next page starts with.
    await page.setViewportSize({ width: 390, height: 800 });

    // Decided: the plan ends with the account, and the next order is cancelled with it.
    await admin.confirmOrder(order.id, 499000);
    const open = await student.api.buy(buyablePack.id);
    await page.reload();
    await expect(page.getByText(/Plans that are still running end/)).toBeVisible();
    await expect(page.getByRole('link', { name: open.code })).toBeVisible();
    await page.getByLabel('Current password').fill(student.password);
    await page.getByRole('checkbox', { name: /I understand/ }).check();
    await page.getByRole('button', { name: 'Delete for good' }).click();
    await expect(page.getByText('Your account has been deleted.')).toBeInViewport();

    const staff = await accounts.staff('SYSTEM_ADMIN');
    const adminPage = await newBrowser();
    await signInStaff(adminPage, staff);
    await adminPage.goto(adminSite(`/orders/${open.id}`));
    await expect(adminPage.getByText('Deleted account', { exact: true })).toBeVisible();
    const refund = adminPage.getByRole('form', { name: 'Record the refund' });
    await refund.getByLabel('Amount (VND)').fill('499000');
    await refund.getByLabel('Bank reference').fill('FT2627900001');
    await refund.getByRole('button', { name: 'Record the refund' }).click();
    await expect(adminPage.getByText(/so nobody is e-mailed/)).toBeVisible();
  });
});
