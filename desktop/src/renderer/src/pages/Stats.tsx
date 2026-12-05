import type { Stats } from '@shared/types';
import { PageHeader } from '../ui';
import { useAsync } from '../util';

export function StatsPage({ back }: { back?: () => void }) {
  const s = useAsync(() => window.api.getStats(), []);
  const d = s.data;
  return (
    <div className="page">
      <PageHeader title="Statistics" back={back} />
      {s.error && <p className="error">{s.error}</p>}
      {d && (
        <>
          <ReadingTime reading={d.reading} totalSeconds={d.timeSpent} />
          <h3 className="stat-heading">Library</h3>
          <section className="stat-tiles">
            <Tile label="Novels in library" value={d.novels} />
            <Tile label="Chapters read" value={d.chaptersRead} />
            <Tile label="Unread chapters" value={d.chaptersUnread} />
            <Tile label="Total chapters" value={d.chaptersTotal} />
            <Tile label="Downloaded" value={d.chaptersDownloaded} />
            <Tile label="Sources" value={d.sources} />
            <Tile
              label="Read"
              value={
                d.chaptersTotal
                  ? Math.round((d.chaptersRead / d.chaptersTotal) * 100) + '%'
                  : '–'
              }
            />
          </section>
          <div className="stat-columns">
            <Bars title="Status" items={d.statuses} />
            <Bars title="Top genres" items={d.genres} />
            <Bars title="Sources" items={d.bySource} />
          </div>
        </>
      )}
    </div>
  );
}

function ReadingTime({
  reading: r,
  totalSeconds,
}: {
  reading: Stats['reading'];
  totalSeconds: number;
}) {
  const max = Math.max(1, ...r.days.map(d => d.ms));
  return (
    <>
      <h3 className="stat-heading">Reading time</h3>
      <section className="stat-tiles">
        <Tile label="Today" value={duration(r.todayMs / 1000)} />
        <Tile label="Last 7 days" value={duration(r.last7Ms / 1000)} />
        <Tile label="Last 30 days" value={duration(r.last30Ms / 1000)} />
        <Tile label="All time" value={duration(totalSeconds)} />
        <Tile label={`Day streak · best ${r.bestStreak}`} value={r.streak} />
      </section>
      <section className="stat-bars reading-days">
        <h3>Last 30 days</h3>
        <div className="reading-chart">
          {r.days.map(d => (
            <span
              key={d.day}
              className="reading-chart-bar"
              title={`${d.day}: ${duration(d.ms / 1000)}`}
              style={{ height: Math.max(2, (d.ms / max) * 100) + '%' }}
            />
          ))}
        </div>
        <p className="muted small">
          {r.since
            ? `Daily times since ${r.since}. With sync on, times from your phone are included.`
            : 'Daily times are counted from now on. With sync on, times from your phone are included.'}
        </p>
      </section>
    </>
  );
}

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat-tile">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function Bars({ title, items }: { title: string; items: Stats['genres'] }) {
  const max = Math.max(1, ...items.map(i => i.count));
  return (
    <section className="stat-bars">
      <h3>{title}</h3>
      {items.length === 0 && <p className="muted small">Nothing yet</p>}
      {items.map(i => (
        <div key={i.name} className="stat-bar">
          <span className="stat-bar-label" title={i.name}>
            {i.name}
          </span>
          <span className="stat-bar-track">
            <span
              className="stat-bar-fill"
              style={{ width: (i.count / max) * 100 + '%' }}
            />
          </span>
          <span className="stat-bar-count">{i.count}</span>
        </div>
      ))}
    </section>
  );
}

function duration(seconds: number) {
  if (!seconds) return '0 min';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}
