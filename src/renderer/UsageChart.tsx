import { DAY_MS, MINUTE_MS, type UsageSample } from '../shared/usage-history'
import { formatGb } from './format'
import { locale, t } from './i18n'

export function UsageChart({
  samples,
  metric,
  now
}: {
  samples: UsageSample[]
  metric: 'cpu' | 'memory'
  now: number
}) {
  const label = t('history.title')
  if (!samples.length) {
    return (
      <div className="rm-note">
        {label} · {t('history.empty')}
      </div>
    )
  }

  const start = now - DAY_MS
  const position = (at: number) => Math.max(0, Math.min(240, ((at - start) / DAY_MS) * 240))
  const segments: UsageSample[][] = []
  const slow: UsageSample[][] = []
  const isSlow = (sample: UsageSample) => (metric === 'cpu' ? sample.slowCpu : sample.slowMemory)
  for (const sample of samples) {
    const segment = segments.at(-1)
    if (segment && sample.at - segment.at(-1)!.at <= MINUTE_MS) {
      segment.push(sample)
    } else {
      segments.push([sample])
    }

    if (isSlow(sample)) {
      const recent = slow.at(-1)
      if (recent && sample.at - recent.at(-1)!.at <= MINUTE_MS) {
        recent.push(sample)
      } else {
        slow.push([sample])
      }
    }
  }
  const latestSlow = slow.at(-1)
  const top = latestSlow?.at(-1)
  const app = metric === 'cpu' ? top?.topCpu : top?.topMemory
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
  const hasGap =
    segments.length > 1 ||
    samples[0].at - start > MINUTE_MS ||
    now - samples.at(-1)!.at > 2 * MINUTE_MS
  const height = (value: number) => 46 - (Math.max(0, Math.min(100, value)) / 100) * 42

  return (
    <section className="usage-chart" aria-label={label}>
      <div className="rm-note">{label}</div>
      <svg viewBox="0 0 240 48" preserveAspectRatio="none" aria-hidden="true">
        {slow.map((run) => (
          <rect
            key={run[0].at}
            className="usage-chart-slow"
            x={position(run[0].at)}
            y="0"
            width={Math.max(1, position(run.at(-1)!.at + MINUTE_MS) - position(run[0].at))}
            height="48"
          />
        ))}
        {segments.map((run) =>
          run.length === 1 ? (
            <circle key={run[0].at} cx={position(run[0].at)} cy={height(run[0][metric])} r="1" />
          ) : (
            <polyline
              key={run[0].at}
              points={run
                .map((sample) => `${position(sample.at)},${height(sample[metric])}`)
                .join(' ')}
              vectorEffect="non-scaling-stroke"
            />
          )
        )}
      </svg>
      {hasGap && <div className="rm-note">{t('history.empty')}</div>}
      {latestSlow && top && (
        <div className="rm-note">
          {t('history.slow', {
            from: clock.format(latestSlow[0].at),
            to: clock.format(top.at + MINUTE_MS)
          })}
          {app && (
            <>
              {' '}
              ·{' '}
              {t('history.topApp', {
                app: app.name,
                value: metric === 'cpu' ? `${Math.round(app.value)}%` : formatGb(app.value)
              })}
            </>
          )}
        </div>
      )}
    </section>
  )
}
