import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { ProcessGroup, ProcessKind } from '../shared/process-groups'
import { formatDuration, formatGb } from './format'
import { locale, t } from './i18n'

const ITEM_LIMIT = 5
const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })

export function processLabel(kind: ProcessKind): string {
  return t(`processGroups.kind.${kind}`)
}

const usage = (item: Pick<ProcessGroup, 'cpuPercent' | 'memory'>) => (
  <bdi dir="ltr">
    {formatGb(item.memory)} · CPU {number.format(item.cpuPercent)}%
  </bdi>
)

function Group({ group }: { group: ProcessGroup }) {
  const [open, setOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const remaining = group.items.length - ITEM_LIMIT
  return (
    <div className="process-group" data-process-group={group.kind}>
      <button
        type="button"
        className="rm-item process-group-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="rm-label">
          {processLabel(group.kind)}
          {/* Why: 이름이 줄을 바꿔도 개수만 홀로 다음 줄로 떨어지지 않게 붙는 띄어쓰기를 쓴다. */}
          {'\u00a0'}
          <bdi>{number.format(group.count)}</bdi>
        </span>
        <span>{usage(group)}</span>
        <ChevronDown
          size={12}
          strokeWidth={1.5}
          className="chevron"
          aria-hidden
          style={{ rotate: open ? '180deg' : undefined }}
        />
      </button>
      {open && (
        <ul className="process-group-items">
          {group.items.slice(0, showAll ? undefined : ITEM_LIMIT).map((item) => (
            <li key={item.key}>
              <div className="process-group-item">
                <bdi title={item.name}>
                  {item.runningSecs != null
                    ? `${item.name} · ${formatDuration(item.runningSecs)}`
                    : item.name}
                </bdi>
                {usage(item)}
              </div>
              {item.parentStatus && (
                <div className="rm-note" data-parent-status={item.parentStatus}>
                  {t(`processGroups.parent.${item.parentStatus}`)}
                </div>
              )}
              {item.launched.length > 0 && (
                <div className="rm-note">
                  {t('processGroups.launched')} · <bdi>{item.launched.join(' · ')}</bdi>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && remaining > 0 && !showAll && (
        <button
          type="button"
          className="rm-item process-group-more"
          onClick={() => setShowAll(true)}
        >
          {t('processGroups.more', { count: number.format(remaining) })}
        </button>
      )}
    </div>
  )
}

export function ProcessGroups({ groups }: { groups: ProcessGroup[] | null | undefined }) {
  if (groups === undefined) {
    return null
  }
  return (
    <section className="process-groups" aria-label={t('processGroups.title')}>
      <h3 className="rm-note">{t('processGroups.title')}</h3>
      {groups === null && <p className="rm-note">{t('processGroups.unavailable')}</p>}
      {groups?.length === 0 && <p className="rm-note">{t('processGroups.empty')}</p>}
      {groups?.map((group) => (
        <Group key={group.kind} group={group} />
      ))}
    </section>
  )
}
