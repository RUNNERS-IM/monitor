import type { Pressure } from './types'

const PRESSURE_NOTICE_AFTER_MS = 5 * 60_000
const PRESSURE_NOTICE_COOLDOWN_MS = 30 * 60_000

export function createPressureNoticeTiming() {
  let highSince: number | undefined
  let notifiedGroup: string | undefined
  let predictionPausedUntil = 0
  const repeatAfter = new Map<string, number>()

  return {
    interruptSamples() {
      highSince = undefined
    },

    shouldNotify(sample: {
      at: number
      pressure: Pressure
      group: string | undefined
      enabled: boolean
    }): boolean {
      const { at, pressure, group, enabled } = sample
      if (pressure === 'normal') {
        highSince = undefined
        if (notifiedGroup !== undefined) {
          repeatAfter.set(notifiedGroup, at + PRESSURE_NOTICE_COOLDOWN_MS)
          notifiedGroup = undefined
        }
        return false
      }
      if (!enabled) {
        highSince = undefined
        return false
      }
      highSince ??= at
      if (
        group === undefined ||
        notifiedGroup !== undefined ||
        at - highSince < PRESSURE_NOTICE_AFTER_MS ||
        at < (repeatAfter.get(group) ?? 0)
      ) {
        return false
      }

      notifiedGroup = group
      predictionPausedUntil = at + PRESSURE_NOTICE_COOLDOWN_MS
      return true
    },

    pausesPrediction(at: number) {
      return at < predictionPausedUntil
    }
  }
}
