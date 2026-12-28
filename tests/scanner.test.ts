import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { scanForTests } from '../src/main/scanner';
import type { LibrarySnapshot } from '@shared/types';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_LIBRARY = path.join(HERE, 'fixtures', 'library');
const COVERS_DIR = path.join(os.tmpdir(), 'volna-scan-test-covers');

let snapshot: LibrarySnapshot;

beforeAll(async () => {
  await fs.rm(COVERS_DIR, { recursive: true, force: true });
  await fs.mkdir(COVERS_DIR, { recursive: true });
  snapshot = await scanForTests([FIXTURE_LIBRARY], COVERS_DIR, { force: true });
});

afterAll(async () => {
  await fs.rm(COVERS_DIR, { recursive: true, force: true });
});

describe('scanner on the generated fixture library', () => {
  it('reads all 9 fixture tracks without errors', () => {
    expect(snapshot.version).toBe(1);
    expect(snapshot.tracks).toHaveLength(9);
    expect(snapshot.errors).toEqual([]);
    expect(snapshot.albums).toHaveLength(6);
    expect(snapshot.artists).toHaveLength(5);
  });

  it('gives every track a non-empty title, artist and duration', () => {
    for (const track of snapshot.tracks) {
      expect(track.title.trim().length, `${track.fileName} title`).toBeGreaterThan(0);
      expect(track.artist.trim().length, `${track.fileName} artist`).toBeGreaterThan(0);
      expect(track.duration).toBeGreaterThan(10);
      expect(track.id).toMatch(/^tr_[0-9a-f]{16}$/);
      // Fixtures contain no artwork, so covers stay null and the UI draws procedural art.
      expect(track.coverKey).toBeNull();
    }
  });

  it('cleans download junk from untagged files and restores artist/title', () => {
    const nightCity = snapshot.tracks.find((t) => t.fileName === 'ALLEY BEAT - Ночной город.mp3');
    expect(nightCity).toMatchObject({
      title: 'Ночной город',
      artist: 'ALLEY BEAT',
      album: 'Синглы',
      isSingles: true
    });

    const secondWind = snapshot.tracks.find((t) => t.fileName.startsWith('ALLEY BEAT - Второй ветер'));
    expect(secondWind).toMatchObject({ title: 'Второй ветер', artist: 'ALLEY BEAT', isSingles: true });
    expect(secondWind?.title).not.toContain('hitmo');

    const archangel = snapshot.tracks.find((t) => t.fileName === '10. Archangel.mp3');
    expect(archangel).toMatchObject({
      title: 'Archangel',
      artist: 'Неизвестный исполнитель',
      isSingles: true
    });

    const deepWave = snapshot.tracks.find((t) => t.fileName.startsWith('NIGHT DJ - Deep Wave'));
    expect(deepWave).toMatchObject({ title: 'Deep Wave', artist: 'NIGHT DJ', isSingles: true });
    expect(deepWave?.title).not.toContain('zvyki');
  });

  it('prefers tags over a dirty file name', () => {
    const hardTrack = snapshot.tracks.find((t) => t.fileName.startsWith('MIX_ARTIST'));
    expect(hardTrack).toMatchObject({
      title: 'Hard Track',
      artist: 'MIX ARTIST',
      album: 'MIXTAPE',
      year: 2023,
      genre: 'Hip-Hop',
      isSingles: false
    });
    expect(hardTrack?.title).not.toContain('12345678');
  });

  it('sorts album tracks by track number tags, not by title', () => {
    const firstAlbum = snapshot.albums.find((a) => a.title === 'FIRST ALBUM' && a.artist === 'SUNRISE');
    expect(firstAlbum).toBeDefined();
    expect(firstAlbum?.trackIds).toHaveLength(3);
    expect(firstAlbum?.year).toBe(2024);
    expect(firstAlbum?.genre).toBe('Rock');

    const titles = firstAlbum!.trackIds.map((id) => snapshot.tracks.find((t) => t.id === id)!.title);
    // Tags say Black Dog=1, Chippin In=2, A Like Supreme=3.
    expect(titles).toEqual(['Black Dog', 'Chippin In', 'A Like Supreme']);
  });

  it('unifies artists and builds albums and singles', () => {
    const sunrise = snapshot.artists.find((a) => a.name === 'SUNRISE');
    expect(sunrise?.trackIds).toHaveLength(4);
    expect(sunrise?.albumIds).toHaveLength(2);

    const alley = snapshot.artists.find((a) => a.name === 'ALLEY BEAT');
    expect(alley?.trackIds).toHaveLength(2);
    const alleySingles = snapshot.albums.find((a) => a.artist === 'ALLEY BEAT' && a.isSingles);
    expect(alleySingles?.trackIds).toHaveLength(2);
  });

  it('incremental scan reuses unchanged tracks and keeps ids and addedAt', async () => {
    const second = await scanForTests([FIXTURE_LIBRARY], COVERS_DIR, { previous: snapshot, force: false });
    expect(second.tracks).toHaveLength(9);
    expect(second.tracks.map((t) => t.id)).toEqual(snapshot.tracks.map((t) => t.id));
    expect(second.tracks.map((t) => t.addedAt)).toEqual(snapshot.tracks.map((t) => t.addedAt));
    expect(second.albums.map((a) => a.id)).toEqual(snapshot.albums.map((a) => a.id));
  });
});

describe('scanner resilience for unavailable folders and read errors', () => {
  const tempRoots: string[] = [];

  afterEach(async () => {
    for (const root of tempRoots.splice(0)) {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  async function makeTempRoot(): Promise<string> {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'volna-scan-resilience-'));
    tempRoots.push(root);
    return root;
  }

  async function setupFlatLibrary() {
    const root = await makeTempRoot();
    const libraryDir = path.join(root, 'library');
    const coversDir = path.join(root, 'covers');
    await fs.mkdir(libraryDir, { recursive: true });
    await fs.mkdir(coversDir, { recursive: true });
    await fs.cp(FIXTURE_LIBRARY, libraryDir, { recursive: true });
    const initial = await scanForTests([libraryDir], coversDir, { force: true });
    expect(initial.tracks).toHaveLength(9);
    return { root, libraryDir, coversDir, initial };
  }

  it('keeps previous tracks when the configured music folder is unavailable', async () => {
    const { root, libraryDir, coversDir, initial } = await setupFlatLibrary();
    const offlineDir = path.join(root, 'library-offline');
    await fs.rename(libraryDir, offlineDir);

    const rescan = await scanForTests([libraryDir], coversDir, { previous: initial, force: false });
    expect(rescan.tracks).toHaveLength(9);
    expect(rescan.tracks.map((t) => t.id)).toEqual(initial.tracks.map((t) => t.id));
    expect(rescan.tracks.map((t) => t.title)).toEqual(initial.tracks.map((t) => t.title));
    expect(rescan.albums).toHaveLength(initial.albums.length);
    expect(rescan.errors.length).toBeGreaterThan(0);
    expect(rescan.errors[0]).toContain('Папка не найдена');
    expect(rescan.incomplete).toBe(true);
    expect(rescan.unavailablePaths).toEqual([path.resolve(libraryDir)]);
  });

  it('removes tracks from a folder only after it is removed from settings', async () => {
    const { coversDir, initial } = await setupFlatLibrary();

    const rescan = await scanForTests([], coversDir, { previous: initial, force: false });
    expect(rescan.tracks).toHaveLength(0);
    expect(rescan.albums).toHaveLength(0);
    expect(rescan.errors).toEqual([]);
    expect(rescan.incomplete).toBe(false);
    expect(rescan.unavailablePaths).toEqual([]);
  });

  it('keeps the previous entry when a single file cannot be read', async () => {
    const { libraryDir, coversDir, initial } = await setupFlatLibrary();
    const broken = initial.tracks[0];
    await fs.writeFile(broken.path, Buffer.from('this is definitely not an mp3 file'), { encoding: 'utf8' });

    const rescan = await scanForTests([libraryDir], coversDir, { previous: initial, force: false });
    expect(rescan.tracks).toHaveLength(9);
    const kept = rescan.tracks.find((t) => t.id === broken.id);
    expect(kept).toMatchObject({ id: broken.id, title: broken.title, path: broken.path, duration: broken.duration });
    expect(rescan.errors.some((message) => message.includes('Не удалось прочитать') && message.includes(broken.fileName))).toBe(true);
    expect(rescan.incomplete).toBe(true);
    expect(rescan.unavailablePaths).toEqual([]);
  });

  it('adds an error for a new unreadable file without dropping readable tracks', async () => {
    const { libraryDir, coversDir, initial } = await setupFlatLibrary();
    await fs.writeFile(path.join(libraryDir, 'broken-new.mp3'), Buffer.from('garbage'), { encoding: 'utf8' });

    const rescan = await scanForTests([libraryDir], coversDir, { previous: initial, force: false });
    expect(rescan.tracks).toHaveLength(9);
    expect(rescan.tracks.map((t) => t.id)).toEqual(initial.tracks.map((t) => t.id));
    expect(rescan.errors.some((message) => message.includes('broken-new.mp3'))).toBe(true);
    expect(rescan.incomplete).toBe(true);
  });

  it('treats deletion of a file in an accessible folder as confirmed', async () => {
    const { libraryDir, coversDir, initial } = await setupFlatLibrary();
    const deleted = initial.tracks[0];
    await fs.rm(deleted.path);

    const rescan = await scanForTests([libraryDir], coversDir, { previous: initial, force: false });
    expect(rescan.tracks).toHaveLength(8);
    expect(rescan.tracks.some((t) => t.id === deleted.id)).toBe(false);
    expect(rescan.errors).toEqual([]);
    expect(rescan.incomplete).toBe(false);
    expect(rescan.unavailablePaths).toEqual([]);
  });

  it('keeps tracks from an unavailable folder while still scanning another folder', async () => {
    const root = await makeTempRoot();
    const libraryA = path.join(root, 'libraryA');
    const libraryB = path.join(root, 'libraryB');
    const coversDir = path.join(root, 'covers');
    await fs.mkdir(libraryA, { recursive: true });
    await fs.mkdir(libraryB, { recursive: true });
    await fs.mkdir(coversDir, { recursive: true });

    const fixtureFiles = (await fs.readdir(FIXTURE_LIBRARY)).filter((name) => name.toLowerCase().endsWith('.mp3')).sort();
    for (let i = 0; i < fixtureFiles.length; i++) {
      const targetDir = i < 3 ? libraryA : libraryB;
      await fs.copyFile(path.join(FIXTURE_LIBRARY, fixtureFiles[i]), path.join(targetDir, fixtureFiles[i]));
    }
    const initial = await scanForTests([libraryA, libraryB], coversDir, { force: true });
    expect(initial.tracks).toHaveLength(9);
    const expectedAIds = initial.tracks.filter((t) => t.path.startsWith(libraryA)).map((t) => t.id).sort();
    expect(expectedAIds).toHaveLength(3);

    const offlineA = path.join(root, 'libraryA-offline');
    await fs.rename(libraryA, offlineA);

    const rescan = await scanForTests([libraryA, libraryB], coversDir, { previous: initial, force: false });
    expect(rescan.tracks).toHaveLength(9);
    const rescanAIds = rescan.tracks.filter((t) => t.path.startsWith(libraryA)).map((t) => t.id).sort();
    expect(rescanAIds).toEqual(expectedAIds);
    expect(rescan.errors.length).toBeGreaterThan(0);
    expect(rescan.incomplete).toBe(true);
    expect(rescan.unavailablePaths).toEqual([path.resolve(libraryA)]);
  });
});
