import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DAY_MS, MINUTE_MS } from '../shared/usage-history'
import type { Snapshot } from './types'
import { UsageHistory } from './usage-history'

const snap: Snapshot = {
  host: 'test',
  cpuPercent: 70,
  memoryUsed: 10,
  memoryTotal: 20,
  memoryPressure: 'normal',
  diskUsed: 4,
  diskTotal: 10,
  slowMemory: false,
  slowCpu: true,
  topCpu: [],
  topMemory: [],
  runners: []
}

it('keeps a minute of readings, preserves gaps, persists, and expires the previous day', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'monitor-history-'))
  const file = join(dir, 'samples.json')
  const report = () => {
    throw new Error('cannot write test history')
  }
  try {
    const history = new UsageHistory(file, report)
    const start = DAY_MS * 5
    await history.sample(snap, start)
    await history.sample({ ...snap, cpuPercent: 20 }, start + 3000)
    await history.sample(snap, start + 3 * MINUTE_MS)
    const reopened = new UsageHistory(file, report)
    expect(reopened.read(start + 4 * MINUTE_MS).samples.map(({ at, cpu }) => [at, cpu])).toEqual([
      [start, 70],
      [start + 3 * MINUTE_MS, 70]
    ])
    await reopened.sample(snap, start + DAY_MS)
    expect(reopened.read(start + DAY_MS).samples.map(({ at }) => at)).toEqual([
      start + 3 * MINUTE_MS,
      start + DAY_MS
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
