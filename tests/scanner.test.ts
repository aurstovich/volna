import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
