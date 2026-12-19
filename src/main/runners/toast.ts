type Bounds = { x: number; y: number; width: number; height: number }
type Display = { id: string | number; workArea: Bounds }

export type ToastView = {
  title: string
  body: string
  kind?: 'info' | 'success' | 'error'
  actionLabel?: string
}

export type ToastNotice = ToastView & {
  key?: string
  onAction?: () => void
}

export type ToastWindow = {
  setBounds: (bounds: Bounds) => void
  showInactive: () => void
  close: () => void
  isDestroyed: () => boolean
}

export type ToastEvents = {
  measure: (height: number) => void
  hover: (paused: boolean) => void
  dismiss: () => void
  action: () => void
  closed: () => void
}

type Options = {
  displayAtPointer: () => Display
  create: (view: ToastView, events: ToastEvents, width: number) => ToastWindow
  beep: () => void
}

type Entry = {
  display: Display
  window: ToastWindow
  notice: ToastNotice
  height: number
  visible: boolean
  hovered: boolean
  remaining: number
  endsAt: number
  timer?: ReturnType<typeof setTimeout>
}

const MAX_TOASTS = 3
const TOAST_WIDTH = 356
const SCREEN_INSET = 12
const STACK_GAP = 4
const ERROR_SOUND_INTERVAL = 3_000

export function createToast(options: Options) {
  const entries: Entry[] = []
  let lastErrorSound = -Infinity

  const clearTimer = (entry: Entry) => {
    clearTimeout(entry.timer)
    entry.timer = undefined
  }

  function reposition(): void {
    const bottomByDisplay = new Map<Display['id'], number>()
    for (const entry of entries) {
      if (entry.window.isDestroyed()) {
        continue
      }
      const { id, workArea } = entry.display
      const width = Math.max(1, Math.min(TOAST_WIDTH, workArea.width - 2 * SCREEN_INSET))
      const y = bottomByDisplay.get(id) ?? workArea.y + SCREEN_INSET
      entry.window.setBounds({
        x: workArea.x + workArea.width - width - SCREEN_INSET,
        y,
        width,
        height: entry.height
      })
      if (entry.visible) {
        bottomByDisplay.set(id, y + entry.height + STACK_GAP)
      }
    }
  }

  function remove(entry: Entry, close = true): void {
    const index = entries.indexOf(entry)
    if (index === -1) {
      return
    }
    entries.splice(index, 1)
    clearTimer(entry)
    if (close && !entry.window.isDestroyed()) {
      entry.window.close()
    }
    reposition()
  }

  function schedule(entry: Entry): void {
    clearTimer(entry)
    entry.endsAt = Date.now() + entry.remaining
    entry.timer = setTimeout(() => remove(entry), entry.remaining)
  }

  function show(notice: ToastNotice): void {
    if (notice.key !== undefined && entries.some((entry) => entry.notice.key === notice.key)) {
      return
    }
    if (entries.length === MAX_TOASTS) {
      remove(entries.find((entry) => !entry.hovered) ?? entries[0])
    }
    const display = options.displayAtPointer()
    const width = Math.max(1, Math.min(TOAST_WIDTH, display.workArea.width - 2 * SCREEN_INSET))
    const duration = notice.actionLabel && notice.onAction ? 8_000 : 4_000
    let entry: Entry
    const window = options.create(
      {
        title: notice.title,
        body: notice.body,
        kind: notice.kind,
        actionLabel: notice.onAction ? notice.actionLabel : undefined
      },
      {
        measure(height) {
          if (!entries.includes(entry) || !Number.isFinite(height) || height < 1) {
            return
          }
          entry.height = Math.ceil(
            Math.max(1, Math.min(height, display.workArea.height - 2 * SCREEN_INSET))
          )
          const first = !entry.visible
          entry.visible = true
          reposition()
          if (first) {
            entry.window.showInactive()
            if (notice.kind === 'error' && Date.now() - lastErrorSound >= ERROR_SOUND_INTERVAL) {
              lastErrorSound = Date.now()
              options.beep()
            }
            if (!entry.hovered) {
              schedule(entry)
            }
          }
        },
        hover(paused) {
          if (!entries.includes(entry) || entry.hovered === paused) {
            return
          }
          entry.hovered = paused
          if (paused && entry.timer !== undefined) {
            entry.remaining = Math.max(0, entry.endsAt - Date.now())
            clearTimer(entry)
          } else if (!paused && entry.visible) {
            schedule(entry)
          }
        },
        dismiss: () => remove(entry),
        action() {
          if (!entries.includes(entry) || !notice.actionLabel || !notice.onAction) {
            return
          }
          try {
            notice.onAction()
          } finally {
            remove(entry)
          }
        },
        closed: () => remove(entry, false)
      },
      width
    )

    entry = {
      display,
      window,
      notice,
      height: 1,
      visible: false,
      hovered: false,
      remaining: duration,
      endsAt: 0
    }
    entries.push(entry)
    reposition()
  }

  return {
    show,
    clear() {
      while (entries.length) {
        remove(entries[0])
      }
    }
  }
}
