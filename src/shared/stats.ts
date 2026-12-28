import { pluralize } from './format';
import type { Track } from './types';

export interface ActivityDay {
  /** Local date key in YYYY-MM-DD form. */
  key: string;
  /** Day of month. */
  day: number;
  /** Short weekday: пн, вт, … */
  weekday: string;
  /** Human date label: 28 дек. */
  dateLabel: string;
  count: number;
  isToday: boolean;
}

export interface TopTrackEntry {
  track: Track;
  count: number;
}

export interface PlayStatsUpdate {
  playCounts: Record<string, number>;
  dailyPlays: Record<string, number>;
}

const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PLAY_COUNT = 1_000_000_000;
const MAX_DAILY_DAYS = 120;

/** Returns a local-timezone date key: YYYY-MM-DD. */
export function dayKey(date: Date | number = new Date()): string {
  const d = typeof date === 'number' ? new Date(date) : date;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function positiveInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(MAX_PLAY_COUNT, Math.floor(value))
    : fallback;
}

export function normalizePlayCounts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [trackId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!trackId) continue;
    const count = positiveInt(value);
    if (count > 0) result[trackId] = count;
  }
  return result;
}

export function normalizeDailyPlays(raw: unknown, keepDays = MAX_DAILY_DAYS): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, number]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!DAY_KEY_RE.test(key)) continue;
    const count = positiveInt(value);
    if (count > 0) entries.push([key, count]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const limited = entries.slice(-Math.max(1, Math.floor(keepDays)));
  const result: Record<string, number> = {};
  for (const [key, count] of limited) result[key] = count;
  return result;
}

/** Increments per-track and per-day play counters without mutating the input. */
export function recordPlayStats(
  playCounts: Record<string, number>,
  dailyPlays: Record<string, number>,
  trackId: string,
  at: Date | number = Date.now()
): PlayStatsUpdate {
  const key = dayKey(at);
  return {
    playCounts: {
      ...playCounts,
      [trackId]: Math.min(MAX_PLAY_COUNT, (positiveInt(playCounts[trackId]) || 0) + 1)
    },
    dailyPlays: {
      ...dailyPlays,
      [key]: Math.min(MAX_PLAY_COUNT, (positiveInt(dailyPlays[key]) || 0) + 1)
    }
  };
}

/** Returns `days` calendar days ending with `now` (oldest first). */
export function buildActivitySeries(
  dailyPlays: Record<string, number>,
  days = 14,
  now: Date = new Date()
): ActivityDay[] {
  const count = Math.max(1, Math.min(90, Math.floor(days)));
  const midday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const result: ActivityDay[] = [];
  for (let offset = count - 1; offset >= 0; offset--) {
    const date = new Date(midday.getFullYear(), midday.getMonth(), midday.getDate() - offset, 12, 0, 0, 0);
    const key = dayKey(date);
    result.push({
      key,
      day: date.getDate(),
      weekday: WEEKDAYS_SHORT[date.getDay()],
      dateLabel: `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`,
      count: positiveInt(dailyPlays[key]),
      isToday: offset === 0
    });
  }
  return result;
}

export function playsInLastDays(dailyPlays: Record<string, number>, days = 7, now: Date = new Date()): number {
  return buildActivitySeries(dailyPlays, days, now).reduce((sum, day) => sum + day.count, 0);
}

export function todayPlays(dailyPlays: Record<string, number>, now: Date = new Date()): number {
  return positiveInt(dailyPlays[dayKey(now)]);
}

/** Tracks with at least one listen, most played first (ties sorted by title). */
export function topTracks(
  tracks: Iterable<Track>,
  playCounts: Record<string, number>,
  limit = 20
): TopTrackEntry[] {
  const result: TopTrackEntry[] = [];
  for (const track of tracks) {
    const count = positiveInt(playCounts[track.id]);
    if (count > 0) result.push({ track, count });
  }
  result.sort(
    (a, b) =>
      b.count - a.count ||
      a.track.title.localeCompare(b.track.title, 'ru') ||
      a.track.artist.localeCompare(b.track.artist, 'ru')
  );
  return Math.max(0, Math.floor(limit)) === 0 ? [] : result.slice(0, Math.max(1, Math.floor(limit)));
}

export function totalPlays(playCounts: Record<string, number>, tracks?: Iterable<Track>): number {
  if (!tracks) {
    let total = 0;
    for (const value of Object.values(playCounts)) total += positiveInt(value);
    return total;
  }
  let total = 0;
  for (const track of tracks) total += positiveInt(playCounts[track.id]);
  return total;
}

/** «1 прослушивание», «2 прослушивания», «5 прослушиваний». */
export function formatListenings(count: number): string {
  const n = Math.max(0, Math.floor(count));
  return `${n} ${pluralize(n, ['прослушивание', 'прослушивания', 'прослушиваний'])}`;
}

/** «1 раз», «2 раза», «5 раз». */
export function formatTimes(count: number): string {
  const n = Math.max(0, Math.floor(count));
  return `${n} ${pluralize(n, ['раз', 'раза', 'раз'])}`;
}
