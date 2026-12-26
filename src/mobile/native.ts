import { registerPlugin } from '@capacitor/core';
import { buildLibrary, deriveTrackMeta } from '@shared/library';
import type { Album, Artist, Track } from '@shared/types';

export interface NativeAudioRow {
  mediaId: number;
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

export interface VolnaNativePlugin {
  hasAudioPermission(): Promise<{ granted: boolean }>;
  requestAudioPermission(): Promise<{ granted: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openAppSettings(): Promise<void>;
  scanLibrary(): Promise<{ tracks: NativeAudioRow[] }>;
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
  uriById: Record<string, string>;
  scannedAt: number;
}

function cleanTag(value: string): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === '<unknown>') return null;
  return trimmed;
}

/**
 * Converts MediaStore rows into the shared library model: the same parser,
 * artist/album canonicalization and "Синглы" grouping as on desktop.
 */
export function buildMobileLibrary(rows: NativeAudioRow[]): MobileLibrary {
  const uriById: Record<string, string> = {};
  const rawTracks: Track[] = [];
  const nowSeconds = Math.floor(Date.now() / 1000);

  for (const row of rows) {
    if (!row || !row.uri || !Number.isFinite(row.mediaId)) continue;
    const id = `tr_${row.mediaId}`;
    const fileName = row.displayName || `track_${row.mediaId}`;
    const durationSeconds = Math.max(0, (row.durationMs || 0) / 1000);
    if (durationSeconds <= 0) continue;

    const meta = deriveTrackMeta(fileName, {
      title: cleanTag(row.title),
      artist: cleanTag(row.artist),
      album: cleanTag(row.album),
      year: row.year > 0 ? row.year : null,
      trackNo: row.trackNo > 0 ? row.trackNo : null
    });

    uriById[id] = row.uri;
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
  return {
    tracks: core.tracks,
    albums: core.albums,
    artists: core.artists,
    uriById,
    scannedAt: Date.now()
  };
}
