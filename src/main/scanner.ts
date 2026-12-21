import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import {
  LIBRARY_VERSION,
  buildLibrary,
  deriveTrackMeta,
  isAudioFile,
  makeTrackId
} from '@shared/library';
import type { LibrarySnapshot, ScanProgress, Track } from '@shared/types';

export interface ScanOptions {
  folders: string[];
  coversDir: string;
  previous: LibrarySnapshot | null;
  force?: boolean;
  onProgress?: (progress: ScanProgress) => void;
  signal?: AbortSignal;
}

interface DiscoveredFile {
  path: string;
  folder: string;
}

const COVER_BASENAMES = ['cover', 'folder', 'front', 'album', 'artwork'];
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function normalizePathKey(filePath: string): string {
  return path.resolve(filePath).toLowerCase();
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function isSkippedDirectory(name: string): boolean {
  if (name.startsWith('.')) return true;
  const lower = name.toLowerCase();
  return (
    lower === '$recycle.bin' ||
    lower === 'system volume information' ||
    lower === 'node_modules' ||
    lower === 'recycler'
  );
}

async function discoverFiles(
  folders: string[],
  errors: string[]
): Promise<DiscoveredFile[]> {
  const found: DiscoveredFile[] = [];
  const seen = new Set<string>();

  const walk = async (dir: string, rootFolder: string, depth: number, visitedDirs: Set<string>): Promise<void> => {
    if (depth > 16) return;
    let realDir: string;
    try {
      realDir = await fs.realpath(dir);
    } catch {
      realDir = dir;
    }
    const dirKey = realDir.toLowerCase();
    if (visitedDirs.has(dirKey)) return;
    visitedDirs.add(dirKey);

    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      errors.push(`Не удалось открыть папку «${dir}»: ${errorMessage(error)}`);
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (isSkippedDirectory(entry.name)) continue;
        await walk(fullPath, rootFolder, depth + 1, visitedDirs);
        continue;
      }
      // Symlinked audio files are allowed; symlinked directories are skipped to avoid loops.
      if (entry.isFile() || (entry.isSymbolicLink() && isAudioFile(entry.name))) {
        if (!isAudioFile(entry.name)) continue;
        const key = normalizePathKey(fullPath);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ path: fullPath, folder: rootFolder });
      }
    }
  };

  for (const folder of folders) {
    const resolved = path.resolve(folder);
    let stat;
    try {
      stat = await fs.stat(resolved);
    } catch {
      errors.push(`Папка не найдена: «${resolved}»`);
      continue;
    }
    if (!stat.isDirectory()) {
      errors.push(`Это не папка: «${resolved}»`);
      continue;
    }
    await walk(resolved, resolved, 0, new Set<string>());
  }

  found.sort((a, b) => a.path.localeCompare(b.path, 'ru'));
  return found;
}

async function pool<T>(items: T[], limit: number, worker: (item: T, index: number) => Promise<void>): Promise<void> {
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      await worker(items[current], current);
    }
  });
  await Promise.all(runners);
}

function pictureExtension(format: string | undefined): string {
  const lower = (format ?? '').toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  return 'jpg';
}

async function writeCoverIfMissing(coversDir: string, key: string, bytes: Uint8Array): Promise<void> {
  const target = path.join(coversDir, key);
  try {
    await fs.access(target);
  } catch {
    await fs.writeFile(target, bytes);
  }
}

async function findFolderCover(dir: string): Promise<{ filePath: string; ext: string } | null> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  let best: { filePath: string; ext: string; rank: number } | null = null;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) continue;
    const base = entry.name.slice(0, -ext.length).toLowerCase();
    const rank = COVER_BASENAMES.indexOf(base);
    if (rank === -1) continue;
    if (!best || rank < best.rank) {
      best = { filePath: path.join(dir, entry.name), ext, rank };
    }
  }
  return best ? { filePath: best.filePath, ext: best.ext } : null;
}

interface FolderCoverResult {
  coverKey: string | null;
  cacheKey: string | null;
}

async function readTrack(
  file: DiscoveredFile,
  size: number,
  mtimeMs: number,
  addedAt: number,
  coversDir: string,
  dirCoverMemo: Map<string, Promise<FolderCoverResult>>
): Promise<Track> {
  const fileName = path.basename(file.path);
  const metadata = await parseFile(file.path, { duration: true });
  const duration = metadata.format.duration;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
    throw new Error('не удалось определить длительность');
  }

  const common = metadata.common;
  const meta = deriveTrackMeta(fileName, {
    title: common.title,
    artist: common.artist,
    album: common.album,
    year: common.year,
    genre: common.genres?.[0] ?? null,
    trackNo: common.trackNumber ?? null,
    discNo: common.discNumber ?? null
  });

  let coverKey: string | null = null;
  const picture = common.picture?.[0];
  if (picture?.data && picture.data.length > 0) {
    try {
      const bytes = Buffer.from(picture.data);
      const digest = createHash('sha1').update(bytes).digest('hex').slice(0, 10);
      const ext = pictureExtension(picture.format);
      coverKey = `emb-${digest}.${ext}`;
      await writeCoverIfMissing(coversDir, coverKey, bytes);
    } catch {
      coverKey = null;
    }
  }

  if (!coverKey) {
    const dir = path.dirname(file.path);
    const dirKey = dir.toLowerCase();
    let memo = dirCoverMemo.get(dirKey);
    if (!memo) {
      memo = (async (): Promise<FolderCoverResult> => {
        const folderCover = await findFolderCover(dir);
        if (!folderCover) return { coverKey: null, cacheKey: null };
        try {
          const bytes = await fs.readFile(folderCover.filePath);
          const digest = createHash('sha1').update(bytes).digest('hex').slice(0, 10);
          const cacheKey = `folder-${digest}.${folderCover.ext === 'jpeg' ? 'jpg' : folderCover.ext}`;
          await writeCoverIfMissing(coversDir, cacheKey, bytes);
          return { coverKey: cacheKey, cacheKey };
        } catch {
          return { coverKey: null, cacheKey: null };
        }
      })();
      dirCoverMemo.set(dirKey, memo);
    }
    const result = await memo;
    if (result.cacheKey) {
      // Re-use the already cached bytes for tracks that share an album folder.
      const target = path.join(coversDir, result.cacheKey);
      try {
        await fs.access(target);
        coverKey = result.cacheKey;
      } catch {
        coverKey = null;
      }
    }
  }

  const format = metadata.format;
  const bitrate =
    typeof format.bitrate === 'number' && Number.isFinite(format.bitrate) && format.bitrate > 0
      ? Math.round(format.bitrate)
      : null;
  const sampleRate =
    typeof format.sampleRate === 'number' && Number.isFinite(format.sampleRate) && format.sampleRate > 0
      ? Math.round(format.sampleRate)
      : null;

  return {
    id: makeTrackId(file.path),
    path: file.path,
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
    duration,
    bitrate,
    sampleRate,
    codec: format.codec ?? format.container ?? path.extname(fileName).slice(1).toUpperCase(),
    size,
    mtimeMs,
    addedAt,
    coverKey
  };
}

export async function scanFolders(options: ScanOptions): Promise<LibrarySnapshot> {
  const { folders, coversDir, previous, force = false, onProgress, signal } = options;
  const errors: string[] = [];
  const discovered = await discoverFiles(folders, errors);
  const total = discovered.length;

  onProgress?.({ phase: 'reading', current: 0, total });

  const previousByPath = new Map<string, Track>();
  for (const track of previous?.tracks ?? []) {
    previousByPath.set(normalizePathKey(track.path), track);
  }

  const dirCoverMemo = new Map<string, Promise<FolderCoverResult>>();
  const now = Date.now();
  const collected: Track[] = [];
  let done = 0;

  await pool(discovered, 4, async (file) => {
    if (signal?.aborted) return;
    try {
      const stat = await fs.stat(file.path);
      const prevTrack = previousByPath.get(normalizePathKey(file.path));
      if (
        prevTrack &&
        !force &&
        prevTrack.size === stat.size &&
        prevTrack.mtimeMs === stat.mtimeMs &&
        prevTrack.path === file.path
      ) {
        collected.push(prevTrack);
      } else {
        const track = await readTrack(
          file,
          stat.size,
          stat.mtimeMs,
          prevTrack?.addedAt ?? now,
          coversDir,
          dirCoverMemo
        );
        collected.push(track);
      }
    } catch (error) {
      errors.push(`Не удалось прочитать «${path.basename(file.path)}»: ${errorMessage(error)}`);
    } finally {
      done++;
      onProgress?.({ phase: 'reading', current: done, total });
    }
  });

  collected.sort((a, b) => a.path.localeCompare(b.path, 'ru'));
  const core = buildLibrary(collected);

  return {
    version: LIBRARY_VERSION,
    tracks: core.tracks,
    albums: core.albums,
    artists: core.artists,
    scannedAt: Date.now(),
    errors: Array.from(new Set(errors)).slice(0, 30)
  };
}

/** Exposed for tests: parse a set of folders directly from Node. */
export async function scanForTests(
  folders: string[],
  coversDir: string,
  options: { force?: boolean; previous?: LibrarySnapshot | null } = {}
): Promise<LibrarySnapshot> {
  return scanFolders({ folders, coversDir, previous: options.previous ?? null, force: options.force ?? false });
}
