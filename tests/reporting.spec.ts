import { expect, type Page } from '@playwright/test';
import type { Account } from '../support/fixtures';
import { test } from '../support/fixtures';
import { adminSite, signIn, signInStaff } from '../support/pages/auth';
import { ownShopPack } from '../support/shop';
import type { Api, ExamPack } from '../support/api';

// Release Phase 6: a student's progress (E2E-PRG-01), what a parent sees (E2E-PRG-02), the gap report of the
// admin (E2E-RPT-01) and linking parents to students (E2E-LINK-04). The API checks every rule (the blackbox
// suite); here the screens: the student web and the admin web.

/** A student who owns the pack and has finished one exam of it (answered through the API). */
async function studentWithAnExam(
  accounts: { customer: () => Promise<Account> },
  admin: Api,
  pack: ExamPack,
  blueprintId: string,
): Promise<Account> {
  const student = await accounts.customer();
  const order = await student.api.buy(pack.id);
  await student.api.sendProof(order.id);
  await admin.confirmOrder(order.id);
  const exam = await student.api.startMock(blueprintId, pack.id);
  await student.api.answer(exam.attemptId, 0, 'A');
  await student.api.submit(exam.attemptId);
  return student;
}

async function startExamAndSubmit(page: Page, packId: string) {
  await page.goto(`/packs/${packId}`);
  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page).toHaveURL(/\/exams\/[0-9a-f-]+$/);
  await page
    .getByRole('group', { name: /^Question 1/ })
    .getByRole('radio', { name: /^A/ })
    .check();
  await expect(page.getByText('1 of 4 answered')).toBeVisible();
  await page.getByRole('button', { name: 'Submit' }).click();
  await page.getByRole('button', { name: 'Yes, submit' }).click();
  await expect(page).toHaveURL(/\/result$/);
}

test.describe('Progress and parents (student web)', () => {
  test('E2E-PRG-01 · A student’s progress reflects a new attempt in the same session', async ({
    page,
    accounts,
    admin,
    buyablePack,
    timoPack,
  }) => {
    const student = await accounts.customer();
    const order = await student.api.buy(buyablePack.id);
    await student.api.sendProof(order.id);
    await admin.confirmOrder(order.id);
    await signIn(page, student.email, student.password);

    await page
      .getByRole('navigation', { name: 'Main', exact: true })
      .getByRole('link', { name: 'Progress' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'My progress' })).toBeVisible();
    await expect(page.getByText(/No finished exam or practice yet/)).toBeVisible();

    // An exam submitted in this very session shows when the student comes back to Progress.
    await startExamAndSubmit(page, buyablePack.id);
    await page
      .getByRole('navigation', { name: 'Main', exact: true })
      .getByRole('link', { name: 'Progress' })
      .click();
    await expect(page.locator('dt:has-text("Finished attempts") + dd')).toHaveText('1');
    await expect(page.locator('dt:has-text("Questions answered") + dd')).toHaveText('4');
    await expect(page.getByRole('meter')).toHaveCount(1);
    await expect(
      page.getByRole('img', { name: /Accuracy of each finished attempt/ }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Exam' })).toHaveAttribute(
      'href',
      /\/exams\/[0-9a-f-]+\/result$/,
    );

    // Limited to a pack the student did not take: an empty report, not an error.
    await page.getByLabel('Exam pack').selectOption(timoPack.id);
    await expect(page.getByText(/No finished exam or practice yet/)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('E2E-PRG-02 · A parent sees only linked children, and only reads', async ({
    page,
    accounts,
    admin,
    newBrowser,
  }) => {
    const { pack, blueprintId } = await ownShopPack(admin);
    const child = await studentWithAnExam(accounts, admin, pack, blueprintId);
    const stranger = await studentWithAnExam(accounts, admin, pack, blueprintId);
    const parent = await accounts.customer('PARENT');
    await admin.linkParent(parent.id, child.id);

    await signIn(page, parent.email, parent.password);
    await page
      .getByRole('navigation', { name: 'Main', exact: true })
      .getByRole('link', { name: 'My children' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'My children' })).toBeVisible();
    await expect(page.getByText(child.fullName)).toBeVisible();
    await expect(page.getByText(stranger.fullName)).toHaveCount(0);

    // The progress of the child, read-only: no link to the result of an attempt.
    await page.getByRole('link', { name: 'View progress' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: `Progress of ${child.fullName}` }),
    ).toBeVisible();
    await expect(page.locator('dt:has-text("Finished attempts") + dd')).toHaveText('1');
    await expect(page.getByRole('link', { name: 'Exam' })).toHaveCount(0);

    // A student that is not linked: the API's 403, shown.
    await page.goto(`/children/${stranger.id}`);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('Finished attempts')).toHaveCount(0);

    // A parent has no student pages, and a student no parent pages.
    await page.goto('/progress');
    await expect(page).toHaveURL('/');
    const second = await newBrowser();
    await signIn(second, child.email, child.password);
    await second.goto('/children');
    await expect(second).toHaveURL('/');
  });
});

test.describe('Reports and parent links (admin web)', () => {
  test('E2E-RPT-01 · The gap report flags what the bank lacks', async ({
    page,
    accounts,
    admin,
  }) => {
    const { pack, blueprintId } = await ownShopPack(admin);
    const ready = (await admin.blueprints()).find((b) => b.id === blueprintId)!;
    const topicId = ready.topicDistribution[0]!.topicId;
    // A draft that asks for more questions of the topic than the bank has published (6).
    const short = await admin.createBlueprint({
      examPackIds: [pack.id],
      name: `Short ${pack.id.slice(0, 8)}`,
      totalQuestions: 9,
      timeLimitMinutes: 30,
      status: 'DRAFT',
      topicDistribution: [{ topicId, count: 9 }],
    });

    const sysAdmin = await accounts.staff('SYSTEM_ADMIN');
    await signInStaff(page, sysAdmin.email, sysAdmin.password);
    await page
      .getByRole('navigation', { name: 'Staff', exact: true })
      .getByRole('link', { name: 'Reports' })
      .click();
    await page.getByLabel('Exam pack').selectOption(pack.id);
    await expect(page).toHaveURL(adminSite(`/reports?examPackId=${pack.id}`));

    const shortSection = page.getByRole('region', { name: short.name });
    await expect(shortSection.getByText('Not enough questions')).toBeVisible();
    const topicRow = shortSection.getByRole('row').filter({ hasText: /9\s*6/ });
    await expect(topicRow).toHaveClass(/bg-red-50/);
    await expect(shortSection.getByText(/needs 9, has 6/)).toBeVisible();

    const readySection = page.getByRole('region', { name: ready.name });
    await expect(readySection.getByText('Ready', { exact: true })).toBeVisible();
    await expect(readySection.getByRole('listitem')).toHaveCount(0);
  });

  test('E2E-LINK-04 · The admin links a parent to a student, and removes the link', async ({
    page,
    accounts,
  }) => {
    const sysAdmin = await accounts.staff('SYSTEM_ADMIN');
    const parent = await accounts.customer('PARENT');
    const student = await accounts.customer();
    await signInStaff(page, sysAdmin.email, sysAdmin.password);

    await page.goto(adminSite(`/users/${parent.id}`));
    const section = page.getByRole('region', { name: 'Children' });
    await expect(section.getByText('No student is linked to this parent yet.')).toBeVisible();

    await section.getByLabel('Find a student to link').fill(student.email);
    await section.getByRole('button', { name: 'Search' }).click();
    await section.getByRole('button', { name: `Link ${student.fullName}` }).click();
    await expect(section.getByText('Already linked')).toBeVisible();
    expect((await parent.api.children()).map((c) => c.id)).toEqual([student.id]);

    // A disabled student stays in the admin's list and leaves the parent's.
    await sysAdmin.api.updateUser(student.id, { status: 'DISABLED' });
    await page.reload();
    await expect(section.getByText('Disabled', { exact: true })).toBeVisible();
    expect(await parent.api.children()).toEqual([]);
    await sysAdmin.api.updateUser(student.id, { status: 'ACTIVE' });
    expect((await parent.api.children()).map((c) => c.id)).toEqual([student.id]);

    // Removing a link takes a second click.
    await page.reload();
    await section.getByRole('button', { name: `Remove ${student.fullName}`, exact: true }).click();
    await section.getByRole('button', { name: 'Cancel' }).click();
    expect(await parent.api.children()).toHaveLength(1);
    await section.getByRole('button', { name: `Remove ${student.fullName}`, exact: true }).click();
    await section.getByRole('button', { name: `Remove ${student.fullName} for good` }).click();
    await expect(section.getByText('No student is linked to this parent yet.')).toBeVisible();
    expect(await parent.api.children()).toEqual([]);
  });
});
