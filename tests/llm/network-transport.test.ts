import http from 'node:http'
import { gzipSync } from 'node:zlib'
import { once } from 'node:events'
import { afterEach, describe, expect, it } from 'vitest'
import { openLlmProxyRequest, validateLlmProxyRequest } from '../../electron/llm-proxy-request'
import type { LlmProxyRequest } from '../../electron/llm-proxy-types'

const id = '12345678-1234-1234-1234-123456789abc'
const make = (url: string, overrides: Partial<LlmProxyRequest> = {}): LlmProxyRequest => ({
  id,
  url,
  method: 'GET',
  headers: [],
  ...overrides,
})
let server: http.Server | undefined
async function listen(listener: http.RequestListener) {
  server = http.createServer(listener).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Invalid test address')
  return `http://127.0.0.1:${address.port}`
}
afterEach(async () => {
  if (server) {
    const current = server
    server = undefined
    const closed = once(current, 'close')
    current.close()
    current.closeAllConnections()
    await closed
  }
})

describe('LLM main-process request transport', () => {
  it('only accepts LLM routes and strips hop/credential headers unrelated to the provider', () => {
    expect(() => validateLlmProxyRequest(make('https://user:pass@host.test/v1/models'))).toThrow()
    expect(() => validateLlmProxyRequest(make('https://host.test/private'))).toThrow()
    expect(() => validateLlmProxyRequest(make('https://host.test/v1/messages'))).toThrow()
    expect(() => validateLlmProxyRequest(make('wss://host.test/v1/models'))).toThrow()
    const parsed = validateLlmProxyRequest(
      make('https://host.test/v1/models', {
        headers: [
          ['Authorization', 'Bearer test'],
          ['Proxy-Authorization', 'secret'],
          ['Cookie', 'abc'],
        ],
      }),
    )
    expect({ ...parsed.headers }).toEqual({
      authorization: 'Bearer test',
      'accept-encoding': 'identity',
    })
  })

  it('supports direct loopback and a compressed JSON model catalog', async () => {
    const url = await listen((req, res) => {
      expect(req.headers['accept-encoding']).toBe('identity')
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
      res.end(gzipSync('{"data":[{"id":"fixture"}]}'))
    })
    const input = validateLlmProxyRequest(make(url + '/v1/models'))
    const response = await openLlmProxyRequest(input, undefined, new AbortController().signal)
    const chunks = []
    for await (const chunk of response.readable!) chunks.push(chunk)
    expect(response.metadata.status).toBe(200)
    expect(response.metadata.headers).not.toContainEqual(['content-encoding', 'gzip'])
    expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual({ data: [{ id: 'fixture' }] })
  })

  it('does not follow upstream redirects', async () => {
    const visited: string[] = []
    const url = await listen((req, res) => {
      visited.push(req.url!)
      res.writeHead(302, { location: '/other/models' }).end()
    })
    const input = validateLlmProxyRequest(make(url + '/v1/models'))
    await expect(
      openLlmProxyRequest(input, undefined, new AbortController().signal),
    ).rejects.toThrow()
    expect(visited).toEqual(['/v1/models'])
  })
})
