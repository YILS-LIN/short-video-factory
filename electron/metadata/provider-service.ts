import axios from 'axios'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { canonicalizeEx } from 'json-canonicalize'
import { satisfies } from 'semver'
import { FileMetadataCache } from './cache'
import { ProviderPayloadSchema, type ProviderIcon, type ProviderPayload } from './provider-schema'
import { verifyMetadataEnvelope } from './signature'
import type { MetadataBuildConfig, MetadataCacheRecord, MetadataClientContext } from './types'

const REFRESH_INTERVAL_MS = 5 * 60_000
const ICON_RETRY_MS = 15 * 60_000
const MAX_CATALOG_BYTES = 2 * 1024 * 1024
const MIME_TYPES = { png: 'image/png', webp: 'image/webp', jpeg: 'image/jpeg' } as const

export class ProviderMetadataService {
  private readonly cache: FileMetadataCache<MetadataCacheRecord & { etag?: string }>
  private initialized?: Promise<void>
  private accepted?: { payload: ProviderPayload; digest: string; etag?: string }
  private refreshing?: Promise<void>
  private nextRefreshAt = 0
  private readonly downloads = new Map<string, Promise<string | undefined>>()
  private readonly failedIcons = new Map<string, number>()

  constructor(
    private readonly config: MetadataBuildConfig,
    private readonly context: MetadataClientContext,
    private readonly directory: string,
  ) {
    this.cache = new FileMetadataCache(path.join(directory, 'catalog.json'))
  }

  async getCatalog(waitForRefresh = false): Promise<ProviderPayload['config'] | null> {
    await this.initialize()
    if (waitForRefresh) await this.refresh()
    return this.applicableConfig()
  }

  refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing
    if (Date.now() < this.nextRefreshAt) return Promise.resolve()
    this.nextRefreshAt = Date.now() + REFRESH_INTERVAL_MS
    this.refreshing = this.initialize()
      .then(() => this.fetchCatalog())
      .catch(() => {
        // The verified cache or packaged catalog remains usable offline.
      })
      .finally(() => {
        this.refreshing = undefined
      })
    return this.refreshing
  }

  async getIcon(sha256: string): Promise<string | undefined> {
    await this.initialize()
    const config = this.applicableConfig()
    if (!config || config.mode !== 'override') return
    const icon = config.changes
      .flatMap((change) =>
        change.op !== 'remove' && change.fields.icon ? [change.fields.icon] : [],
      )
      .find((entry) => entry.sha256 === sha256)
    if (!icon) return

    const existing = this.downloads.get(sha256)
    if (existing) return existing
    const pending = this.resolveIcon(icon)
      .catch(() => {
        this.failedIcons.set(sha256, Date.now() + ICON_RETRY_MS)
        return undefined
      })
      .finally(() => this.downloads.delete(sha256))
    this.downloads.set(sha256, pending)
    return pending
  }

  private applicableConfig(): ProviderPayload['config'] | null {
    const config = this.accepted?.payload.config
    if (config?.mode !== 'override') return config ?? null
    return satisfies(this.context.version, config.versionRange) ? config : null
  }

  private initialize(): Promise<void> {
    this.initialized ??= this.cache
      .read()
      .then((record) => {
        if (!record || typeof record !== 'object' || !('manifest' in record)) return
        const etag = 'etag' in record ? readEtag(record.etag) : undefined
        this.accepted = { ...this.verify(record.manifest), etag }
      })
      .catch(() => {})
    return this.initialized
  }

  private verify(envelope: unknown) {
    const unsigned = verifyMetadataEnvelope(envelope, this.config.publicKeys)
    const payload = ProviderPayloadSchema.parse(unsigned)
    if (
      payload.appId !== this.context.apiAppId ||
      payload.channel !== this.context.releaseChannel
    ) {
      throw new Error('Provider catalog does not match the current app or channel.')
    }
    const digest = createHash('sha256')
      .update(canonicalizeEx(unsigned, { strictUndefined: true }))
      .digest('hex')
    return { payload, digest }
  }

  private async fetchCatalog(): Promise<void> {
    const base = this.config.apiBaseUrl.replace(/\/+$/, '')
    const url = new URL(`${base}/v1/apps/${this.context.apiAppId}/providers`)
    url.searchParams.set('channel', this.context.releaseChannel)
    const etag = this.accepted?.etag
    const response = await axios.get<unknown>(url.href, {
      timeout: 8_000,
      maxRedirects: 0,
      maxContentLength: MAX_CATALOG_BYTES,
      responseType: 'json',
      headers: { Accept: 'application/json', ...(etag ? { 'If-None-Match': etag } : {}) },
      validateStatus: (status) => status === 200 || status === 304,
    })
    if (response.status === 304) return
    if (!String(response.headers['content-type']).toLowerCase().startsWith('application/json'))
      return

    const next = this.verify(response.data)
    const previous = this.accepted
    if (
      previous &&
      (next.payload.revision < previous.payload.revision ||
        (next.payload.revision === previous.payload.revision && next.digest !== previous.digest))
    )
      return

    const responseEtag = readEtag(response.headers.etag)
    this.accepted = { ...next, etag: responseEtag }
    if (!previous || next.digest !== previous.digest || responseEtag !== previous.etag) {
      await this.cache.write({
        manifest: response.data,
        lastSuccessAt: new Date().toISOString(),
        etag: responseEtag,
      })
    }
  }

  private async resolveIcon(icon: ProviderIcon): Promise<string | undefined> {
    const name = `${icon.sha256}.${icon.format}`
    const file = path.join(this.directory, 'icons', name)
    let cached: Buffer | undefined
    try {
      if ((await stat(file)).size === icon.size) cached = await readFile(file)
    } catch {
      // A missing or unreadable cache file is a cache miss.
    }
    if (cached && matchesIcon(cached, icon)) return iconDataUrl(cached, icon)
    if ((this.failedIcons.get(icon.sha256) ?? 0) > Date.now()) return

    const url = new URL(`/assets/providers/${name}`, this.config.apiBaseUrl)
    const response = await axios.get<ArrayBuffer>(url.href, {
      timeout: 8_000,
      maxRedirects: 0,
      maxContentLength: icon.size,
      responseType: 'arraybuffer',
      headers: { Accept: MIME_TYPES[icon.format] },
      validateStatus: (status) => status === 200,
    })
    const bytes = Buffer.from(response.data)
    if (!matchesIcon(bytes, icon))
      throw new Error('Provider icon does not match its signed descriptor.')
    this.failedIcons.delete(icon.sha256)
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(temporary, bytes, { mode: 0o600 })
      await rename(temporary, file)
    } catch {
      await rm(temporary, { force: true }).catch(() => {})
    }
    return iconDataUrl(bytes, icon)
  }
}

function readEtag(value: unknown): string | undefined {
  return typeof value === 'string' && /^(?:W\/)?"[\x21\x23-\x7e]{1,128}"$/.test(value)
    ? value
    : undefined
}

function matchesIcon(bytes: Buffer, icon: ProviderIcon): boolean {
  if (bytes.length !== icon.size) return false
  const validFormat =
    icon.format === 'png'
      ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      : icon.format === 'jpeg'
        ? bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
  return validFormat && createHash('sha256').update(bytes).digest('hex') === icon.sha256
}

function iconDataUrl(bytes: Buffer, icon: ProviderIcon): string {
  return `data:${MIME_TYPES[icon.format]};base64,${bytes.toString('base64')}`
}
