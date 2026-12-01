export type HardwareStatus = {
  battery: {
    percent: number
    minutes: number | null
    cycles: number | null
    charging: boolean
    normal: boolean | null
  } | null
  batteryApps?: string[]
  networkApps?: { name: string; receive: number; send: number }[]
  gpu: number | null
}
