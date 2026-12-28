import { useMemo } from 'react';
import { Link } from 'react-router-dom';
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
import { useAppStore } from '../store';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/icons';
import { albumCoverLabel } from '../lib/cover';
import { cn } from '../lib/cn';

const TOP_LIMIT = 20;
const CHART_DAYS = 14;

function ActivityChart({ data }: { data: ActivityDay[] }) {
  const width = 760;
  const height = 238;
  const padding = { top: 26, right: 10, bottom: 36, left: 34 };
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;
  const maxCount = data.reduce((max, day) => Math.max(max, day.count), 0);
  const yMax = Math.max(2, Math.ceil(Math.max(1, maxCount) / 2) * 2);
  const stepX = innerW / data.length;
  const barW = Math.min(28, Math.max(10, stepX * 0.48));
  const y = (value: number) => padding.top + innerH - (value / yMax) * innerH;
  const ticks = [0, yMax / 2, yMax];

  return (
    <svg
      className="stats-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`График прослушиваний за ${data.length} дней`}
    >
      <defs>
        <linearGradient id="statsBarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a294ff" />
          <stop offset="100%" stopColor="#5b4ed4" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id="statsBarToday" x1="0" y1="0" x2="0" y2="1">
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
            className={cn('stats-chart-grid', tick === 0 && 'base')}
          />
          <text x={padding.left - 10} y={y(tick) + 4} textAnchor="end" className="stats-chart-axis">
            {tick}
          </text>
        </g>
      ))}

      {data.map((day, index) => {
        const cx = padding.left + stepX * (index + 0.5);
        const barH = day.count > 0 ? Math.max(8, (day.count / yMax) * innerH) : 2.5;
        const barY = padding.top + innerH - barH;
        return (
          <g
            key={day.key}
            className={cn('stats-chart-col', day.isToday && 'is-today', day.count === 0 && 'is-empty')}
            data-testid="stats-chart-bar"
            data-count={day.count}
            data-day={day.key}
          >
            <title>{`${day.dateLabel} — ${formatListenings(day.count)}`}</title>
            <rect
              className="stats-chart-hover"
              x={cx - stepX / 2 + 3}
              y={padding.top}
              width={stepX - 6}
              height={innerH}
              rx={8}
            />
            {day.count > 0 && (
              <text x={cx} y={barY - 8} textAnchor="middle" className="stats-chart-value">
                {day.count}
              </text>
            )}
            <rect
              x={cx - barW / 2}
              y={barY}
              width={barW}
              height={barH}
              rx={Math.min(7, barW / 2)}
              fill={day.isToday ? 'url(#statsBarToday)' : 'url(#statsBarGrad)'}
            />
            <text x={cx} y={height - 13} textAnchor="middle" className="stats-chart-label">
              {day.weekday}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function StatsPage() {
  const library = useAppStore((s) => s.library);
  const playCounts = useAppStore((s) => s.user.playCounts);
  const dailyPlays = useAppStore((s) => s.user.dailyPlays);
  const albumsById = useAppStore((s) => s.albumsById);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const playTracks = useAppStore((s) => s.playTracks);
  const playShuffle = useAppStore((s) => s.playShuffle);

  const tracks = library?.tracks ?? [];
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

  return (
    <div className="page stats-page" data-testid="stats-page">
      <div className="page-header">
        <div>
          <div className="stats-eyebrow">
            <Icon name="stats" size={15} />
            Статистика прослушиваний
          </div>
          <h1 className="page-title">Топ треков</h1>
          <div className="page-subtitle">
            Самые прослушиваемые треки и график активности за последние {CHART_DAYS} дней
          </div>
        </div>
        {total > 0 && (
          <div className="page-actions">
            <button type="button" className="btn btn-ghost" onClick={() => playShuffle(topIds)}>
              <Icon name="shuffle" size={17} />
              Перемешать топ
            </button>
            <button type="button" className="btn btn-primary" onClick={() => playTracks(topIds, topIds[0])}>
              <Icon name="play" size={17} />
              Слушать топ
            </button>
          </div>
        )}
      </div>

      {total === 0 || !leader ? (
        <EmptyState
          icon="stats"
          title="Пока нет прослушиваний"
          text="Включите любой трек — на нём появится счётчик, а здесь соберётся топ и график активности по дням."
          actions={
            <Link to="/library" className="btn btn-primary">
              <Icon name="library" size={17} />
              Моя музыка
            </Link>
          }
        />
      ) : (
        <>
          <div className="stats-cards">
            <div className="stats-card">
              <div className="stats-card-head">
                <span className="stats-card-icon">
                  <Icon name="play-circle" size={18} />
                </span>
                <span className="stats-card-label">Всего прослушиваний</span>
              </div>
              <div className="stats-card-value" data-testid="stats-total">
                {total}
              </div>
              <div className="stats-card-sub">
                {formatTracksCount(allTop.length)} с прослушиваниями
              </div>
            </div>

            <div className="stats-card stats-card-leader">
              <div className="stats-card-head">
                <span className="stats-card-icon is-accent">
                  <Icon name="heart-filled" size={18} />
                </span>
                <span className="stats-card-label">Любимый трек</span>
              </div>
              <div className="stats-card-value stats-card-value-title" title={leader.track.title} data-testid="stats-leader">
                {leader.track.title}
              </div>
              <div className="stats-card-sub">
                {leader.track.artist} · {formatListenings(leader.count)}
              </div>
            </div>

            <div className="stats-card">
              <div className="stats-card-head">
                <span className="stats-card-icon">
                  <Icon name="stats" size={18} />
                </span>
                <span className="stats-card-label">За 7 дней</span>
              </div>
              <div className="stats-card-value" data-testid="stats-week">
                {weekTotal}
              </div>
              <div className="stats-card-sub">Сегодня: {formatListenings(today)}</div>
            </div>
          </div>

          <section className="stats-panel stats-chart-panel" data-testid="stats-chart">
            <div className="stats-panel-head">
              <div>
                <h2 className="stats-panel-title">Активность за {CHART_DAYS} дней</h2>
                <div className="stats-panel-sub">
                  {firstDay.dateLabel} — {lastDay.dateLabel} · {formatListenings(activityTotal)}
                </div>
              </div>
              <div className="stats-legend">
                <span>
                  <i className="stats-legend-dot" />
                  прослушивания
                </span>
                <span>
                  <i className="stats-legend-dot is-today" />
                  сегодня
                </span>
              </div>
            </div>
            <ActivityChart data={activity} />
          </section>

          <section className="stats-panel stats-top-panel">
            <div className="stats-panel-head">
              <div>
                <h2 className="stats-panel-title">Топ треков по прослушиваниям</h2>
                <div className="stats-panel-sub">
                  {allTop.length > TOP_LIMIT
                    ? `Первые ${TOP_LIMIT} из ${allTop.length} треков`
                    : `${formatTracksCount(allTop.length)} с прослушиваниями`}
                  {' · '}нажмите на трек, чтобы включить
                </div>
              </div>
            </div>
            <div className="stats-top-list" data-testid="stats-top-list">
              {top.map(({ track, count }, index) => {
                const album = albumsById[track.albumId];
                const coverKey = customCovers[track.albumId] ?? album?.coverKey ?? track.coverKey;
                const pct = Math.max(6, Math.round((count / maxCount) * 100));
                return (
                  <button
                    key={track.id}
                    type="button"
                    className="stats-track-row"
                    onClick={() => playTracks(topIds, track.id)}
                    title={`Слушать «${track.title}»`}
                    data-testid="stats-track-row"
                    data-track-id={track.id}
                  >
                    <span className={cn('stats-rank', index < 3 && 'is-podium', `rank-${index + 1}`)}>
                      {index + 1}
                    </span>
                    <span className="stats-track-cover">
                      <CoverArt
                        seed={track.albumId}
                        label={album ? albumCoverLabel(album) : track.album}
                        coverKey={coverKey}
                        radius={9}
                      />
                    </span>
                    <span className="stats-track-info">
                      <span className="stats-track-title">{track.title}</span>
                      <span className="stats-track-artist">
                        {track.artist}
                        {track.album ? ` · ${track.album}` : ''}
                      </span>
                    </span>
                    <span className="stats-track-bar-cell" aria-hidden="true">
                      <span className="stats-track-bar" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="stats-track-count" title={formatListenings(count)}>
                      <Icon name="play" size={10} />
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
