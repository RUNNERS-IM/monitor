import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { HardwareStatus } from '../shared/hardware-status'
import { native } from './native'

const run = promisify(execFile)
const options = { timeout: 1200, maxBuffer: 512 * 1024, windowsHide: true }

async function readNumber(file: string): Promise<number | null> {
  const value = await readFile(file, 'utf8').then(
    (text) => Number(text.trim()),
    () => Number.NaN
  )
  return Number.isFinite(value) && value >= 0 ? value : null
}

async function linuxBattery(): Promise<HardwareStatus['battery']> {
  const root = '/sys/class/power_supply'
  for (const name of await readdir(root).catch(() => [])) {
    const base = join(root, name)
    if ((await readFile(join(base, 'type'), 'utf8').catch(() => '')).trim() !== 'Battery') {
      continue
    }
    const [percent, cycles, time, state] = await Promise.all([
      readNumber(join(base, 'capacity')),
      readNumber(join(base, 'cycle_count')),
      readNumber(join(base, 'time_to_empty_now')),
      readFile(join(base, 'status'), 'utf8').catch(() => '')
    ])
    if (percent !== null && percent <= 100) {
      return {
        percent,
        cycles,
        minutes: time === null ? null : Math.round(time / 60),
        charging: state.trim() === 'Charging',
        normal: null
      }
    }
  }
  return null
}

async function linuxGpu(): Promise<number | null> {
  const root = '/sys/class/drm'
  const values = await Promise.all(
    (await readdir(root).catch(() => []))
      .filter((name) => /^card\d+$/.test(name))
      .map((name) => readNumber(join(root, name, 'device', 'gpu_busy_percent')))
  )
  const available = values.filter((value): value is number => value !== null && value <= 100)
  return available.length
    ? available.reduce((sum, value) => sum + value, 0) / available.length
    : null
}

export function parseMacBattery(power: string, registry: string): HardwareStatus['battery'] {
  const line = power.split('\n').find((entry) => /InternalBattery/.test(entry))
  const percent = Number(line?.match(/(\d+)%/)?.[1])
  if (!line || !Number.isFinite(percent) || percent > 100) {
    return null
  }
  const time = line.match(/(\d+):(\d{2}) remaining/)
  const cycles = Number(registry.match(/"CycleCount"\s*=\s*(\d+)/)?.[1])
  return {
    percent,
    minutes: time ? Number(time[1]) * 60 + Number(time[2]) : null,
    charging: /;\s*charging\s*;/i.test(line),
    cycles: Number.isFinite(cycles) ? cycles : null,
    normal: /"PermanentFailureStatus"\s*=\s*0\b/.test(registry) ? true : null
  }
}

let lastNetwork: { at: number; data: Map<string, { receive: number; send: number }> } | undefined
let lastBatteryAppRead = 0
let latestBatteryApps: string[] = []

async function macNetworkApps(now: number): Promise<HardwareStatus['networkApps']> {
  const output = await run(
    '/usr/bin/nettop',
    ['-P', '-L', '1', '-n', '-J', 'bytes_in,bytes_out'],
    options
  ).then(
    ({ stdout }) => stdout,
    () => ''
  )
  if (!output) {
    return undefined
  }
  const data = new Map<string, { receive: number; send: number }>()
  for (const line of output.split('\n')) {
    const row = /^(.*\.\d+),(\d+),(\d+),?$/.exec(line)
    if (!row) {
      continue
    }
    data.set(row[1], { receive: Number(row[2]), send: Number(row[3]) })
  }
  const previous = lastNetwork
  lastNetwork = { at: now, data }
  if (!previous || now <= previous.at) {
    return undefined
  }
  const seconds = (now - previous.at) / 1000
  const grouped = new Map<string, { name: string; receive: number; send: number }>()
  for (const [process, counters] of data) {
    const before = previous.data.get(process)
    if (!before) {
      continue
    }
    const name = process.replace(/\.\d+$/, '')
    const next = grouped.get(name) ?? { name, receive: 0, send: 0 }
    next.receive += Math.max(0, counters.receive - before.receive) / seconds
    next.send += Math.max(0, counters.send - before.send) / seconds
    grouped.set(name, next)
  }
  return [...grouped.values()]
    .filter(({ receive, send }) => receive + send > 0)
    .sort((a, b) => b.receive + b.send - (a.receive + a.send))
    .slice(0, 4)
}

async function macBatteryApps(now: number): Promise<string[]> {
  if (now - lastBatteryAppRead < 60_000) {
    return latestBatteryApps
  }
  lastBatteryAppRead = now
  const output = await run(
    '/usr/bin/top',
    ['-l', '2', '-s', '1', '-n', '5', '-o', 'power', '-stats', 'pid,command,power'],
    { ...options, timeout: 3000 }
  ).then(
    ({ stdout }) => stdout,
    () => ''
  )
  const final = output.split(/^PID\s+COMMAND\s+POWER\s*$/m).at(-1) ?? ''
  latestBatteryApps = [
    ...new Set(
      final.split('\n').flatMap((line) => {
        const row = /^\s*\d+\s+(.+?)\s+(\d+(?:\.\d+)?)\s*$/.exec(line)
        return row && Number(row[2]) > 0 ? [row[1]] : []
      })
    )
  ].slice(0, 4)
  return latestBatteryApps
}

async function macHardware(now: number): Promise<HardwareStatus> {
  const [power, registry, gpu, networkApps] = await Promise.all([
    run('/usr/bin/pmset', ['-g', 'batt'], options).then(
      (result) => result.stdout,
      () => ''
    ),
    run('/usr/sbin/ioreg', ['-r', '-c', 'AppleSmartBattery', '-d', '1'], options).then(
      (result) => result.stdout,
      () => ''
    ),
    run('/usr/sbin/ioreg', ['-r', '-c', 'IOAccelerator', '-d', '1'], options).then(
      (result) => result.stdout,
      () => ''
    ),
    macNetworkApps(now)
  ])
  const percents = [...gpu.matchAll(/"Device Utilization %"\s*=\s*(\d+)/g)]
    .map((match) => Number(match[1]))
    .filter((value) => value <= 100)
  const battery = parseMacBattery(power, registry)
  return {
    battery,
    batteryApps: battery ? await macBatteryApps(now) : undefined,
    networkApps,
    gpu: percents.length ? percents.reduce((sum, value) => sum + value, 0) / percents.length : null
  }
}

let lastRead = 0
let current: HardwareStatus = { battery: null, gpu: null }

export function hardwareStatus(now = Date.now()): HardwareStatus {
  if (now - lastRead >= 15_000) {
    lastRead = now
    const sample =
      process.platform === 'darwin'
        ? macHardware(now)
        : process.platform === 'linux'
          ? Promise.all([linuxBattery(), linuxGpu()]).then(([battery, gpu]) => ({ battery, gpu }))
          : Promise.resolve().then(() => {
              const value = native.batteryStatus()
              return {
                battery: value ? (JSON.parse(value) as HardwareStatus['battery']) : null,
                gpu: null
              }
            })
    void sample
      ?.then((value) => {
        current = value
      })
      .catch(() => {})
  }
  return current
}
