export type ProcessKind =
  | 'ai'
  | 'browser'
  | 'simulator'
  | 'devServer'
  | 'build'
  | 'system'
  | 'background'
  | 'app'

export type ProcessItem = {
  key: string
  name: string
  memory: number
  cpuPercent: number
  parentStatus: 'ended' | 'unknown' | null
  launched: string[]
  /** Seconds an AI session has run; missing from native modules before 2026-12-10. */
  runningSecs?: number | null
}

export type ProcessGroup = {
  kind: ProcessKind
  count: number
  memory: number
  cpuPercent: number
  items: ProcessItem[]
}
