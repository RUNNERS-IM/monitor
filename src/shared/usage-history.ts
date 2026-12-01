export const MINUTE_MS = 60_000
export const DAY_MS = 24 * 60 * MINUTE_MS

export type UsageSample = {
  at: number
  cpu: number
  memory: number
  slowCpu: boolean
  slowMemory: boolean
  topCpu: { name: string; value: number } | null
  topMemory: { name: string; value: number } | null
}
