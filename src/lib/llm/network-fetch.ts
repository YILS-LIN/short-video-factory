import type { LlmProxyBridge } from '../../../electron/llm-proxy-types'

const findBridge = (): LlmProxyBridge | undefined => {
  if (typeof window === 'undefined') return undefined
  const bridge = (window as unknown as { electron?: Partial<LlmProxyBridge> }).electron
  return bridge?.llmRequest && bridge.llmRead && bridge.llmCancel
    ? (bridge as LlmProxyBridge)
    : undefined
}

// SDKs keep their normal Response/ReadableStream contract. Only the network hop
// moves to Electron's main process, which applies the selected proxy mode.
export const llmFetch: typeof fetch = async (input, init) => {
  const bridge = findBridge()
  if (!bridge) return globalThis.fetch(input, init)

  const request = new Request(input, init)
  const signal = request.signal
  signal.throwIfAborted()
  if (request.method !== 'GET' && request.method !== 'POST') {
    throw new TypeError('Unsupported LLM request method.')
  }
  const body = request.body ? await request.text() : undefined
  signal.throwIfAborted()
  const id = globalThis.crypto.randomUUID()
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined
  let stopped = false
  let rejectAbort: (reason?: unknown) => void = () => undefined
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectAbort = reject
  })
  const cleanup = () => {
    stopped = true
    signal.removeEventListener('abort', cancelFromSignal)
  }
  const cancelRemote = () => {
    if (stopped) return
    cleanup()
    void bridge.llmCancel(id).catch(() => undefined)
  }
  const cancelFromSignal = () => {
    if (stopped) return
    const reason = signal.reason ?? new DOMException('Aborted', 'AbortError')
    cancelRemote()
    if (stream) stream.error(reason)
    rejectAbort(reason)
  }
  signal.addEventListener('abort', cancelFromSignal, { once: true })

  try {
    const response = await Promise.race([
      bridge.llmRequest({
        id,
        url: request.url,
        method: request.method,
        headers: Array.from(request.headers.entries()),
        body,
      }),
      aborted,
    ])
    signal.throwIfAborted()
    if (response.status === 204 || response.status === 205) {
      cleanup()
      return new Response(null, response)
    }
    const responseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        stream = controller
      },
      async pull(controller) {
        if (stopped) return
        try {
          const chunk = await bridge.llmRead(id)
          if (stopped) return
          if (chunk.done) {
            cleanup()
            controller.close()
          } else {
            controller.enqueue(chunk.data)
          }
        } catch (error) {
          if (stopped) return
          cancelRemote()
          controller.error(
            Object.assign(new TypeError('LLM response stream failed.'), { cause: error }),
          )
        }
      },
      cancel: cancelRemote,
    })
    return new Response(responseBody, response)
  } catch (error) {
    cancelRemote()
    if (signal.aborted) throw signal.reason
    throw Object.assign(new TypeError('LLM network request failed.'), { cause: error })
  }
}
