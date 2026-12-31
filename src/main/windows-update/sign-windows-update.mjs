import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const [implementation, output, publicKeysFile, app, version, channel, arch] = process.argv.slice(2)
const privateKey = process.env.RUNNERS_UPDATE_SIGNING_KEY
if (
  !privateKey ||
  !implementation ||
  !output ||
  !publicKeysFile ||
  !app ||
  !version ||
  channel !== 'stable' ||
  arch !== 'x64'
) {
  throw new Error('윈도 업데이트 서명 설정이 비어 있거나 출시 대상이 맞지 않습니다.')
}

const publicKeys = JSON.parse(readFileSync(publicKeysFile, 'utf8'))
if (
  !Array.isArray(publicKeys) ||
  publicKeys.length === 0 ||
  publicKeys.some((key) => typeof key !== 'string' || !key.trim())
) {
  throw new Error('앱에 내장할 윈도 업데이트 공개 키를 먼저 등록해 주세요.')
}

const files = readdirSync(output).filter((name) => name.endsWith('-setup.exe'))
if (files.length !== 1) {
  throw new Error('서명할 윈도 설치 파일이 정확히 하나 있어야 합니다.')
}

const [installer] = files
const manifestFile = join(output, 'latest.yml')
const manifest = readFileSync(manifestFile, 'utf8')
const { signWindowsUpdate, windowsInstallerHash } = await import(
  pathToFileURL(resolve(implementation)).href
)
const sha512 = windowsInstallerHash(join(output, installer))
const versionLine = manifest.match(/^version: ['"]?([\w.+-]+)['"]?\s*$/m)
const pathLine = manifest.match(/^path: ([-\w.]+)\s*$/m)
const hashLine = manifest.match(/^sha512: ([A-Za-z0-9+/=]+)\s*$/m)
if (
  versionLine?.[1] !== version ||
  pathLine?.[1] !== installer ||
  hashLine?.[1] !== sha512 ||
  /^runnersWindowsSignature:/m.test(manifest)
) {
  throw new Error('윈도 업데이트 목록과 설치 파일이 일치하지 않거나 이미 서명돼 있습니다.')
}

const signature = signWindowsUpdate({ app, version, channel, arch, sha512 }, privateKey, publicKeys)
writeFileSync(manifestFile, `${manifest.trimEnd()}\nrunnersWindowsSignature: ${signature}\n`)
