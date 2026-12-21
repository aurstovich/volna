import { describe, expect, it } from 'vitest';
import {
  addToQueue,
  clearQueue,
  createEmptyQueue,
  currentTrackId,
  makeQueue,
  nextTrack,
  prevTrack,
  removeQueueAt,
  sanitizeQueue,
  toggleShuffle,
  upcomingTrackIds
} from '@shared/queue';
import {
  buildLibrary,
  deriveTrackMeta,
  makeAlbumId,
  makeArtistId,
  makeTrackId,
  parseFileName
} from '@shared/library';
import { formatDurationLong, formatTime, formatTracksCount, initialsFromTitle, pluralize } from '@shared/format';
import type { Track } from '@shared/types';

function seededRng(seed = 1): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('filename parsing and metadata fallback', () => {
  it('splits artist and title around spaced and underscore dashes', () => {
    expect(parseFileName('ALLEY BEAT - Ночной город.mp3')).toEqual({
      artist: 'ALLEY BEAT',
      title: 'Ночной город'
    });
    expect(parseFileName('night_dj_-_Deep_Wave_77968807.mp3')).toEqual({
      artist: 'night dj',
      title: 'Deep Wave'
    });
    expect(parseFileName('SUNRISE, MIX ARTIST - Громкий звук!!! (hitmo.net).mp3')).toEqual({
      artist: 'SUNRISE, MIX ARTIST',
      title: 'Громкий звук!!!'
    });
    expect(parseFileName('NIGHT_DJ_-_DEEP_WAVE_(Zvyki.com).mp3')).toEqual({
      artist: 'NIGHT DJ',
      title: 'DEEP WAVE'
    });
  });

  it('strips leading track numbers and junk markers', () => {
    expect(parseFileName('10. Archangel.mp3')).toEqual({ artist: '', title: 'Archangel' });
    expect(deriveTrackMeta('10. Archangel.mp3')).toMatchObject({
      title: 'Archangel',
      artist: 'Неизвестный исполнитель',
      album: ''
    });
  });

  it('prefers tags and fills missing fields from the filename', () => {
    const meta = deriveTrackMeta('SUNRISE - 15 ДНЕЙ В АДУ (hitmo.net).mp3', {});
    expect(meta.title).toBe('15 ДНЕЙ В АДУ');
    expect(meta.artist).toBe('SUNRISE');
    expect(meta.album).toBe('');

    const tagged = deriveTrackMeta('MIX_ARTIST_-_LOUD_TRACK_78683747.mp3', {
      title: 'Громкий трек',
      artist: 'MIX ARTIST',
      album: 'MIXTAPE',
      year: 2024,
      trackNo: 3
    });
    expect(tagged).toMatchObject({
      title: 'Громкий трек',
      artist: 'MIX ARTIST',
      album: 'MIXTAPE',
      year: 2024,
      trackNo: 3
    });
  });

  it('soft-cases Latin all-caps titles reconstructed from file names only', () => {
    const meta = deriveTrackMeta('NIGHT_DJ_-_DEEP_WAVE_(Zvyki.com).mp3');
    expect(meta.title).toBe('Deep Wave');
    expect(meta.artist).toBe('NIGHT DJ');
  });
});

describe('library grouping', () => {
  const base = {
    path: '',
    fileName: '',
    artistId: '',
    albumId: '',
    albumArtist: '',
    isSingles: false,
    year: null,
    genre: null,
    trackNo: null,
    discNo: null,
    duration: 120,
    bitrate: 320000,
    sampleRate: 44100,
    codec: 'MPEG 1 Layer 3',
    size: 1,
    mtimeMs: 1,
    addedAt: 1,
    coverKey: null
  } as const;

  function track(partial: Partial<Track> & Pick<Track, 'id' | 'title' | 'artist' | 'album'>): Track {
    return { ...base, ...partial };
  }

  it('unifies artist name casing and merges untagged tracks into artist singles', () => {
    const raw: Track[] = [
      track({ id: 't1', title: 'A', artist: 'SUNRISE', album: 'FIRST ALBUM', trackNo: 2 }),
      track({ id: 't2', title: 'B', artist: 'SUNRISE', album: 'FIRST ALBUM', trackNo: 1 }),
      track({ id: 't3', title: 'C', artist: 'Sunrise', album: 'SECOND WIND' }),
      track({ id: 't4', title: 'D', artist: 'ALLEY BEAT', album: '' }),
      track({ id: 't5', title: 'E', artist: 'ALLEY BEAT', album: '' }),
      track({ id: 't6', title: 'F', artist: 'Sunrise', album: 'first album' })
    ];
    const lib = buildLibrary(raw);

    expect(lib.artists).toHaveLength(2);
    expect(lib.artists.map((a) => a.name)).toContain('SUNRISE');
    expect(lib.artists.map((a) => a.name)).toContain('ALLEY BEAT');
    const sunrise = lib.artists.find((a) => a.name === 'SUNRISE')!;
    expect(sunrise.trackIds).toHaveLength(4);
    expect(lib.tracks.filter((t) => t.artist === 'SUNRISE')).toHaveLength(4);

    const firstAlbum = lib.albums.find((a) => a.title === 'FIRST ALBUM')!;
    expect(firstAlbum.trackIds).toEqual(['t2', 't1', 't6']);
    expect(firstAlbum.artist).toBe('SUNRISE');

    const singles = lib.albums.find((a) => a.artist === 'ALLEY BEAT')!;
    expect(singles.isSingles).toBe(true);
    expect(singles.title).toBe('Синглы');
    expect(singles.trackIds).toHaveLength(2);
    expect(singles.id).toBe(makeAlbumId('ALLEY BEAT', ''));
  });

  it('creates stable ids independent of case', () => {
    expect(makeTrackId('C:\\Music\\Track.mp3')).toBe(makeTrackId('c:/music/track.mp3'));
    expect(makeArtistId('SUNRISE')).toBe(makeArtistId('sunrise'));
    expect(makeAlbumId('SUNRISE', 'FIRST ALBUM')).toBe(makeAlbumId('sunrise', 'first album'));
    expect(makeTrackId('a')).not.toBe(makeTrackId('b'));
  });
});

describe('queue engine', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];

  it('builds a plain queue starting from a chosen track', () => {
    const q = makeQueue(ids, { startId: 'c' });
    expect(currentTrackId(q)).toBe('c');
    expect(q.pos).toBe(2);
    expect(upcomingTrackIds(q)).toEqual(['d', 'e']);
  });

  it('builds a shuffled queue with the chosen track first', () => {
    const q = makeQueue(ids, { startId: 'b', shuffle: true, rng: seededRng(42) });
    expect(currentTrackId(q)).toBe('b');
    expect(q.pos).toBe(0);
    expect(new Set(q.order).size).toBe(ids.length);
    expect(upcomingTrackIds(q)).toHaveLength(ids.length - 1);
    expect(upcomingTrackIds(q)).not.toContain('b');
  });

  it('toggles shuffle while keeping the current track and history', () => {
    let q = makeQueue(ids, { startId: 'b' });
    q = nextTrack(q).state; // c
    q = toggleShuffle(q, seededRng(7));
    expect(q.shuffle).toBe(true);
    expect(currentTrackId(q)).toBe('c');
    expect(q.order.slice(0, q.pos + 1)).toEqual([0, 1, 2]);
    expect(new Set(q.order).size).toBe(5);

    const before = currentTrackId(q);
    q = toggleShuffle(q);
    expect(q.shuffle).toBe(false);
    expect(currentTrackId(q)).toBe(before);
    expect(q.order).toEqual([0, 1, 2, 3, 4]);
  });

  it('handles next, repeat all and repeat one', () => {
    let q = makeQueue(ids, { startId: 'd' });
    q = nextTrack(q).state; // e
    expect(currentTrackId(q)).toBe('e');

    const endedOff = nextTrack(q, { ended: true });
    expect(endedOff.ended).toBe(true);
    expect(endedOff.trackChanged).toBe(false);

    const repeatAll = nextTrack({ ...q, repeat: 'all' }, { ended: true });
    expect(repeatAll.trackChanged).toBe(true);
    expect(currentTrackId(repeatAll.state)).toBe('a');

    const repeatOne = nextTrack({ ...q, repeat: 'one' }, { ended: true, rng: seededRng(3) });
    expect(repeatOne.restart).toBe(true);
    expect(repeatOne.trackChanged).toBe(false);
    expect(currentTrackId(repeatOne.state)).toBe('e');

    // Manual "next" ignores repeat-one and moves on when possible.
    const manual = nextTrack(makeQueue(ids, { startId: 'b', repeat: 'one' }));
    expect(currentTrackId(manual.state)).toBe('c');
  });

  it('reshuffles on repeat-all wrap without repeating the last track first', () => {
    let q = makeQueue(ids, { shuffle: true, rng: seededRng(11) });
    q = { ...q, pos: q.order.length - 1 };
    const lastId = currentTrackId(q);
    const res = nextTrack({ ...q, repeat: 'all' }, { ended: true, rng: seededRng(12) });
    expect(res.trackChanged).toBe(true);
    expect(currentTrackId(res.state)).not.toBe(lastId);
    expect(res.state.pos).toBe(0);
    expect(new Set(res.state.order).size).toBe(5);
  });

  it('moves back and wraps only with repeat all', () => {
    let q = makeQueue(ids, { startId: 'c' });
    q = prevTrack(q).state;
    expect(currentTrackId(q)).toBe('b');
    const first = makeQueue(ids, { startId: 'a' });
    expect(prevTrack(first).trackChanged).toBe(false);
    const wrapped = prevTrack({ ...first, repeat: 'all' });
    expect(currentTrackId(wrapped.state)).toBe('e');
  });

  it('adds tracks next or to the end, including into an empty queue', () => {
    const emptyShuffle = { ...createEmptyQueue(true), repeat: 'all' as const };
    const started = addToQueue(emptyShuffle, ['a', 'b'], 'end', seededRng(1));
    expect(currentTrackId(started)).not.toBeNull();
    expect(started.pos).toBe(0);
    expect(started.order).toHaveLength(2);
    expect(started.repeat).toBe('all');

    let q = makeQueue(['a', 'b', 'c'], { startId: 'b' });
    q = addToQueue(q, ['x'], 'next');
    expect(upcomingTrackIds(q)).toEqual(['x', 'c']);
    q = addToQueue(q, ['y', 'z'], 'end');
    expect(upcomingTrackIds(q)).toEqual(['x', 'c', 'y', 'z']);
    expect(currentTrackId(q)).toBe('b');
    expect(q.items).toEqual(['a', 'b', 'c', 'x', 'y', 'z']);
  });

  it('removes upcoming, past and current entries correctly', () => {
    let q = makeQueue(['a', 'b', 'c', 'd'], { startId: 'b' });
    // Remove upcoming "c" (order pos 2).
    q = removeQueueAt(q, 2).state;
    expect(upcomingTrackIds(q)).toEqual(['d']);
    // Remove past "a" (order pos 0): current stays "b".
    const past = removeQueueAt(q, 0);
    expect(past.state.pos).toBe(0);
    expect(currentTrackId(past.state)).toBe('b');
    expect(past.removedCurrent).toBe(false);
    // Remove current "b": "d" becomes current.
    const cur = removeQueueAt(past.state, 0);
    expect(cur.removedCurrent).toBe(true);
    expect(currentTrackId(cur.state)).toBe('d');
    // Removing last entry empties the queue.
    const empty = removeQueueAt(cur.state, 0);
    expect(empty.empty).toBe(true);
    expect(currentTrackId(empty.state)).toBeNull();
  });

  it('removes current at the tail without corrupting the queue', () => {
    let q = makeQueue(['a', 'b', 'c'], { startId: 'c' });
    const res = removeQueueAt(q, 2);
    expect(res.removedCurrent).toBe(true);
    expect(res.state.pos).toBe(1);
    expect(currentTrackId(res.state)).toBe('b');
    expect(res.state.items).toEqual(['a', 'b']);
  });

  it('clears everything except the current track', () => {
    const q = clearQueue(makeQueue(ids, { startId: 'c' }));
    expect(q.items).toEqual(['c']);
    expect(q.order).toEqual([0]);
    expect(q.pos).toBe(0);
    expect(currentTrackId(q)).toBe('c');
  });

  it('sanitizes queues against missing tracks', () => {
    const q = makeQueue(ids, { startId: 'c', shuffle: true, rng: seededRng(5) });
    const valid = new Set(['b', 'c', 'e']);
    const clean = sanitizeQueue(q, valid);
    expect(currentTrackId(clean)).toBe('c');
    expect(clean.order.every((i) => valid.has(clean.items[i]))).toBe(true);
    expect(clean.order).toHaveLength(3);

    const missingCurrent = sanitizeQueue(makeQueue(ids, { startId: 'c' }), new Set(['a', 'b', 'd', 'e']));
    expect(['d', 'e']).toContain(currentTrackId(missingCurrent));

    const none = sanitizeQueue(q, new Set());
    expect(none.order).toEqual([]);
    expect(none.pos).toBe(-1);
  });
});

describe('formatting helpers', () => {
  it('formats time', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(59.9)).toBe('0:59');
    expect(formatTime(231)).toBe('3:51');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(Number.NaN)).toBe('0:00');
  });

  it('pluralizes Russian nouns', () => {
    expect(formatTracksCount(1)).toBe('1 трек');
    expect(formatTracksCount(2)).toBe('2 трека');
    expect(formatTracksCount(5)).toBe('5 треков');
    expect(formatTracksCount(11)).toBe('11 треков');
    expect(formatTracksCount(21)).toBe('21 трек');
    expect(pluralize(0, ['альбом', 'альбома', 'альбомов'])).toBe('альбомов');
  });

  it('formats long durations and cover initials', () => {
    expect(formatDurationLong(198.6 * 60)).toBe('3 ч 19 мин');
    expect(formatDurationLong(300)).toBe('5 мин');
    expect(initialsFromTitle('Злачное Место')).toBe('ЗМ');
    expect(initialsFromTitle('SAMURAI')).toBe('SA');
    expect(initialsFromTitle('')).toBe('♪');
  });
});
