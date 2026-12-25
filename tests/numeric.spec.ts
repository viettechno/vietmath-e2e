import { unique } from '../support/data';
import { expect, test } from '../support/fixtures';
import { adminSite, expectNotice, signInStaff } from '../support/pages/auth';
import { QuestionEditor, statusBadge } from '../support/pages/questions';

// Release Phase 7: questions whose answer is a number that the student writes. How a number is read is checked by the
// blackbox suite.

test.describe('Numeric questions', () => {
  test('E2E-QB-13 · Write, review and publish a numeric question', async ({
    page,
    accounts,
    newTopic,
    newBrowser,
  }) => {
    const [creator, reviewer] = await Promise.all([
      accounts.staff('CONTENT_CREATOR'),
      accounts.staff('REVIEWER'),
    ]);
    const topic = await newTopic();
    const prompt = unique('What fraction of the cake is left');

    await signInStaff(page, creator);
    await page.goto(adminSite('/questions/new'));
    await new QuestionEditor(page).classify({ topics: [topic.nameEn] });
    await page.getByLabel('Question (English)').fill(prompt);
    await page.getByLabel('Type of answer').selectOption({ label: 'Number' });
    await expect(page.getByLabel('Number of answer choices')).toHaveCount(0);

    await page.getByLabel('The right number').fill('3 cm');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByRole('alert')).toContainText('this is not a number');

    await page.getByLabel('The right number').fill('2/4');
    await page.getByLabel(/Only a fraction in lowest terms/).check();
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByRole('alert')).toContainText('in lowest terms');

    await page.getByLabel('The right number').fill('1/2');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/questions\/[0-9a-fA-F-]{36}$/);
    const id = page.url().split('/').pop()!;
    expect(await creator.api.getQuestion(id)).toMatchObject({
      answerType: 'NUMERIC',
      numericAnswer: '1/2',
      lowestTerms: true,
    });

    await page.goto(adminSite(`/questions?topicId=${topic.id}`));
    await page.getByLabel('Type of answer').selectOption({ label: 'Multiple choice' });
    await expect(page.getByText('No questions match the filters.')).toBeVisible();
    await page.getByLabel('Type of answer').selectOption({ label: 'Number' });
    await expect(page.getByRole('link', { name: prompt })).toBeVisible();

    await creator.api.act(id, 'submit-review');
    const review = await newBrowser();
    await signInStaff(review, reviewer);
    await review.goto(adminSite(`/questions/${id}`));
    const preview = review.getByRole('region', { name: 'Preview' });
    await expect(preview.getByText('1/2')).toBeVisible();
    await expect(preview.getByText('Only a fraction in lowest terms')).toBeVisible();
    await review.getByRole('button', { name: 'Approve and publish' }).click();
    await expect(statusBadge(review)).toHaveText('Published');
  });

  test('E2E-QB-14 · A number that can be read in two ways', async ({
    page,
    accounts,
    newTopic,
  }) => {
    const creator = await accounts.staff('CONTENT_CREATOR');
    const topic = await newTopic();

    await signInStaff(page, creator);
    await page.goto(adminSite('/questions/new'));
    await new QuestionEditor(page).classify({ topics: [topic.nameEn] });
    await page.getByLabel('Question (English)').fill(unique('How many grams'));
    await page.getByLabel('Type of answer').selectOption({ label: 'Number' });
    await page.getByLabel('The right number').fill('12.500');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByRole('alert')).toContainText('can be read in two ways');
    await expect(page.getByRole('button', { name: '12.5 (decimal number)' })).toBeVisible();
    await page.getByRole('button', { name: '12500', exact: true }).click();
    await expectNotice(page, 'Question saved as a draft.');
    await expect(page.getByLabel('The right number')).toHaveValue('12500');

    // The other reading, from the question's own page.
    await page.getByLabel('The right number').fill('1.125');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('button', { name: '1.125 (decimal number)' }).click();
    await expectNotice(page, 'Changes saved.');
    const id = page.url().split('/').pop()!;
    expect((await creator.api.getQuestion(id)).numericAnswer).toBe('1.125');
  });

  test('E2E-PAR-09 · A numeric template whose answers are fractions', async ({
    page,
    accounts,
    newTopic,
  }) => {
    const creator = await accounts.staff('CONTENT_CREATOR');
    const topic = await newTopic();

    await signInStaff(page, creator);
    await page.goto(adminSite('/questions/new'));
    await new QuestionEditor(page).classify({ topics: [topic.nameEn] });
    await page.getByLabel(/Template: generate variants/).check();
    await page.getByLabel('Type of answer').selectOption({ label: 'Number' });
    await page.getByRole('group', { name: 'Variable 1' }).getByLabel('Maximum').fill('2');
    await page.getByLabel('Question (English)').fill(unique('{a} of 3 equal parts'));
    await page.getByLabel('Answer formula').fill('a / 3');

    await page.getByRole('button', { name: 'Preview 5 variants' }).click();
    await expect(page.getByText('Answer: 1/3')).toBeVisible();
    await expect(page.getByText('Answer: 2/3')).toBeVisible();

    await page.getByRole('button', { name: 'Save draft' }).click();
    await expectNotice(page, 'Question saved as a draft.');
    await expect(page.getByLabel('Answer formula')).toHaveValue('a / 3');
  });
});
