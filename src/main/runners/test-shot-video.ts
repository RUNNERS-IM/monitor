import { execFile } from 'node:child_process'
import { mkdtemp, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

const encode = promisify(execFile)
const fps = 30
const maxBytes = 1_000_000

export type VideoFrame = {
  getSize: () => { width: number; height: number }
  toBitmap: () => Buffer
  toPNG: () => Buffer | Uint8Array
}

export type VideoScene = {
  durationMs: number
  /** 장면 동작은 취소 신호를 받으면 끝낸다. */
  play: (signal: AbortSignal) => Promise<void>
  posterMs?: number
}

export async function captureShotVideo(
  dir: string,
  stem: string,
  capture: () => Promise<VideoFrame>,
  scene: VideoScene
) {
  const { durationMs, posterMs = durationMs, play } = scene
  if (!Number.isFinite(durationMs) || durationMs < 3000 || durationMs > 5000) {
    throw new Error('영상 길이는 3~5초여야 합니다')
  }
  const temporary = await mkdtemp(join(dir, '.video-'))
  const raw = join(temporary, 'frames.bgra')
  const poster = join(temporary, 'poster.png')
  const controller = new AbortController()
  const files = { webm: `${stem}.webm`, mp4: `${stem}.mp4`, poster: `${stem}.webp` }
  const published: string[] = []
  try {
    try {
      await encode('ffmpeg', ['-version'], { timeout: 5000 })
    } catch {
      throw new Error('ffmpeg를 실행할 수 없습니다')
    }

    const stream = await open(raw, 'w')
    const frameCount = Math.round((durationMs * fps) / 1000)
    const posterIndex = Math.min(frameCount - 1, Math.max(0, Math.round((posterMs * fps) / 1000)))
    let first: Buffer | undefined
    let width = 0
    let height = 0
    let changed = false
    let playError: unknown
    const start = performance.now()
    const playing = Promise.resolve()
      .then(() => play(controller.signal))
      .catch((error: unknown) => {
        playError = error
      })
    try {
      for (let index = 0; index < frameCount; index += 1) {
        const remaining = start + (index * 1000) / fps - performance.now()
        if (remaining > 0) {
          await wait(remaining)
        }
        if (playError) {
          throw playError
        }
        const frame = await capture()
        const size = frame.getSize()
        const pixels = frame.toBitmap()
        if (!first) {
          width = size.width
          height = size.height
          first = pixels
        }
        if (
          !width ||
          !height ||
          width !== size.width ||
          height !== size.height ||
          pixels.length !== width * height * 4
        ) {
          throw new Error('영상 도중 화면 크기가 달라졌거나 프레임이 비었습니다')
        }
        if (!pixels.some((value, offset) => offset % 4 !== 3 && value > 0)) {
          throw new Error('검은 프레임이 찍혔습니다')
        }
        changed ||= !first.equals(pixels)
        await stream.writeFile(pixels)
        if (index === posterIndex) {
          await writeFile(poster, frame.toPNG())
        }
      }
    } finally {
      controller.abort()
      await stream.close()
      await playing
    }
    if (playError) {
      throw playError
    }
    if (!changed) {
      throw new Error('모든 프레임이 같습니다')
    }

    const input = [
      '-f',
      'rawvideo',
      '-pixel_format',
      'bgra',
      '-video_size',
      `${width}x${height}`,
      '-framerate',
      String(fps),
      '-i',
      raw,
      '-an',
      '-vf',
      'pad=ceil(iw/2)*2:ceil(ih/2)*2',
      '-pix_fmt',
      'yuv420p',
      '-threads',
      '2'
    ]
    const run = (args: string[]) =>
      encode('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 90_000 })
    const bitrate = Math.floor(7200 / (durationMs / 1000))
    for (const [filename, codec] of [
      [files.webm, ['-c:v', 'libvpx-vp9', '-deadline', 'good', '-cpu-used', '4']],
      [files.mp4, ['-c:v', 'libx264', '-preset', 'fast', '-movflags', '+faststart']]
    ] as const) {
      const output = join(temporary, filename)
      const encodeVideo = (rate: number) =>
        run([
          ...input,
          ...codec,
          '-b:v',
          `${rate}k`,
          '-maxrate',
          `${rate}k`,
          '-bufsize',
          `${rate}k`,
          output
        ])
      await encodeVideo(bitrate)
      const bytes = (await stat(output)).size
      if (bytes > maxBytes) {
        await encodeVideo(Math.max(200, Math.floor((bitrate * maxBytes * 0.8) / bytes)))
      }
      if ((await stat(output)).size > maxBytes) {
        throw new Error('영상 파일이 1MB를 넘었습니다')
      }
    }
    const cover = join(temporary, files.poster)
    try {
      await encode('cwebp', ['-quiet', poster, '-o', cover], { timeout: 15_000 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error
      }
      await run(['-i', poster, '-frames:v', '1', '-c:v', 'libwebp', cover])
    }
    for (const filename of Object.values(files)) {
      const destination = join(dir, filename)
      await rename(join(temporary, filename), destination)
      published.push(destination)
    }
    return {
      ...files,
      durationMs: (frameCount * 1000) / fps,
      width: width + (width % 2),
      height: height + (height % 2)
    }
  } catch (error) {
    await Promise.all(published.map((file) => rm(file, { force: true })))
    throw error
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}
