import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateCopywriting } from '../../src/lib/llm/generate'
import { discoverProviderModels } from '../../src/lib/llm/model-discovery'
import {
  buildGenerationRequestHeaders,
  isOpenRouterApiUrl,
  OPENROUTER_APP_HEADERS,
} from '../../src/lib/llm/providers'
import type { LlmConfig } from '../../src/lib/llm/types'

const createConfig = (overrides: Partial<LlmConfig> = {}): LlmConfig => ({
  protocol: 'openai-compatible',
  apiUrl: 'https://openrouter.ai/api/v1',
  apiKey: 'test-secret',
  modelName: 'openrouter/auto',
  timeoutSeconds: 5,
  anthropicAuthMode: 'api-key',
  instructionDelivery: 'standard',
  customHeaders: [],
  ...overrides,
})

const createSseResponse = (chunks: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk))
        }
        controller.close()
      },
    }),
    {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    },
  )

afterEach(() => {
  vi.restoreAllMocks()
})

describe('OpenRouter attribution headers', () => {
  it('matches only the official HTTPS OpenRouter API base URL', () => {
    expect(isOpenRouterApiUrl('https://openrouter.ai/api/v1')).toBe(true)
    expect(isOpenRouterApiUrl('https://OPENROUTER.AI/api/v1/')).toBe(true)
    expect(isOpenRouterApiUrl('https://openrouter.ai:443/api/v1')).toBe(true)
    expect(isOpenRouterApiUrl('http://openrouter.ai/api/v1')).toBe(false)
    expect(isOpenRouterApiUrl('https://api.openrouter.ai/api/v1')).toBe(false)
    expect(isOpenRouterApiUrl('https://openrouter.ai:8443/api/v1')).toBe(false)
    expect(isOpenRouterApiUrl('https://openrouter.ai/v1')).toBe(false)
    expect(isOpenRouterApiUrl('https://openrouter.ai/api/v1?extra=1')).toBe(false)
    expect(isOpenRouterApiUrl('https://openrouter.ai/api/v1#extra')).toBe(false)
    expect(isOpenRouterApiUrl('https://test@openrouter.ai/api/v1')).toBe(false)

    expect(isOpenRouterApiUrl('https://api.openai.com/v1')).toBe(false)
    expect(isOpenRouterApiUrl('https://notopenrouter.ai/api/v1')).toBe(false)
    expect(isOpenRouterApiUrl('https://openrouter.ai.example.com/api/v1')).toBe(false)
    expect(isOpenRouterApiUrl('')).toBe(false)
    expect(isOpenRouterApiUrl('not-a-url')).toBe(false)
  })

  it('adds default attribution headers only for OpenRouter and respects user overrides', () => {
    expect(
      buildGenerationRequestHeaders({
        apiUrl: 'https://openrouter.ai/api/v1',
        customHeaders: [{ name: 'X-Trace', value: 'trace-1' }],
      }),
    ).toEqual({
      'HTTP-Referer': OPENROUTER_APP_HEADERS['HTTP-Referer'],
      'X-OpenRouter-Title': OPENROUTER_APP_HEADERS['X-OpenRouter-Title'],
      'X-Trace': 'trace-1',
    })

    expect(
      buildGenerationRequestHeaders({
        apiUrl: 'https://openrouter.ai/api/v1',
        customHeaders: [
          { name: 'http-referer', value: 'https://custom.example' },
          { name: 'x-title', value: 'Custom App' },
        ],
      }),
    ).toEqual({
      'http-referer': 'https://custom.example',
      'x-title': 'Custom App',
    })

    expect(
      buildGenerationRequestHeaders({
        apiUrl: 'https://openrouter.ai/api/v1',
        customHeaders: [{ name: 'X-OpenRouter-Title', value: 'Custom Title' }],
      }),
    ).toEqual({
      'HTTP-Referer': OPENROUTER_APP_HEADERS['HTTP-Referer'],
      'X-OpenRouter-Title': 'Custom Title',
    })

    expect(
      buildGenerationRequestHeaders({
        apiUrl: 'https://api.openai.com/v1',
        customHeaders: [{ name: 'X-Trace', value: 'trace-1' }],
      }),
    ).toEqual({
      'X-Trace': 'trace-1',
    })
  })

  it('does not inject attribution into model discovery and preserves user headers', async () => {
    const capturedHeaders: Headers[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedHeaders.push(new Headers(init?.headers))
      return new Response(JSON.stringify({ data: [{ id: 'openai/gpt-4o-mini' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    const models = await discoverProviderModels(createConfig(), new AbortController().signal)
    expect(models).toEqual(['openai/gpt-4o-mini'])
    expect(capturedHeaders[0].get('http-referer')).toBeNull()
    expect(capturedHeaders[0].get('x-openrouter-title')).toBeNull()
    expect(capturedHeaders[0].get('authorization')).toBe('Bearer test-secret')

    await discoverProviderModels(
      createConfig({ customHeaders: [{ name: 'HTTP-Referer', value: 'https://custom.example' }] }),
      new AbortController().signal,
    )
    expect(capturedHeaders[1].get('http-referer')).toBe('https://custom.example')
    expect(capturedHeaders[1].get('x-openrouter-title')).toBeNull()
  })

  it('sends attribution headers on OpenRouter generation requests and omits them for other providers', async () => {
    const capturedHeaders: Headers[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const requestHeaders =
        input instanceof Request ? new Headers(input.headers) : new Headers(init?.headers)
      capturedHeaders.push(requestHeaders)
      return createSseResponse([
        'data: {"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":null}]}\n\n',
        'data: {"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ])
    })

    const openRouterResult = await generateCopywriting({
      llmConfig: createConfig(),
      copywritingConfig: { systemPromptMode: 'off', customSystemPrompt: '' },
      prompt: 'hi',
      abortSignal: new AbortController().signal,
    })
    expect(openRouterResult).toMatchObject({ text: 'ok', status: 'completed' })
    expect(capturedHeaders[0].get('http-referer')).toBe(OPENROUTER_APP_HEADERS['HTTP-Referer'])
    expect(capturedHeaders[0].get('x-openrouter-title')).toBe(
      OPENROUTER_APP_HEADERS['X-OpenRouter-Title'],
    )

    await generateCopywriting({
      llmConfig: createConfig({ apiUrl: 'https://api.openai.com/v1' }),
      copywritingConfig: { systemPromptMode: 'off', customSystemPrompt: '' },
      prompt: 'hi',
      abortSignal: new AbortController().signal,
    })
    expect(capturedHeaders[1].get('http-referer')).toBeNull()
    expect(capturedHeaders[1].get('x-openrouter-title')).toBeNull()
  })
})
