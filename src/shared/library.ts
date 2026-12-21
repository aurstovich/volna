import type { Album, Artist, Track } from './types';

export const SINGLES_TITLE = 'Синглы';
export const UNKNOWN_ARTIST = 'Неизвестный исполнитель';
export const LIBRARY_VERSION = 1;

const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.flac',
  '.m4a',
  '.aac',
  '.ogg',
  '.oga',
  '.opus',
  '.wav',
  '.wma',
  '.aiff',
  '.aif'
]);

const JUNK_DOMAINS = [
  'hitmo.net',
  'ru.hitmo.com',
  'zvyki.com',
  'zaycev.net',
  'mp3party.net',
  'hotplayer.ru',
  'muzofond.fm',
  'zvuq.net',
  'musofilm.io',
  'mp3solo.com'
];

export function isAudioFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  for (const ext of AUDIO_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 64-bit FNV-1a hash rendered as 16 hex chars. Works in Node and browsers. */
export function hashId(input: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const ch of input) {
    hash ^= BigInt(ch.codePointAt(0) ?? 0);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

/** Case-, ё- and whitespace-insensitive key used for grouping. */
export function normalizeKey(value: string): string {
  return value.normalize('NFC').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

export function makeTrackId(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  return `tr_${hashId(normalized).slice(0, 16)}`;
}

export function makeArtistId(name: string): string {
  return `ar_${hashId(normalizeKey(name)).slice(0, 12)}`;
}

export function makeAlbumId(artistName: string, albumName: string): string {
  const albumKey = albumName.trim() ? normalizeKey(albumName) : '__singles__';
  return `al_${hashId(`${normalizeKey(artistName)}::${albumKey}`).slice(0, 12)}`;
}

/** Removes download-site markers such as "(hitmo.net)" and "[zvyki.com]". */
export function stripJunk(raw: string): string {
  let result = raw.normalize('NFC');
  for (const domain of JUNK_DOMAINS) {
    const escaped = escapeRegExp(domain);
    result = result.replace(
      new RegExp(`[([{]\\s*(?:www\\.)?${escaped}[^)\\]}]*[)\\]}]`, 'giu'),
      ' '
    );
    result = result.replace(new RegExp(`\\b(?:www\\.)?${escaped}\\b`, 'giu'), ' ');
  }
  result = result.replace(/https?:\/\/\S+/giu, ' ');
  return result.replace(/\s+/g, ' ').trim();
}

function cleanPart(raw: string): string {
  const cleaned = stripJunk(raw)
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—]+|[\s\-–—]+$/g, '')
    .trim();
  return cleaned;
}

/** "HARDBAS DLYA PUTINA" -> "Hardbas Dlya Putina". Only for Latin all-caps text. */
function softCapsLatin(text: string): string {
  if (!/[A-Z]{3,}/.test(text)) return text;
  if (!/^[A-Z0-9\s!?.,'’()&+\-]+$/.test(text)) return text;
  return text
    .toLowerCase()
    .replace(/(^|[\s\-–—(])([a-z])/g, (_match, prefix: string, letter: string) => prefix + letter.toUpperCase());
}

export interface ParsedFileName {
  title: string;
  artist: string;
}

export function parseFileName(fileName: string): ParsedFileName {
  const withoutExt = fileName.replace(/\.[^.\\/]+$/u, '');
  let base = stripJunk(withoutExt);
  // Catalog ids like "_77968807" or " 80759410" at the end.
  base = base.replace(/[_\s]+\d{5,}$/u, '').trim();
  // Leading track numbers: "01. ", "10) ", "3 - ".
  base = base.replace(/^\d{1,3}\s*[.)\-]\s+/u, '').trim();
  base = base.replace(/^[\s\-–—_]+|[\s\-–—_]+$/g, '').trim();

  let artist = '';
  let title = base;
  const match = base.match(/^(.+?)(?:\s+[-–—]\s+|_+\s*[-–—]\s*_*|\s*[-–—]\s*_+)(.+)$/u);
  if (match) {
    artist = cleanPart(match[1]);
    title = cleanPart(match[2]);
  } else {
    title = cleanPart(base);
  }

  return {
    artist: artist || '',
    title: title || cleanPart(withoutExt) || fileName
  };
}

export interface RawTrackTags {
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  year?: number | null;
  genre?: string | null;
  trackNo?: number | null;
  discNo?: number | null;
}

export interface DerivedTrackMeta {
  title: string;
  artist: string;
  album: string;
  year: number | null;
  genre: string | null;
  trackNo: number | null;
  discNo: number | null;
}

function positiveInt(value: number | null | undefined, max = 100000): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const rounded = Math.trunc(value);
  if (rounded <= 0 || rounded > max) return null;
  return rounded;
}

function validYear(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const year = Math.trunc(value);
  return year >= 1000 && year <= 2999 ? year : null;
}

/**
 * Tags win; missing fields are reconstructed from the file name, with download
 * junk stripped and catalog ids / leading track numbers removed.
 */
export function deriveTrackMeta(fileName: string, tags: RawTrackTags = {}): DerivedTrackMeta {
  const parsed = parseFileName(fileName);

  const tagTitle = tags.title ? cleanPart(tags.title) : '';
  let title = tagTitle;
  if (!title) {
    title = parsed.title || cleanPart(fileName);
    title = softCapsLatin(title);
  }

  const tagArtist = tags.artist ? cleanPart(tags.artist) : '';
  const artist = tagArtist || parsed.artist || UNKNOWN_ARTIST;

  const album = tags.album ? cleanPart(tags.album) : '';
  const genre = tags.genre ? cleanPart(tags.genre) || null : null;

  return {
    title: title || cleanPart(fileName),
    artist,
    album,
    year: validYear(tags.year),
    genre,
    trackNo: positiveInt(tags.trackNo),
    discNo: positiveInt(tags.discNo)
  };
}

function pickMostFrequentNumber(values: Array<number | null>): number | null {
  const counts = new Map<number, number>();
  for (const value of values) {
    if (value == null) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function compareAlbumTracks(a: Track, b: Track): number {
  const discA = a.discNo ?? 1;
  const discB = b.discNo ?? 1;
  if (discA !== discB) return discA - discB;
  const noA = a.trackNo ?? Number.MAX_SAFE_INTEGER;
  const noB = b.trackNo ?? Number.MAX_SAFE_INTEGER;
  if (noA !== noB) return noA - noB;
  return a.title.localeCompare(b.title, 'ru');
}

/**
 * Canonicalizes artists (case-insensitive) and albums, and derives albums and
 * artists from the track list. Input track.artist / track.album are treated as
 * raw values; an empty album means the track belongs to artist's "Синглы".
 */
export function buildLibrary(rawTracks: Track[]): { tracks: Track[]; albums: Album[]; artists: Artist[] } {
  const artistVariantCounts = new Map<string, { display: Map<string, number>; firstSeen: Map<string, number> }>();
  let seenCounter = 0;

  for (const track of rawTracks) {
    const rawArtist = (track.artist || '').trim() || UNKNOWN_ARTIST;
    const key = normalizeKey(rawArtist);
    let entry = artistVariantCounts.get(key);
    if (!entry) {
      entry = { display: new Map(), firstSeen: new Map() };
      artistVariantCounts.set(key, entry);
    }
    entry.display.set(rawArtist, (entry.display.get(rawArtist) ?? 0) + 1);
    if (!entry.firstSeen.has(rawArtist)) entry.firstSeen.set(rawArtist, seenCounter++);
  }

  const canonicalArtistByKey = new Map<string, string>();
  for (const [key, entry] of artistVariantCounts) {
    let best = '';
    let bestCount = -1;
    let bestFirst = Number.MAX_SAFE_INTEGER;
    for (const [variant, count] of entry.display) {
      const first = entry.firstSeen.get(variant) ?? Number.MAX_SAFE_INTEGER;
      if (count > bestCount || (count === bestCount && first < bestFirst)) {
        best = variant;
        bestCount = count;
        bestFirst = first;
      }
    }
    canonicalArtistByKey.set(key, best);
  }

  interface AlbumAcc {
    groupKey: string;
    id: string;
    artistKey: string;
    artistName: string;
    albumKey: string;
    isSingles: boolean;
    titleCounts: Map<string, number>;
    firstTitleSeen: Map<string, number>;
    titleFirstCounter: number;
    trackIds: string[];
  }

  const albumAccs = new Map<string, AlbumAcc>();
  let albumTitleCounter = 0;

  const grouped: Array<{ track: Track; acc: AlbumAcc; artistId: string; albumId: string; rawAlbum: string }> = [];

  for (const track of rawTracks) {
    const rawArtist = (track.artist || '').trim() || UNKNOWN_ARTIST;
    const artistKey = normalizeKey(rawArtist);
    const artistName = canonicalArtistByKey.get(artistKey) ?? rawArtist;
    const rawAlbum = cleanPart(track.album ?? '');
    // `isSingles` keeps buildLibrary idempotent for cached tracks whose album
    // field already contains the display title "Синглы".
    const isSingles = track.isSingles || rawAlbum.length === 0;
    const albumKey = isSingles ? '__singles__' : normalizeKey(rawAlbum);
    const groupKey = `${artistKey}\u0000${albumKey}`;
    const artistId = makeArtistId(artistName);
    const albumId = makeAlbumId(artistName, isSingles ? '' : rawAlbum);

    let acc = albumAccs.get(groupKey);
    if (!acc) {
      acc = {
        groupKey,
        id: albumId,
        artistKey,
        artistName,
        albumKey,
        isSingles,
        titleCounts: new Map(),
        firstTitleSeen: new Map(),
        titleFirstCounter: 0,
        trackIds: []
      };
      albumAccs.set(groupKey, acc);
    }
    if (!isSingles) {
      acc.titleCounts.set(rawAlbum, (acc.titleCounts.get(rawAlbum) ?? 0) + 1);
      if (!acc.firstTitleSeen.has(rawAlbum)) acc.firstTitleSeen.set(rawAlbum, albumTitleCounter++);
    }
    acc.trackIds.push(track.id);
    grouped.push({ track, acc, artistId, albumId: acc.id, rawAlbum });
  }

  const albumTitleById = new Map<string, string>();
  for (const acc of albumAccs.values()) {
    if (acc.isSingles) {
      albumTitleById.set(acc.id, SINGLES_TITLE);
      continue;
    }
    let best = '';
    let bestCount = -1;
    let bestFirst = Number.MAX_SAFE_INTEGER;
    for (const [title, count] of acc.titleCounts) {
      const first = acc.firstTitleSeen.get(title) ?? Number.MAX_SAFE_INTEGER;
      if (count > bestCount || (count === bestCount && first < bestFirst)) {
        best = title;
        bestCount = count;
        bestFirst = first;
      }
    }
    albumTitleById.set(acc.id, best || SINGLES_TITLE);
  }

  const tracks: Track[] = grouped.map(({ track, acc, artistId }) => ({
    ...track,
    artist: acc.artistName,
    artistId,
    album: albumTitleById.get(acc.id) ?? SINGLES_TITLE,
    albumId: acc.id,
    albumArtist: acc.artistName,
    isSingles: acc.isSingles
  }));

  const tracksById = new Map(tracks.map((t) => [t.id, t]));
  const albums: Album[] = [];

  for (const acc of albumAccs.values()) {
    const albumTracks = acc.trackIds
      .map((id) => tracksById.get(id))
      .filter((t): t is Track => Boolean(t))
      .sort(compareAlbumTracks);
    const coverKey = albumTracks.find((t) => t.coverKey)?.coverKey ?? null;
    albums.push({
      id: acc.id,
      title: albumTitleById.get(acc.id) ?? SINGLES_TITLE,
      artist: acc.artistName,
      artistId: makeArtistId(acc.artistName),
      year: pickMostFrequentNumber(albumTracks.map((t) => t.year)),
      genre: albumTracks.find((t) => t.genre)?.genre ?? null,
      isSingles: acc.isSingles,
      trackIds: albumTracks.map((t) => t.id),
      coverKey,
      addedAt: albumTracks.reduce((max, t) => Math.max(max, t.addedAt), 0),
      duration: albumTracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0)
    });
  }

  albums.sort((a, b) => a.title.localeCompare(b.title, 'ru') || a.artist.localeCompare(b.artist, 'ru'));

  const artistTrackIds = new Map<string, string[]>();
  const artistName = new Map<string, string>();
  for (const track of tracks) {
    const list = artistTrackIds.get(track.artistId) ?? [];
    list.push(track.id);
    artistTrackIds.set(track.artistId, list);
    artistName.set(track.artistId, track.artist);
  }
  const artistAlbumIds = new Map<string, string[]>();
  for (const album of albums) {
    const list = artistAlbumIds.get(album.artistId) ?? [];
    list.push(album.id);
    artistAlbumIds.set(album.artistId, list);
  }
  const artists: Artist[] = Array.from(artistTrackIds.entries()).map(([id, trackIds]) => ({
    id,
    name: artistName.get(id) ?? UNKNOWN_ARTIST,
    trackIds,
    albumIds: artistAlbumIds.get(id) ?? []
  }));
  artists.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  return { tracks, albums, artists };
}

/** Total duration of a list of tracks in seconds. */
export function totalDuration(tracks: Array<Pick<Track, 'duration'>>): number {
  return tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0);
}
