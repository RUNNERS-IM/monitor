import type { QuitReport } from '../preload/api'
import type { Snapshot } from './types'

export function quitForMonitorShot(
  name: string,
  demo: Snapshot | null,
  shooting: boolean,
  quitLive: () => Promise<QuitReport>
): Promise<QuitReport> {
  if (!shooting) {
    return quitLive()
  }
  const apps = [...(demo?.topMemory ?? []), ...(demo?.topCpu ?? [])]
  const ended = apps.find((app) => app.name === name && app.quit)
  if (demo && ended) {
    demo.topMemory = demo.topMemory.filter((app) => app.name !== name)
    demo.topCpu = demo.topCpu.filter((app) => app.name !== name)
    demo.memoryUsed = Math.max(0, demo.memoryUsed - ended.memory)
  }
  return Promise.resolve({ gone: true, alreadyGone: ended ? 0 : 1, failed: [] })
}
