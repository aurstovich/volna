import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'library');
const electronPath = require('electron');
const workDir = path.join(os.tmpdir(), `volna-e2e-${process.pid}`);
const libraryDir = path.join(workDir, 'library');
const userData = path.join(workDir, 'user-data');
const shotsDir = process.env.VOLNA_E2E_SHOTS || '';

fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(libraryDir, { recursive: true });
fs.cpSync(FIXTURES, libraryDir, { recursive: true });
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

let stepNo = 0;
function step(title) {
  stepNo += 1;
  console.log(`\n[${stepNo}] ${title}`);
}

let app;
let page;
let failed = false;
const pageErrors = [];
const consoleErrors = [];

async function shot(name) {
  if (!shotsDir) return;
  await page.waitForTimeout(420);
  await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
}

async function currentTitle() {
  return (await page.locator('.player-title').first().innerText()).trim();
}

async function seekValue() {
  return Number(await page.locator('[data-testid="player-seek"]').inputValue());
}

async function waitForSeekAbove(min, timeout = 8000) {
  await page.waitForFunction(
    (value) => Number(document.querySelector('[data-testid="player-seek"]')?.value ?? 0) > value,
    min,
    { timeout }
  );
}

async function waitForToast(text, timeout = 8000) {
  await page.locator('.toast', { hasText: text }).first().waitFor({ state: 'visible', timeout });
}

function navItem(label) {
  return page.locator('.sidebar a.nav-item', { hasText: label });
}

function playlistTitles() {
  return page.locator('[data-testid="playlist-tracks"] .track-title').allInnerTexts();
}

try {
  app = await electron.launch({
    executablePath: electronPath,
    args: ['.'],
    cwd: ROOT,
    env: { ...process.env, VOLNA_USER_DATA: userData, VOLNA_LIBRARY: libraryDir }
  });
  page = await app.firstWindow();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  step('Первый запуск: библиотека собирается из 9 тестовых треков');
  await page.waitForSelector('[data-testid="home-page"]', { timeout: 60000 });
  await page.locator('.library-status-text', { hasText: '9 треков' }).waitFor({ timeout: 15000 });
  assert.equal(await page.title(), 'Волна');
  await shot('01-home');

  await navItem('Моя музыка').click();
  await page.waitForSelector('[data-testid="library-page"]');
  assert.equal(await page.locator('.track-row').count(), 9);
  const allTitles = await page.locator('.track-row .track-title').allInnerTexts();
  for (const expected of ['A Like Supreme', 'Ночной город', 'Archangel', 'Deep Wave', 'Hard Track']) {
    assert.ok(allTitles.includes(expected), `expected title "${expected}" in ${JSON.stringify(allTitles)}`);
  }
  assert.ok(!allTitles.some((title) => /hitmo|zvyki|12345678/i.test(title)), 'download junk must not leak into titles');
  const firstTitle = allTitles[0];
  const secondTitle = allTitles[1];
  await shot('02-library');

  step('Воспроизведение: старт, пауза, продолжение с клавиатуры');
  await page.locator('.track-row .track-main').first().click();
  await page.locator('[data-testid="player-play"][aria-label="Пауза"]').waitFor({ timeout: 8000 });
  await waitForSeekAbove(1.2);
  assert.equal(await currentTitle(), firstTitle);

  await page.locator('[data-testid="player-play"]').click();
  await page.locator('[data-testid="player-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });
  const pausedAt = await seekValue();
  await page.waitForTimeout(900);
  const stillAt = await seekValue();
  assert.ok(Math.abs(stillAt - pausedAt) <= 0.05, 'paused playback must not advance');

  await page.keyboard.press('Space');
  await page.locator('[data-testid="player-play"][aria-label="Пауза"]').waitFor({ timeout: 5000 });
  await waitForSeekAbove(stillAt + 0.4);

  step('Next / Prev / перемотка с клавиатуры');
  await page.locator('.player-controls button[aria-label="Следующий трек"]').click();
  await page.waitForFunction(
    (previous) => {
      const title = document.querySelector('.player-bar .player-title')?.textContent?.trim();
      return Boolean(title) && title !== previous;
    },
    firstTitle
  );
  const nextTitle = await currentTitle();
  assert.equal(nextTitle, secondTitle);
  await page.locator('.player-controls button[aria-label="Предыдущий трек"]').click();
  await page.waitForFunction(
    (expected) => document.querySelector('.player-bar .player-title')?.textContent?.trim() === expected,
    firstTitle
  );
  const beforeSeek = await seekValue();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(
    (value) => Number(document.querySelector('[data-testid="player-seek"]')?.value ?? 0) >= value,
    beforeSeek + 4.5
  );
  const afterSeek = await seekValue();
  assert.ok(
    afterSeek >= beforeSeek + 4.5 && afterSeek <= beforeSeek + 6.5,
    `seek should move ~5s, got ${beforeSeek} -> ${afterSeek}`
  );

  step('Shuffle / Repeat / Mute');
  await page.locator('.player-controls button[aria-label="Перемешать"]').click();
  const shuffleOn = page.locator('.player-controls button[aria-label="Выключить перемешивание"]');
  await shuffleOn.waitFor();
  assert.equal(await shuffleOn.getAttribute('aria-pressed'), 'true');
  await shuffleOn.click();
  await page.locator('.player-controls button[aria-label="Перемешать"]').waitFor();

  await page.locator('.player-controls button[aria-label="Повтор выключен"]').click();
  await page.locator('.player-controls button[aria-label="Повторять очередь"]').waitFor();
  await page.locator('.player-controls button[aria-label="Повторять очередь"]').click();
  await page.locator('.player-controls button[aria-label="Повторять один трек"]').waitFor();
  await page.locator('.player-controls button[aria-label="Повторять один трек"]').click();
  await page.locator('.player-controls button[aria-label="Повтор выключен"]').waitFor();

  await page.locator('.player-right button[aria-label="Выключить звук"]').click();
  await page.locator('.player-right button[aria-label="Включить звук"]').waitFor();
  await page.keyboard.press('KeyM');
  await page.locator('.player-right button[aria-label="Выключить звук"]').waitFor();

  step('Лайк и страница «Любимые треки»');
  const firstRow = page.locator('.track-row').first();
  await firstRow.locator('.track-like').click();
  assert.equal(await firstRow.locator('.track-like').getAttribute('aria-pressed'), 'true');
  assert.equal(await navItem('Любимые треки').locator('.nav-count').innerText(), '1');
  await navItem('Любимые треки').click();
  await page.waitForSelector('[data-testid="liked-page"]');
  assert.equal(await page.locator('.track-row').count(), 1);
  assert.equal(await page.locator('.track-row .track-title').innerText(), firstTitle);
  assert.match(await page.locator('.collection-meta').innerText(), /1 трек/);
  await shot('03-liked');

  step('Поиск: Ctrl+K, результаты и пустой ответ');
  await page.keyboard.press('Control+K');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'global-search');
  await page.keyboard.type('SUNRISE', { delay: 25 });
  await page.waitForFunction(() => document.querySelector('.page-title')?.textContent?.includes('SUNRISE'));
  assert.match(
    await page.locator('.search-best-title').innerText(),
    /A Like Supreme|Black Dog|Chippin In|Second Wind/
  );
  const searchTrackCount = await page.locator('.search-section .track-row').count();
  assert.ok(searchTrackCount >= 4, `expected at least 4 SUNRISE tracks, got ${searchTrackCount}`);
  assert.ok((await page.locator('.album-card').count()) >= 2);
  await shot('04-search');

  await page.locator('#global-search').fill('нет такого');
  await page.locator('.empty-title', { hasText: 'Ничего не нашлось' }).waitFor();
  await page.locator('.empty-actions button', { hasText: 'Очистить поиск' }).click();
  await page.locator('.empty-title', { hasText: 'Что хотите послушать?' }).waitFor();
  assert.equal(await page.locator('#global-search').inputValue(), '');

  step('Создание плейлиста, добавление треков и перетаскивание');
  await page.locator('.nav-add-btn').click();
  await page.locator('#playlist-name-input').waitFor();
  await page.locator('#playlist-name-input').fill('Тест-драйв');
  await page.locator('#playlist-name-input').press('Enter');
  await page.waitForFunction(() => window.location.hash.includes('/playlist/pl_'));
  await page.waitForSelector('[data-testid="playlist-page"]');
  await page.locator('h1.collection-title', { hasText: 'Тест-драйв' }).waitFor();
  await page.locator('.empty-title', { hasText: 'В плейлисте пока нет треков' }).waitFor();

  await page.locator('.empty-actions .btn-primary', { hasText: 'Добавить треки' }).click();
  await page.locator('.modal-title', { hasText: 'Добавить треки' }).waitFor();
  const pickerRows = page.locator('.modal .modal-list-row');
  await pickerRows.first().waitFor();
  for (let i = 0; i < 3; i++) {
    await pickerRows.first().click();
    await page.waitForTimeout(60);
  }
  assert.match(await page.locator('.modal-subtitle').innerText(), /добавлено: 3/);
  await shot('05-track-picker');
  await page.locator('.modal-footer .btn-primary', { hasText: 'Готово' }).click();
  await page.locator('.modal-backdrop').waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-testid="playlist-tracks"] .track-row').count(), 3);

  const orderBeforeDrag = await playlistTitles();
  assert.equal(orderBeforeDrag.length, 3);
  const dragHandles = page.locator('[data-testid="playlist-tracks"] .track-drag-handle');
  const playlistRows = page.locator('[data-testid="playlist-tracks"] .track-row');
  await dragHandles.nth(0).dragTo(playlistRows.nth(2));
  await page.waitForTimeout(350);
  const orderAfterDrag = await playlistTitles();
  assert.deepEqual(
    orderAfterDrag,
    [orderBeforeDrag[1], orderBeforeDrag[2], orderBeforeDrag[0]],
    'drag should move the first track to the end'
  );
  await shot('06-playlist');

  step('Переименование плейлиста');
  await page.locator('[data-testid="page-menu-button"]').click();
  await page.locator('.dropdown .context-item', { hasText: 'Переименовать' }).click();
  await page.locator('#rename-playlist-input').waitFor();
  await page.locator('#rename-playlist-input').fill('Тест-драйв 2');
  await page.locator('.modal-footer .btn-primary', { hasText: 'Сохранить' }).click();
  await page.locator('.modal-backdrop').waitFor({ state: 'detached' });
  await page.locator('h1.collection-title', { hasText: 'Тест-драйв 2' }).waitFor();
  assert.equal(await page.locator('.sidebar .playlist-nav-item', { hasText: 'Тест-драйв 2' }).count(), 1);

  step('Очередь: «В очередь» из контекстного меню');
  await navItem('Моя музыка').click();
  await page.waitForSelector('[data-testid="library-page"]');
  const rowToQueue = page.locator('.track-row').nth(1);
  await rowToQueue.click({ button: 'right', position: { x: 260, y: 22 } });
  await page.locator('[data-testid="track-context-menu"]').waitFor();
  await shot('07-context-menu');
  await page.locator('[data-testid="track-context-menu"] .context-item', { hasText: 'В очередь' }).click();
  await waitForToast(`Добавлено в очередь: ${secondTitle}`);
  await page.locator('[data-testid="queue-toggle"]').click();
  await page.locator('[data-testid="queue-panel"]').waitFor();
  const queueTitles = await page.locator('[data-testid="queue-panel"] .queue-row .queue-row-title').allInnerTexts();
  assert.equal(queueTitles[queueTitles.length - 1], secondTitle);
  await shot('08-queue');
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="queue-panel"]').waitFor({ state: 'detached' });

  step('Альбом и переход к исполнителю');
  await page.getByRole('tab', { name: /Альбомы/ }).click();
  await page.locator('.album-card-title', { hasText: 'FIRST ALBUM' }).click();
  await page.waitForFunction(() => window.location.hash.includes('/album/'));
  await page.waitForSelector('[data-testid="album-page"]');
  assert.equal(await page.locator('h1.collection-title').innerText(), 'FIRST ALBUM');
  assert.equal(await page.locator('.track-row').count(), 3);
  const albumPageTitles = await page.locator('.track-row .track-title').allInnerTexts();
  assert.deepEqual(albumPageTitles, ['Black Dog', 'Chippin In', 'A Like Supreme']);
  const albumMeta = await page.locator('.collection-meta').innerText();
  assert.match(albumMeta, /SUNRISE/);
  assert.match(albumMeta, /2024/);
  await shot('09-album');
  await page.locator('.track-row .track-main').first().click();
  await page.locator('[data-testid="player-play"][aria-label="Пауза"]').waitFor({ timeout: 6000 });
  await page.locator('.collection-meta .meta-link', { hasText: 'SUNRISE' }).click();
  await page.waitForFunction(() => window.location.hash.includes('/artist/'));
  await page.waitForSelector('[data-testid="artist-page"]');
  assert.equal(await page.locator('h1.collection-title').innerText(), 'SUNRISE');
  assert.equal(await page.locator('.track-row').count(), 4);
  assert.ok((await page.locator('[data-testid="artist-page"] .album-card').count()) >= 2);
  await shot('10-artist');

  step('«Сейчас играет»');
  await page.locator('.player-cover-btn').click();
  await page.locator('[data-testid="now-playing"]').waitFor();
  assert.equal(await page.locator('.np-title').innerText(), await currentTitle());
  await shot('11-now-playing');
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="now-playing"]').waitFor({ state: 'detached' });

  step('Настройки и ручное пересканирование');
  await page.locator('.sidebar-footer .nav-item', { hasText: 'Настройки' }).click();
  await page.locator('.modal-title', { hasText: 'Настройки' }).waitFor();
  assert.equal((await page.locator('.folder-path').first().innerText()).trim(), libraryDir);
  assert.match(await page.locator('.modal-body').innerText(), /9/);
  await shot('12-settings');
  await page.getByRole('button', { name: 'Пересканировать' }).click();
  await waitForToast('Библиотека обновлена: 9 треков', 30000);
  await page.locator('.modal-footer .btn-primary', { hasText: 'Готово' }).click();
  await page.locator('.modal-backdrop').waitFor({ state: 'detached' });

  step('Перезапуск окна: лайк, плейлист, очередь и текущий трек сохраняются');
  await navItem('Главная').click();
  await page.waitForSelector('[data-testid="home-page"]');
  const titleBeforeReload = await currentTitle();
  assert.ok(titleBeforeReload.length > 0);
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('[data-testid="home-page"]', { timeout: 30000 });
  await page.locator('.library-status-text', { hasText: '9 треков' }).waitFor({ timeout: 20000 });
  assert.equal(await currentTitle(), titleBeforeReload, 'current track should be restored');
  await page.locator('[data-testid="player-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });
  assert.equal(await navItem('Любимые треки').locator('.nav-count').innerText(), '1');
  await page.locator('.sidebar .playlist-nav-item', { hasText: 'Тест-драйв 2' }).waitFor();

  await page.keyboard.press('Space');
  await page.locator('[data-testid="player-play"][aria-label="Пауза"]').waitFor({ timeout: 6000 });
  await waitForSeekAbove(0.4);
  await page.keyboard.press('Space');
  await page.locator('[data-testid="player-play"][aria-label="Слушать"]').waitFor({ timeout: 4000 });

  await page.locator('.sidebar .playlist-nav-item', { hasText: 'Тест-драйв 2' }).click();
  await page.waitForSelector('[data-testid="playlist-page"]');
  assert.deepEqual(await playlistTitles(), orderAfterDrag, 'playlist order should survive reload');

  step('Удаление плейлиста');
  await page.locator('[data-testid="page-menu-button"]').click();
  await page.locator('.dropdown .context-item', { hasText: 'Удалить плейлист' }).click();
  await page.locator('.modal-title', { hasText: 'Удалить плейлист?' }).waitFor();
  await page.locator('.modal .btn-danger').click();
  await page.waitForSelector('[data-testid="library-page"]');
  assert.equal(await page.locator('.sidebar .playlist-nav-item').count(), 0);
  assert.equal(await navItem('Любимые треки').locator('.nav-count').innerText(), '1');

  step('Счётчики прослушиваний на треках и страница «Статистика»');
  const libraryCounts = await page.locator('[data-testid="library-page"] .track-row').evaluateAll((rows) =>
    Object.fromEntries(
      rows.map((row) => [
        row.querySelector('.track-title')?.textContent?.trim() ?? '',
        Number(row.querySelector('[data-testid="track-plays"]')?.textContent?.trim() ?? -1)
      ])
    )
  );
  assert.equal(libraryCounts[firstTitle], 2, `expected ${firstTitle} to be played twice: ${JSON.stringify(libraryCounts)}`);
  assert.equal(libraryCounts[secondTitle], 1, `expected ${secondTitle} to be played once`);
  assert.equal(libraryCounts['Black Dog'], 2, 'album play + resume after reload should count as two listens');
  assert.equal(
    await page.locator('[data-testid="library-page"] .track-plays.has-plays').count(),
    3,
    'only listened tracks should have the highlighted counter'
  );

  await navItem('Статистика').click();
  await page.waitForSelector('[data-testid="stats-page"]');
  assert.equal(await page.locator('[data-testid="stats-total"]').innerText(), '5');
  assert.equal(await page.locator('[data-testid="stats-week"]').innerText(), '5');
  assert.equal(await page.locator('[data-testid="stats-leader"]').innerText(), firstTitle);
  assert.deepEqual(await page.locator('[data-testid="stats-top-list"] .stats-track-title').allInnerTexts(), [
    firstTitle,
    'Black Dog',
    secondTitle
  ]);
  assert.deepEqual(
    await page.locator('[data-testid="stats-top-list"] .stats-track-count strong').allInnerTexts(),
    ['2', '2', '1']
  );
  assert.equal(await page.locator('[data-testid="stats-chart-bar"]').count(), 14);
  assert.equal(await page.locator('[data-testid="stats-chart-bar"].is-today').getAttribute('data-count'), '5');
  await shot('14-stats');

  // Playing from the top list increments the counter and updates the page live.
  await page.locator('[data-testid="stats-top-list"] .stats-track-row').first().click();
  await page.locator('[data-testid="player-play"][aria-label="Пауза"]').waitFor({ timeout: 6000 });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="stats-total"]')?.textContent?.trim() === '6',
    null,
    { timeout: 5000 }
  );
  assert.equal(
    await page.locator('[data-testid="stats-top-list"] .stats-track-row').first().locator('.stats-track-count strong').innerText(),
    '3'
  );
  assert.equal(await page.locator('[data-testid="stats-chart-bar"].is-today').getAttribute('data-count'), '6');
  await page.locator('[data-testid="player-play"]').click();
  await page.locator('[data-testid="player-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });

  step('Минимальный размер окна: нет горизонтального переполнения');
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.unmaximize();
    win.setSize(1000, 640);
  });
  await page.waitForTimeout(400);
  await navItem('Главная').click();
  await page.waitForSelector('[data-testid="home-page"]');
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - window.innerWidth,
    content: (() => {
      const el = document.getElementById('content-scroll');
      return el ? el.scrollWidth - el.clientWidth : 0;
    })(),
    inner: [window.innerWidth, window.innerHeight]
  }));
  assert.ok(overflow.doc <= 1, `document overflows horizontally by ${overflow.doc}px at ${overflow.inner.join('x')}`);
  assert.ok(overflow.content <= 1, `content overflows horizontally by ${overflow.content}px`);
  await shot('13-home-min-size');
  console.log('   window:', overflow.inner.join('x'));

  await navItem('Статистика').click();
  await page.waitForSelector('[data-testid="stats-page"]');
  const statsOverflow = await page.evaluate(() => {
    const el = document.getElementById('content-scroll');
    return {
      doc: document.documentElement.scrollWidth - window.innerWidth,
      content: el ? el.scrollWidth - el.clientWidth : 0
    };
  });
  assert.ok(statsOverflow.doc <= 1, `stats page overflows horizontally by ${statsOverflow.doc}px`);
  assert.ok(statsOverflow.content <= 1, `stats content overflows horizontally by ${statsOverflow.content}px`);

  assert.deepEqual(pageErrors, [], 'no uncaught renderer errors expected');
  assert.deepEqual(consoleErrors, [], 'no console errors expected');
  console.log(`\nE2E PASSED — ${stepNo} steps, ${pageErrors.length} page errors, ${consoleErrors.length} console errors`);
} catch (error) {
  failed = true;
  console.error('\nE2E FAILED:', error.message);
  if (page) {
    try {
      const failureDir = shotsDir || workDir;
      fs.mkdirSync(failureDir, { recursive: true });
      await page.screenshot({ path: path.join(failureDir, 'e2e-failure.png') });
      console.error('page url:', page.url());
    } catch {
      // ignore
    }
  }
  if (pageErrors.length) console.error('page errors:', pageErrors);
  if (consoleErrors.length) console.error('console errors:', consoleErrors);
  process.exitCode = 1;
} finally {
  if (app) {
    try {
      await app.close();
    } catch {
      // ignore
    }
  }
  if (!failed) {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}
