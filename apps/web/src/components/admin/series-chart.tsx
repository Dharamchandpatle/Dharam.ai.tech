type SeriesKey = 'jobsPublished' | 'registrations' | 'views' | 'applyClicks' | 'pageOpens' | 'externalRedirects' | 'trackedApplications';

const COLORS: Record<SeriesKey, string> = {
  jobsPublished: 'var(--chart-1)',
  registrations: 'var(--chart-2)',
  views: 'var(--chart-3)',
  applyClicks: 'var(--chart-4)',
  pageOpens: 'var(--chart-1)',
  externalRedirects: 'var(--chart-5)',
  trackedApplications: 'var(--primary)',
};

const LABELS: Record<SeriesKey, string> = {
  jobsPublished: 'Jobs published',
  registrations: 'New registrations',
  views: 'Job views',
  applyClicks: 'Apply clicks',
  pageOpens: 'Page opens',
  externalRedirects: 'External redirects',
  trackedApplications: 'Tracked applications',
};

/**
 * Line chart drawn in SVG, one line per selected series, with a text summary for screen readers. No chart library:
 * the admin console ships with no extra runtime dependency for it.
 */
export function SeriesChart<K extends SeriesKey>({ data, keys, label = 'Daily trend' }: {
  data: (Record<K, number> & { date: string })[];
  keys: K[];
  label?: string;
}) {
  const W = 720;
  const H = 240;
  const P = { l: 44, r: 12, t: 12, b: 28 };
  const max = Math.max(1, ...data.flatMap((d) => keys.map((k) => d[k])));
  const x = (i: number) => P.l + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (W - P.l - P.r));
  const y = (v: number) => H - P.b - (v / max) * (H - P.t - P.b);
  const first = data[0]?.date;
  const last = data[data.length - 1]?.date;
  const summary = keys
    .map((k) => `${LABELS[k]}: ${data.reduce((s, d) => s + d[k], 0).toLocaleString('en-IN')} total`)
    .join('; ');

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}. ${summary}`} className="h-48 w-full sm:h-64">
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(max * t)} y2={y(max * t)} stroke="currentColor" strokeOpacity={0.12} />
            <text x={P.l - 6} y={y(max * t) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]">
              {Math.round(max * t).toLocaleString('en-IN')}
            </text>
          </g>
        ))}
        {keys.map((k) => data.length === 1 && data[0] ? (
          <circle key={k} cx={x(0)} cy={y(data[0][k])} r={3} style={{ fill: COLORS[k] }} />
        ) : (
          <polyline
            key={k}
            fill="none"
            style={{ stroke: COLORS[k] }}
            strokeWidth={2}
            strokeLinejoin="round"
            points={data.map((d, i) => `${x(i)},${y(d[k])}`).join(' ')}
          />
        ))}
        {first && (
          <text x={P.l} y={H - 8} className="fill-muted-foreground text-[10px]">
            {first}
          </text>
        )}
        {last && last !== first && (
          <text x={W - P.r} y={H - 8} textAnchor="end" className="fill-muted-foreground text-[10px]">
            {last}
          </text>
        )}
      </svg>
      <figcaption className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        {keys.map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-4 rounded-sm" style={{ background: COLORS[k] }} aria-hidden />
            {LABELS[k]}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Ranked horizontal bars. Each row can link somewhere useful (a drill-down). */
export function RankedBars({ rows, unit }: { rows: { key: string; label: string; value: number; href?: string }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing to show for this period yet.</p>;
  return (
    <ol className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            {r.href ? (
              <a href={r.href} className="min-w-0 truncate font-medium text-primary hover:underline underline-offset-4">
                {r.label}
              </a>
            ) : (
              <span className="min-w-0 truncate font-medium">{r.label}</span>
            )}
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {r.value.toLocaleString('en-IN')} {unit}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-secondary" aria-hidden>
            <div className="h-1.5 rounded-full bg-primary" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}
