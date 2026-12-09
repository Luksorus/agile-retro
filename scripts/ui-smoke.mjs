import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { config } from 'dotenv';
import { mkdir } from 'node:fs/promises';
import { pngAvatar } from './fixtures/avatar.mjs';

config({ path: new URL('../.env', import.meta.url), quiet: true });
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const children = []; const emails = []; let browser; const failures = [];
async function waitFor(url) {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(400) })).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Service did not start: ' + url);
}
function start(args, cwd = process.cwd()) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, PORT: '3102', WEB_ORIGIN: 'http://localhost:5183', API_PROXY_TARGET: 'http://127.0.0.1:3102' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = ''; child.stdout.on('data', v => { logs += v; }); child.stderr.on('data', v => { logs += v; });
  child.on('exit', code => { if (code && code !== 0) console.error('Child exited:', code, logs.slice(-1500)); }); children.push(child);
}
async function account(page, name) {
  const email = `ui-${randomUUID()}@example.test`; emails.push(email);
  await page.getByRole('button', { name: 'Регистрация', exact: true }).click();
  await page.getByLabel('Имя', { exact: true }).fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  const password = 'UI-test-' + randomUUID();
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Показать пароль', exact: true }).click();
  assert.equal(await page.getByLabel('Пароль', { exact: true }).getAttribute('type'), 'text');
  await page.getByRole('button', { name: 'Скрыть пароль', exact: true }).click();
  await page.getByLabel('Повторите пароль', { exact: true }).fill(password + '-mismatch');
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await page.getByRole('alert').getByText('Пароли не совпадают', { exact: true }).waitFor();
  await page.getByLabel('Повторите пароль', { exact: true }).fill(password);
  await page.locator('#avatar-file').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from(pngAvatar().split(',')[1], 'base64') });
  await page.getByRole('button', { name: 'Убрать аватар', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
}
try {
  start(['apps/server/dist/main.js']);
  start(['../../node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5183'], process.cwd() + '/apps/web');
  await Promise.all([waitFor('http://127.0.0.1:3102/api/health'), waitFor('http://127.0.0.1:5183')]);
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
  const hostContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const memberContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const host = await hostContext.newPage(); const member = await memberContext.newPage();
  for (const page of [host, member]) page.on('pageerror', error => failures.push(error.message));
  await mkdir('test-results/ui', { recursive: true });
  await host.goto('http://localhost:5183'); await host.getByRole('heading', { name: 'С возвращением' }).waitFor();
  await host.screenshot({ path: 'test-results/ui/01-auth.png', fullPage: true });
  await account(host, 'Проверка Ведущий');
  await host.getByRole('heading', { name: 'С какой командой работаем?', exact: true }).waitFor();
  await host.getByRole('button', { name: 'Профиль и настройки', exact: true }).click();
  await host.locator('.account-popover').getByRole('button', { name: /^Мой профиль/ }).click();
  await host.getByRole('dialog').getByLabel('Имя', { exact: true }).fill('Aera UI Host');
  await host.getByRole('dialog').getByLabel('О себе', { exact: true }).fill('Profile editing smoke test');
  await host.getByRole('button', { name: 'Сохранить профиль', exact: true }).click();
  await host.getByRole('dialog').waitFor({ state: 'hidden' });
  await host.getByRole('button', { name: 'Профиль и настройки', exact: true }).getByText('Aera UI Host', { exact: true }).waitFor();
  await host.getByRole('button', { name: 'Профиль и настройки', exact: true }).click();
  await host.locator('.account-popover').getByRole('button', { name: /^Настройки/ }).click();
  await host.getByRole('radio', { name: 'Тёмная', exact: true }).check();
  assert.equal(await host.locator('html').getAttribute('data-theme'), 'dark');
  await host.screenshot({ path: 'test-results/ui/07-dark-settings.png', fullPage: true });
  await host.reload();
  await host.getByRole('heading', { name: 'С какой командой работаем?', exact: true }).waitFor();
  assert.equal(await host.locator('html').getAttribute('data-theme'), 'dark');
  await host.getByRole('button', { name: 'Профиль и настройки', exact: true }).click();
  await host.locator('.account-popover').getByRole('button', { name: /^Мой профиль/ }).click();
  assert.equal(await host.getByRole('dialog').getByLabel('О себе', { exact: true }).inputValue(), 'Profile editing smoke test');
  await host.getByRole('button', { name: 'Настройки оформления', exact: true }).click();
  await host.getByRole('radio', { name: 'Светлая', exact: true }).check();
  assert.equal(await host.locator('html').getAttribute('data-theme'), 'light');
  await host.getByRole('radio', { name: 'Тёмная', exact: true }).check();
  await host.getByRole('button', { name: 'Закрыть окно', exact: true }).click();
  assert.equal(await host.locator('.page-footer').count(), 0);
  await host.locator('.team-picker').getByRole('button', { name: /Создать команду/ }).click();
  await host.getByLabel('Название команды', { exact: true }).fill('Проверка интерфейса');
  await host.getByRole('dialog').getByRole('button', { name: 'Создать команду', exact: true }).click();
  await host.getByRole('heading', { name: 'Есть что обсудить.' }).waitFor();
  async function checkDarkEmpty() {
    const backgrounds = await host.locator('.empty').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor));
    assert(backgrounds.length > 0);
    assert(backgrounds.every(color => color === 'rgb(34, 37, 48)'), 'Empty state must use the dark surface color');
  }
  await checkDarkEmpty();
  await host.locator('.sidebar .nav-item').filter({ hasText: 'Решения команды' }).click();
  await host.getByRole('heading', { name: 'Решения команды', exact: true }).waitFor(); await checkDarkEmpty();
  await host.locator('.sidebar .nav-item').filter({ hasText: 'Аналитика' }).click();
  await host.getByRole('heading', { name: 'Пульс команды', exact: true }).waitFor(); await checkDarkEmpty();
  await host.locator('.sidebar .nav-item').filter({ hasText: 'Ретроспективы' }).click();
  await host.getByRole('heading', { name: 'Есть что обсудить.' }).waitFor();
  await host.getByLabel('Ваша роль: Ведущий', { exact: true }).waitFor();
  await host.getByRole('button', { name: 'Посмотреть участников команды: 1', exact: true }).click();
  await host.getByRole('dialog').locator('.member-row .avatar img').waitFor();
  await host.getByRole('button', { name: 'Открыть профиль: Aera UI Host', exact: true }).click();
  await host.getByRole('dialog').getByText('Profile editing smoke test', { exact: true }).waitFor();
  await host.getByRole('dialog').locator('.member-profile-avatar img').waitFor();
  await host.getByRole('button', { name: '← Все участники', exact: true }).click();
  await host.getByRole('button', { name: 'Закрыть окно' }).click();
  await host.getByRole('button', { name: 'Пригласить команду', exact: true }).click();
  const invitation = await host.getByLabel('Ссылка-приглашение').inputValue();
  await host.getByRole('button', { name: 'Закрыть окно' }).click();
  await member.goto(invitation); await account(member, 'Проверка Участник');
  await member.getByRole('button', { name: 'Принять приглашение', exact: true }).click();
  await member.getByRole('heading', { name: 'Есть что обсудить.' }).waitFor();
  await host.getByRole('button', { name: '+ Ретроспектива', exact: true }).click();
  await host.getByLabel('Название встречи', { exact: true }).fill('Спринт: проверка интерфейса');
  await host.getByRole('button', { name: 'Открыть встречу', exact: true }).click();
  await host.getByRole('heading', { name: 'Спринт: проверка интерфейса', exact: true }).waitFor();
  await member.goto(host.url());
  await member.getByRole('heading', { name: 'Спринт: проверка интерфейса', exact: true }).waitFor();
  await member.getByRole('button', { name: 'Открыть профиль: Aera UI Host', exact: true }).click();
  await member.getByRole('dialog').getByText('Profile editing smoke test', { exact: true }).waitFor();
  await member.getByRole('button', { name: 'Закрыть окно', exact: true }).click();
  const first = host.locator('.board-column').nth(0);
  await first.getByRole('textbox').fill('Нужен общий чек-лист ревью'); await first.getByRole('button', { name: '+ Добавить карточку' }).click();
  await host.getByText('Нужен общий чек-лист ревью', { exact: true }).waitFor();
  const second = member.locator('.board-column').nth(0);
  await second.getByRole('textbox').fill('Добавим проверку сценариев до релиза'); await second.getByRole('button', { name: '+ Добавить карточку' }).click();
  await member.getByText('Добавим проверку сценариев до релиза', { exact: true }).waitFor();
  assert.equal(await host.getByText('Добавим проверку сценариев до релиза', { exact: true }).count(), 0);
  assert.equal(await member.getByText('Нужен общий чек-лист ревью', { exact: true }).count(), 0);
  await host.screenshot({ path: 'test-results/ui/02-collection.png', fullPage: true });
  const advance = async () => {
    await host.locator('.meeting-toolbar .primary').click();
    await host.getByRole('dialog').locator('.primary').click();
    await host.getByRole('dialog').waitFor({ state: 'hidden' });
  };
  await advance(); await host.getByText('Добавим проверку сценариев до релиза', { exact: true }).waitFor();
  await host.locator('.card-select input').nth(0).check(); await host.locator('.card-select input').nth(1).check();
  await host.getByRole('button', { name: 'Объединить в группу', exact: true }).click();
  await host.getByLabel('Название группы').fill('Качество разработки'); await host.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await host.getByRole('dialog').waitFor({ state: 'hidden' });
  await advance(); await member.getByRole('button', { name: '+ Голос', exact: true }).first().click();
  await member.getByRole('button', { name: '✓ Ваш голос', exact: true }).waitFor();
  await host.screenshot({ path: 'test-results/ui/03-voting.png', fullPage: true });
  await advance(); await host.getByRole('button', { name: '+ Добавить решение', exact: true }).click();
  await host.getByLabel('Что сделаем', { exact: true }).fill('Подготовить чек-лист ревью');
  await host.getByLabel('Ответственный', { exact: true }).selectOption({ label: 'Проверка Участник' });
  await host.getByRole('button', { name: 'Сохранить', exact: true }).click(); await host.getByRole('dialog').waitFor({ state: 'hidden' });
  await advance(); await advance();
  await member.getByRole('checkbox', { name: 'Выполнено: Подготовить чек-лист ревью', exact: true }).check();
  await host.getByText('Выполнено', { exact: true }).waitFor();
  await host.screenshot({ path: 'test-results/ui/04-closed.png', fullPage: true });
  await host.getByRole('button', { name: 'Аналитика', exact: false }).click();
  await host.getByText('100%', { exact: true }).waitFor();
  await host.screenshot({ path: 'test-results/ui/05-analytics.png', fullPage: true });
  await host.setViewportSize({ width: 390, height: 844 });
  await host.screenshot({ path: 'test-results/ui/06-mobile.png', fullPage: true });
  assert.equal(await host.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Mobile horizontal overflow');
  assert.deepEqual(failures, [], 'Browser runtime errors');
  console.log('PASS: UI registration, invitation, hidden collection, grouping, voting, action completion, analytics, mobile layout; no browser runtime errors.');
} catch (error) { console.error(error); process.exitCode = 1; }
finally {
  if (browser) await browser.close();
  if (emails.length) {
    await db.query('DELETE FROM teams WHERE owner_id IN (SELECT id FROM users WHERE email=ANY($1::text[]))', [emails]);
    await db.query('DELETE FROM users WHERE email=ANY($1::text[])', [emails]);
  }
  await db.end(); children.forEach(child => child.kill());
}
