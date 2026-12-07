// The dashboard in a real browser, against a sandboxed server and the fake Claude.
import { test, expect } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

const sidebarRow = (page, name) => page.locator('aside .row').filter({ hasText: name }).first();

test('opens on Today with the greeting and the team in the sidebar', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.today h1')).toContainText('Tester');
  for (const name of ['Today', 'Inbox', 'Chief of Staff', 'Assistant', 'Manage bots', 'Settings']) await expect(sidebarRow(page, name)).toBeVisible();
  await expect(page.locator('#list svg.m').first()).toBeVisible(); // robot avatars render
});

test('chatting with a bot shows the reply and lists the chat under Recent', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Assistant').click();
  await expect(page.locator('.head .title')).toHaveText('Assistant');
  await page.locator('#input').fill('What is the capital of Spain?');
  await page.locator('#send').click();
  await expect(page.locator('.bubble.user').last()).toHaveText('What is the capital of Spain?');
  await expect(page.locator('.answer .body').last()).toHaveText('echo: What is the capital of Spain?');
  await expect(page.locator('aside .row.recent').first()).toContainText('What is the capital of Spain?');
});

test('tool work is folded into one line that expands', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Assistant').click();
  await page.locator('#input').fill('TOOL: check my habits');
  await page.keyboard.press('Enter');
  const card = page.locator('.card').last();
  await expect(card.locator('.ch')).toContainText('Ran 1 step');
  await card.locator('.ch').click();
  await expect(card.locator('.step')).toContainText('habits.mjs stats');
});

test('the avatar shows working, then a done check, then idle', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Culture').click();
  await page.locator('#input').fill('SLOW: a long think');
  await page.locator('#send').click();
  const avatar = sidebarRow(page, 'Culture').locator('svg.m');
  await expect(avatar).toHaveClass(/st-working/);
  await expect(avatar).toHaveClass(/st-done/, { timeout: 8000 });
  await expect(avatar).toHaveClass(/st-idle/, { timeout: 5000 });
});

test('attachments upload and show as a chip in the message', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Assistant').click();
  await page.locator('#fileInput').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('some notes') });
  await expect(page.locator('#attachRow .att')).toContainText('notes.txt');
  await page.locator('#send').click();
  await expect(page.locator('.bubble.user').last().locator('.att')).toContainText('notes.txt');
  await expect(page.locator('#attachRow')).toBeHidden();
});

test('a new bot can be created, used and deleted from Manage bots', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Manage bots').click();
  await page.getByRole('button', { name: 'New bot' }).click();
  await page.locator('[data-field="name"]').fill('Garden Helper');
  await page.locator('[data-field="description"]').fill('Plants and watering');
  await page.locator('[data-shape="hex"]').click();
  await page.locator('[data-field="instructions"]').fill('You are Garden Helper, you help with plants and watering schedules.');
  await page.getByRole('button', { name: 'Create bot' }).click();
  await expect(page.locator('.head .title')).toHaveText('Edit Garden Helper');
  await expect(sidebarRow(page, 'Garden Helper')).toBeVisible();

  await sidebarRow(page, 'Garden Helper').click();
  await page.locator('#input').fill('When should I water basil?');
  await page.locator('#send').click();
  await expect(page.locator('.answer .body').last()).toHaveText('echo: When should I water basil?');

  await sidebarRow(page, 'Manage bots').click();
  await page.locator('.mg-card').filter({ hasText: 'Garden Helper' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete bot' }).click();
  await expect(page.locator('.head .title')).toHaveText('Manage bots');
  await expect(sidebarRow(page, 'Garden Helper')).toHaveCount(0);
});

test('Settings shows the email connection and a one-time Telegram pairing code', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Settings').click();
  await expect(page.locator('#mailState')).toContainText('Not connected');
  await expect(page.locator('.steps-list')).toContainText(/\/start \d{6}/);
});

test('the inbox lists a bot waiting for an answer and can mark it done', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Coach').click();
  await page.locator('#input').fill('ASK: plan my week');
  await page.locator('#send').click();
  await expect(page.locator('.answer .body').last()).toHaveText('Which option do you prefer?');
  await sidebarRow(page, 'Inbox').click();
  const item = page.locator('.in-item').filter({ hasText: 'Coach is waiting for your answer' });
  await expect(item).toBeVisible();
  await item.getByRole('button', { name: 'Done' }).click();
  await expect(item).toHaveCount(0);
});

test('Feel settings turn animations off and the choice survives a reload', async ({ page }) => {
  await page.goto('/');
  await sidebarRow(page, 'Settings').click();
  await expect(page.locator('[data-feel="motion"]')).toBeChecked();
  await page.locator('label.switch').filter({ hasText: 'Animations' }).click();
  await expect(page.locator('html')).toHaveClass(/no-motion/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/no-motion/);
  const anim = await page.locator('#list svg.m .m-eyes').first().evaluate((el) => getComputedStyle(el).animationName);
  expect(anim).toBe('none');
  await sidebarRow(page, 'Settings').click();
  await page.locator('label.switch').filter({ hasText: 'Animations' }).click();
  await expect(page.locator('html')).not.toHaveClass(/no-motion/);
});

test('the home composer sends to the chosen agent', async ({ page }) => {
  await page.goto('/');
  await page.locator('#homeAgent').selectOption('assistant');
  await page.locator('#homeInput').fill('Hello from home');
  await page.keyboard.press('Enter');
  await expect(page.locator('.head .title')).toHaveText('Assistant');
  await expect(page.locator('.answer .body').last()).toHaveText('echo: Hello from home');
});

test('the evening check-in logs the score and shows it on Today', async ({ page }) => {
  await page.goto('/');
  const day = new Date().getDay();
  test.skip(day === 0 || (day === 1 && new Date().getHours() < 4), 'Sunday is off: no check-in form');
  const ck = page.locator('#checkin');
  await expect(ck.locator('h2')).toContainText('Check-in');
  for (const k of ['dw1', 'body', 'mind']) await ck.locator(`label.switch:has([data-pt="${k}"])`).click();
  await expect(page.locator('#ckScore')).toHaveText('3/5');
  await page.locator('#ckIt').fill('2');
  await page.locator('#ckSave').click();
  await expect(page.locator('#toast')).toContainText("tomorrow's first task"); // required field
  await page.locator('#ckFirst').fill('Apply to GMV first');
  await page.locator('#ckSave').click();
  await expect(ck.locator('h2')).toContainText('Checked in');
  await expect(ck.locator('.ck-score')).toHaveText('3/5');
  await expect(ck).toContainText('Apply to GMV first');
  await ck.getByRole('button', { name: 'Edit' }).click();
  await ck.locator('label.switch:has([data-pt="dw2"])').click();
  await page.locator('#ckSave').click();
  await expect(ck.locator('.ck-score')).toHaveText('4/5');
});
