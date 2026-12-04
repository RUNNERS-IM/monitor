import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { closeSync, openSync, readSync } from 'node:fs'

export type WindowsUpdateIdentity = Readonly<{
  app: string
  version: string
  channel: string
  arch: 'x64' | 'arm64'
}>

export type WindowsUpdateClaim = WindowsUpdateIdentity & Readonly<{ sha512: string }>

function decodeBase64(value: unknown, size: number): Buffer {
  if (typeof value !== 'string' || value.length !== Math.ceil(size / 3) * 4) {
    throw new Error('업데이트 서명 자료 형식이 올바르지 않습니다.')
  }
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length !== size || bytes.toString('base64') !== value) {
    throw new Error('업데이트 서명 자료 형식이 올바르지 않습니다.')
  }
  return bytes
}

function message(claim: WindowsUpdateClaim): Buffer {
  decodeBase64(claim.sha512, 64)
  return Buffer.from(
    JSON.stringify([
      'runners-windows-update-v1',
      claim.app,
      claim.version,
      claim.channel,
      'win32',
      claim.arch,
      claim.sha512
    ]),
    'utf8'
  )
}

export function windowsInstallerHash(file: string): string {
  const hash = createHash('sha512')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  const descriptor = openSync(file, 'r')
  try {
    for (let read = readSync(descriptor, buffer); read > 0; read = readSync(descriptor, buffer)) {
      hash.update(buffer.subarray(0, read))
    }
    return hash.digest('base64')
  } finally {
    closeSync(descriptor)
  }
}

export function signWindowsUpdate(
  claim: WindowsUpdateClaim,
  privateKeyPem: string,
  expectedPublicKeys: readonly string[]
): string {
  const privateKey = createPrivateKey(privateKeyPem)
  const signingPublicKey = createPublicKey(privateKey)
  if (
    privateKey.asymmetricKeyType !== 'ed25519' ||
    !expectedPublicKeys.some((pem) => signingPublicKey.equals(createPublicKey(pem)))
  ) {
    throw new Error('윈도 업데이트 서명 키가 앱에 넣을 공개 키와 일치하지 않습니다.')
  }
  return sign(null, message(claim), privateKey).toString('base64')
}

export function verifyWindowsUpdateClaim(
  claim: WindowsUpdateClaim,
  signature: unknown,
  publicKeys: readonly string[]
): void {
  const bytes = decodeBase64(signature, 64)
  const signed = message(claim)
  const accepted = publicKeys.some((pem) => {
    const key = createPublicKey(pem)
    return key.asymmetricKeyType === 'ed25519' && verify(null, signed, key, bytes)
  })
  if (!accepted) {
    throw new Error('윈도 업데이트 서명을 확인하지 못했습니다.')
  }
}

export function verifyWindowsInstaller(file: string, claim: WindowsUpdateClaim): void {
  if (windowsInstallerHash(file) !== claim.sha512) {
    throw new Error('윈도 업데이트 설치 파일이 서명한 파일과 다릅니다.')
  }
}
