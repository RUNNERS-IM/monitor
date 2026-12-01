import { readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { memoryPercent, type Snapshot } from './types'

import { DAY_MS, MINUTE_MS, type UsageSample } from '../shared/usage-history'

export class UsageHistory {
  private samples: UsageSample[] = []
  private pending: Promise<void> = Promise.resolve()

  constructor(
    private readonly file: string,
    private readonly onWriteError: () => void
  ) {
    try {
      const saved: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (Array.isArray(saved)) {
        this.samples = saved.filter(
          (sample): sample is UsageSample =>
            Number.isFinite(sample?.at) &&
            Number.isFinite(sample?.cpu) &&
            Number.isFinite(sample?.memory)
        )
      }
    } catch {
      // 저장 기록이 아직 없거나 읽을 수 없어도 새 기록을 시작한다.
    }
  }

  private recent(now: number): UsageSample[] {
    return this.samples.filter((sample) => sample.at > now - DAY_MS && sample.at <= now)
  }

  read(now = Date.now()): { samples: UsageSample[] } {
    return { samples: this.recent(now) }
  }

  page(before: unknown): { samples: UsageSample[]; nextBefore: number | null } {
    const { samples } = this.read()
    const eligible =
      typeof before === 'number' ? samples.filter((sample) => sample.at < before) : samples
    // 하루치를 한 번에 보내면 통신 연결의 메시지 크기 제한에 닿을 수 있다.
    const page = eligible.slice(-180)
    return { samples: page, nextBefore: eligible.length > page.length ? page[0].at : null }
  }

  sample(snap: Snapshot, now = Date.now()): Promise<void> {
    // 잠자기나 종료 사이에 빠진 시각은 채우지 않는다.
    const at = Math.floor(now / MINUTE_MS) * MINUTE_MS
    if (this.samples.at(-1)?.at === at) {
      return this.pending
    }

    const [topCpu] = snap.topCpu
    const [topMemory] = snap.topMemory
    this.samples = [
      ...this.recent(now),
      {
        at,
        cpu: snap.cpuPercent,
        memory: memoryPercent(snap),
        slowCpu: snap.slowCpu,
        slowMemory: snap.slowMemory,
        topCpu: topCpu ? { name: topCpu.name.slice(0, 80), value: topCpu.cpuPercent } : null,
        topMemory: topMemory ? { name: topMemory.name.slice(0, 80), value: topMemory.memory } : null
      }
    ]
    const serialized = JSON.stringify(this.samples)
    this.pending = this.pending
      .then(async () => {
        const temporary = `${this.file}.tmp`
        await writeFile(temporary, serialized, { mode: 0o600 })
        await rename(temporary, this.file)
      })
      .catch(() => this.onWriteError())
    return this.pending
  }
}
