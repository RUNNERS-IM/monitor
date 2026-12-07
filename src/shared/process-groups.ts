export type ProcessKind = 'ai' | 'browser' | 'simulator' | 'devServer' | 'build' | 'system' | 'app'

export type ProcessItem = {
  key: string
  name: string
  memory: number
  cpuPercent: number
  parentStatus: 'ended' | 'unknown' | null
  launched: string[]
}

export type ProcessGroup = {
  kind: ProcessKind
  count: number
  memory: number
  cpuPercent: number
  items: ProcessItem[]
}
