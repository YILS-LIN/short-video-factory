import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { LanguageModel } from 'ai'
import { llmFetch } from './network-fetch'
import type { LlmConfig, RequestUrlIssue } from './types'

const normalizeUrl = (url: unknown) =>
  typeof url === 'string' ? url.trim().replace(/\/+$/, '') : ''

export const OPENROUTER_APP_HEADERS = {
  'HTTP-Referer': 'https://github.com/YILS-LIN/short-video-factory',
  'X-Title': 'AI Short Video Factory',
} as const

export function isOpenRouterApiUrl(apiUrl: string | null | undefined): boolean {
  const baseUrl = normalizeUrl(apiUrl)
  if (!baseUrl) return false
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase()
    return hostname === 'openrouter.ai' || hostname.endsWith('.openrouter.ai')
  } catch {
    return false
  }
}

export function buildProviderRequestHeaders(
  config: Pick<LlmConfig, 'apiUrl' | 'customHeaders'>,
): Record<string, string> {
  const headers: Record<string, string> = {}
  const customHeaderNames = new Set(
    config.customHeaders.map(({ name }) => name.trim().toLowerCase()),
  )

  if (isOpenRouterApiUrl(config.apiUrl)) {
    if (!customHeaderNames.has('http-referer')) {
      headers['HTTP-Referer'] = OPENROUTER_APP_HEADERS['HTTP-Referer']
    }
    if (!customHeaderNames.has('x-title') && !customHeaderNames.has('x-openrouter-title')) {
      headers['X-Title'] = OPENROUTER_APP_HEADERS['X-Title']
    }
  }

  for (const { name, value } of config.customHeaders) {
    headers[name.trim()] = value
  }

  return headers
}

const knownEndpointPaths = ['/chat/completions', '/responses', '/messages']

const getEndpointPath = (config: LlmConfig) => {
  if (config.protocol === 'anthropic-messages') return '/messages'
  if (config.protocol === 'openai-responses') return '/responses'
  return '/chat/completions'
}

export function getRequestUrlIssue(config: LlmConfig): RequestUrlIssue | undefined {
  const baseUrl = normalizeUrl(config.apiUrl)
  if (!baseUrl) return undefined

  let parsedUrl: URL
  try {
    parsedUrl = new URL(baseUrl)
  } catch {
    return 'invalid'
  }

  if (
    !['http:', 'https:'].includes(parsedUrl.protocol) ||
    parsedUrl.search ||
    parsedUrl.hash ||
    parsedUrl.username ||
    parsedUrl.password
  )
    return 'invalid'

  const path = parsedUrl.pathname.replace(/\/+$/, '').toLowerCase()
  if (knownEndpointPaths.some((endpoint) => path === endpoint || path.endsWith(endpoint)))
    return 'full-endpoint'

  return undefined
}

export function getRequestUrlHint(config: LlmConfig): string {
  const baseUrl = normalizeUrl(config.apiUrl)
  if (!baseUrl) return ''
  if (getRequestUrlIssue(config)) return ''
  return `${baseUrl}${getEndpointPath(config)}`
}

export function createLanguageModel(config: LlmConfig): LanguageModel {
  const baseURL = normalizeUrl(config.apiUrl)
  const headers = buildProviderRequestHeaders(config)

  switch (config.protocol) {
    case 'openai-compatible':
      return createOpenAICompatible({
        name: 'openai-compatible',
        baseURL,
        apiKey: config.apiKey || undefined,
        headers,
        fetch: llmFetch,
      }).chatModel(config.modelName)
    case 'openai-responses': {
      const provider = createOpenAI({
        baseURL,
        apiKey: config.apiKey || undefined,
        headers,
        fetch: llmFetch,
      })
      return provider.responses(config.modelName)
    }
    case 'anthropic-messages': {
      const provider = createAnthropic({
        baseURL,
        apiKey: config.anthropicAuthMode === 'api-key' ? config.apiKey || undefined : undefined,
        authToken: config.anthropicAuthMode === 'bearer' ? config.apiKey || undefined : undefined,
        headers,
        fetch: llmFetch,
      })
      return provider(config.modelName)
    }
  }
}
