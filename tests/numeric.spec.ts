import { devices, type Page } from '@playwright/test';
import type { QuestionInput } from '../support/api';
import { unique } from '../support/data';
import { expect, test, type Account } from '../support/fixtures';
import { adminSite, expectNotice, signIn, signInStaff } from '../support/pages/auth';
import {
  numericQuestion,
  QuestionEditor,
  statusBadge,
  textQuestion,
} from '../support/pages/questions';
import { newPack } from '../support/shop';

// Release Phases 7 and 7.5: questions whose answer is a number that the student writes, in the question bank and in
// exams. How a number is read and graded is checked by the blackbox suite.

/** A creator writes a question and a reviewer publishes it. */
async function publish(creator: Account, reviewer: Account, input: QuestionInput) {
  const { id } = await creator.api.createQuestion(input);
  await creator.api.act(id, 'submit-review');
  await reviewer.api.act(id, 'approve');
}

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

test.describe('Numeric questions in exams', () => {
  test('E2E-BLP-11 · A blueprint with rows of numeric questions', async ({
    page,
    accounts,
    asmoPack,
    newTopic,
  }) => {
    const [creator, reviewer] = await Promise.all([
      accounts.staff('CONTENT_CREATOR'),
      accounts.staff('REVIEWER'),
    ]);
    const topic = await newTopic();
    const name = unique('Numeric mock');
    for (let i = 0; i < 2; i++) {
      await publish(creator, reviewer, textQuestion([topic.id], unique('Choice')));
    }

    await signInStaff(page, creator);
    await page.goto(adminSite('/mock-exams/new'));
    const form = page.getByRole('form', { name: 'New blueprint' });
    await form.getByRole('checkbox', { name: asmoPack.name, exact: true }).check();
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByLabel('Total questions', { exact: true }).fill('3');
    await form.getByLabel('Time limit (minutes)', { exact: true }).fill('30');
    await form.getByRole('button', { name: 'Add topic' }).click();
    await form.getByLabel('Topic 1', { exact: true }).selectOption(topic.id);
    await form.getByLabel('Questions 1', { exact: true }).fill('2');
    await expect(form.getByLabel('Type of answer 1')).toHaveValue('CHOICE');

    // The topic is taken for multiple choice, not for numbers.
    await form.getByRole('button', { name: 'Add topic' }).click();
    const secondTopic = form.getByLabel('Topic 2', { exact: true });
    await expect(secondTopic.locator(`option[value="${topic.id}"]`)).toBeDisabled();
    await form.getByLabel('Type of answer 2').selectOption({ label: 'Number' });
    await secondTopic.selectOption(topic.id);
    await form.getByLabel('Questions 2', { exact: true }).fill('1');
    await form.getByRole('button', { name: 'Save' }).click();
    await expectNotice(page, 'Blueprint saved.');

    // The two multiple-choice questions do not fill the row of numbers.
    const bank = page.getByRole('region', { name: 'Question bank' });
    await expect(bank.getByRole('alert')).toContainText(
      `Topic ${topic.nameEn} (Number): needs 1, has 0`,
    );
    await expect(bank.getByRole('listitem')).toHaveCount(1);

    await publish(
      creator,
      reviewer,
      numericQuestion([topic.id], unique('Number'), '1/2', { lowestTerms: true }),
    );
    await page.reload();
    await expect(bank).toContainText('Ready: the published questions can fill this blueprint.');

    const sample = page.getByRole('region', { name: 'Sample exam' });
    await sample.getByRole('button', { name: 'Generate sample exam' }).click();
    const questions = sample.locator('ol > li');
    await expect(questions).toHaveCount(3);
    await expect(questions.nth(0)).toContainText('✓ Answer');
    await expect(questions.nth(1)).toContainText('✓ Answer');
    await expect(questions.nth(2)).toContainText('Answer: 1/2 · Only a fraction in lowest terms');
  });

  test('E2E-ATT-12 · Write numbers in an exam, with a keyboard and with a finger', async ({
    page,
    accounts,
    admin,
    newTopic,
    newBrowser,
  }) => {
    const [creator, reviewer, student, phoneStudent] = await Promise.all([
      accounts.staff('CONTENT_CREATOR'),
      accounts.staff('REVIEWER'),
      accounts.customer(),
      accounts.customer(),
    ]);
    const [pack, topic] = await Promise.all([newPack(admin, 'ACTIVE'), newTopic()]);
    const half = unique('Half of the cake');
    const grams = unique('Grams in a kilogram');
    const below = unique('Below zero');
    await publish(creator, reviewer, textQuestion([topic.id], unique('Choice')));
    await publish(creator, reviewer, numericQuestion([topic.id], half, '1/2'));
    await publish(creator, reviewer, numericQuestion([topic.id], grams, '1000'));
    await publish(creator, reviewer, numericQuestion([topic.id], below, '-1.5'));
    const blueprint = await creator.api.createBlueprint({
      examPackIds: [pack.id],
      name: unique('Numbers'),
      totalQuestions: 4,
      timeLimitMinutes: 30,
      status: 'ACTIVE',
      topicDistribution: [
        { topicId: topic.id, count: 1 },
        { topicId: topic.id, answerType: 'NUMERIC', count: 3 },
      ],
    });

    const open = async (p: Page, who: Account) => {
      await signIn(p, who.email, who.password);
      await p.goto(`/packs/${pack.id}`);
      await p.getByRole('button', { name: `Try ${blueprint.name} for free` }).click();
      await expect(p.getByText('0 of 4 answered')).toBeVisible();
    };
    const question = (p: Page, prompt: string) => p.getByRole('group').filter({ hasText: prompt });
    const submit = async (p: Page) => {
      await p.getByRole('button', { name: 'Submit' }).click();
      await p.getByRole('button', { name: 'Yes, submit' }).click();
      await expect(p.getByRole('heading', { name: 'Result' })).toBeVisible();
    };

    // On a computer: Enter saves and does not submit.
    await open(page, student);
    await expect(page.getByRole('group', { name: /^Question 1 / }).getByRole('radio')).toHaveCount(
      4,
    );
    const halfBox = question(page, half).getByRole('textbox');
    await halfBox.fill('2/4');
    await halfBox.press('Enter');
    await expect(page.getByText('1 of 4 answered')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Number pad' })).toHaveCount(0);

    // Two readings: the student chooses, and has no answer until then.
    const gramsBox = question(page, grams).getByRole('textbox');
    await gramsBox.fill('1.000');
    await gramsBox.press('Tab');
    await expect(page.getByRole('button', { name: '1.000 (decimal number)' })).toBeVisible();
    await expect(page.getByText('1 of 4 answered')).toBeVisible();
    await page.getByRole('button', { name: '1000', exact: true }).click();
    await expect(page.getByText('2 of 4 answered')).toBeVisible();
    await expect(gramsBox).toHaveValue('1000');

    // Not a number: it is said when the box is left, and does not stop the submit.
    const belowBox = question(page, below).getByRole('textbox');
    await belowBox.fill('3/');
    await belowBox.press('Tab');
    await expect(question(page, below).getByRole('alert')).toBeVisible();
    await expect(page.getByText('2 of 4 answered')).toBeVisible();

    // A reload keeps what was saved.
    await page.reload();
    await expect(halfBox).toHaveValue('2/4');
    await expect(belowBox).toHaveValue('');
    await submit(page);
    await expect(page.getByText('2 of 4 points')).toBeVisible();
    const halfResult = page.getByRole('listitem').filter({ hasText: half });
    await expect(halfResult).toContainText('Your answer2/4');
    await expect(halfResult).toContainText('Correct answer1/2');

    // On a phone: the exam's own pad, which never covers the box.
    const phone = await newBrowser(devices['Pixel 7']);
    await open(phone, phoneStudent);
    const pad = phone.getByRole('group', { name: 'Number pad' });
    for (const [prompt, keys, saved] of [
      [half, ['Decimal mark', '5'], '0.5'],
      [grams, ['1', '0', '0', '0', '0', 'Delete'], '1000'],
      [below, ['Minus sign', '3', 'Fraction bar', '2'], '-3/2'],
    ] as const) {
      const box = question(phone, prompt).getByRole('textbox');
      await box.tap();
      await expect(pad).toBeVisible();
      await expect
        .poll(async () => {
          const [b, p] = [await box.boundingBox(), await pad.boundingBox()];
          return b!.y + b!.height <= p!.y;
        })
        .toBe(true);
      for (const key of keys) await pad.getByRole('button', { name: key, exact: true }).tap();
      await pad.getByRole('button', { name: 'Done' }).tap();
      await expect(pad).toHaveCount(0);
      await expect(box).toHaveValue(saved);
    }
    await expect(phone.getByText('3 of 4 answered')).toBeVisible();
    await submit(phone);
    await expect(phone.getByText('3 of 4 points')).toBeVisible();
  });
});
