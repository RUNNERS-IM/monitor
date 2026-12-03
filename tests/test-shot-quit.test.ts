import { expect, it, vi } from 'vitest'
import type { AppUse, Snapshot } from '../src/main/types'
import { quitForMonitorShot } from '../src/main/test-shot-quit'

it('촬영 중 예시 앱 한 줄과 그 메모리만 빼고 실제 종료 함수를 부르지 않는다', async () => {
  const makeApp = (name: string, memory: number): AppUse => ({
    name,
    memory,
    cpuPercent: 1,
    quit: 'app',
    kind: 'app',
    bundleId: null,
    folder: null,
    runningSecs: null
  })
  const apps = [makeApp('Studio', 20), makeApp('Board', 10)]
  const demo: Snapshot = {
    host: 'Demo',
    cpuPercent: 4,
    memoryUsed: 80,
    memoryTotal: 100,
    memoryPressure: 'warn',
    diskUsed: 50,
    diskTotal: 100,
    slowMemory: true,
    slowCpu: false,
    topCpu: apps,
    topMemory: apps,
    runners: []
  }
  const quit = vi.fn()
  await expect(quitForMonitorShot('Studio', demo, true, quit)).resolves.toMatchObject({
    alreadyGone: 0
  })
  await expect(quitForMonitorShot('Studio', demo, true, quit)).resolves.toMatchObject({
    alreadyGone: 1
  })
  expect(quit).not.toHaveBeenCalled()
  expect(demo.topMemory.map((app) => app.name)).toEqual(['Board'])
  expect(demo.topCpu.map((app) => app.name)).toEqual(['Board'])
  expect(demo.memoryUsed).toBe(60)
})
