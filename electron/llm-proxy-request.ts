import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import http, { type Agent, type IncomingMessage } from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'
import type { LlmProxyRequest, LlmProxyResponse } from './llm-proxy-types'

const MAX_REQUEST_BYTES = 8 * 1024 * 1024
export const MAX_RESPONSE_BYTES = 32 * 1024 * 1024
const excludedHeaders = new Set([
  'accept-encoding',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'expect',
  'host',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])
const excludedResponseHeaders = new Set([
  ...excludedHeaders,
  'content-encoding',
  'set-cookie',
  'set-cookie2',
  'www-authenticate',
])
const allowedPostPaths = ['/chat/completions', '/responses', '/messages']

export function isLlmRequestId(id: unknown): id is string {
  return typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)
}

export function validateLlmProxyRequest(input: unknown) {
  if (!input || typeof input !== 'object') throw new Error('Invalid LLM request.')
  const data = input as Partial<LlmProxyRequest>
  if (!isLlmRequestId(data.id) || typeof data.url !== 'string' || data.url.length > 4096) {
    throw new Error('Invalid LLM request.')
  }
  let url: URL
  try {
    url = new URL(data.url)
  } catch {
    throw new Error('Invalid LLM endpoint URL.')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('Invalid LLM endpoint URL.')
  }
  const pathname = url.pathname.replace(/\/+$/, '').toLowerCase()
  const method = data.method
  if (
    (method !== 'GET' || !pathname.endsWith('/models')) &&
    (method !== 'POST' || !allowedPostPaths.some((suffix) => pathname.endsWith(suffix)))
  ) {
    throw new Error('Unsupported LLM endpoint.')
  }
  if (
    data.body !== undefined &&
    (method !== 'POST' ||
      typeof data.body !== 'string' ||
      Buffer.byteLength(data.body) > MAX_REQUEST_BYTES)
  ) {
    throw new Error('Invalid LLM request body.')
  }
  if (!Array.isArray(data.headers) || data.headers.length > 96) {
    throw new Error('Invalid LLM request headers.')
  }
  const headers: Record<string, string> = Object.create(null)
  let headerBytes = 0
  for (const header of data.headers) {
    if (
      !Array.isArray(header) ||
      header.length !== 2 ||
      typeof header[0] !== 'string' ||
      typeof header[1] !== 'string'
    ) {
      throw new Error('Invalid LLM request headers.')
    }
    const name = header[0].toLowerCase()
    const value = header[1]
    try {
      http.validateHeaderName(name)
      http.validateHeaderValue(name, value)
    } catch {
      throw new Error('Invalid LLM request headers.')
    }
    headerBytes += Buffer.byteLength(name) + Buffer.byteLength(value)
    if (headerBytes > 32768) throw new Error('Invalid LLM request headers.')
    if (excludedHeaders.has(name) || name.startsWith('proxy-')) continue
    headers[name] = value
  }
  headers['accept-encoding'] = 'identity'
  if (data.body !== undefined) headers['content-length'] = String(Buffer.byteLength(data.body))
  return { id: data.id, url, method, headers, body: data.body }
}

const decode = (response: IncomingMessage): Readable => {
  const value = String(response.headers['content-encoding'] ?? 'identity')
    .toLowerCase()
    .trim()
  const transform =
    value === 'gzip'
      ? createGunzip()
      : value === 'deflate'
        ? createInflate()
        : value === 'br'
          ? createBrotliDecompress()
          : undefined
  if (transform) {
    // A small invalid compressed response can fail before the renderer's first pull.
    // Preserve the stream's error for its iterator without an unhandled main-process event.
    transform.on('error', () => response.destroy())
    response.on('error', (error) => transform.destroy(error))
    response.pipe(transform)
    return transform
  }
  if (value === 'identity' || !value) return response
  response.destroy()
  throw new Error('Unsupported LLM response encoding.')
}

export function openLlmProxyRequest(
  input: ReturnType<typeof validateLlmProxyRequest>,
  agent: Agent | undefined,
  signal: AbortSignal,
): Promise<{ metadata: LlmProxyResponse; readable?: Readable; close: () => void }> {
  return new Promise((resolve, reject) => {
    const client = input.url.protocol === 'https:' ? https : http
    const request = client.request(input.url, {
      method: input.method,
      headers: input.headers,
      signal,
      agent: agent ?? false,
    })
    request.once('error', reject)
    request.once('response', (response) => {
      // A cancelled or interrupted response can error before the first IPC read.
      response.on('error', () => undefined)
      try {
        const status = response.statusCode ?? 0
        if (status < 200 || status > 599 || (status >= 300 && status <= 399)) {
          response.destroy()
          reject(new Error('Unsupported LLM response or redirect.'))
          return
        }
        const headers: LlmProxyResponse['headers'] = []
        for (const [name, value] of Object.entries(response.headers)) {
          if (value == null || excludedResponseHeaders.has(name) || name.startsWith('proxy-'))
            continue
          headers.push([name, Array.isArray(value) ? value.join(', ') : value])
        }
        const metadata = { status, statusText: response.statusMessage ?? '', headers }
        if (status === 204 || status === 205) {
          response.resume()
          resolve({ metadata, close: () => response.destroy() })
          return
        }
        const readable = decode(response)
        resolve({
          metadata,
          readable,
          close: () => {
            readable.destroy()
            response.destroy()
          },
        })
      } catch (error) {
        reject(error)
      }
    })
    request.end(input.body)
  })
}

export function safeLlmTransportError(error: unknown): string {
  const e = error as { code?: string; name?: string }
  switch (e?.code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'LLM endpoint DNS resolution failed.'
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case 'ETIMEDOUT':
    case 'ENETUNREACH':
      return 'Could not connect to the LLM endpoint or proxy.'
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'CERT_HAS_EXPIRED':
      return 'Could not verify the TLS certificate for the LLM connection.'
    default:
      return 'LLM network request failed. Check the endpoint and proxy settings.'
  }
}
