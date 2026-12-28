import { useMemo } from 'react';
import { formatTracksCount, pluralize } from '@shared/format';
import {
  buildActivitySeries,
  formatListenings,
  playsInLastDays,
  todayPlays,
  topTracks,
  totalPlays,
  type ActivityDay
} from '@shared/stats';
import { CoverArt } from '@renderer/components/CoverArt';
import { Icon } from '@renderer/components/icons';
import { albumCoverLabel } from '@renderer/lib/cover';
import { cn } from '@renderer/lib/cn';
import { useMobileStore } from './store';
import { MobileEmpty, SectionHead } from './components';

const TOP_LIMIT = 20;
const CHART_DAYS = 14;

function MobileActivityChart({ data }: { data: ActivityDay[] }) {
  const width = 328;
  const height = 184;
  const padding = { top: 22, right: 4, bottom: 28, left: 24 };
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;
  const maxCount = data.reduce((max, day) => Math.max(max, day.count), 0);
  const yMax = Math.max(2, Math.ceil(Math.max(1, maxCount) / 2) * 2);
  const stepX = innerW / data.length;
  const barW = Math.min(14, Math.max(7, stepX * 0.48));
  const y = (value: number) => padding.top + innerH - (value / yMax) * innerH;
  const ticks = [0, yMax / 2, yMax];

  return (
    <svg
      className="m-stats-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`График прослушиваний за ${data.length} дней`}
    >
      <defs>
        <linearGradient id="mStatsBarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a294ff" />
          <stop offset="100%" stopColor="#5b4ed4" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id="mStatsBarToday" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffdb4d" />
          <stop offset="100%" stopColor="#ffb84d" stopOpacity="0.82" />
        </linearGradient>
      </defs>

      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={padding.left}
            x2={width - padding.right}
            y1={y(tick)}
            y2={y(tick)}
            className={cn('m-stats-chart-grid', tick === 0 && 'base')}
          />
          <text x={padding.left - 7} y={y(tick) + 3.5} textAnchor="end" className="m-stats-chart-axis">
            {tick}
          </text>
        </g>
      ))}

      {data.map((day, index) => {
        const cx = padding.left + stepX * (index + 0.5);
        const barH = day.count > 0 ? Math.max(6, (day.count / yMax) * innerH) : 2;
        const barY = padding.top + innerH - barH;
        return (
          <g
            key={day.key}
            className={cn('m-stats-chart-col', day.isToday && 'is-today', day.count === 0 && 'is-empty')}
            data-testid="stats-chart-bar"
            data-count={day.count}
            data-day={day.key}
          >
            <title>{`${day.dateLabel} — ${formatListenings(day.count)}`}</title>
            {day.count > 0 && (
              <text x={cx} y={barY - 5} textAnchor="middle" className="m-stats-chart-value">
                {day.count}
              </text>
            )}
            <rect
              x={cx - barW / 2}
              y={barY}
              width={barW}
              height={barH}
              rx={Math.min(5, barW / 2)}
              fill={day.isToday ? 'url(#mStatsBarToday)' : 'url(#mStatsBarGrad)'}
            />
            <text x={cx} y={height - 10} textAnchor="middle" className="m-stats-chart-label">
              {day.weekday}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function StatsScreen() {
  const tracks = useMobileStore((s) => s.tracks);
  const playCounts = useMobileStore((s) => s.playCounts);
  const dailyPlays = useMobileStore((s) => s.dailyPlays);
  const albumsById = useMobileStore((s) => s.albumsById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const playTracks = useMobileStore((s) => s.playTracks);
  const playShuffle = useMobileStore((s) => s.playShuffle);
  const setTab = useMobileStore((s) => s.setTab);

  const allTop = useMemo(() => topTracks(tracks, playCounts, tracks.length), [tracks, playCounts]);
  const top = useMemo(() => allTop.slice(0, TOP_LIMIT), [allTop]);
  const topIds = useMemo(() => top.map((entry) => entry.track.id), [top]);
  const total = useMemo(() => totalPlays(playCounts, tracks), [playCounts, tracks]);
  const activity = useMemo(() => buildActivitySeries(dailyPlays, CHART_DAYS), [dailyPlays]);
  const activityTotal = useMemo(() => activity.reduce((sum, day) => sum + day.count, 0), [activity]);
  const weekTotal = useMemo(() => playsInLastDays(dailyPlays, 7), [dailyPlays]);
  const today = useMemo(() => todayPlays(dailyPlays), [dailyPlays]);

  const leader = allTop[0] ?? null;
  const maxCount = leader?.count ?? 1;
  const firstDay = activity[0];
  const lastDay = activity[activity.length - 1];
  const leaderAlbum = leader ? albumsById[leader.track.albumId] : undefined;

  return (
    <div className="m-screen m-stats-screen" data-testid="stats-screen">
      <div className="m-screen-head">
        <div>
          <h1 className="m-title">Топ треков</h1>
          <p className="m-subtitle">
            {total > 0
              ? `Статистика прослушиваний · ${formatTracksCount(allTop.length)} в топе`
              : 'Статистика прослушиваний'}
          </p>
        </div>
      </div>

      {total === 0 || !leader ? (
        <MobileEmpty
          icon="stats"
          title="Пока нет прослушиваний"
          text="Включите любой трек — на нём появится счётчик, а здесь соберётся топ и график активности по дням."
          actionLabel="К музыке"
          onAction={() => setTab('library')}
        />
      ) : (
        <>
          <div className="m-actions-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => playTracks(topIds, topIds[0])}>
              <Icon name="play" size={16} />
              Слушать топ
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => playShuffle(topIds)}>
              <Icon name="shuffle" size={16} />
              Перемешать
            </button>
          </div>

          <div className="m-stats-tiles">
            <div className="m-stats-tile">
              <span className="m-stats-tile-label">Всего</span>
              <strong className="m-stats-tile-value" data-testid="stats-total">
                {total}
              </strong>
              <span className="m-stats-tile-sub">{formatTracksCount(allTop.length)} в топе</span>
            </div>
            <div className="m-stats-tile">
              <span className="m-stats-tile-label">За 7 дней</span>
              <strong className="m-stats-tile-value" data-testid="stats-week">
                {weekTotal}
              </strong>
              <span className="m-stats-tile-sub">Сегодня: {today}</span>
            </div>
          </div>

          <div className="m-stats-leader" data-testid="stats-leader-card">
            <div className="m-stats-leader-cover">
              <CoverArt
                seed={leader.track.albumId}
                label={leaderAlbum ? albumCoverLabel(leaderAlbum) : leader.track.album}
                src={trackCovers[leader.track.id]}
                radius={14}
              />
            </div>
            <div className="m-stats-leader-info">
              <div className="m-stats-leader-kicker">
                <Icon name="heart-filled" size={12} />
                Любимый трек
              </div>
              <div className="m-stats-leader-title" title={leader.track.title} data-testid="stats-leader">
                {leader.track.title}
              </div>
              <div className="m-stats-leader-sub">
                {leader.track.artist} · {formatListenings(leader.count)}
              </div>
            </div>
          </div>

          <section className="m-stats-panel" data-testid="stats-chart">
            <div className="m-stats-panel-head">
              <div>
                <div className="m-stats-panel-title">Активность за {CHART_DAYS} дней</div>
                <div className="m-stats-panel-sub">
                  {firstDay.dateLabel} — {lastDay.dateLabel} · {formatListenings(activityTotal)}
                </div>
              </div>
              <div className="m-stats-legend">
                <span>
                  <i className="m-stats-legend-dot" />
                  прослушивания
                </span>
                <span>
                  <i className="m-stats-legend-dot is-today" />
                  сегодня
                </span>
              </div>
            </div>
            <MobileActivityChart data={activity} />
          </section>

          <section className="m-section">
            <SectionHead
              title="Топ треков по прослушиваниям"
              count={allTop.length > TOP_LIMIT ? `${TOP_LIMIT} из ${allTop.length}` : allTop.length}
            />
            <div className="m-stats-list" data-testid="stats-top-list">
              {top.map(({ track, count }, index) => {
                const album = albumsById[track.albumId];
                const pct = Math.max(6, Math.round((count / maxCount) * 100));
                return (
                  <button
                    key={track.id}
                    type="button"
                    className="m-stats-row"
                    onClick={() => playTracks(topIds, track.id)}
                    title={`Слушать «${track.title}»`}
                    data-testid="stats-track-row"
                    data-track-id={track.id}
                  >
                    <span className={cn('m-stats-rank', index < 3 && 'is-podium', `rank-${index + 1}`)}>
                      {index + 1}
                    </span>
                    <span className="m-stats-row-cover">
                      <CoverArt
                        seed={track.albumId}
                        label={album ? albumCoverLabel(album) : track.album}
                        src={trackCovers[track.id]}
                        radius={10}
                      />
                    </span>
                    <span className="m-stats-row-info">
                      <span className="m-stats-row-title">{track.title}</span>
                      <span className="m-stats-row-artist">{track.artist}</span>
                      <span className="m-stats-row-bar-cell" aria-hidden="true">
                        <span className="m-stats-row-bar" style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <span className="m-stats-row-count" title={formatListenings(count)}>
                      <strong>{count}</strong>
                      <span>{pluralize(count, ['раз', 'раза', 'раз'])}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
