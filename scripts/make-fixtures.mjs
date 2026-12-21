// Regenerates the small, self-composed MP3 fixtures used by unit and E2E tests.
// Requires ffmpeg (libmp3lame) in PATH. The tones are generated sine waves and
// contain no third-party audio.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'tests', 'fixtures', 'library');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const tracks = [
  {
    file: '01. A Like Supreme.mp3',
    freq: 330,
    seconds: 24,
    // Deliberately not in alphabetical order: the album must be sorted by track tags.
    tags: { title: 'A Like Supreme', artist: 'SUNRISE', album: 'FIRST ALBUM', track: '3', date: '2024', genre: 'Rock' }
  },
  {
    file: '02. Black Dog.mp3',
    freq: 294,
    seconds: 22,
    tags: { title: 'Black Dog', artist: 'SUNRISE', album: 'FIRST ALBUM', track: '1', date: '2024', genre: 'Rock' }
  },
  {
    file: '03. Chippin In.mp3',
    freq: 262,
    seconds: 20,
    tags: { title: 'Chippin In', artist: 'SUNRISE', album: 'FIRST ALBUM', track: '2', date: '2024', genre: 'Rock' }
  },
  {
    file: '01. Second Wind.mp3',
    freq: 392,
    seconds: 26,
    tags: { title: 'Second Wind', artist: 'SUNRISE', album: 'SECOND WIND', track: '1', date: '2025', genre: 'Electronic' }
  },
  { file: 'ALLEY BEAT - Ночной город.mp3', freq: 220, seconds: 21, tags: null },
  { file: 'ALLEY BEAT - Второй ветер (hitmo.net).mp3', freq: 247, seconds: 19, tags: null },
  { file: '10. Archangel.mp3', freq: 349, seconds: 23, tags: null },
  {
    file: 'MIX_ARTIST_-_Hard_Track_12345678.mp3',
    freq: 440,
    seconds: 22,
    tags: { title: 'Hard Track', artist: 'MIX ARTIST', album: 'MIXTAPE', track: '1', date: '2023', genre: 'Hip-Hop' }
  },
  { file: 'NIGHT DJ - Deep Wave (zvyki.com).mp3', freq: 523, seconds: 25, tags: null }
];

for (const track of tracks) {
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${track.freq}:duration=${track.seconds}`,
    '-af',
    'volume=0.12',
    '-ac',
    '1',
    '-ar',
    '22050',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '48k',
    '-id3v2_version',
    '3'
  ];
  for (const [key, value] of Object.entries(track.tags ?? {})) {
    args.push('-metadata', `${key}=${value}`);
  }
  args.push(path.join(outDir, track.file));
  const result = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(result.stderr);
    throw new Error(`ffmpeg failed for ${track.file}`);
  }
  console.log('fixture:', track.file);
}
console.log(`Generated ${tracks.length} fixtures in ${outDir}`);
