import { describe, expect, it } from 'vitest';
import {
  buildActivitySeries,
  dayKey,
  formatListenings,
  formatTimes,
  normalizeDailyPlays,
  normalizePlayCounts,
  playsInLastDays,
  recordPlayStats,
  todayPlays,
  topTracks,
  totalPlays
} from '@shared/stats';
import type { Track } from '@shared/types';

function makeTrack(id: string, title: string, artist = 'Artist'): Track {
  return {
    id,
    path: `C:\\music\\${id}.mp3`,
    fileName: `${id}.mp3`,
    title,
    artist,
    artistId: artist.toLowerCase(),
    album: '',
    albumId: 'alb',
    albumArtist: artist,
    isSingles: true,
    year: null,
    genre: null,
    trackNo: null,
    discNo: null,
    duration: 180,
    bitrate: null,
    sampleRate: null,
    codec: null,
    size: 1000,
    mtimeMs: 0,
    addedAt: 0,
    coverKey: null
  };
}

describe('listening statistics', () => {
  it('increments per-track and per-day counters without mutating the input', () => {
    const now = new Date(2026, 11, 28, 15, 30);
    const first = recordPlayStats({}, {}, 'tr_a', now);
    const second = recordPlayStats(first.playCounts, first.dailyPlays, 'tr_a', now);
    const third = recordPlayStats(second.playCounts, second.dailyPlays, 'tr_b', now);

    expect(third.playCounts).toEqual({ tr_a: 2, tr_b: 1 });
    expect(third.dailyPlays).toEqual({ '2026-12-28': 3 });
    expect(first.playCounts).toEqual({ tr_a: 1 });
    expect(first.dailyPlays).toEqual({ '2026-12-28': 1 });
    expect(dayKey(now)).toBe('2026-12-28');
  });

  it('normalizes malformed play counters', () => {
    expect(
      normalizePlayCounts({
        a: 3,
        b: 0,
        c: -2,
        d: '5',
        e: 2.9,
        f: Number.NaN,
        g: Number.POSITIVE_INFINITY
      })
    ).toEqual({ a: 3, e: 2 });
    expect(normalizePlayCounts(null)).toEqual({});
    expect(normalizePlayCounts([1, 2])).toEqual({});

    expect(
      normalizeDailyPlays(
        {
          '2026-01-01': 2,
          '2026-01-02': 1,
          '2026-01-03': 0,
          'not-a-date': 5,
          '2026-01-04': 3.7
        },
        2
      )
    ).toEqual({ '2026-01-02': 1, '2026-01-04': 3 });
  });

  it('builds a zero-filled 14 day activity series ending today', () => {
    const now = new Date(2026, 11, 28, 12, 0, 0);
    const daily = {
      [dayKey(now)]: 3,
      '2026-12-27': 1,
      '2026-12-25': 2,
      '2026-12-20': 5,
      garbage: 99
    };
    const series = buildActivitySeries(daily, 14, now);

    expect(series).toHaveLength(14);
    expect(series[0]).toMatchObject({ key: '2026-12-15', count: 0, isToday: false });
    expect(series[13]).toMatchObject({
      key: '2026-12-28',
      weekday: 'пн',
      dateLabel: '28 дек',
      count: 3,
      isToday: true
    });
    expect(series[12]).toMatchObject({ key: '2026-12-27', weekday: 'вс', dateLabel: '27 дек', count: 1 });
    expect(series[10]).toMatchObject({ key: '2026-12-25', count: 2 });

    expect(playsInLastDays(daily, 7, now)).toBe(6);
    expect(todayPlays(daily, now)).toBe(3);
  });

  it('sorts top tracks by plays, breaks ties by title and respects the limit', () => {
    const tracks = [makeTrack('a', 'Alpha'), makeTrack('b', 'Beta'), makeTrack('c', 'Gamma'), makeTrack('d', 'Delta')];
    const counts = { a: 2, b: 5, c: 2 };
    expect(topTracks(tracks, counts, 3).map((entry) => [entry.track.id, entry.count])).toEqual([
      ['b', 5],
      ['a', 2],
      ['c', 2]
    ]);
    expect(topTracks(tracks, counts, 2)).toHaveLength(2);
    expect(topTracks(tracks, {})).toEqual([]);
    expect(totalPlays(counts)).toBe(9);
    expect(totalPlays(counts, tracks)).toBe(9);
  });

  it('formats Russian plural forms', () => {
    expect(formatListenings(1)).toBe('1 прослушивание');
    expect(formatListenings(2)).toBe('2 прослушивания');
    expect(formatListenings(5)).toBe('5 прослушиваний');
    expect(formatListenings(11)).toBe('11 прослушиваний');
    expect(formatListenings(21)).toBe('21 прослушивание');
    expect(formatTimes(1)).toBe('1 раз');
    expect(formatTimes(2)).toBe('2 раза');
    expect(formatTimes(5)).toBe('5 раз');
    expect(formatTimes(11)).toBe('11 раз');
  });
});
