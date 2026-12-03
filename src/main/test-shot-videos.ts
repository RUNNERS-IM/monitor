import type { BrowserWindow } from 'electron'
import { setTimeout as pause } from 'node:timers/promises'
import type { TestShotPass } from './runners/test-shots'
import { hiddenPage } from './windows'

export async function monitorTestVideos(pass: TestShotPass, resetDemo: () => void) {
  const dark = pass.theme === 'dark'
  const background = dark
    ? 'linear-gradient(145deg,#15182f,#203e55 50%,#49395b)'
    : 'linear-gradient(145deg,#bcb6f6,#bee9ef 48%,#ffd7c7)'
  for (const name of ['quit', 'popup'] as const) {
    resetDemo()
    const popup = name === 'popup'
    const window = hiddenPage('panel', 'video-shot=1', popup ? 863 : 920, popup ? 650 : 500)
    const run = (code: string) => window.webContents.executeJavaScript(code)
    try {
      await waitForPanel(window)
      await window.webContents.insertCSS(`
        html, body { background: ${background} !important; }
        main.panel { width: 300px; margin: ${popup ? 35 : 18}px auto 0; border-radius: 14px;
          background: ${dark ? '#27282e' : '#eeeff2'}; box-shadow: 0 12px 30px #0004;
          transition: opacity .18s ease, transform .18s ease; }
        main.panel[data-shot-closed] { opacity: 0; transform: translateY(-8px); }
      `)
      const memory = "document.querySelector('.summary-row:has(.lucide-memory-stick)')"
      if (!(await run(`Boolean(${memory})`))) {
        throw new Error('예시 메모리 줄이 없습니다')
      }
      await run(`${memory}.click()`)
      if (popup) {
        await run(`(() => {
          const panel = document.querySelector('main.panel')
          panel.dataset.shotClosed = ''
          const bar = document.createElement('button')
          bar.type = 'button'
          bar.id = 'test-shot-menu-number'
          bar.textContent = document.querySelector('.summary-row:has(.lucide-memory-stick)')?.innerText.match(/\\d+%/)?.[0] || '86%'
          bar.style.cssText = 'position:fixed;top:5px;left:calc(50% + 70px);border:0;border-radius:6px;padding:2px 8px;font:600 12px system-ui'
          bar.onclick = () => panel.toggleAttribute('data-shot-closed')
          document.body.append(bar)
        })()`)
      } else if (!(await run("Boolean(document.querySelector('.legend .row-button'))"))) {
        throw new Error('예시 앱 끄기 단추가 없습니다')
      }

      await pass.video(window, name, {
        durationMs: 4000,
        posterMs: popup ? 2100 : 600,
        async play(signal) {
          const tick = (ms: number) => pause(ms, undefined, { signal })
          try {
            await tick(700)
            if (popup) {
              await run("document.getElementById('test-shot-menu-number').click()")
              await tick(2350)
              await run("document.getElementById('test-shot-menu-number').click()")
            } else {
              await run("document.querySelector('.legend .row-button').click()")
            }
          } catch (error) {
            if (!signal.aborted) {
              throw error
            }
          }
        }
      })
    } catch (error) {
      pass.fail('video', name, error instanceof Error ? error.message : String(error))
    } finally {
      window.destroy()
    }
  }
}

async function waitForPanel(window: BrowserWindow) {
  for (let i = 0; i < 30; i++) {
    const ready = await window.webContents
      .executeJavaScript(
        "Boolean(document.querySelector('.summary-row:has(.lucide-memory-stick)'))"
      )
      .catch(() => false)
    if (ready) {
      return
    }
    await pause(150)
  }
  throw new Error('숨긴 패널을 열지 못했습니다')
}
