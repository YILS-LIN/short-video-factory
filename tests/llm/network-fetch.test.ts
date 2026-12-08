// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { llmFetch } from '@/lib/llm/network-fetch'
import type { LlmProxyBridge } from '../../electron/llm-proxy-types'

const describeBridge = (patch: Partial<LlmProxyBridge> = {}) => {
  const bridge = {
    llmRequest: vi.fn<LlmProxyBridge['llmRequest']>().mockResolvedValue({
      status: 200,
      statusText: 'OK',
      headers: [['content-type', 'text/event-stream']],
    }),
    llmRead: vi.fn<LlmProxyBridge['llmRead']>().mockResolvedValue({ done: true }),
    llmCancel: vi.fn<LlmProxyBridge['llmCancel']>().mockResolvedValue(undefined),
    ...patch,
  }
  Object.defineProperty(window, 'electron', { configurable: true, value: bridge })
  return bridge
}
const testUrl = 'https://example.test/v1/chat/completions'

afterEach(() => {
  Reflect.deleteProperty(window, 'electron')
})

describe('LLM network fetch', () => {
  it('streams response chunks and keeps the SDK fetch contract', async () => {
    const read = vi
      .fn<LlmProxyBridge['llmRead']>()
      .mockResolvedValueOnce({ done: false, data: new TextEncoder().encode('Hello ') })
      .mockResolvedValueOnce({ done: false, data: new TextEncoder().encode('world') })
      .mockResolvedValueOnce({ done: true })
    const bridge = describeBridge({ llmRead: read })
    const result = await llmFetch(testUrl, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-key' },
      body: '{"model":"fixture"}',
    })
    const reader = result.body!.getReader()
    const first = await reader.read()
    expect(new TextDecoder().decode(first.value)).toBe('Hello ')
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('world')
    expect((await reader.read()).done).toBe(true)
    expect(result.headers.get('content-type')).toBe('text/event-stream')
    expect(bridge.llmRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: testUrl,
        method: 'POST',
        body: '{"model":"fixture"}',
        headers: expect.arrayContaining([['authorization', 'Bearer fake-key']]),
      }),
    )
    expect(bridge.llmCancel).not.toHaveBeenCalled()
  })

  it('cancels a main-process request while waiting for headers', async () => {
    const start = vi
      .fn<LlmProxyBridge['llmRequest']>()
      .mockImplementation(() => new Promise(() => {}))
    const bridge = describeBridge({ llmRequest: start })
    const abort = new AbortController()
    const result = llmFetch(testUrl, { method: 'POST', signal: abort.signal })
    abort.abort()
    await expect(result).rejects.toBe(abort.signal.reason)
    expect(bridge.llmCancel).toHaveBeenCalledOnce()
  })

  it('cancels an open response body without swallowing the abort reason', async () => {
    const read = vi.fn<LlmProxyBridge['llmRead']>().mockImplementation(() => new Promise(() => {}))
    const bridge = describeBridge({ llmRead: read })
    const abort = new AbortController()
    const result = await llmFetch(testUrl, { method: 'POST', signal: abort.signal })
    const pending = result.body!.getReader().read()
    abort.abort()
    await expect(pending).rejects.toBe(abort.signal.reason)
    expect(bridge.llmCancel).toHaveBeenCalledOnce()
  })
})
