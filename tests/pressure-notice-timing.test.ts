import { describe, expect, it } from 'vitest'
import { createPressureNoticeTiming } from '../src/main/pressure-notice-timing'
import type { Pressure } from '../src/main/types'

const minute = 60_000

function setup() {
  const timing = createPressureNoticeTiming()
  const sample = (
    at: number,
    pressure: Pressure = 'warn',
    group: string | undefined = 'ai',
    enabled = true
  ) => timing.shouldNotify({ at: at * minute, pressure, group, enabled })
  return { timing, sample }
}

describe('메모리 압박 알림 시간', () => {
  it('주의와 위험을 이어서 세고 한 번만 알린다', () => {
    const { sample } = setup()
    expect(sample(0)).toBe(false)
    expect(sample(4.99, 'critical')).toBe(false)
    expect(sample(5, 'critical')).toBe(true)
    expect(sample(10, 'warn', 'build')).toBe(false)
  })

  it('정상으로 돌아온 때부터 같은 유형의 재알림을 30분 막는다', () => {
    const { sample } = setup()
    sample(0)
    sample(5)
    sample(10, 'normal')
    sample(15)
    expect(sample(39.99)).toBe(false)
    expect(sample(40)).toBe(true)
  })

  it('압박이 다시 높아졌을 때 다른 유형의 알림은 막지 않는다', () => {
    const { sample } = setup()
    sample(0)
    sample(5)
    sample(6, 'normal')
    sample(7, 'warn', 'build')
    expect(sample(12, 'warn', 'build')).toBe(true)
  })

  it('꺼진 동안과 관측이 끊긴 시간은 이어진 압박으로 세지 않는다', () => {
    const { sample, timing } = setup()
    sample(0)
    expect(sample(10, 'critical', 'ai', false)).toBe(false)
    expect(sample(11)).toBe(false)
    timing.interruptSamples()
    expect(sample(20)).toBe(false)
    expect(sample(25)).toBe(true)
  })

  it('압박 알림을 보낸 시점부터 30분간 미리 알림을 쉰다', () => {
    const { timing, sample } = setup()
    sample(0)
    expect(timing.pausesPrediction(4 * minute)).toBe(false)
    sample(5)
    sample(6, 'normal')
    expect(timing.pausesPrediction(34.99 * minute)).toBe(true)
    expect(timing.pausesPrediction(35 * minute)).toBe(false)
  })
})
