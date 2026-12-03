import type { AppUse, Snapshot } from './types'

const gb = 1024 ** 3

export function monitorShotSnapshot(): Snapshot {
  const app = (name: string, memory: number, quit: AppUse['quit']): AppUse => ({
    name,
    cpuPercent: 4,
    memory: gb * memory,
    quit,
    kind: 'app',
    bundleId: null,
    folder: null,
    runningSecs: null,
    sessions: null
  })
  const apps = [
    app('Google Chrome', 3.2, 'app'),
    app('claude', 2.8, null),
    app('Slack', 1.4, 'app'),
    app('Prompt', 0.9, null)
  ]
  const numbers = {
    host: 'Demo Studio',
    os: 'macOS',
    cpuPercent: 62,
    cpuSystemPercent: 6,
    memoryUsed: 13.8 * gb,
    memoryTotal: 16 * gb,
    memoryPressure: 'warn' as const,
    memoryWired: 2.1 * gb,
    memoryCompressed: 0.8 * gb,
    memoryCache: 4 * gb,
    memoryFree: 0.5 * gb,
    diskUsed: 710e9,
    diskTotal: 1000e9,
    swapUsed: 6 * gb,
    slowMemory: true,
    slowCpu: false,
    slowHeat: false,
    cpuHistory: [40, 55, 51, 62],
    memoryHistory: [70, 75, 82, 86],
    claudeSessions: [],
    heavyJob: null,
    topMemory: apps,
    topCpu: apps,
    runners: []
  }
  return numbers
}
