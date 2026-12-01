// The tray panel, laid out like Split's macOS menu (runners-menu.css, copied from runners-app-kit/desktop): a heading line with the computer's name,
// the five summary rows (each opens its details in a box below it), "why it is slow" on top while the computer is
// slow, then the menu commands. It is the one menu people use; the right-click native menu holds the same commands.
import { useEffect, useRef, useState } from 'react'
import {
  BatteryMedium,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Cpu,
  Gpu,
  HardDrive,
  MemoryStick,
  Network,
  Recycle,
  Settings as SettingsIcon,
  SquareTerminal,
  SquareX,
  Workflow,
  type LucideIcon
} from 'lucide-react'
import { cleanError, formatDuration, formatGb } from './format'
import { locale, t } from './i18n'
import * as native from './native'
import { platform } from './os'
import type { AccountState, CleanupKind, MenuCommand, Peer, QuitReport } from './native'
import { RunnersMark } from './runners-account/runners-account'
import { MenuHead } from './runners-account/runners-menu'
import panda from './runners-account/assets/panda/face.webp'
import './runners-account/runners-account.css'
import type { AppUse, Cleanup, Pressure, QuitKind, Snapshot, Suggestion } from './types'
import './runners-account/runners-menu.css'
import './App.css'
import { UsageChart } from './UsageChart'

type Section = 'cpu' | 'memory' | 'disk' | 'work' | 'cleanup' | 'network' | 'battery' | 'gpu'

type Level = 'ok' | 'high' | 'full'

const REFRESH_MS = 3000
// Why: the cleanup numbers change only every 30 minutes, so the panel asks for them far less often.
const CLEANUP_REFRESH_MS = 60_000
/** The main process asks the other computers every 30 s; the panel only reads what it has. */
const PEERS_REFRESH_MS = 5000
// Why: the same stroke as Prompt and Split so the three apps' icons look equally light.
const ICON_STROKE = 1.5
const ICON_SIZE = 16
// Why: apps under this share are noise next to the one actually loading the computer.
const MIN_TOP_CPU = 1
// Why: Spotlight indexing shows up as these processes and is a common cause of a slow Mac with big source folders.
const SPOTLIGHT = /^(mds|mds_stores|mdworker|mdworker_shared)$/i

function percent(used: number, total: number): number {
  return total === 0 ? 0 : (used * 100) / total
}

// Why: the same thresholds colour every bar so a full disk and a busy CPU read the same way.
function level(value: number): Level {
  if (value >= 90) {
    return 'full'
  }
  if (value >= 70) {
    return 'high'
  }
  return 'ok'
}

// Why: macOS fills spare memory with cache, so memory is coloured by pressure; a high "used" with normal pressure is fine.
const PRESSURE_LEVEL: Record<Pressure, Level> = { normal: 'ok', warn: 'high', critical: 'full' }

function Icon({ icon: Glyph }: { icon: LucideIcon }) {
  return <Glyph size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
}

function networkSpeed(receive: number, send: number): string {
  return `↓ ${(receive / 1_000_000).toFixed(1)} · ↑ ${(send / 1_000_000).toFixed(1)} MB/s`
}

function UsageRing({ label, value, tone }: { label: string; value: number; tone: Level }) {
  return (
    <div className={`usage-ring ${tone}`} aria-label={`${label} ${Math.round(value)}%`}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="usage-ring-track" />
        <circle
          cx="18"
          cy="18"
          r="15"
          pathLength="100"
          strokeDasharray={`${Math.min(100, Math.max(0, value))} 100`}
          transform="rotate(-90 18 18)"
        />
      </svg>
      <b>{Math.round(value)}%</b>
      <span>{label}</span>
    </div>
  )
}

/** The last ten minutes as a line, so a short spike and a steady load look different. */
function Sparkline({ values, tone }: { values: number[]; tone: Level }) {
  if (values.length < 2) {
    return null
  }
  const step = 100 / (values.length - 1)
  const points = values
    .map(
      (v, i) => `${(i * step).toFixed(2)},${(20 - (Math.min(v, 100) / 100) * 18 - 1).toFixed(2)}`
    )
    .join(' ')
  return (
    <svg className={`spark ${tone}`} viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden>
      <polyline points={points} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** The small bar in front of a summary number, so how full something is reads without opening the row. */
function MiniBar({ value, tone }: { value: number; tone: Level }) {
  return (
    <span className="mini-track" aria-hidden>
      <span className={`mini-fill ${tone}`} style={{ width: `${Math.min(value, 100)}%` }} />
    </span>
  )
}

/** How long a button waits for its second press before it goes back to its first label. */
const CONFIRM_MS = 5000

/** One line inside an open box: a name, its state, and maybe a button (Quit, Pause). */
function Row({
  text,
  state,
  tone,
  action
}: {
  text: string
  state: string
  tone?: 'busy' | 'quiet'
  /** `confirm`, when set, is what the button says after a first press; only a second press runs it. */
  action?: { label: string; confirm?: string; run: () => Promise<unknown> }
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) {
      return
    }
    const timer = setTimeout(() => setAsking(false), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [asking])
  const press = () => {
    if (!action) {
      return
    }
    if (action.confirm && !asking) {
      setAsking(true)
      return
    }
    setAsking(false)
    setPending(true)
    setError(null)
    action
      .run()
      .catch((e) => setError(cleanError(e)))
      .finally(() => setPending(false))
  }
  return (
    <>
      <div className="row">
        <span className="row-text">{text}</span>
        <span className="row-right">
          <span className={`row-state ${tone ?? ''}`}>{state}</span>
          {action && (
            <button type="button" className="row-button" disabled={pending} onClick={press}>
              {asking && action.confirm ? action.confirm : action.label}
            </button>
          )}
        </span>
      </div>
      {error && <div className="rm-note rm-full">{t('action.failed', { error })}</div>}
    </>
  )
}

/** One summary row of the menu. Clicking it opens its details in a box right below. */
function SummaryRow({
  icon,
  label,
  value,
  tone,
  gauge,
  badge,
  open,
  onToggle,
  children
}: {
  icon: LucideIcon
  label: string
  value: string
  /** Colours the number only when it is high, so a normal row stays plain. */
  tone?: Level
  gauge?: React.ReactNode
  badge?: { text: string; tone: Level }
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <>
      <button type="button" className="rm-item summary-row" aria-expanded={open} onClick={onToggle}>
        <Icon icon={icon} />
        <span className="rm-label">{label}</span>
        <span className="rm-trailing">
          {badge && <span className={`badge ${badge.tone}`}>{badge.text}</span>}
          {gauge}
          <span
            className={`value ${gauge ? 'number' : ''} ${tone && tone !== 'ok' ? `rm-${tone}` : ''}`}
          >
            {value}
          </span>
          <Chevron size={12} strokeWidth={ICON_STROKE} className="chevron" aria-hidden />
        </span>
      </button>
      {open && <div className="rm-group details">{children}</div>}
    </>
  )
}

/** The panel's top line: the RUNNERS account. Signed out, it opens Settings' Computers tab with the sign-in sheet;
 *  signed in, it shows the nickname (or the email) with the badge and how the connection stands, and opens the same window
 *  (shared decision 2026-11-05 "네 앱 계정 · 연결 통일" 2A: one way in, the same look in the four apps). */
function AccountRow() {
  const [state, setState] = useState<AccountState | null>(null)
  useEffect(() => {
    void native.account().then(setState)
    return native.onAccount(setState)
  }, [])
  if (!state) {
    return null
  }
  if (!state.email) {
    return (
      <button
        type="button"
        className="rm-item summary-row account-row"
        onClick={() => void native.openComputers(true)}
      >
        <span className="account-mark" aria-hidden>
          <RunnersMark size={16} />
        </span>
        <span className="rm-label">{t('account.signInLine')}</span>
        <span className="rm-trailing">
          <ChevronRight size={12} strokeWidth={ICON_STROKE} className="chevron" aria-hidden />
        </span>
      </button>
    )
  }
  const status =
    state.status === 'connected'
      ? null
      : t(`account.status.${state.status === 'elsewhere' ? 'elsewhere' : 'connecting'}`)
  return (
    <button
      type="button"
      className="rm-item summary-row account-row"
      onClick={() => void native.openComputers()}
    >
      <span className="ra-badge account-badge" aria-hidden>
        <img src={panda} alt="" draggable={false} />
      </span>
      <span className="rm-label">{state.nickname ?? state.email}</span>
      <span className="rm-trailing">
        {status && (
          <span className={`value ${state.status === 'elsewhere' ? 'rm-high' : ''}`}>{status}</span>
        )}
        <ChevronRight size={12} strokeWidth={ICON_STROKE} className="chevron" aria-hidden />
      </span>
    </button>
  )
}

/** One line for the account's other computers: the slow ones by name, or that all are fine. Opens the window. */
function OthersRow({ peers }: { peers: Peer[] }) {
  const slow = peers
    .filter((p) => p.usage && (p.usage.slowMemory || p.usage.slowCpu || p.usage.slowHeat))
    .map((p) => p.name)
  const answering = peers.filter((p) => p.state === 'ok').length
  const value =
    answering === 0
      ? t('computers.noneRunning')
      : slow.length === 0
        ? t('computers.allFine')
        : slow.length === 1
          ? t('computers.slowOne', { name: slow[0] })
          : t('computers.slowMany', {
              name: slow[0],
              more: slow.length - 1,
              count: slow.length - 1
            })
  return (
    <button
      type="button"
      className="rm-item summary-row"
      onClick={() => void native.openComputers()}
    >
      <Icon icon={Network} />
      <span className="rm-label">{t('computers.row', { count: peers.length })}</span>
      <span className="rm-trailing">
        <span className={`value ${slow.length > 0 ? 'rm-high' : ''}`}>{value}</span>
        <ChevronRight size={12} strokeWidth={ICON_STROKE} className="chevron" aria-hidden />
      </span>
    </button>
  )
}

/** Build tools and simulators get a note instead of Quit, so a build another session runs is never broken from here. */
function appState(app: AppUse, amount: string): string {
  if (app.kind === 'build') {
    return app.folder
      ? t('app.buildIn', { amount, folder: app.folder })
      : t('app.build', { amount })
  }
  if (app.kind === 'simulator') {
    return t('app.simulator', { amount })
  }
  return amount
}

/** How long ago, in the panel's language ("3시간 전", "3 hours ago"). Why: measuring now runs every six hours or
 *  less often, and a bare clock time ("22:10") did not say the number was from last night. */
function formatAgo(unixSecs: number): string {
  const secs = Math.max(0, Date.now() / 1000 - unixSecs)
  const words = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (secs < 3600) {
    return words.format(-Math.max(1, Math.round(secs / 60)), 'minute')
  }
  if (secs < 86400) {
    return words.format(-Math.round(secs / 3600), 'hour')
  }
  return words.format(-Math.round(secs / 86400), 'day')
}

function formatClock(unixSecs: number): string {
  return new Date(unixSecs * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// Why: one colour per app in the "who uses it" bar; claude keeps purple so it reads the same every time.
// 앱이 다섯 개 넘게 나와도 같은 색이 두 번 나오지 않게 일곱 색을 둔다(시스템 · 캐시의 회색과도 겹치지 않음).
const APP_COLOURS = ['#ff9f0a', '#bf5af2', '#64d2ff', '#30d158', '#ff375f', '#5e5ce6', '#ac8e68']
const CLAUDE_COLOUR = '#bf5af2'

type Part = {
  key: string
  label: string
  amount: string
  size: number
  colour: string
  app?: AppUse
  empty?: CleanupKind
}

/** A dev server is named with its repository, so two of them (or one next to "node") can be told apart. */
function appLabel(app: {
  name: string
  folder: string | null
  kind?: string
  devServer?: boolean
}): string {
  const dev = app.kind === 'devServer' || app.devServer
  return dev && app.folder ? `${app.name} · ${app.folder}` : app.name
}

/** Colours for the apps in order: claude always purple, the others take the next free colour. */
function appParts(
  apps: AppUse[],
  size: (app: AppUse) => number,
  amount: (app: AppUse) => string
): Part[] {
  const claudeShown = apps.some((app) => app.sessions !== null)
  const palette = claudeShown
    ? APP_COLOURS.filter((colour) => colour !== CLAUDE_COLOUR)
    : APP_COLOURS
  let next = 0
  return apps.map((app) => ({
    key: `app-${app.name}`,
    label:
      app.sessions !== null ? t('slow.claudeSessions', { count: app.sessions }) : appLabel(app),
    amount: appState(app, amount(app)),
    size: size(app),
    colour: app.sessions !== null ? CLAUDE_COLOUR : palette[next++ % palette.length],
    app
  }))
}

/** The parts of memory, adding up to the total: top apps, system, cache, other apps and the free part (left empty). */
function memoryParts(snap: Snapshot): { parts: Part[]; total: number } {
  const apps = appParts(
    snap.topMemory,
    (app) => app.memory,
    (app) => formatGb(app.memory)
  )
  // Why: each app's size already holds its compressed pages (Activity Monitor's Memory column), so only wired memory,
  // which nothing can give back, is left for "System".
  const system = snap.memoryWired
  const known =
    apps.reduce((sum, part) => sum + part.size, 0) + system + snap.memoryCache + snap.memoryFree
  const other = Math.max(0, snap.memoryTotal - known)
  const parts: Part[] = [
    ...apps,
    {
      key: 'system',
      label: t('slow.system'),
      amount: formatGb(system),
      size: system,
      colour: '#8e8e93'
    },
    {
      key: 'cache',
      label: t('slow.cache'),
      amount: formatGb(snap.memoryCache),
      size: snap.memoryCache,
      colour: '#c7c7cc'
    },
    {
      key: 'other',
      label: t('slow.other'),
      amount: formatGb(other),
      size: other,
      colour: 'var(--other-apps)'
    }
  ]
  // Why: apps' sizes count shared pages more than once, so the parts can add up past the total; the bar then scales down.
  return {
    parts: parts.filter((part) => part.size > 0),
    total: Math.max(snap.memoryTotal, known + other)
  }
}

/** The parts of the CPU in percent of the whole computer: top apps, other apps and the idle part (left empty). */
function cpuParts(snap: Snapshot): { parts: Part[]; total: number } {
  const shown = snap.topCpu.filter((app) => app.cpuPercent >= MIN_TOP_CPU)
  const apps = appParts(
    shown,
    (app) => app.cpuPercent,
    (app) => `${Math.round(app.cpuPercent)}%`
  )
  const used = apps.reduce((sum, part) => sum + part.size, 0)
  const rest = Math.max(0, snap.cpuPercent - used)
  // Why: kernel time (compressing memory, swapping) belongs to no app; mixed into "other apps" it sent people looking
  // for an app to quit when the real cause was memory. Capped by the rest, since apps' own system calls count as both.
  // Why: Windows 는 이 몫을 재지 않는다(native cpu_ticks 가 0). 시험 실행의 꾸민 값으로 「macOS」 줄이 보이지 않게 0 으로 둔다.
  const macos = platform === 'win32' ? 0 : Math.min(rest, snap.cpuSystemPercent ?? 0)
  const other = rest - macos
  const parts: Part[] = [
    ...apps,
    {
      key: 'macos',
      // Why: Linux 에서도 커널 몫을 재지만 「macOS」라 적으면 틀린 말이다.
      label: t(platform === 'linux' ? 'slow.macosLinux' : 'slow.macos'),
      amount: `${Math.round(macos)}%`,
      size: macos,
      colour: '#8e8e93'
    },
    {
      key: 'other',
      label: t('slow.other'),
      amount: `${Math.round(other)}%`,
      size: other,
      colour: 'var(--other-apps)'
    }
  ]
  return { parts: parts.filter((part) => part.size > 0), total: Math.max(100, used + other) }
}

const KIND_COLOURS = {
  cache: '#ff9f0a',
  packages: '#64d2ff',
  build: '#bf5af2',
  trash: '#ac8e68',
  docker: '#0a84ff',
  simulators: '#30d158',
  wallpapers: '#ffd60a',
  vms: '#ff375f',
  models: '#5e5ce6'
} as const

/** The parts of the disk: what could be cleaned, by kind, then the rest of the used space (the free part left empty). */
function diskParts(snap: Snapshot, cleanup: Cleanup | null): { parts: Part[]; total: number } {
  // Why: a result saved by an older version has no split, so the whole cleanup total shows as one part.
  const kinds = cleanup
    ? cleanup.kinds?.length
      ? cleanup.kinds
      : [{ kind: 'cache' as const, bytes: cleanup.total }]
    : []
  const cleanable: Part[] = kinds.map((item) => ({
    key: item.kind,
    label: cleanup?.kinds?.length ? t(`disk.${item.kind}`) : t('panel.cleanup'),
    amount: formatGb(item.bytes),
    size: item.bytes,
    colour: KIND_COLOURS[item.kind],
    // Why: an older saved result has no split, and emptying everything at once was not offered.
    empty: cleanup?.kinds?.length ? item.kind : undefined
  }))
  const rest = Math.max(0, snap.diskUsed - cleanable.reduce((sum, part) => sum + part.size, 0))
  const parts: Part[] = [
    ...cleanable,
    { key: 'rest', label: t('disk.rest'), amount: formatGb(rest), size: rest, colour: '#8e8e93' }
  ]
  return { parts: parts.filter((part) => part.size > 0), total: snap.diskTotal }
}

/** What Quit did, in a few words: ended or still running, plus processes that had ended already or could not be asked. */
function quitResult(report: QuitReport, kind: QuitKind): string {
  return [
    report.gone ? t('quit.gone') : t(kind === 'app' ? 'quit.stillApp' : 'quit.still'),
    report.alreadyGone > 0 ? t('quit.alreadyGone', { count: report.alreadyGone }) : null,
    report.failed.length > 0 ? t('quit.failed', { count: report.failed.length }) : null
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The same parts with no Empty button, for the disk row. */
const withoutEmpty = ({ parts, total }: { parts: Part[]; total: number }) => ({
  parts: parts.map((part) => ({ ...part, empty: undefined })),
  total
})

/** One line under the bar: colour square, name, amount, and Quit for an app or Empty for a cleanable kind. */
function Legend({ part }: { part: Part }) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const app = part.app
  const empty = () => {
    if (!part.empty) {
      return
    }
    setPending(true)
    setError(null)
    native
      .emptyCleanup(part.empty)
      .then((done) => {
        if (!done) {
          return
        }
        const freed = t('empty.done', { size: formatGb(done.freed) })
        const kept = done.keptReason === 'recent' ? 'empty.skipped' : 'empty.skippedInUse'
        setResult(done.skipped > 0 ? `${freed} ${t(kept, { count: done.skipped })}` : freed)
      })
      .catch((e) => setError(cleanError(e)))
      .finally(() => setPending(false))
  }
  const quit = () => {
    if (!app?.quit) {
      return
    }
    const kind = app.quit
    setPending(true)
    setError(null)
    setResult(null)
    native
      .quitApp(app.name)
      .then((report) => setResult(quitResult(report, kind)))
      .catch((e) => setError(cleanError(e)))
      .finally(() => setPending(false))
  }
  const note = app?.sessions != null ? t('slow.claudeNote') : null
  return (
    <>
      <div className="legend">
        <span className="swatch" style={{ background: part.colour }} aria-hidden />
        <span className="legend-label">{part.label}</span>
        <span className="legend-amount">{part.amount}</span>
        {app?.quit && (
          <button type="button" className="row-button" disabled={pending} onClick={quit}>
            {pending ? t('quit.running') : t('slow.quit')}
          </button>
        )}
        {part.empty && (
          <button type="button" className="row-button" disabled={pending} onClick={empty}>
            {pending ? t('empty.running') : t('empty.button')}
          </button>
        )}
      </div>
      {result && <div className="rm-note legend-note">{result}</div>}
      {note && <div className="rm-note legend-note">{note}</div>}
      {error && <div className="rm-note rm-full">{t('action.failed', { error })}</div>}
    </>
  )
}

/** One "worth doing now" line: what to do, why, and the button that does it. */
function SuggestionLine({ item }: { item: Suggestion }) {
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = () => {
    setPending(true)
    setError(null)
    const work =
      item.action === 'quit'
        ? native.quitApp(item.name).then((report) => quitResult(report, item.quit))
        : native
            .emptyCleanup(item.kind)
            .then((freed) => (freed ? t('empty.done', { size: formatGb(freed.freed) }) : null))
    work
      .then((text) => text && setDone(text))
      .catch((e) => setError(cleanError(e)))
      .finally(() => setPending(false))
  }
  const what =
    item.action === 'empty'
      ? t('suggest.empty', { kind: t(`disk.${item.kind}`) })
      : item.devServer
        ? t('suggest.quitDev', { name: appLabel(item) })
        : t('suggest.quit', { name: item.name })
  const why =
    item.action === 'empty'
      ? t('suggest.emptyWhy', { size: formatGb(item.bytes) })
      : [
          item.runningSecs != null
            ? t('suggest.running', { time: formatDuration(item.runningSecs) })
            : t('suggest.unused'),
          item.reason === 'cpu'
            ? t('suggest.cpu', { percent: Math.round(item.cpuPercent) })
            : t('suggest.frees', { size: formatGb(item.bytes) })
        ].join(' · ')
  return (
    <div className="suggest-line">
      <div className="suggest-text">
        <span>{what}</span>
        <span className="suggest-why">{done ?? (error ? t('action.failed', { error }) : why)}</span>
      </div>
      {!done && (
        <button type="button" className="row-button" disabled={pending} onClick={run}>
          {item.action === 'quit'
            ? t('slow.quit')
            : pending
              ? t('empty.running')
              : t('empty.button')}
        </button>
      )}
    </div>
  )
}

/** Who fills the CPU, memory or disk: one bar with a colour per part, and a line (with Quit for an app) per part. */
function Breakdown({ parts, total, label }: { parts: Part[]; total: number; label: string }) {
  return (
    <>
      <div className="stack" role="img" aria-label={label}>
        {parts.map((part) => (
          <span
            key={part.key}
            style={{ width: `${(part.size * 100) / total}%`, background: part.colour }}
          />
        ))}
      </div>
      {parts.map((part) => (
        <Legend key={part.key} part={part} />
      ))}
    </>
  )
}

const SETTINGS_KEY = platform === 'darwin' ? '⌘,' : 'Ctrl+,'
const run = (name: MenuCommand) => void native.command(name)

/** The shared bottom lines (shared decision 2026-11-07 2A): Settings… ⌘, · Help · Quit. The on/off switches and the
 *  update check moved to Settings › General. */
function Commands() {
  useEffect(() => {
    // Why: ⌘, opens Settings from the panel as from any other window.
    const key = (event: KeyboardEvent) => {
      if (event.key === ',' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        run('settings')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const line = (name: MenuCommand, icon: LucideIcon, label: string, trailing?: string) => (
    <button type="button" className="rm-item" onClick={() => run(name)}>
      <Icon icon={icon} />
      <span className="rm-label">{label}</span>
      {trailing && <span className="rm-trailing">{trailing}</span>}
    </button>
  )

  return (
    <>
      {line('settings', SettingsIcon, t('menu.settings'), SETTINGS_KEY)}
      {line('help', CircleHelp, t('menu.help'))}
      <div className="rm-separator" />
      {line('quit', SquareX, t('menu.quit'))}
    </>
  )
}

// Why: a fixed window height left empty space under the last row, so the window follows the panel's height.
function useFitWindow(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const node = ref.current
    if (!node) {
      return
    }
    const observer = new ResizeObserver(() =>
      native.fitHeight(Math.ceil(node.getBoundingClientRect().height))
    )
    observer.observe(node)
    return () => observer.disconnect()
  })
}

/** Whether the panel is on screen. Why: a hidden panel that kept asking every few seconds redrew about 28,800 times a
 *  day for nobody; it starts as shown so the first load and the hidden capture pages still read. */
function usePanelShown(): boolean {
  const [shown, setShown] = useState(true)
  useEffect(() => native.onShown(() => setShown(true)), [])
  useEffect(() => native.onHidden(() => setShown(false)), [])
  return shown
}

/** Reads now and then every `everyMs` while `active`; becoming active again reads at once. */
function usePolling<T>(load: () => Promise<T | null>, everyMs: number, active = true): T | null {
  const [value, setValue] = useState<T | null>(null)
  useEffect(() => {
    if (!active) {
      return
    }
    let alive = true
    const read = () =>
      load().then((next) => {
        if (alive && next) {
          setValue(next)
        }
      })
    void read()
    const timer = setInterval(read, everyMs)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [load, everyMs, active])
  return value
}

function App() {
  const shown = usePanelShown()
  const snap = usePolling<Snapshot>(native.snapshot, REFRESH_MS, shown)
  const cleanup = usePolling<Cleanup>(native.cleanup, CLEANUP_REFRESH_MS, shown)
  // Why: a debug run can start with a row open (`VITE_MONITOR_EXPAND=work`) so it can be captured without clicking.
  const debugOpen =
    import.meta.env.MODE === 'development'
      ? (((new URLSearchParams(location.search).get('expand') ??
          import.meta.env.VITE_MONITOR_EXPAND) as Section | undefined) ?? null)
      : null
  const [open, setOpen] = useState<Section | null>(debugOpen)
  const history = usePolling(
    native.usageHistory,
    60_000,
    shown && (open === 'cpu' || open === 'memory')
  )
  const panelRef = useRef<HTMLElement>(null)
  useFitWindow(panelRef)
  // Why: every open starts folded, so the panel stays short (shared decision 2026-11-02 "[MONITOR] 패널 나누기" 1A);
  // the reason a computer is slow shows in the heading badge and "Worth doing now" instead.
  useEffect(() => native.onShown(() => setOpen(debugOpen)), [debugOpen])
  const others = usePolling<Peer[]>(native.peers, PEERS_REFRESH_MS, shown)

  if (!snap) {
    return (
      <main ref={panelRef} className="panel">
        <div className="rm-note">{t('panel.loading')}</div>
      </main>
    )
  }

  const toggle = (section: Section) => {
    if (section === 'cleanup' && open !== 'cleanup') {
      void native.cleanupOpened()
    }
    setOpen((now) => (now === section ? null : section))
  }
  const slow = snap.slowMemory || snap.slowCpu || snap.slowHeat
  const memory = percent(snap.memoryUsed, snap.memoryTotal)
  const disk = percent(snap.diskUsed, snap.diskTotal)
  const memoryTone = PRESSURE_LEVEL[snap.memoryPressure]
  const spotlightBusy = snap.topCpu.some(
    (app) => SPOTLIGHT.test(app.name) && app.cpuPercent >= MIN_TOP_CPU
  )
  const cpuBreakdown = cpuParts(snap)
  const memoryBreakdown = memoryParts(snap)
  // Why: a Mac app asks to save first, a dev server ends at once; the note says which the buttons above do.
  const quitNote = (parts: Part[]) =>
    (['app', 'process'] as const)
      .filter((kind) => parts.some((part) => part.app?.quit === kind))
      .map((kind) => (
        <div key={kind} className="rm-note">
          {t(kind === 'app' ? 'slow.quitNote' : 'slow.quitNoteProcess')}
        </div>
      ))
  const working = snap.runners.filter((runner) => !runner.pausedUntil && !runner.off)
  const idleRunners = working.filter((runner) => !runner.busy).length
  const busyRunners = working.filter((runner) => runner.busy).length
  const offRunners = snap.runners.filter((runner) => runner.off).length
  const people = snap.claudeSessions.filter((session) => session.human).length
  const jobs = snap.claudeSessions.length - people
  // Why: one way of counting for the summary, the open box and the memory row's "claude 세션 N개"; parts at zero are left
  // out, so a Mac with no Claude and no runners shows no jobs row at all.
  const workValue = [
    ...(snap.heavyJob ? [t('summary.heavy')] : []),
    ...(people > 0 ? [t('summary.claude', { count: people })] : []),
    ...(jobs > 0 ? [t('summary.background', { count: jobs })] : []),
    // Why: 「러너 2 (빌드 1 · 대기 1)」은 영어 · 러시아어 등에서 줄 끝이 잘려 숫자가 안 보였다. 빌드 중인 수만 두고
    // 대기 수는 펼친 칸의 러너 목록에서 본다.
    ...(busyRunners > 0
      ? [t('summary.runnersBusy', { count: busyRunners })]
      : idleRunners > 0
        ? [t('summary.runnersIdle', { count: idleRunners })]
        : []),
    ...(working.length === 0 && offRunners > 0
      ? [t('summary.runnersOff', { count: offRunners })]
      : [])
  ].join(' · ')
  const status = snap.slowMemory ? 'slowMemory' : snap.slowCpu ? 'slowCpu' : 'slowHeat'
  const cpuTone = level(snap.cpuPercent)
  const diskTone = level(disk)

  return (
    <main ref={panelRef} className="panel">
      <AccountRow />
      <div className="rm-separator" />
      <MenuHead
        name={snap.host}
        // Why: 영어 · 독일어처럼 상태 배지가 긴 언어에서 「macOS 26.5 Tah…」로 잘려, 이름(Tahoe)은 빼고 판 번호만 둔다.
        sub={snap.os.replace(/^(macOS [\d.]+) \D.*$/, '$1')}
        // Why: a "normal" badge on every open said nothing, so the badge shows only when something is wrong.
        badge={
          slow ? (
            <span className={`badge ${snap.level === 'bad' ? 'full' : 'high'}`}>
              {t(`status.${status}`)}
            </span>
          ) : undefined
        }
      />
      <div className="usage-rings">
        <UsageRing label={t('panel.cpu')} value={snap.cpuPercent} tone={cpuTone} />
        <UsageRing label={t('panel.memory')} value={memory} tone={memoryTone} />
        <UsageRing label={t('panel.disk')} value={disk} tone={diskTone} />
      </div>
      <div className="rm-separator" />
      {snap.suggestions.length > 0 && (
        <section className="suggest" aria-label={t('suggest.title')}>
          <div className="suggest-title">{t('suggest.title')}</div>
          {snap.suggestions.map((item) => (
            <SuggestionLine
              key={item.action === 'quit' ? `quit-${item.name}` : `empty-${item.kind}`}
              item={item}
            />
          ))}
        </section>
      )}
      <SummaryRow
        icon={Cpu}
        label={t('panel.cpu')}
        value={`${Math.round(snap.cpuPercent)}%`}
        tone={cpuTone}
        gauge={
          <span className="mini-spark">
            <Sparkline values={snap.cpuHistory} tone={cpuTone} />
          </span>
        }
        open={open === 'cpu'}
        onToggle={() => toggle('cpu')}
      >
        <UsageChart samples={history?.samples ?? []} metric="cpu" now={history?.now ?? 0} />
        <div className="rm-note">{t('panel.cpuDetail')}</div>
        <Breakdown {...cpuBreakdown} label={t('panel.cpu')} />
        {snap.slowCpu && <div className="rm-note">{t('slow.cpu')}</div>}
        {snap.slowHeat && <div className="rm-note">{t('slow.heat')}</div>}
        {spotlightBusy && <div className="rm-note">{t('slow.spotlight')}</div>}
        {quitNote(cpuBreakdown.parts)}
      </SummaryRow>
      <SummaryRow
        icon={MemoryStick}
        label={t('panel.memory')}
        value={`${Math.round(memory)}%`}
        tone={memoryTone}
        gauge={<MiniBar value={memory} tone={memoryTone} />}
        badge={
          snap.memoryPressure === 'normal'
            ? undefined
            : { text: t(`panel.pressure.${snap.memoryPressure}`), tone: memoryTone }
        }
        open={open === 'memory'}
        onToggle={() => toggle('memory')}
      >
        <UsageChart samples={history?.samples ?? []} metric="memory" now={history?.now ?? 0} />
        <div className="rm-note">{`\u2066${formatGb(snap.memoryUsed)} / ${formatGb(snap.memoryTotal)}\u2069`}</div>
        <Breakdown {...memoryBreakdown} label={t('panel.memory')} />
        {/* Why: how much macOS had to compress is the clearest sign of how short memory is; it sits inside the apps' sizes. */}
        {snap.memoryCompressed > 0 && (
          <div className="rm-note">
            {t('slow.compressed', { size: formatGb(snap.memoryCompressed) })}
          </div>
        )}
        {snap.swapUsed > 0 && (
          <div className="rm-note">{t('slow.swap', { size: formatGb(snap.swapUsed) })}</div>
        )}
        {quitNote(memoryBreakdown.parts)}
      </SummaryRow>
      {snap.networkReceivedRate !== undefined && snap.networkSentRate !== undefined && (
        <SummaryRow
          icon={Network}
          label={t('panel.network')}
          value={networkSpeed(snap.networkReceivedRate, snap.networkSentRate)}
          tone="ok"
          open={open === 'network'}
          onToggle={() => toggle('network')}
        >
          <div className="rm-note">{t('panel.networkTotal')}</div>
          {snap.hardware?.networkApps?.map(({ name, receive, send }) => (
            <div key={name} className="rm-note">
              {name} · {networkSpeed(receive, send)}
            </div>
          ))}
        </SummaryRow>
      )}
      {snap.hardware?.battery && (
        <SummaryRow
          icon={BatteryMedium}
          label={t('panel.battery')}
          value={`${snap.hardware.battery.percent}%`}
          tone="ok"
          open={open === 'battery'}
          onToggle={() => toggle('battery')}
        >
          {snap.hardware.battery.minutes !== null && (
            <div className="rm-note">{formatDuration(snap.hardware.battery.minutes * 60)}</div>
          )}
          {snap.hardware.batteryApps?.length ? (
            <div className="rm-note">
              {t('panel.batteryHighUsage')} · {snap.hardware.batteryApps.join(', ')}
            </div>
          ) : null}
          {snap.hardware.battery.charging && (
            <div className="rm-note">{t('panel.batteryCharging')}</div>
          )}
          {snap.hardware.battery.normal && (
            <div className="rm-note">{t('panel.batteryNormal')}</div>
          )}
          {snap.hardware.battery.cycles !== null && (
            <div className="rm-note">
              {t('panel.batteryCycles', { count: snap.hardware.battery.cycles })}
            </div>
          )}
        </SummaryRow>
      )}
      {snap.hardware?.gpu !== undefined && snap.hardware.gpu !== null && (
        <SummaryRow
          icon={Gpu}
          label="GPU"
          value={`${Math.round(snap.hardware.gpu)}%`}
          tone={level(snap.hardware.gpu)}
          gauge={<MiniBar value={snap.hardware.gpu} tone={level(snap.hardware.gpu)} />}
          open={open === 'gpu'}
          onToggle={() => toggle('gpu')}
        >
          <MiniBar value={snap.hardware.gpu} tone={level(snap.hardware.gpu)} />
        </SummaryRow>
      )}
      <SummaryRow
        icon={HardDrive}
        label={t('panel.disk')}
        value={`${Math.round(disk)}%`}
        tone={diskTone}
        gauge={<MiniBar value={disk} tone={diskTone} />}
        open={open === 'disk'}
        onToggle={() => toggle('disk')}
      >
        <div className="rm-note">
          {`\u2066${formatGb(snap.diskUsed)} / ${formatGb(snap.diskTotal)}\u2069 · ${t('panel.diskFree', { free: formatGb(snap.diskTotal - snap.diskUsed) })}`}
        </div>
        {/* Why no Empty here: the buttons sit on the cleanup row, where people look for what to delete. */}
        <Breakdown {...withoutEmpty(diskParts(snap, cleanup))} label={t('panel.disk')} />
        <div className="rm-note">
          {cleanup ? t('disk.cleanupNote') : t('panel.cleanupMeasuringNote')}
        </div>
      </SummaryRow>
      {workValue && (
        <SummaryRow
          icon={SquareTerminal}
          label={t('panel.work')}
          value={workValue}
          open={open === 'work'}
          onToggle={() => toggle('work')}
        >
          {snap.heavyJob && (
            <>
              <Row
                text={t('summary.heavy')}
                state={formatDuration(snap.heavyJob.runningSecs)}
                tone="busy"
              />
              <div className="rm-note">{t('panel.heavyNote')}</div>
              <div className="group-gap" />
            </>
          )}
          {snap.claudeSessions.length === 0 && (
            <div className="rm-note">{t('panel.claudeEmpty')}</div>
          )}
          {snap.claudeSessions.map((session) => (
            <Row
              key={session.pid}
              // Why: Monitor shows how much is running, never what a session is called or doing (shared decision 2026-11-02
              // "[PROGRAM] 앱 연동 걷기" 4A); sessions belong to Prompt.
              text={t('panel.claudeRow', {
                // Why: 데모 실행은 claude 줄 이름을 일반 이름(AI 도구 등)으로 바꿔 보내, 이 줄도 그 이름을 따른다.
                name: session.human
                  ? (snap.topMemory.find((app) => app.sessions != null)?.name ?? 'claude')
                  : t('panel.claudeJob'),
                time: formatDuration(session.runningSecs)
              })}
              state={t(session.busy ? 'panel.claudeBusy' : 'panel.claudeIdle')}
              tone={session.busy ? 'busy' : 'quiet'}
            />
          ))}
          <div className="group-gap" />
          <div className="rm-heading heading-icon">
            <Workflow size={12} strokeWidth={ICON_STROKE} aria-hidden />
            {t('panel.runner')}
          </div>
          {snap.runners.length === 0 && <div className="rm-note">{t('panel.runnerEmpty')}</div>}
          {snap.runners.map((runner) =>
            runner.off ? (
              <Row key={runner.name} text={runner.name} state={t('runner.off')} tone="quiet" />
            ) : runner.pausedUntil ? (
              <Row
                key={runner.name}
                text={runner.name}
                state={t('runner.paused', { time: formatClock(runner.pausedUntil) })}
                tone="quiet"
                action={{ label: t('runner.resume'), run: () => native.resumeRunner(runner.name) }}
              />
            ) : (
              <Row
                key={runner.name}
                text={runner.name}
                state={t(runner.busy ? 'runner.busy' : 'runner.idle')}
                tone={runner.busy ? 'busy' : 'quiet'}
                action={{
                  label: t('runner.pause'),
                  // Why: pausing a busy runner cancels its build, so it takes a second press that says so.
                  confirm: runner.busy ? t('runner.pauseConfirm') : undefined,
                  run: () => native.pauseRunner(runner.name)
                }}
              />
            )
          )}
          {snap.runners.some((runner) => runner.busy && !runner.pausedUntil) && (
            <div className="rm-note">{t('runner.pauseBusyNote')}</div>
          )}
        </SummaryRow>
      )}
      <SummaryRow
        icon={Recycle}
        label={t('panel.cleanup')}
        value={cleanup ? formatGb(cleanup.total) : t('panel.cleanupMeasuring')}
        open={open === 'cleanup'}
        onToggle={() => toggle('cleanup')}
      >
        {/* Why the kinds come first with their Empty buttons: opening this row used to show only paths, and emptying
            had to be found under the disk row (Monitor flow check 36A). */}
        {diskParts(snap, cleanup)
          .parts.filter((part) => part.empty)
          .map((part) => (
            <Legend key={part.key} part={part} />
          ))}
        {cleanup && cleanup.top.length > 0 && <div className="group-gap" />}
        {cleanup?.top.map((item) => (
          <Row key={item.path} text={item.path} state={formatGb(item.bytes)} tone="quiet" />
        ))}
        <div className="rm-note">
          {cleanup
            ? t('panel.cleanupNote', { time: formatAgo(cleanup.measuredAt) })
            : t('panel.cleanupMeasuringNote')}
        </div>
      </SummaryRow>
      {others && others.length > 0 && <OthersRow peers={others} />}
      <div className="rm-separator" />
      <Commands />
    </main>
  )
}

export default App
