import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { protocol } from 'electron';
import type { LibrarySnapshot } from '@shared/types';

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.wma': 'audio/x-ms-wma',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

function mimeForPath(filePath: string): string {
  return MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

export function registerVolnaSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'volna-media',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
    },
    {
      scheme: 'volna-cover',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
    }
  ]);
}

function rangeNotSatisfiable(size: number): Response {
  return new Response(null, {
    status: 416,
    headers: {
      'Content-Range': `bytes */${size}`,
      'Accept-Ranges': 'bytes'
    }
  });
}

async function serveFile(
  request: Request,
  filePath: string,
  cacheControl: string
): Promise<Response> {
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  if (!stat.isFile()) return new Response('Not found', { status: 404 });

  const size = stat.size;
  const contentType = mimeForPath(filePath);
  const rangeHeader = request.headers.get('range');
  let status = 200;
  let start = 0;
  let end = size - 1;
  let partial = false;

  if (rangeHeader && size > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match || (match[1] === '' && match[2] === '')) return rangeNotSatisfiable(size);
    const [, rawStart, rawEnd] = match;
    if (rawStart === '') {
      const suffixLength = Number.parseInt(rawEnd, 10);
      if (!Number.isFinite(suffixLength) || suffixLength <= 0) return rangeNotSatisfiable(size);
      start = Math.max(0, size - suffixLength);
      end = size - 1;
    } else {
      start = Number.parseInt(rawStart, 10);
      end = rawEnd === '' ? size - 1 : Math.min(Number.parseInt(rawEnd, 10), size - 1);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
      return rangeNotSatisfiable(size);
    }
    status = 206;
    partial = true;
  }

  const headers = new Headers({
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(size === 0 ? 0 : end - start + 1),
    'Cache-Control': cacheControl
  });
  if (partial) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);

  if (request.method === 'HEAD' || size === 0) {
    return new Response(null, { status, headers });
  }

  const nodeStream = createReadStream(filePath, { start, end });
  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
  return new Response(webStream, { status, headers });
}

export function registerVolnaProtocols(options: {
  coversDir: string;
  getLibrary: () => LibrarySnapshot | null;
}): void {
  const { coversDir, getLibrary } = options;

  protocol.handle('volna-media', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'track') return new Response('Not found', { status: 404 });
      const id = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const library = getLibrary();
      const track = library?.tracks.find((t) => t.id === id);
      if (!track) return new Response('Not found', { status: 404 });
      return await serveFile(request, track.path, 'no-store');
    } catch (error) {
      console.error('[volna] media protocol error', error);
      return new Response('Internal error', { status: 500 });
    }
  });

  protocol.handle('volna-cover', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'cover') return new Response('Not found', { status: 404 });
      const key = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(key) || key.includes('..')) {
        return new Response('Bad request', { status: 400 });
      }
      const root = path.resolve(coversDir);
      const filePath = path.resolve(root, key);
      if (!filePath.startsWith(root + path.sep)) return new Response('Bad request', { status: 400 });
      return await serveFile(request, filePath, 'public, max-age=31536000, immutable');
    } catch (error) {
      console.error('[volna] cover protocol error', error);
      return new Response('Internal error', { status: 500 });
    }
  });
}
