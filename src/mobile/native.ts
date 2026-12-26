import { Capacitor, registerPlugin } from '@capacitor/core';
import { buildLibrary, deriveTrackMeta, normalizeKey } from '@shared/library';
import type { Album, Artist, Track } from '@shared/types';

export interface NativeAudioRow {
  /** MediaStore id or `saf_<hash>` for files from user-selected folders. */
  mediaId: string;
  uri: string;
  displayName: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  trackNo: number;
  year: number;
  dateAdded: number;
  dateModified: number;
  size: number;
  relativePath: string;
  coverPath: string;
}

export interface NativePlaybackItem {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

export type NativeRepeat = 'off' | 'all' | 'one';

export interface NativePlaybackState {
  ids: string[];
  index: number;
  currentId: string;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  repeat: NativeRepeat;
  ended: boolean;
}

export interface NativePositionState {
  index: number;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  ended: boolean;
}

export interface NativePickedFolder {
  cancelled: boolean;
  uri?: string;
  name?: string;
}

export type NativeLibraryMode = 'device' | 'folders';

export interface VolnaNativePlugin {
  hasAudioPermission(): Promise<{ granted: boolean }>;
  requestAudioPermission(): Promise<{ granted: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openAppSettings(): Promise<void>;
  scanLibrary(options?: {
    mode?: NativeLibraryMode;
    treeUris?: string[];
  }): Promise<{ tracks: NativeAudioRow[] }>;
  pickFolder(): Promise<NativePickedFolder>;
  releaseFolder(options: { uri: string }): Promise<void>;
  loadState(): Promise<{ json: string }>;
  saveState(options: { json: string }): Promise<void>;
  setQueue(options: {
    items: NativePlaybackItem[];
    index: number;
    repeat: NativeRepeat;
    autoplay: boolean;
    positionMs: number;
  }): Promise<NativePlaybackState>;
  clearQueue(): Promise<NativePlaybackState>;
  play(): Promise<NativePlaybackState>;
  pause(): Promise<NativePlaybackState>;
  playIndex(options: { index: number }): Promise<NativePlaybackState>;
  seekTo(options: { positionMs: number }): Promise<NativePlaybackState>;
  setRepeat(options: { repeat: NativeRepeat }): Promise<NativePlaybackState>;
  getPlaybackState(): Promise<NativePlaybackState>;
  getPosition(): Promise<NativePositionState>;
  addListener(
    eventName: 'playbackState',
    listener: (state: NativePlaybackState) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export const VolnaNative = registerPlugin<VolnaNativePlugin>('VolnaNative');

export interface MobileLibrary {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  /** Track id -> playable content:// URI. */
  uriById: Record<string, string>;
  /** Track id -> cached embedded cover image URL (when the file has artwork). */
  trackCovers: Record<string, string>;
  /** Album id -> cover URL of the first track in the album that has artwork. */
  albumCovers: Record<string, string>;
  duplicatesRemoved: number;
  scannedAt: number;
}

function cleanTag(value: string): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === '<unknown>') return null;
  return trimmed;
}

/** Prefer copies that live in Music/ over Download/ or app-specific folders. */
function folderScore(relativePath: string): number {
  const path = (relativePath || '').toLowerCase();
  if (path.startsWith('music/')) return 3;
  if (path.startsWith('download/')) return 1;
  return 2;
}

interface Candidate {
  row: NativeAudioRow;
  id: string;
  fileName: string;
  meta: ReturnType<typeof deriveTrackMeta>;
  durationSeconds: number;
  coverSrc: string | null;
  score: number;
}

/**
 * Converts MediaStore rows into the shared library model: the same parser,
 * artist/album canonicalization and "Синглы" grouping as on desktop.
 * Identical copies of the same file (for example in Download/ and Music/Telegram/)
 * are collapsed into one track, preferring the copy inside Music/.
 */
export function buildMobileLibrary(rows: NativeAudioRow[]): MobileLibrary {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const byKey = new Map<string, Candidate>();
  let validInputs = 0;

  for (const row of rows) {
    const mediaId = typeof row?.mediaId === 'string' ? row.mediaId : String(row?.mediaId ?? '');
    if (!row || !row.uri || !mediaId) continue;
    const fileName = row.displayName || `track_${mediaId}`;
    const durationSeconds = Math.max(0, (row.durationMs || 0) / 1000);
    if (durationSeconds <= 0) continue;

    const meta = deriveTrackMeta(fileName, {
      title: cleanTag(row.title),
      artist: cleanTag(row.artist),
      album: cleanTag(row.album),
      year: row.year > 0 ? row.year : null,
      trackNo: row.trackNo > 0 ? row.trackNo : null
    });

    validInputs += 1;
    const coverPath = (row.coverPath ?? '').trim();
    const candidate: Candidate = {
      row,
      id: `tr_${mediaId}`,
      fileName,
      meta,
      durationSeconds,
      coverSrc: coverPath ? Capacitor.convertFileSrc(coverPath) : null,
      score: folderScore(row.relativePath ?? '')
    };

    const dedupeKey = [
      normalizeKey(meta.artist),
      normalizeKey(meta.title),
      Math.round((row.durationMs || 0) / 1000),
      row.size || 0
    ].join('|');
    const existing = byKey.get(dedupeKey);
    if (!existing || candidate.score > existing.score) {
      byKey.set(dedupeKey, candidate);
    }
  }

  const chosen = Array.from(byKey.values());
  const uriById: Record<string, string> = {};
  const trackCovers: Record<string, string> = {};
  const rawTracks: Track[] = [];

  for (const candidate of chosen) {
    const { row, id, fileName, meta, durationSeconds, coverSrc } = candidate;
    uriById[id] = row.uri;
    if (coverSrc) trackCovers[id] = coverSrc;

    rawTracks.push({
      id,
      path: row.uri,
      fileName,
      title: meta.title,
      artist: meta.artist,
      artistId: '',
      album: meta.album,
      albumId: '',
      albumArtist: meta.artist,
      isSingles: meta.album.length === 0,
      year: meta.year,
      genre: meta.genre,
      trackNo: meta.trackNo,
      discNo: meta.discNo,
      duration: durationSeconds,
      bitrate: null,
      sampleRate: null,
      codec: null,
      size: row.size || 0,
      mtimeMs: (row.dateModified || nowSeconds) * 1000,
      addedAt: (row.dateAdded || nowSeconds) * 1000,
      coverKey: null
    });
  }

  const core = buildLibrary(rawTracks);
  const albumCovers: Record<string, string> = {};
  for (const album of core.albums) {
    for (const trackId of album.trackIds) {
      const cover = trackCovers[trackId];
      if (cover) {
        albumCovers[album.id] = cover;
        break;
      }
    }
  }

  return {
    tracks: core.tracks,
    albums: core.albums,
    artists: core.artists,
    uriById,
    trackCovers,
    albumCovers,
    duplicatesRemoved: Math.max(0, validInputs - chosen.length),
    scannedAt: Date.now()
  };
}
