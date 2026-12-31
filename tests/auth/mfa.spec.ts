import { publicApi } from '../../support/api';
import { expect, test } from '../../support/fixtures';
import {
  adminSite,
  enterCode,
  enterPassword,
  setUpSecondFactor,
  signIn,
  signInStaff,
} from '../../support/pages/auth';

// The setup of staff at the first sign-in (E2E-MFA-01) is part of E2E-USR-01; the locks, the reset and Google
// are tested through the API by the blackbox suite.
test.describe('Two-factor sign-in', () => {
  test('E2E-MFA-03 · A remembered device asks for no code until it is forgotten', async ({
    page,
    accounts,
  }) => {
    const staff = await accounts.staff('REVIEWER');
    const signOut = async () => {
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/login/);
    };

    await enterPassword(page, adminSite('/login'), staff.email, staff.password);
    await page.getByLabel('Do not ask again on this device for 30 days').check();
    // Not a recovery code: whoever signs in with one does not have the phone, and no device is remembered.
    await enterCode(page, await staff.api.mfa!.appCode());
    await expect(page).toHaveURL(adminSite('/'));

    await signOut();
    await enterPassword(page, adminSite('/login'), staff.email, staff.password);
    await expect(page).toHaveURL(adminSite('/'));

    await page.goto(adminSite('/account'));
    await page.getByRole('button', { name: 'Forget all remembered devices' }).click();
    await expect(page.getByText(/Every device asks for a code again/)).toBeVisible();
    await signOut();
    await signInStaff(page, staff);
  });

  test(
    'E2E-MFA-04 · A student turns it on and off',
    { tag: '@smoke' },
    async ({ page, newBrowser, accounts }) => {
      const student = await accounts.customer('STUDENT');
      await signIn(page, student.email, student.password);
      await page.goto('/account');
      const section = page.getByRole('region', { name: 'Two-factor sign-in' });
      await expect(section.getByText(/It is off/)).toBeVisible();

      await section.getByRole('button', { name: 'Turn on' }).click();
      await section.getByLabel('Password', { exact: true }).fill(student.password);
      await section.getByRole('button', { name: 'Continue' }).click();
      const mfa = await setUpSecondFactor(page);
      await expect(section.getByText(/Recovery codes left: 10/)).toBeVisible();

      // Another browser is asked for a code now; a wrong one is told, a recovery code signs in.
      const other = await newBrowser();
      await enterPassword(other, '/login', student.email, student.password);
      await enterCode(other, '000000');
      await expect(other.getByRole('alert')).toContainText('Attempts left: 4.');
      await enterCode(other, mfa.recoveryCodes.pop()!);
      await expect(other).toHaveURL('/');

      // That was the account's computer; the first browser was signed out by it.
      await other.goto('/account');
      const there = other.getByRole('region', { name: 'Two-factor sign-in' });
      await there.getByRole('button', { name: 'Turn off' }).click();
      await there.getByLabel('Code', { exact: true }).fill(await mfa.appCode());
      await there.getByRole('button', { name: 'Turn off' }).click();
      await expect(there.getByRole('button', { name: 'Turn on' })).toBeVisible();
      expect((await publicApi.login(student.email, student.password)).mfaRequired).toBe(false);
    },
  );
});
