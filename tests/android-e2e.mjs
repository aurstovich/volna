/**
 * End-to-end test on a real Android device via adb + WebView DevTools (CDP).
 * Requires: a debug build installed, USB debugging enabled, ANDROID_SERIAL
 * (or a single connected device), and adb in PATH.
 *
 * Usage: pnpm android:sync && cd android && gradlew.bat assembleDebug && adb install -r ...
 *        node tests/android-e2e.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const PKG = 'ru.volna.player';
const ACTIVITY = `${PKG}/.MainActivity`;
const CDP_PORT = 9223;
const ADB = process.env.ADB || 'adb';
const SAF_FOLDER = process.env.ANDROID_E2E_SAF_FOLDER || '';

function resolveSerial() {
  if (process.env.ANDROID_SERIAL) return process.env.ANDROID_SERIAL;
  const out = execFileSync(ADB, ['devices'], { encoding: 'utf8' });
  const devices = out
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts[1] === 'device')
    .map((parts) => parts[0]);
  if (devices.length === 0) throw new Error('No authorized Android device found');
  return devices[0];
}

const SERIAL = resolveSerial();

function adb(...args) {
  return execFileSync(ADB, ['-s', SERIAL, ...args], { encoding: 'utf8' }).trim();
}

function topActivityLine() {
  const dump = adb('shell', 'dumpsys', 'activity', 'activities');
  return (
    dump
      .split(/\r?\n/)
      .find((line) => line.includes('topResumedActivity=') || line.includes('mResumedActivity:')) ?? ''
  );
}

/** Parses the current Android UI hierarchy (uiautomator) into flat nodes. */
function uiNodes() {
  adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
  const xml = adb('shell', 'cat', '/sdcard/ui.xml');
  const nodes = [];
  for (const match of xml.matchAll(/<node\b[^>]*>/g)) {
    const tag = match[0];
    const attr = (name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? '';
    const boundsMatch = attr('bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!boundsMatch) continue;
    const [x1, y1, x2, y2] = boundsMatch.slice(1).map(Number);
    if (x2 <= x1 || y2 <= y1) continue;
    nodes.push({
      text: attr('text'),
      id: attr('resource-id').split('/').pop(),
      clickable: attr('clickable') === 'true',
      x1,
      y1,
      x2,
      y2,
      cx: Math.round((x1 + x2) / 2),
      cy: Math.round((y1 + y2) / 2)
    });
  }
  return nodes;
}

function tapUiNode(node) {
  adb('shell', 'input', 'tap', String(node.cx), String(node.cy));
}

/** Drives Android's DocumentsUI picker to select a top-level folder by name. */
async function selectSafFolder(folderName) {
  let nodes = uiNodes();
  const crumb = nodes.find((node) => node.id === 'breadcrumb_text');
  assert.ok(crumb, 'folder picker breadcrumb not found');
  tapUiNode(crumb);
  await sleep(800);

  let tile = null;
  for (let attempt = 0; attempt < 3 && !tile; attempt++) {
    nodes = uiNodes();
    tile = nodes.find((node) => node.id === 'title' && node.text === folderName);
    if (!tile) {
      adb('shell', 'input', 'swipe', '360', '1200', '360', '800', '200');
      await sleep(500);
    }
  }
  assert.ok(tile, `folder «${folderName}» not found in DocumentsUI`);
  tapUiNode(tile);
  await sleep(900);

  nodes = uiNodes();
  const useButton = nodes.find(
    (node) =>
      node.id === 'button1' && node.clickable && /ИСПОЛЬЗОВАТЬ|USE THIS FOLDER|ВЫБРАТЬ|SELECT/i.test(node.text)
  );
  assert.ok(
    useButton,
    `"Use this folder" button not found: ${nodes
      .filter((node) => node.clickable)
      .map((node) => node.text)
      .join(', ')}`
  );
  tapUiNode(useButton);
  await sleep(1100);

  nodes = uiNodes();
  const allow = nodes.find((node) => node.clickable && /^(РАЗРЕШИТЬ|ALLOW|Разрешить|Allow)$/.test(node.text));
  if (allow) {
    tapUiNode(allow);
    await sleep(900);
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    if (topActivityLine().includes(PKG)) return;
    await sleep(250);
  }
  throw new Error('App did not return to foreground after picking a folder');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let browser = null;
let page = null;
let stepNo = 0;
let failed = false;
const pageErrors = [];

function step(title) {
  stepNo += 1;
  console.log(`\n[${stepNo}] ${title}`);
}

async function connectWebView() {
  let lastError;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const pid = adb('shell', 'pidof', PKG);
      if (pid) {
        const appPid = pid.split(/\s+/)[0];
        adb('forward', `tcp:${CDP_PORT}`, `localabstract:webview_devtools_remote_${appPid}`);
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
        const contexts = browser.contexts();
        const pages = contexts.flatMap((context) => context.pages());
        if (pages.length > 0) {
          page = pages[0];
          pageErrors.length = 0;
          page.on('pageerror', (error) => pageErrors.push(error.message));
          await page.waitForSelector('.m-app', { timeout: 15000 });
          return;
        }
        await browser.close().catch(() => {});
        browser = null;
      }
    } catch (error) {
      lastError = error;
      if (browser) await browser.close().catch(() => {});
      browser = null;
    }
    await sleep(500);
  }
  throw new Error(`Could not connect to WebView DevTools: ${lastError?.message ?? 'timeout'}`);
}

async function mediaSession() {
  const dump = adb('shell', 'dumpsys', 'media_session');
  const lines = dump.split(/\r?\n/);
  const start = lines.findIndex((line) => line.includes(`androidx.media3.session.id.volna ${PKG}`));
  if (start === -1) return { active: false };
  const slice = lines.slice(start, start + 24);
  const stateLine = slice.find((line) => line.includes('state=PlaybackState'));
  const metaLine = slice.find((line) => line.includes('metadata: size='));
  const stateMatch = stateLine?.match(/state=(\d+)/);
  return {
    active: true,
    state: stateMatch ? Number(stateMatch[1]) : null,
    metadata: metaLine?.trim() ?? ''
  };
}

async function launchFresh() {
  adb('shell', 'am', 'force-stop', PKG);
  adb('shell', 'pm', 'clear', PKG);
  adb('shell', 'pm', 'grant', PKG, 'android.permission.READ_MEDIA_AUDIO');
  adb('shell', 'pm', 'grant', PKG, 'android.permission.POST_NOTIFICATIONS');
  adb('shell', 'am', 'start', '-n', ACTIVITY);
}

try {
  step('Чистый запуск: разрешения выданы, библиотека из памяти телефона собрана');
  await launchFresh();
  await connectWebView();
  await page.waitForSelector('[data-testid="home-screen"]', { timeout: 30000 });
  const brandSub = await page.locator('.m-brand-sub').innerText();
  assert.match(brandSub, /\d+ (трек|трека|треков) на устройстве/, `unexpected brand subtitle: ${brandSub}`);
  assert.ok((await page.locator('.m-album').count()) > 0, 'expected at least one album card on Home');

  await page.locator('[data-testid="tab-library"]').click();
  await page.waitForSelector('[data-testid="library-screen"]');
  const totalTracks = await page.locator('[data-testid="library-tracks"] .m-track').count();
  assert.ok(totalTracks >= 2, `expected at least 2 tracks on the test phone, got ${totalTracks}`);
  const titles = await page.locator('[data-testid="library-tracks"] .m-track-title').allInnerTexts();
  const firstTitle = titles[0];
  const lastTitle = titles[titles.length - 1];
  await sleep(700);
  const coverStats = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll('[data-testid="library-tracks"] .m-track-cover img')];
    return { count: imgs.length, loaded: imgs.filter((img) => img.complete && img.naturalWidth > 0).length };
  });
  if (coverStats.count > 0) {
    assert.equal(coverStats.loaded, coverStats.count, 'embedded cover images should load from the Capacitor cache');
  }
  console.log(
    `   tracks: ${totalTracks} (duplicates collapsed), covers: ${coverStats.loaded}/${coverStats.count}, first: «${firstTitle}»`
  );

  step('Лайк и раздел «Любимые»');
  const firstRow = page.locator('[data-testid="library-tracks"] .m-track').first();
  await firstRow.locator('.m-track-like').click();
  assert.equal(await firstRow.locator('.m-track-like').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-testid="tab-liked"]').click();
  await page.waitForSelector('[data-testid="liked-screen"]');
  assert.equal(await page.locator('[data-testid="liked-tracks"] .m-track').count(), 1);
  assert.equal(await page.locator('[data-testid="liked-tracks"] .m-track-title').innerText(), firstTitle);

  step('Поиск: совпадения, пустой ответ, подсказки');
  await page.locator('[data-testid="tab-search"]').click();
  await page.waitForSelector('[data-testid="search-screen"]');
  const searchInput = page.locator('[data-testid="search-input"]');
  await searchInput.fill(firstTitle.split(/\s+/)[0]);
  await page.locator('[data-testid="search-screen"] .m-track').first().waitFor({ timeout: 5000 });
  const foundTitles = await page.locator('[data-testid="search-screen"] .m-track-title').allInnerTexts();
  assert.ok(foundTitles.length >= 1);
  await searchInput.fill('нет такого запроса');
  await page.locator('.empty-title', { hasText: 'Ничего не нашлось' }).waitFor();
  await page.locator('.empty-actions .btn', { hasText: 'Очистить поиск' }).click();
  await page.locator('.empty-title', { hasText: 'Что хотите послушать?' }).waitFor();
  assert.equal(await searchInput.inputValue(), '');

  step('Воспроизведение из библиотеки и мини-плеер');
  await page.locator('[data-testid="tab-library"]').click();
  await page.waitForSelector('[data-testid="library-screen"]');
  await page.locator('[data-testid="library-tracks"] .m-track-main').first().click();
  await page.locator('[data-testid="mini-play"][aria-label="Пауза"]').waitFor({ timeout: 8000 });
  assert.equal(await page.locator('.m-mini-title').innerText(), firstTitle);
  await page.waitForFunction(
    () => parseFloat(document.querySelector('.m-mini-progress span')?.style.width || '0') > 0.5,
    null,
    { timeout: 8000 }
  );
  const playing = await mediaSession();
  assert.equal(playing.state, 3, `expected media session PLAYING(3), got ${JSON.stringify(playing)}`);
  assert.match(playing.metadata, /metadata: size=/, 'expected metadata in media session');
  console.log('   media session:', playing.metadata.slice(0, 90));

  step('Контекстное меню: «Играть следующим» и «В очередь»');
  const lastRow = page.locator('[data-testid="library-tracks"] .m-track').last();
  await lastRow.locator('.m-track-more').click();
  await page.locator('[data-testid="action-sheet"] .m-sheet').waitFor();
  await page.locator('.m-sheet-item', { hasText: 'Играть следующим' }).click();
  await page.locator('[data-testid="action-sheet"]').waitFor({ state: 'detached' });

  step('Фоновое воспроизведение: HOME, медиа-клавиши, возврат в приложение');
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await sleep(1800);
  const bgPlaying = await mediaSession();
  assert.equal(bgPlaying.state, 3, `playback should continue in background: ${JSON.stringify(bgPlaying)}`);
  adb('shell', 'input', 'keyevent', 'KEYCODE_MEDIA_NEXT');
  await sleep(1600);
  const bgNext = await mediaSession();
  assert.equal(bgNext.state, 3, 'media key NEXT should keep playing');
  assert.notEqual(bgNext.metadata, bgPlaying.metadata, 'NEXT should switch the track in background');
  adb('shell', 'input', 'keyevent', 'KEYCODE_MEDIA_PAUSE');
  await sleep(700);
  assert.equal((await mediaSession()).state, 2, 'media key PAUSE should pause playback');
  adb('shell', 'input', 'keyevent', 'KEYCODE_MEDIA_PLAY');
  await sleep(900);
  assert.equal((await mediaSession()).state, 3, 'media key PLAY should resume playback');

  adb('shell', 'am', 'start', '-n', ACTIVITY);
  await sleep(600);
  await page.bringToFront();
  await page.waitForFunction(
    (expected) => document.querySelector('.m-mini-title')?.textContent?.trim() === expected,
    lastTitle,
    { timeout: 8000 }
  );
  assert.equal(await page.locator('[data-testid="mini-play"]').getAttribute('aria-label'), 'Пауза');
  console.log('   после фонового NEXT приложение показывает:', await page.locator('.m-mini-title').innerText());

  step('Экран «Сейчас играет», очередь, repeat/shuffle, перемотка');
  await page.locator('.m-mini-info').click();
  await page.locator('[data-testid="now-playing"]').waitFor();
  assert.equal(await page.locator('.m-np-title').innerText(), lastTitle);
  const upcomingBefore = await page.locator('[data-testid="np-queue"] .m-queue-row').count();
  assert.ok(upcomingBefore >= 1, 'expected upcoming tracks in queue');

  // Prev within the first 3 seconds returns to the previous queue entry.
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator('.m-np-btn[aria-label="Предыдущий трек"]').click();
    await sleep(350);
    if ((await page.locator('.m-np-title').innerText()) === firstTitle) break;
  }
  assert.equal(await page.locator('.m-np-title').innerText(), firstTitle);

  await page.locator('.m-np-btn[aria-label="Повтор выключен"]').click();
  await page.locator('.m-np-btn[aria-label="Повторять очередь"]').waitFor();
  await page.locator('.m-np-btn[aria-label="Повторять очередь"]').click();
  await page.locator('.m-np-btn[aria-label="Повторять один трек"]').waitFor();
  await page.locator('.m-np-btn[aria-label="Повторять один трек"]').click();
  await page.locator('.m-np-btn[aria-label="Повтор выключен"]').waitFor();

  await page.locator('.m-np-btn[aria-label="Перемешать"]').click();
  const shuffleOn = page.locator('.m-np-btn[aria-label="Выключить перемешивание"]');
  await shuffleOn.waitFor();
  assert.equal(await shuffleOn.getAttribute('aria-pressed'), 'true');
  await sleep(500);
  await shuffleOn.click();
  await page.locator('.m-np-btn[aria-label="Перемешать"]').waitFor();
  assert.equal(await page.locator('.m-np-title').innerText(), firstTitle, 'shuffle toggle must keep current track');

  // Seek by tapping the middle of the custom touch-friendly progress bar.
  const seekBar = page.locator('[data-testid="np-seek"]');
  await seekBar.scrollIntoViewIfNeeded();
  const box = await seekBar.boundingBox();
  assert.ok(box, 'seek bar must be visible');
  const cdp = await page.context().newCDPSession(page);
  const tapX = box.x + box.width * 0.5;
  const tapY = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: tapX, y: tapY }]
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach().catch(() => {});
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="np-seek"]');
      if (!el) return false;
      const ratio = Number(el.getAttribute('aria-valuenow')) / Number(el.getAttribute('aria-valuemax'));
      return ratio > 0.3 && ratio < 0.72;
    },
    null,
    { timeout: 4000 }
  );
  const ratio = await seekBar.evaluate((el) => Number(el.getAttribute('aria-valuenow')) / Number(el.getAttribute('aria-valuemax')));
  assert.ok(ratio > 0.3 && ratio < 0.72, `seek bar should jump near the middle, got ratio ${ratio.toFixed(2)}`);
  console.log(`   seek: ${Math.round(ratio * 100)}%`);

  const upcomingForRemoval = await page.locator('[data-testid="np-queue"] .m-queue-row').count();
  assert.ok(upcomingForRemoval >= 1);
  await page.locator('[data-testid="np-queue"] .m-queue-remove').first().click();
  await page.waitForFunction(
    (before) => document.querySelectorAll('[data-testid="np-queue"] .m-queue-row').length === before - 1,
    upcomingForRemoval,
    { timeout: 6000 }
  );
  await page.locator('.m-np-play[aria-label="Пауза"]').waitFor({ timeout: 6000 });

  const clearButton = page.locator('.m-np-clear');
  if (await clearButton.count()) {
    await clearButton.click();
    await page.locator('.m-np-queue-empty').waitFor({ timeout: 6000 });
  }
  assert.equal(await page.locator('[data-testid="np-queue"] .m-queue-row').count(), 0);
  assert.ok(await page.locator('.m-np-btn[aria-label="Следующий трек"]').isDisabled(), 'next must be disabled on the last track');

  await page.locator('.m-np-top-btn').first().click();
  await page.locator('[data-testid="now-playing"]').waitFor({ state: 'detached' });

  step('Плейлисты: создание, добавление треков, порядок, переименование, «Добавить в плейлист»');
  const playlistTitlesLocator = () => page.locator('[data-testid="playlist-tracks"] .m-track-title').allInnerTexts();

  await page.locator('[data-testid="tab-playlists"]').click();
  await page.waitForSelector('[data-testid="playlists-screen"]');
  await page.locator('.empty-title', { hasText: 'Плейлистов пока нет' }).waitFor();
  await page.locator('.empty-actions .btn', { hasText: 'Новый плейлист' }).click();
  await page.locator('[data-testid="playlist-editor"]').waitFor();
  await page.locator('[data-testid="playlist-name-input"]').fill('Для дороги');
  await page.locator('[data-testid="playlist-save"]').click();
  await page.locator('[data-testid="playlist-detail"]').waitFor();
  assert.equal(await page.locator('[data-testid="playlist-title"]').innerText(), 'Для дороги');
  await page.locator('.empty-title', { hasText: 'В плейлисте пока нет треков' }).waitFor();

  await page.locator('[data-testid="playlist-add-tracks"]').click();
  await page.locator('[data-testid="track-picker"]').waitFor();
  assert.equal(await page.locator('[data-testid="picker-row"]').count(), totalTracks);
  for (let i = 0; i < 3; i++) {
    await page.locator('[data-testid="picker-row"]').nth(i).click();
    await page.waitForTimeout(80);
  }
  assert.equal(await page.locator('[data-testid="picker-row"].selected').count(), 3);
  await page.locator('[data-testid="picker-done"]').click();
  await page.locator('[data-testid="track-picker"]').waitFor({ state: 'detached' });
  const picked = await playlistTitlesLocator();
  assert.equal(picked.length, 3);

  // Move the second track above the first one.
  await page.locator('[data-testid="playlist-tracks"] .m-track').nth(1).locator('.m-track-more').click();
  await page.locator('[data-testid="action-sheet"] .m-sheet').waitFor();
  await page.locator('.m-sheet-item', { hasText: 'Переместить выше' }).click();
  await page.locator('[data-testid="action-sheet"]').waitFor({ state: 'detached' });
  await page.waitForFunction(
    (expected) =>
      JSON.stringify(
        [...document.querySelectorAll('[data-testid="playlist-tracks"] .m-track-title')].map((el) =>
          el.textContent?.trim()
        )
      ) === JSON.stringify(expected),
    [picked[1], picked[0], picked[2]],
    { timeout: 5000 }
  );

  // Drag the first track down to the third position with a touch gesture on the handle.
  const dragHandleBox = await page
    .locator('[data-testid="playlist-tracks"] .m-track')
    .nth(0)
    .locator('[data-testid="drag-handle"]')
    .boundingBox();
  const dragTargetBox = await page.locator('[data-testid="playlist-tracks"] .m-track').nth(2).boundingBox();
  assert.ok(dragHandleBox && dragTargetBox, 'drag handle and target row must be visible');
  const dragCdp = await page.context().newCDPSession(page);
  const dragStart = {
    x: dragHandleBox.x + dragHandleBox.width / 2,
    y: dragHandleBox.y + dragHandleBox.height / 2
  };
  const dragEndY = dragTargetBox.y + dragTargetBox.height / 2;
  await dragCdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: dragStart.x, y: dragStart.y }]
  });
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    await dragCdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: dragStart.x, y: dragStart.y + (dragEndY - dragStart.y) * t }]
    });
    await sleep(35);
    if (i === 9) {
      assert.equal(await page.locator('.m-drag-ghost').count(), 1, 'drag ghost should follow the finger');
    }
  }
  await dragCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await dragCdp.detach().catch(() => {});
  const draggedOrder = [picked[0], picked[2], picked[1]];
  await page.waitForFunction(
    (expected) =>
      JSON.stringify(
        [...document.querySelectorAll('[data-testid="playlist-tracks"] .m-track-title')].map((el) =>
          el.textContent?.trim()
        )
      ) === JSON.stringify(expected),
    draggedOrder,
    { timeout: 5000 }
  );
  assert.equal(await page.locator('.m-drag-ghost').count(), 0, 'drag ghost must disappear after drop');
  console.log('   drag 0 -> 2:', draggedOrder.join(' | '));

  // Remove the third track from the playlist.
  await page.locator('[data-testid="playlist-tracks"] .m-track').nth(2).locator('.m-track-more').click();
  await page.locator('[data-testid="action-sheet"] .m-sheet').waitFor();
  await page.locator('.m-sheet-item', { hasText: 'Убрать из плейлиста' }).click();
  await page.locator('[data-testid="action-sheet"]').waitFor({ state: 'detached' });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="playlist-tracks"] .m-track').length === 2,
    null,
    { timeout: 5000 }
  );

  // Add another library track to the existing playlist through the action sheet.
  const unusedTitle = titles.find((title) => !picked.includes(title));
  assert.ok(unusedTitle, 'test needs a library track outside the playlist');
  const unusedIndex = titles.indexOf(unusedTitle);
  await page.locator('[data-testid="tab-library"]').click();
  await page.waitForSelector('[data-testid="library-screen"]');
  await page.locator('[data-testid="library-tracks"] .m-track').nth(unusedIndex).locator('.m-track-more').click();
  await page.locator('.m-sheet-item', { hasText: 'Добавить в плейлист' }).click();
  await page.locator('[data-testid="add-to-playlist-sheet"]').waitFor();
  await page.locator('[data-testid="add-to-playlist-sheet"] .m-pl-pick-row:not([disabled])').first().click();
  await page.locator('[data-testid="add-to-playlist-sheet"]').waitFor({ state: 'detached' });
  await page.locator('.m-toast', { hasText: 'Добавлено в плейлист «Для дороги»' }).waitFor({ timeout: 5000 });

  // The same track -> Add to playlist -> create a new playlist with the pending track.
  await page.locator('[data-testid="library-tracks"] .m-track').nth(unusedIndex).locator('.m-track-more').click();
  await page.locator('.m-sheet-item', { hasText: 'Добавить в плейлист' }).click();
  await page.locator('[data-testid="add-to-playlist-sheet"]').waitFor();
  await page.locator('[data-testid="new-playlist-from-track"]').click();
  await page.locator('[data-testid="playlist-editor"]').waitFor();
  await page.locator('[data-testid="playlist-name-input"]').fill('В машину');
  await page.locator('[data-testid="playlist-save"]').click();
  await page.locator('[data-testid="playlist-editor"]').waitFor({ state: 'detached' });
  await page.locator('.m-toast', { hasText: 'Трек добавлен в новый плейлист «В машину»' }).waitFor({ timeout: 5000 });

  await page.locator('[data-testid="tab-playlists"]').click();
  await page.waitForSelector('[data-testid="playlists-screen"]');
  assert.equal(await page.locator('[data-testid="playlists-list"] .m-pl-row').count(), 2);
  const listTexts = await page.locator('[data-testid="playlists-list"] .m-pl-row').allInnerTexts();
  assert.ok(listTexts.some((text) => text.includes('Для дороги')) && listTexts.some((text) => text.includes('В машину')));

  await page.locator('[data-testid="playlists-list"] .m-pl-row', { hasText: 'Для дороги' }).click();
  await page.locator('[data-testid="playlist-detail"]').waitFor();
  const expectedPlaylistOrder = [picked[0], picked[2], unusedTitle];
  assert.deepEqual(await playlistTitlesLocator(), expectedPlaylistOrder);

  await page.locator('[data-testid="playlist-rename"]').click();
  await page.locator('[data-testid="playlist-editor"]').waitFor();
  assert.equal(await page.locator('[data-testid="playlist-name-input"]').inputValue(), 'Для дороги');
  await page.locator('[data-testid="playlist-name-input"]').fill('Для дороги 2');
  await page.locator('[data-testid="playlist-save"]').click();
  await page.locator('[data-testid="playlist-editor"]').waitFor({ state: 'detached' });
  await page.locator('[data-testid="playlist-title"]', { hasText: 'Для дороги 2' }).waitFor();

  step('Пауза и холодный перезапуск: лайк, очередь, плейлисты и текущий трек сохраняются');
  await page.locator('[data-testid="mini-play"]').click();
  await page.locator('[data-testid="mini-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });
  const titleBeforeRestart = await page.locator('.m-mini-title').innerText();
  await sleep(600);

  adb('shell', 'am', 'force-stop', PKG);
  await browser.close().catch(() => {});
  browser = null;
  page = null;
  await sleep(500);
  adb('shell', 'am', 'start', '-n', ACTIVITY);
  await connectWebView();
  await page.waitForSelector('[data-testid="home-screen"]', { timeout: 30000 });
  await page.locator('.m-mini-title').waitFor({ timeout: 8000 });
  assert.equal(await page.locator('.m-mini-title').innerText(), titleBeforeRestart, 'current track must survive cold restart');
  await page.locator('[data-testid="mini-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });

  // "Недавно слушали" shows the last played tracks, newest first, and survives cold restart.
  const historySection = page.locator('[data-testid="recently-played"]');
  await historySection.waitFor({ timeout: 5000 });
  const historyTitles = await historySection.locator('.m-track-title').allInnerTexts();
  assert.equal(historyTitles[0], firstTitle, 'the last played track must lead «Недавно слушали»');
  assert.ok(historyTitles.includes(lastTitle), 'background NEXT track must be in «Недавно слушали»');
  console.log('   history after restart:', historyTitles.join(' | '));

  await page.locator('[data-testid="tab-liked"]').click();
  await page.waitForSelector('[data-testid="liked-screen"]');
  assert.equal(await page.locator('[data-testid="liked-tracks"] .m-track').count(), 1, 'like must survive cold restart');
  assert.equal(await page.locator('[data-testid="liked-tracks"] .m-track-title').innerText(), firstTitle);
  await page.locator('[data-testid="tab-library"]').click();
  assert.equal(await page.locator('[data-testid="library-tracks"] .m-track').count(), totalTracks);

  await page.locator('[data-testid="tab-playlists"]').click();
  await page.waitForSelector('[data-testid="playlists-screen"]');
  assert.equal(await page.locator('[data-testid="playlists-list"] .m-pl-row').count(), 2, 'playlists must survive cold restart');
  await page.locator('[data-testid="playlists-list"] .m-pl-row', { hasText: 'Для дороги 2' }).click();
  await page.locator('[data-testid="playlist-detail"]').waitFor();
  assert.deepEqual(await playlistTitlesLocator(), expectedPlaylistOrder, 'playlist order must survive cold restart');
  await page.locator('[data-testid="playlist-back"]').click();
  await page.waitForSelector('[data-testid="playlists-screen"]');

  // Delete the second playlist through the confirmation sheet.
  await page.locator('[data-testid="playlists-list"] .m-pl-row', { hasText: 'В машину' }).click();
  await page.locator('[data-testid="playlist-detail"]').waitFor();
  await page.locator('[data-testid="playlist-delete"]').click();
  await page.locator('[data-testid="confirm-delete"]').waitFor();
  await page.locator('[data-testid="confirm-delete-button"]').click();
  await page.waitForSelector('[data-testid="playlists-screen"]');
  assert.equal(await page.locator('[data-testid="playlists-list"] .m-pl-row').count(), 1);
  assert.ok(!(await page.locator('[data-testid="playlists-list"]').innerText()).includes('В машину'));

  await page.locator('.m-mini-info').click();
  await page.locator('[data-testid="now-playing"]').waitFor();
  assert.equal(await page.locator('.m-np-title').innerText(), titleBeforeRestart);
  assert.equal(await page.locator('[data-testid="np-queue"] .m-queue-row').count(), 0, 'queue must survive cold restart');
  await page.locator('[data-testid="np-play"]').click();
  await page.locator('[data-testid="np-play"][aria-label="Пауза"]').waitFor({ timeout: 8000 });
  await sleep(1400);
  const resumedRatio = await page
    .locator('[data-testid="np-seek"]')
    .evaluate((el) => Number(el.getAttribute('aria-valuenow')) / Number(el.getAttribute('aria-valuemax')));
  assert.ok(resumedRatio > 0.001, 'playback should resume after cold restart');
  await page.locator('[data-testid="np-play"]').click();
  await page.locator('[data-testid="np-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });
  await page.locator('.m-np-top-btn').first().click();

  step('Системная кнопка «Назад»: закрывает «Сейчас играет» и плейлист, затем возвращает на главную');
  await page.locator('[data-testid="tab-library"]').click();
  await page.waitForSelector('[data-testid="library-screen"]');
  await page.locator('.m-mini-info').click();
  await page.locator('[data-testid="now-playing"]').waitFor();
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await page.locator('[data-testid="now-playing"]').waitFor({ state: 'detached', timeout: 5000 });
  assert.ok(
    await page.locator('[data-testid="tab-library"]').evaluate((el) => el.classList.contains('active')),
    'closing Now Playing with Back should keep the current tab'
  );
  await page.locator('[data-testid="tab-playlists"]').click();
  await page.waitForSelector('[data-testid="playlists-screen"]');
  await page.locator('[data-testid="playlists-list"] .m-pl-row').first().click();
  await page.locator('[data-testid="playlist-detail"]').waitFor();
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await page.waitForSelector('[data-testid="playlists-screen"]', { timeout: 5000 });
  assert.equal(await page.locator('[data-testid="playlist-detail"]').count(), 0, 'Back should close playlist detail');
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await page.locator('[data-testid="tab-home"].active').waitFor({ timeout: 5000 });

  step('Статистика: счётчики на треках, топ и график');
  await page.locator('[data-testid="tab-library"]').click();
  await page.waitForSelector('[data-testid="library-screen"]');
  const mobileCounts = await page.locator('[data-testid="library-tracks"] .m-track').evaluateAll((rows) =>
    Object.fromEntries(
      rows.map((row) => [
        row.querySelector('.m-track-title')?.textContent?.trim() ?? '',
        Number(row.querySelector('[data-testid="m-track-plays"]')?.textContent?.trim() ?? -1)
      ])
    )
  );
  assert.equal(mobileCounts[firstTitle], 3, `expected ${firstTitle} to be played 3 times: ${JSON.stringify(mobileCounts)}`);
  assert.equal(mobileCounts[lastTitle], 1, `expected ${lastTitle} to be played once`);
  assert.equal(
    await page.locator('[data-testid="library-tracks"] .m-track-plays.has-plays').count(),
    2,
    'only listened tracks should have the highlighted counter'
  );

  await page.locator('[data-testid="tab-stats"]').click();
  await page.waitForSelector('[data-testid="stats-screen"]');
  assert.equal(await page.locator('[data-testid="stats-total"]').innerText(), '4');
  assert.equal(await page.locator('[data-testid="stats-week"]').innerText(), '4');
  assert.equal(await page.locator('[data-testid="stats-leader"]').innerText(), firstTitle);
  assert.deepEqual(await page.locator('[data-testid="stats-top-list"] .m-stats-row-title').allInnerTexts(), [
    firstTitle,
    lastTitle
  ]);
  assert.deepEqual(
    await page.locator('[data-testid="stats-top-list"] .m-stats-row-count strong').allInnerTexts(),
    ['3', '1']
  );
  assert.equal(await page.locator('[data-testid="stats-chart-bar"]').count(), 14);
  assert.equal(await page.locator('[data-testid="stats-chart-bar"].is-today').getAttribute('data-count'), '4');

  // Playing from the top list increments the counter and updates the screen live.
  await page.locator('[data-testid="stats-top-list"] .m-stats-row').first().click();
  await page.locator('[data-testid="mini-play"][aria-label="Пауза"]').waitFor({ timeout: 8000 });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="stats-total"]')?.textContent?.trim() === '5',
    null,
    { timeout: 5000 }
  );
  assert.equal(
    await page.locator('[data-testid="stats-top-list"] .m-stats-row').first().locator('.m-stats-row-count strong').innerText(),
    '4'
  );
  assert.equal(await page.locator('[data-testid="stats-chart-bar"].is-today').getAttribute('data-count'), '5');
  console.log('   stats: 4 listens before tap, top row increments to 4 and today bar to 5');
  await page.locator('[data-testid="mini-play"]').click();
  await page.locator('[data-testid="mini-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });
  await page.locator('[data-testid="tab-home"]').click();
  await page.waitForSelector('[data-testid="home-screen"]');

  step('Папки: лист источников, системный выбор папки и отмена');
  await page.locator('[data-testid="folders-button"]').click();
  await page.locator('[data-testid="folders-sheet"]').waitFor();
  assert.ok(
    (await page.locator('[data-testid="source-device"]').getAttribute('class'))?.includes('active'),
    'device storage should be the default source'
  );
  assert.equal(await page.locator('[data-testid="folders-list"] .m-folder-row').count(), 0);
  await page.locator('[data-testid="add-folder-button"]').click();
  let pickerOpened = false;
  for (let attempt = 0; attempt < 24; attempt++) {
    if (topActivityLine().includes('documentsui')) {
      pickerOpened = true;
      break;
    }
    await sleep(250);
  }
  assert.ok(pickerOpened, 'SAF folder picker (DocumentsUI) should open');
  // DocumentsUI may first navigate up a level (it remembers the last folder), so press Back until the app is on top.
  let appInFront = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await sleep(800);
    if (topActivityLine().includes(PKG)) {
      appInFront = true;
      break;
    }
  }
  assert.ok(appInFront, 'Back should dismiss the system folder picker');
  await sleep(400);
  assert.equal(await page.locator('[data-testid="folders-sheet"]').count(), 1, 'cancelling the picker keeps the sheet open');
  assert.equal(await page.locator('[data-testid="folders-list"] .m-folder-row').count(), 0);
  assert.ok(
    (await page.locator('[data-testid="source-device"]').getAttribute('class'))?.includes('active'),
    'cancelling the picker must not switch the library source'
  );
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await page.locator('[data-testid="folders-sheet"]').waitFor({ state: 'detached', timeout: 5000 });
  assert.ok(
    await page.locator('[data-testid="tab-home"]').evaluate((el) => el.classList.contains('active')),
    'Back from the folders sheet should keep the current tab'
  );

  if (SAF_FOLDER) {
    step(`Папки: выбор реальной папки «${SAF_FOLDER}» через SAF, сканирование, воспроизведение и удаление`);
    await page.locator('[data-testid="folders-button"]').click();
    await page.locator('[data-testid="folders-sheet"]').waitFor();
    await page.locator('[data-testid="add-folder-button"]').click();
    let pickerReady = false;
    for (let attempt = 0; attempt < 24; attempt++) {
      if (topActivityLine().includes('documentsui')) {
        pickerReady = true;
        break;
      }
      await sleep(250);
    }
    assert.ok(pickerReady, 'SAF folder picker should open again');
    await selectSafFolder(SAF_FOLDER);

    await page.waitForFunction(
      () =>
        /^\d+ (трек|трека|треков) в папках$/.test(document.querySelector('.m-brand-sub')?.textContent?.trim() || ''),
      null,
      { timeout: 60000 }
    );
    await page.locator('[data-testid="tab-library"]').click();
    await page.waitForSelector('[data-testid="library-screen"]');
    // The old library stays visible while the SAF scan runs, so wait until every row has a SAF id.
    await page.waitForFunction(
      () => {
        const button = document.querySelector('[data-testid="rescan-button"]');
        const rows = [...document.querySelectorAll('[data-testid="library-tracks"] .m-track')];
        return (
          Boolean(button) &&
          !button.disabled &&
          rows.length > 0 &&
          rows.every((row) => row.getAttribute('data-track-id')?.startsWith('tr_saf_'))
        );
      },
      null,
      { timeout: 120000 }
    );
    const safIds = await page
      .locator('[data-testid="library-tracks"] .m-track')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-track-id')));
    assert.ok(safIds.length > 0, 'folder source should find music');
    assert.ok(
      safIds.every((id) => id?.startsWith('tr_saf_')),
      'folder source tracks must come from SAF'
    );
    console.log(`   SAF library: ${safIds.length} tracks from «${SAF_FOLDER}»`);

    await page.locator('[data-testid="library-tracks"] .m-track-main').first().click();
    await page.locator('[data-testid="mini-play"][aria-label="Пауза"]').waitFor({ timeout: 8000 });
    await sleep(1000);
    const safSession = await mediaSession();
    assert.equal(safSession.state, 3, `SAF track should play, got ${JSON.stringify(safSession)}`);
    await page.locator('[data-testid="mini-play"]').click();
    await page.locator('[data-testid="mini-play"][aria-label="Слушать"]').waitFor({ timeout: 5000 });

    await page.locator('[data-testid="folders-button"]').click();
    await page.locator('[data-testid="folders-sheet"]').waitFor();
    assert.ok(
      (await page.locator('[data-testid="source-folders"]').getAttribute('class'))?.includes('active'),
      'folder source should be active'
    );
    const folderNames = await page.locator('[data-testid="folders-list"] .m-folder-row-name').allInnerTexts();
    assert.ok(folderNames.includes(SAF_FOLDER), `folder list should include «${SAF_FOLDER}», got ${folderNames.join(', ')}`);
    await page.locator('[data-testid="folder-remove"]').first().click();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="folders-list"] .m-folder-row').length === 0,
      null,
      { timeout: 10000 }
    );
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="source-device"]')?.disabled,
      null,
      { timeout: 10000 }
    );
    await page.locator('[data-testid="source-device"]').click();
    await page.waitForFunction(
      () => {
        const button = document.querySelector('[data-testid="rescan-button"]');
        const rows = [...document.querySelectorAll('[data-testid="library-tracks"] .m-track')];
        const subtitle = document.querySelector('.m-brand-sub')?.textContent?.trim() || '';
        return (
          /^\d+ (трек|трека|треков) на устройстве$/.test(subtitle) &&
          Boolean(button) &&
          !button.disabled &&
          rows.length > 0 &&
          rows.every((row) => !row.getAttribute('data-track-id')?.startsWith('tr_saf_'))
        );
      },
      null,
      { timeout: 120000 }
    );
    console.log('   SAF folder source: scan, playback, removal and switch back to device OK');
  }

  assert.deepEqual(pageErrors, [], 'no uncaught JS errors expected');
  console.log(`\nANDROID E2E PASSED — ${stepNo} steps on ${SERIAL}, 0 page errors`);
} catch (error) {
  failed = true;
  console.error('\nANDROID E2E FAILED:', error.message);
  try {
    adb('shell', 'input', 'keyevent', 'KEYCODE_MEDIA_PAUSE');
  } catch {
    // ignore
  }
  if (page) {
    try {
      const failureShot = path.join(os.tmpdir(), 'android-e2e-failure.png');
      await page.screenshot({ path: failureShot });
      console.error('screenshot:', failureShot);
    } catch {
      // ignore
    }
  }
  if (pageErrors.length) console.error('page errors:', pageErrors);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  try {
    adb('forward', '--remove', `tcp:${CDP_PORT}`);
  } catch {
    // ignore
  }
  void failed;
}
