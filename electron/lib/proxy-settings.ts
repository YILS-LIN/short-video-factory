import { app, safeStorage, session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { Agent, ClientRequest } from 'node:http'
import { rootCertificates } from 'node:tls'
import { HttpsProxyAgent } from 'https-proxy-agent'
import type {
  CustomProxyEndpoint,
  ProxyActionResult,
  ProxyErrorCode,
  ProxyMode,
  ProxySettings,
} from '../proxy-types'

export type ProxyAgentResolver = (
  target: string,
  signal?: AbortSignal,
) => Promise<Agent | undefined>

interface StoredSettings {
  mode: ProxyMode
  custom?: CustomProxyEndpoint & { encryptedPassword?: string }
}

export class ProxyConfigError extends Error {
  constructor(readonly code: ProxyErrorCode) {
    super(code)
  }
}

let current: StoredSettings | undefined
const filename = () => path.join(app.getPath('userData'), 'proxy-settings.json')

function normalizeEndpoint(input: unknown): CustomProxyEndpoint {
  if (!input || typeof input !== 'object') throw new ProxyConfigError('invalid-settings')
  const { protocol, host, port, username } = input as Record<string, unknown>
  if (
    (protocol !== 'http' && protocol !== 'https') ||
    typeof host !== 'string' ||
    !host.trim() ||
    host.length > 253 ||
    /[\s/@?#%\\]/u.test(host.trim()) ||
    typeof port !== 'number' ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (username !== undefined &&
      (typeof username !== 'string' || username.length > 256 || /[:\x00-\x1f\x7f]/u.test(username)))
  )
    throw new ProxyConfigError('invalid-settings')

  let normalized: string
  try {
    const address = host.trim()
    if (address.includes(':') && !address.startsWith('[') && address.split(':').length <= 2) {
      throw new Error('Port must be entered separately.')
    }
    if (address.startsWith('[') && !address.endsWith(']')) throw new Error()
    const authority = address.includes(':') && !address.startsWith('[') ? `[${address}]` : address
    const url = new URL(`${protocol}://${authority}`)
    if (url.pathname !== '/' || url.port || url.username || url.password) throw new Error()
    normalized = url.hostname
  } catch {
    throw new ProxyConfigError('invalid-settings')
  }
  return {
    protocol,
    host: normalized,
    port,
    username: (username as string | undefined)?.trim() || undefined,
  }
}

function readStored(): StoredSettings {
  if (current) return current
  let raw: StoredSettings
  try {
    raw = JSON.parse(fs.readFileSync(filename(), 'utf8'))
    if (!raw || !['direct', 'system', 'custom'].includes(raw.mode)) throw new Error()
    const custom = raw.custom && {
      ...normalizeEndpoint(raw.custom),
      encryptedPassword:
        typeof raw.custom.encryptedPassword === 'string' ? raw.custom.encryptedPassword : undefined,
    }
    if (raw.mode === 'custom' && !custom) throw new Error()
    return (current = { mode: raw.mode, custom })
  } catch {
    return (current = { mode: 'direct' })
  }
}

function publicSettings(settings: StoredSettings): ProxySettings {
  const { custom } = settings
  if (!custom) return { mode: settings.mode }
  const { encryptedPassword, ...endpoint } = custom
  return { mode: settings.mode, custom: { ...endpoint, hasPassword: Boolean(encryptedPassword) } }
}

export function getProxySettings(): ProxySettings {
  return publicSettings(readStored())
}

function hasSecureStorage(ciphertext?: Buffer) {
  if (!safeStorage.isEncryptionAvailable()) return false
  if (process.platform !== 'linux') return true
  const backend = (
    safeStorage as typeof safeStorage & { getSelectedStorageBackend?: () => string }
  ).getSelectedStorageBackend?.()
  if (backend) return backend !== 'basic_text' && backend !== 'unknown'
  // Electron 22 lacks getSelectedStorageBackend. Chromium 108's v11 format
  // uses the desktop keyring; its v10 fallback uses a hardcoded password.
  return !ciphertext || ciphertext.subarray(0, 3).toString('ascii') === 'v11'
}

function normalizeInput(input: unknown) {
  if (!input || typeof input !== 'object') throw new ProxyConfigError('invalid-settings')
  const { mode, custom } = input as { mode?: unknown; custom?: unknown }
  const old = readStored().custom
  if (mode === 'direct' || mode === 'system')
    return { settings: { mode, custom: old } as StoredSettings }
  if (mode !== 'custom') throw new ProxyConfigError('invalid-settings')
  const endpoint = normalizeEndpoint(custom)
  const password = (custom as { password?: unknown }).password
  if (
    password !== undefined &&
    (typeof password !== 'string' || password.length > 4096 || (password && !endpoint.username))
  ) {
    throw new ProxyConfigError('invalid-settings')
  }
  const sameEndpoint =
    old &&
    old.host === endpoint.host &&
    old.port === endpoint.port &&
    old.protocol === endpoint.protocol &&
    old.username === endpoint.username
  const encryptedPassword =
    sameEndpoint && password === undefined ? old.encryptedPassword : undefined
  return {
    settings: { mode, custom: { ...endpoint, encryptedPassword } } as StoredSettings,
    password: password as string | undefined,
  }
}

export function setProxySettings(input: unknown): ProxyActionResult {
  let tempFile: string | undefined
  try {
    const { settings, password } = normalizeInput(input)
    if (settings.mode === 'custom' && settings.custom && password) {
      if (!hasSecureStorage()) throw new ProxyConfigError('secure-storage-unavailable')
      try {
        const encrypted = safeStorage.encryptString(password)
        if (!hasSecureStorage(encrypted)) throw new Error()
        settings.custom.encryptedPassword = encrypted.toString('base64')
      } catch {
        throw new ProxyConfigError('secure-storage-unavailable')
      }
    }

    const file = filename()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    tempFile = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tempFile, JSON.stringify(settings), { mode: 0o600 })
    fs.renameSync(tempFile, file)
    current = settings
    return { ok: true, settings: publicSettings(settings) }
  } catch (error) {
    if (tempFile)
      try {
        fs.unlinkSync(tempFile)
      } catch {
        /* not written */
      }
    return {
      ok: false,
      error: error instanceof ProxyConfigError ? error.code : 'settings-save-failed',
    }
  }
}

export function isLoopbackProxyTarget(host: string): boolean {
  const target = host
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^\[|\]$/g, '')
  return (
    target === 'localhost' ||
    target.endsWith('.localhost') ||
    (target.startsWith('127.') && /^127(?:\.\d{1,3}){3}$/.test(target)) ||
    target === '::1' ||
    /^::ffff:7f[0-9a-f]{2}:/i.test(target)
  )
}

function checkedProxyUrl(value: string): URL {
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`)
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      !url.hostname ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new Error()
    return url
  } catch {
    throw new ProxyConfigError('proxy-unreachable')
  }
}

function customProxyUrl(custom: NonNullable<StoredSettings['custom']>, password?: string): URL {
  const url = new URL(`${custom.protocol}://${custom.host}:${custom.port}`)
  if (custom.username) url.username = custom.username
  if (password !== undefined) {
    url.password = password
  } else if (custom.encryptedPassword) {
    try {
      const encrypted = Buffer.from(custom.encryptedPassword, 'base64')
      if (!hasSecureStorage(encrypted)) throw new Error()
      url.password = safeStorage.decryptString(encrypted)
    } catch {
      throw new ProxyConfigError('secure-storage-unavailable')
    }
  }
  return url
}

const environmentNames = ['https_proxy', 'http_proxy', 'all_proxy']
const getEnvironmentValue = (name: string) =>
  process.env[name] || process.env[name.toUpperCase()] || ''

function excludesProxy(target: URL, list: string): boolean {
  const host = target.hostname.toLowerCase().replace(/\.$/, '')
  const port = target.port || (target.protocol === 'https:' ? '443' : '80')
  return list
    .toLowerCase()
    .split(/[,\s]+/)
    .some((entry) => {
      if (!entry) return false
      if (entry === '*') return true
      const withPort = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(entry)
      if (withPort && String(Number(withPort[2])) !== port) return false
      const rule = (withPort?.[1] ?? entry).replace(/\.$/, '')
      if (rule.startsWith('*.')) return host.endsWith(rule.slice(1))
      if (rule.startsWith('.')) return host === rule.slice(1) || host.endsWith(rule)
      return host === rule
    })
}

async function resolveSystemProxy(origin: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(6000)
  let abort: (() => void) | undefined
  try {
    return await Promise.race([
      session.defaultSession.resolveProxy(origin),
      new Promise<never>((_, reject) => {
        abort = () =>
          reject(signal?.aborted ? signal.reason : new ProxyConfigError('proxy-unreachable'))
        signal?.addEventListener('abort', abort, { once: true })
        timeout.addEventListener('abort', abort, { once: true })
        if (signal?.aborted) abort()
      }),
    ])
  } finally {
    if (abort) {
      signal?.removeEventListener('abort', abort)
      timeout.removeEventListener('abort', abort)
    }
  }
}

async function resolveProxyUrl(
  target: URL,
  settings: StoredSettings,
  password?: string,
  signal?: AbortSignal,
): Promise<URL | undefined> {
  signal?.throwIfAborted()
  if (isLoopbackProxyTarget(target.hostname) || settings.mode === 'direct') return
  if (settings.mode === 'custom') {
    if (!settings.custom) throw new ProxyConfigError('invalid-settings')
    return customProxyUrl(settings.custom, password)
  }

  const httpTarget = new URL(target.href)
  if (httpTarget.protocol === 'wss:') httpTarget.protocol = 'https:'
  if (httpTarget.protocol === 'ws:') httpTarget.protocol = 'http:'
  if (process.platform === 'linux' && environmentNames.some(getEnvironmentValue)) {
    if (excludesProxy(httpTarget, getEnvironmentValue('no_proxy'))) return
    const proxy =
      httpTarget.protocol === 'https:'
        ? getEnvironmentValue('https_proxy') ||
          getEnvironmentValue('all_proxy') ||
          getEnvironmentValue('http_proxy')
        : getEnvironmentValue('http_proxy') || getEnvironmentValue('all_proxy')
    return proxy ? checkedProxyUrl(proxy) : undefined
  }

  // Use only the first system/PAC route; a failed chosen proxy must not fall back to DIRECT.
  // Resolve only the origin so a PAC resolver never gets provider query credentials.
  const route = (await resolveSystemProxy(httpTarget.origin, signal)).split(';')[0]?.trim()
  signal?.throwIfAborted()
  if (!route || route === 'DIRECT') return
  const match = /^(PROXY|HTTP|HTTPS)\s+([^\s]+)$/i.exec(route)
  if (!match) throw new ProxyConfigError('proxy-unreachable')
  return checkedProxyUrl(`${match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'}://${match[2]}`)
}

function explicitTrustRoots(): string[] | undefined {
  const file = process.env.NODE_EXTRA_CA_CERTS
  if (!file) return
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error()
    const extra = fs.readFileSync(file, 'utf8')
    if (!extra.includes('-----BEGIN CERTIFICATE-----')) throw new Error()
    return [...rootCertificates, extra]
  } catch {
    throw new ProxyConfigError('tls-error')
  }
}

class TrustedProxyAgent extends HttpsProxyAgent<string> {
  constructor(
    proxy: URL,
    private readonly roots?: string[],
  ) {
    const clean = new URL(proxy.href)
    const authorization =
      clean.username || clean.password
        ? `Basic ${Buffer.from(`${decodeURIComponent(clean.username)}:${decodeURIComponent(clean.password)}`).toString('base64')}`
        : undefined
    clean.username = ''
    clean.password = ''
    // Supply credentials as headers, not in the URL (the agent's debug output prints that URL).
    super(clean, {
      ...(clean.protocol === 'https:' && roots ? { ca: roots } : {}),
      ...(authorization ? { headers: () => ({ 'Proxy-Authorization': authorization }) } : {}),
    })
  }

  connect(req: ClientRequest, options: Parameters<HttpsProxyAgent<string>['connect']>[1]) {
    // Older Electron's embedded Node can ignore NODE_EXTRA_CA_CERTS. Append the
    // explicitly configured CA bundle without weakening normal certificate checks.
    return super.connect(
      req,
      options.secureEndpoint && this.roots && !options.ca
        ? { ...options, ca: this.roots }
        : options,
    )
  }
}

async function agentFor(
  target: string,
  settings: StoredSettings,
  password?: string,
  signal?: AbortSignal,
) {
  const proxy = await resolveProxyUrl(new URL(target), settings, password, signal)
  return proxy ? new TrustedProxyAgent(proxy, explicitTrustRoots()) : undefined
}

export function getRequestProxyAgent(
  target: string,
  signal?: AbortSignal,
): Promise<Agent | undefined> {
  return agentFor(target, readStored(), undefined, signal)
}

export function createProxyTestResolver(input: unknown): ProxyAgentResolver {
  const { settings, password } = normalizeInput(input)
  return (target, signal) => agentFor(target, settings, password, signal)
}

export function classifyProxyError(error: unknown): ProxyErrorCode {
  if (error instanceof ProxyConfigError) return error.code
  const detail = error as {
    code?: string
    response?: { status?: number }
    cause?: { code?: string }
    message?: string
  }
  if (detail?.response?.status === 407 || /\b407\b/.test(detail?.message ?? '')) return 'proxy-auth'
  if (/CERT|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/.test(detail?.cause?.code ?? detail?.code ?? ''))
    return 'tls-error'
  if (detail?.response?.status) return 'upstream-error'
  return 'proxy-unreachable'
}

export function describeProxyFailure(error: unknown): string | undefined {
  const status = classifyProxyError(error)
  if (status === 'proxy-auth') return 'The proxy rejected authentication (HTTP 407).'
  if (status === 'tls-error') return 'The TLS certificate for the connection could not be verified.'
  if (status === 'secure-storage-unavailable')
    return 'The saved proxy credential cannot be read securely.'
  if (error instanceof ProxyConfigError && status === 'proxy-unreachable') {
    return 'The configured proxy could not be resolved or is not supported.'
  }
}
