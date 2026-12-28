import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DataStore, createDefaultUser } from '../src/main/store';
import type { Playlist, UserData } from '@shared/types';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'volna-store-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeUser(overrides: Partial<UserData> = {}): UserData {
  return { ...createDefaultUser(), ...overrides };
}

function readStateFile(dir: string): Record<string, any> {
  return JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')) as Record<string, any>;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('DataStore state integrity and recovery', () => {
  it('creates state.json with a checksum and a backup on first run', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const store = new DataStore(dir, folder);

    expect(store.getStateRecovery()).toBeNull();
    const state = readStateFile(dir);
    expect(state.version).toBe(2);
    expect(state.integrity).toMatch(/^[0-9a-f]{64}$/);
    expect(state.user.likes).toEqual([]);
    expect(state.settings.folders).toEqual([folder]);
    expect(fs.existsSync(`${store.statePath}.bak`)).toBe(true);
    expect(fs.readFileSync(`${store.statePath}.bak`, 'utf8')).toBe(fs.readFileSync(store.statePath, 'utf8'));
  });

  it('persists user data with integrity and reloads it', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const store = new DataStore(dir, folder);
    const playlist: Playlist = {
      id: 'pl_test',
      name: 'Для дороги',
      trackIds: ['tr_a', 'tr_b'],
      createdAt: 100,
      updatedAt: 200
    };
    store.setUser(
      makeUser({
        likes: ['tr_a'],
        playlists: [playlist],
        history: [{ trackId: 'tr_a', playedAt: 123 }],
        playCounts: { tr_a: 4 },
        dailyPlays: { '2026-12-28': 4 },
        volume: 0.45
      })
    );

    const state = readStateFile(dir);
    expect(state.integrity).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.existsSync(`${store.statePath}.bak`)).toBe(true);

    const reloaded = new DataStore(dir, folder);
    expect(reloaded.getStateRecovery()).toBeNull();
    expect(reloaded.getUser().likes).toEqual(['tr_a']);
    expect(reloaded.getUser().playlists).toEqual([playlist]);
    expect(reloaded.getUser().playCounts).toEqual({ tr_a: 4 });
    expect(reloaded.getUser().dailyPlays).toEqual({ '2026-12-28': 4 });
    expect(reloaded.getUser().volume).toBe(0.45);
  });

  it('quarantines corrupt state.json and restores data from the backup', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const store = new DataStore(dir, folder);
    store.setUser(makeUser({ likes: ['tr_liked'], playlists: [{ id: 'pl_1', name: 'Любимое', trackIds: ['tr_liked'], createdAt: 1, updatedAt: 2 }] }));

    const corruptContent = '{ definitely not valid json';
    fs.writeFileSync(store.statePath, corruptContent, 'utf8');

    const recovered = new DataStore(dir, folder);
    const recovery = recovered.getStateRecovery();
    expect(recovery).not.toBeNull();
    expect(recovery?.status).toBe('backup-restored');
    expect(recovery?.restoredFromBackup).toBe(true);
    expect(recovery?.preservedPath).toBeDefined();
    expect(path.basename(recovery!.preservedPath!)).toMatch(/^state\.corrupt-.*\.json$/);
    expect(fs.readFileSync(recovery!.preservedPath!, 'utf8')).toBe(corruptContent);

    expect(recovered.getUser().likes).toEqual(['tr_liked']);
    expect(recovered.getUser().playlists[0].name).toBe('Любимое');
    const state = readStateFile(dir);
    expect(state.version).toBe(2);
    expect(state.integrity).toMatch(/^[0-9a-f]{64}$/);
  });

  it('detects a checksum mismatch and rolls back to the last valid backup', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const store = new DataStore(dir, folder);
    store.setUser(makeUser({ likes: ['tr_original'] }));

    const tampered = readStateFile(dir);
    tampered.user.likes = ['tr_tampered'];
    fs.writeFileSync(store.statePath, JSON.stringify(tampered, null, 2), 'utf8');

    const recovered = new DataStore(dir, folder);
    expect(recovered.getStateRecovery()?.status).toBe('backup-restored');
    expect(recovered.getStateRecovery()?.message).toContain('контрольная сумма не совпадает');
    expect(recovered.getUser().likes).toEqual(['tr_original']);
    expect(fs.existsSync(recovered.getStateRecovery()!.preservedPath!)).toBe(true);
  });

  it('preserves both corrupt files and resets to defaults when no valid backup exists', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const store = new DataStore(dir, folder);
    store.setUser(makeUser({ likes: ['tr_a'] }));

    const badState = '{"broken":';
    const badBackup = 'not json at all';
    fs.writeFileSync(store.statePath, badState, 'utf8');
    fs.writeFileSync(`${store.statePath}.bak`, badBackup, 'utf8');

    const recovered = new DataStore(dir, folder);
    const recovery = recovered.getStateRecovery();
    expect(recovery?.status).toBe('reset');
    expect(recovery?.restoredFromBackup).toBe(false);
    expect(recovered.getUser().likes).toEqual([]);
    expect(fs.readFileSync(recovery!.preservedPath!, 'utf8')).toBe(badState);

    const files = fs.readdirSync(dir);
    const backupQuarantine = files.find((name) => name.includes('bak-corrupt'));
    expect(backupQuarantine).toBeDefined();
    expect(fs.readFileSync(path.join(dir, backupQuarantine!), 'utf8')).toBe(badBackup);

    const fresh = readStateFile(dir);
    expect(fresh.version).toBe(2);
    expect(fresh.integrity).toMatch(/^[0-9a-f]{64}$/);
  });

  it('restores from the backup when state.json is missing', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const store = new DataStore(dir, folder);
    store.setUser(makeUser({ likes: ['tr_backup'] }));

    fs.rmSync(store.statePath);
    const recovered = new DataStore(dir, folder);
    expect(recovered.getStateRecovery()?.status).toBe('backup-restored');
    expect(recovered.getStateRecovery()?.restoredFromBackup).toBe(true);
    expect(recovered.getUser().likes).toEqual(['tr_backup']);
    expect(fs.existsSync(store.statePath)).toBe(true);
  });

  it('accepts legacy version 1 state and upgrades it with integrity and a backup', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const legacy = {
      version: 1,
      user: makeUser({ likes: ['tr_legacy'] }),
      settings: { folders: [folder], autoWatch: false }
    };
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(legacy, null, 2), 'utf8');

    const store = new DataStore(dir, folder);
    expect(store.getStateRecovery()).toBeNull();
    expect(store.getUser().likes).toEqual(['tr_legacy']);
    expect(store.getSettings()).toEqual({ folders: [folder], autoWatch: false });

    const upgraded = readStateFile(dir);
    expect(upgraded.version).toBe(2);
    expect(upgraded.integrity).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.existsSync(store.backupPath)).toBe(true);
  });

  it('does not overwrite an unreadable state.json and blocks persistence', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    // A directory at the state.json path makes readFileSync fail with EISDIR on every platform.
    const statePath = path.join(dir, 'state.json');
    fs.mkdirSync(statePath);
    fs.writeFileSync(path.join(statePath, 'marker.txt'), 'do not delete', 'utf8');

    const store = new DataStore(dir, folder);
    const recovery = store.getStateRecovery();
    expect(recovery?.status).toBe('read-error');
    expect(recovery?.restoredFromBackup).toBe(false);
    expect(recovery?.message).toContain('не перезаписывается');

    store.setUser(makeUser({ likes: ['tr_new'] }));
    expect(fs.statSync(statePath).isDirectory()).toBe(true);
    expect(fs.readFileSync(path.join(statePath, 'marker.txt'), 'utf8')).toBe('do not delete');
    expect(fs.existsSync(store.backupPath)).toBe(false);
  });

  it('serves data from backup in memory but blocks writes while state.json is unreadable', () => {
    const dir = makeTempDir();
    const folder = path.join(dir, 'Music');
    fs.mkdirSync(folder);
    const store = new DataStore(dir, folder);
    store.setUser(makeUser({ likes: ['tr_saved'] }));
    const backupBefore = fs.readFileSync(store.backupPath, 'utf8');

    fs.rmSync(store.statePath);
    fs.mkdirSync(store.statePath);

    const recovered = new DataStore(dir, folder);
    const recovery = recovered.getStateRecovery();
    expect(recovery?.status).toBe('read-error');
    expect(recovery?.restoredFromBackup).toBe(true);
    expect(recovered.getUser().likes).toEqual(['tr_saved']);

    recovered.setUser(makeUser({ likes: ['tr_unsaved'] }));
    expect(recovered.getUser().likes).toEqual(['tr_unsaved']);
    expect(fs.statSync(store.statePath).isDirectory()).toBe(true);
    expect(fs.readFileSync(store.backupPath, 'utf8')).toBe(backupBefore);
  });
});
