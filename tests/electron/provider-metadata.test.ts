import axios from 'axios'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { canonicalizeEx } from 'json-canonicalize'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMetadataClientContext } from '../../electron/metadata/config'
import type { ProviderPayload } from '../../electron/metadata/provider-schema'
import { ProviderMetadataService } from '../../electron/metadata/provider-service'
import type { MetadataBuildConfig } from '../../electron/metadata/types'

const keys = generateKeyPairSync('ed25519')
const config: MetadataBuildConfig = {
  environment: 'test',
  apiBaseUrl: 'https://metadata.example.com',
  appId: 'short-video-factory',
  releaseChannel: 'stable',
  distributionChannel: 'official',
  buildId: 'test',
  publicKeys: { test: keys.publicKey.export({ format: 'pem', type: 'spki' }).toString() },
}
const override = (icon?: {
  sha256: string
  format: 'png'
  size: number
}): ProviderPayload['config'] => ({
  mode: 'override',
  versionRange: '>=1.4.0 <1.4.2',
  changes: [{ op: 'patch', id: 'shengsuanyun', fields: icon ? { icon } : { name: 'Partner' } }],
})
const response = (
  revision: number,
  overrideConfig: ProviderPayload['config'],
  channel = 'stable',
) => {
  const payload = {
    schemaVersion: 1,
    kind: 'provider-overrides',
    appId: config.appId,
    channel,
    revision,
    config: overrideConfig,
  }
  return {
    status: 200,
    headers: { 'content-type': 'application/json', etag: `"rev-${revision}"` },
    data: {
      payload,
      signature: {
        alg: 'Ed25519',
        keyId: 'test',
        value: sign(null, Buffer.from(canonicalizeEx(payload)), keys.privateKey).toString(
          'base64url',
        ),
      },
    },
  }
}

describe('Provider metadata', () => {
  let directory: string
  const service = (version = '1.4.1') =>
    new ProviderMetadataService(
      config,
      createMetadataClientContext(config, version, 'win32', 'x64'),
      directory,
    )

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'svf-provider-'))
  })
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('verifies and persists a catalog, sends conditional requests, and respects the version range', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce(response(2, override()))
    expect(await service().getCatalog(true)).toMatchObject({ mode: 'override' })
    get.mockResolvedValueOnce({ status: 304 })
    expect(await service('1.4.2').getCatalog(true)).toBeNull()
    expect(get).toHaveBeenLastCalledWith(
      'https://metadata.example.com/v1/apps/short-video-factory/providers?channel=stable',
      expect.objectContaining({ headers: expect.objectContaining({ 'If-None-Match': '"rev-2"' }) }),
    )
    get.mockRejectedValueOnce(new Error('offline'))
    expect(await service().getCatalog(true)).toMatchObject({ mode: 'override' })
  })

  it('rejects rollback, changed content at the same revision, wrong channel and invalid signatures', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce(response(2, override()))
    await service().getCatalog(true)
    const tampered = response(3, { mode: 'inherit' })
    tampered.data.payload.revision = 4
    for (const candidate of [
      response(1, { mode: 'inherit' }),
      response(2, { mode: 'inherit' }),
      response(3, { mode: 'inherit' }, 'beta'),
      tampered,
    ]) {
      get.mockResolvedValueOnce(candidate)
      expect(await service().getCatalog(true)).toMatchObject({ mode: 'override' })
    }
    get.mockResolvedValueOnce(response(3, { mode: 'inherit' }))
    expect(await service().getCatalog(true)).toEqual({ mode: 'inherit' })
  })

  it('deduplicates image downloads, persists verified bytes and falls back on corrupt downloads', async () => {
    const bytes = await readFile('src/assets/providers/shengsuanyun.png')
    const icon = {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.length,
      format: 'png' as const,
    }
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce(response(2, override(icon)))
    const client = service()
    await client.getCatalog(true)
    const invalid = service()
    get.mockResolvedValueOnce({ data: Buffer.alloc(bytes.length) })
    expect(await invalid.getIcon(icon.sha256)).toBeUndefined()
    expect(await invalid.getIcon(icon.sha256)).toBeUndefined()
    expect(get).toHaveBeenCalledTimes(2)
    get.mockResolvedValueOnce({ data: bytes })
    const expected = `data:image/png;base64,${bytes.toString('base64')}`
    expect(await Promise.all([client.getIcon(icon.sha256), client.getIcon(icon.sha256)])).toEqual([
      expected,
      expected,
    ])
    expect(await service().getIcon(icon.sha256)).toBe(expected)
    expect(await service().getIcon('a'.repeat(64))).toBeUndefined()
    expect(get).toHaveBeenCalledTimes(3)
  })
})
