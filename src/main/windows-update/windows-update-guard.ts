import { verifyWindowsInstaller, verifyWindowsUpdateClaim } from './windows-update-signature'
import type { WindowsUpdateClaim } from './windows-update-signature'

type UpdateEvent = { version: string; downloadedFile: string }
type DownloadTask = {
  fileExtension: string
  fileInfo: { info: { sha512: string } }
  downloadUpdateOptions: {
    updateInfoAndProvider: { info: { version: string; runnersWindowsSignature?: unknown } }
  }
  task: (
    file: string,
    options: unknown,
    packageFile: string | null,
    cleanup: () => Promise<unknown>
  ) => Promise<unknown>
}

type NsisHooks = {
  disableWebInstaller: boolean
  verifyUpdateCodeSignature: (publisherNames: string[], file: string) => Promise<string | null>
  executeDownload: (options: DownloadTask) => Promise<unknown>
  dispatchUpdateDownloaded: (event: UpdateEvent) => void
  installerPath: string | null
  downloadedUpdateHelper: { packageFile?: string | null } | null
  doInstall: (options: unknown) => boolean
  dispatchError: (error: Error) => void
}

function invalidSignature(): Error {
  return Object.assign(new Error('윈도 업데이트 설치 파일의 서명을 확인하지 못했습니다.'), {
    code: 'ERR_UPDATER_INVALID_SIGNATURE'
  })
}

const guarded = new WeakSet<object>()

export function guardWindowsUpdater(
  updater: object,
  options: {
    app: string
    channel: string
    arch: string
    publicKeys: readonly string[]
  }
): void {
  if (guarded.has(updater)) {
    return
  }
  const hooks = updater as NsisHooks
  const { app, arch, channel, publicKeys } = options
  const executeDownload = hooks.executeDownload.bind(hooks)
  const dispatchDownloaded = hooks.dispatchUpdateDownloaded.bind(hooks)
  const doInstall = hooks.doInstall.bind(hooks)
  let pending: WindowsUpdateClaim | undefined
  let verified: { file: string; claim: WindowsUpdateClaim } | undefined

  hooks.disableWebInstaller = true
  hooks.verifyUpdateCodeSignature = async (_publishers, file) => {
    try {
      if (!pending) {
        throw invalidSignature()
      }
      verifyWindowsInstaller(file, pending)
      return null
    } catch {
      return invalidSignature().message
    }
  }

  hooks.executeDownload = async (download) => {
    verified = undefined
    const metadata = download.downloadUpdateOptions.updateInfoAndProvider.info
    if (download.fileExtension !== 'exe' || (arch !== 'x64' && arch !== 'arm64')) {
      throw invalidSignature()
    }
    const claim: WindowsUpdateClaim = {
      app,
      arch,
      channel,
      version: metadata.version,
      sha512: download.fileInfo.info.sha512
    }
    try {
      verifyWindowsUpdateClaim(claim, metadata.runnersWindowsSignature, publicKeys)
    } catch {
      throw invalidSignature()
    }

    pending = claim
    try {
      return await executeDownload({
        ...download,
        task: async (file, settings, packageFile, cleanup) => {
          if (packageFile) {
            throw invalidSignature()
          }
          const result = await download.task(file, settings, packageFile, cleanup)
          // publisherName이 없는 설치판은 electron-updater가 이 훅을 부르지 않는다.
          if (await hooks.verifyUpdateCodeSignature([], file)) {
            await cleanup()
            throw invalidSignature()
          }
          return result
        }
      })
    } catch (error) {
      verified = undefined
      throw error
    } finally {
      pending = undefined
    }
  }

  hooks.dispatchUpdateDownloaded = (event) => {
    const claim = pending
    try {
      // 캐시에서 재사용하는 파일은 다운로드 작업을 거치지 않는다.
      if (!claim || event.version !== claim.version || hooks.downloadedUpdateHelper?.packageFile) {
        throw invalidSignature()
      }
      verifyWindowsInstaller(event.downloadedFile, claim)
    } catch {
      throw invalidSignature()
    }
    verified = { file: event.downloadedFile, claim }
    dispatchDownloaded(event)
  }

  hooks.doInstall = (settings) => {
    try {
      // 지금 설치와 앱 종료 때 설치가 모두 이 함수로 들어온다.
      if (
        !verified ||
        verified.file !== hooks.installerPath ||
        hooks.downloadedUpdateHelper?.packageFile
      ) {
        throw invalidSignature()
      }
      verifyWindowsInstaller(verified.file, verified.claim)
    } catch {
      hooks.dispatchError(invalidSignature())
      return false
    }
    return doInstall(settings)
  }
  guarded.add(updater)
}
