import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ProxySettingsInput } from '../../electron/proxy-types'

const mocks = vi.hoisted(() => ({
  userData: '',
  resolveProxy: vi.fn(async () => 'DIRECT'),
  available: vi.fn(() => true),
  backend: vi.fn<() => string | undefined>(() => 'gnome_libsecret'),
  encrypt: vi.fn((_: string) => Buffer.from('simulated-ciphertext')),
  decrypt: vi.fn((_: Buffer) => 'private-password'),
}))

vi.mock('electron', () => ({
  app: { getPath: () => mocks.userData },
  session: { defaultSession: { resolveProxy: mocks.resolveProxy } },
  safeStorage: {
    isEncryptionAvailable: mocks.available,
    getSelectedStorageBackend: mocks.backend,
    encryptString: mocks.encrypt,
    decryptString: mocks.decrypt,
  },
}))

const settings = () => import('../../electron/lib/proxy-settings')
const custom: ProxySettingsInput = {
  mode: 'custom',
  custom: { protocol: 'http', host: 'proxy.test', port: 3210, username: 'tester' },
}
const target = 'https://example.test/v1/models'
const proxyHost = (agent: unknown) => (agent as { proxy?: URL } | undefined)?.proxy?.host

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  mocks.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'svf-proxy-test-'))
  mocks.resolveProxy.mockResolvedValue('DIRECT')
  mocks.available.mockReturnValue(true)
  mocks.backend.mockReturnValue('gnome_libsecret')
  for (const key of [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'npm_config_proxy',
    'npm_config_http_proxy',
    'npm_config_https_proxy',
    'npm_config_no_proxy',
  ]) {
    vi.stubEnv(key, '')
    vi.stubEnv(key.toLowerCase(), '')
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(mocks.userData, { recursive: true, force: true })
})

describe('application proxy policy', () => {
  it('defaults to direct and ignores proxy environment in direct mode', async () => {
    vi.stubEnv('HTTPS_PROXY', 'http://environment.test:3128')
    const api = await settings()
    expect(api.getProxySettings()).toEqual({ mode: 'direct' })
    expect(await api.getRequestProxyAgent(target)).toBeUndefined()
    expect(mocks.resolveProxy).not.toHaveBeenCalled()
  })

  it('tests a custom configuration without saving it and bypasses local providers', async () => {
    const api = await settings()
    const resolve = api.createProxyTestResolver(custom)
    expect(proxyHost(await resolve(target))).toBe('proxy.test:3210')
    expect(await resolve('http://localhost:11434/v1/models')).toBeUndefined()
    expect(await resolve('http://127.0.0.42/v1/models')).toBeUndefined()
    expect(await resolve('http://[::1]:1234/v1/models')).toBeUndefined()
    expect(await resolve('http://[::ffff:127.0.0.1]:1234/v1/models')).toBeUndefined()
    expect(api.getProxySettings().mode).toBe('direct')
    expect(fs.existsSync(path.join(mocks.userData, 'proxy-settings.json'))).toBe(false)
  })

  it('uses the OS resolver without DNS environment overrides and does not fall back to DIRECT', async () => {
    const api = await settings()
    expect(api.setProxySettings({ mode: 'system' }).ok).toBe(true)
    mocks.resolveProxy.mockResolvedValue('PROXY os-proxy.test:8118; DIRECT')
    expect(proxyHost(await api.getRequestProxyAgent('wss://example.test/socket?token=a'))).toBe(
      'os-proxy.test:8118',
    )
    expect(mocks.resolveProxy).toHaveBeenCalledWith('https://example.test')
    mocks.resolveProxy.mockResolvedValue('SOCKS5 os-proxy.test:8118; DIRECT')
    await expect(api.getRequestProxyAgent(target)).rejects.toMatchObject({
      code: 'proxy-unreachable',
    })
  })

  it.runIf(process.platform === 'linux')(
    'uses Linux env for HTTPS and WSS and respects NO_PROXY',
    async () => {
      vi.stubEnv('HTTPS_PROXY', 'http://environment.test:3128')
      vi.stubEnv('NO_PROXY', '.excluded.test')
      const api = await settings()
      api.setProxySettings({ mode: 'system' })
      expect(proxyHost(await api.getRequestProxyAgent('wss://example.test/socket'))).toBe(
        'environment.test:3128',
      )
      expect(await api.getRequestProxyAgent('wss://service.excluded.test/socket')).toBeUndefined()
      expect(mocks.resolveProxy).not.toHaveBeenCalled()
    },
  )

  it('returns no password to renderer and clears it when proxy identity changes', async () => {
    const api = await settings()
    const input = { ...custom, custom: { ...custom.custom!, password: 'private-password' } }
    expect(api.setProxySettings(input)).toMatchObject({
      ok: true,
      settings: { custom: { hasPassword: true } },
    })
    const file = fs.readFileSync(path.join(mocks.userData, 'proxy-settings.json'), 'utf8')
    expect(file).not.toContain('private-password')
    expect(api.getProxySettings().custom).not.toHaveProperty('encryptedPassword')
    expect(api.getProxySettings().custom).not.toHaveProperty('password')
    expect(api.setProxySettings(custom)).toMatchObject({
      settings: { custom: { hasPassword: true } },
    })
    expect(
      api.setProxySettings({ ...custom, custom: { ...custom.custom!, host: 'next.test' } }),
    ).toMatchObject({ settings: { custom: { hasPassword: false } } })
  })

  it.runIf(process.platform === 'linux')(
    'rejects Chromium’s hardcoded-key fallback with old Electron',
    async () => {
      mocks.backend.mockReturnValue(undefined)
      mocks.encrypt.mockReturnValueOnce(Buffer.from('v10insecure'))
      mocks.encrypt.mockReturnValueOnce(Buffer.from('v11keyring-encrypted'))
      const api = await settings()
      const input = { ...custom, custom: { ...custom.custom!, password: 'secret' } }
      expect(api.setProxySettings(input)).toEqual({
        ok: false,
        error: 'secure-storage-unavailable',
      })
      expect(api.setProxySettings(input)).toMatchObject({
        ok: true,
        settings: { custom: { hasPassword: true } },
      })
    },
  )

  it('refuses invalid settings or storage that cannot protect credentials', async () => {
    const api = await settings()
    expect(
      api.setProxySettings({ ...custom, custom: { ...custom.custom!, host: '[::1]:80' } }),
    ).toEqual({ ok: false, error: 'invalid-settings' })
    expect(
      api.setProxySettings({ ...custom, custom: { ...custom.custom!, host: 'example.test/a' } }),
    ).toEqual({ ok: false, error: 'invalid-settings' })
    mocks.available.mockReturnValue(false)
    expect(
      api.setProxySettings({ ...custom, custom: { ...custom.custom!, password: 'password' } }),
    ).toEqual({ ok: false, error: 'secure-storage-unavailable' })
    expect(api.getProxySettings().mode).toBe('direct')
  })
})
