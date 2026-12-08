import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { getRequestProxyAgent } from './lib/proxy-settings'
import {
  isLlmRequestId,
  MAX_RESPONSE_BYTES,
  openLlmProxyRequest,
  safeLlmTransportError,
  validateLlmProxyRequest,
} from './llm-proxy-request'
import type { LlmProxyChunk } from './llm-proxy-types'

type SessionRequest = {
  controller: AbortController
  iterator?: AsyncIterator<Uint8Array>
  close?: () => void
  timer?: NodeJS.Timeout
  bytes: number
  reading: boolean
}

const idleTimeoutMs = 120_000
const maxRequestsPerWindow = 12
const sessions = new Map<number, Map<string, SessionRequest>>()

function finish(requests: Map<string, SessionRequest>, id: string) {
  const state = requests.get(id)
  if (!state) return
  requests.delete(id)
  clearTimeout(state.timer)
  state.controller.abort()
  state.close?.()
}

function resetTimer(requests: Map<string, SessionRequest>, id: string, state: SessionRequest) {
  clearTimeout(state.timer)
  state.timer = setTimeout(() => finish(requests, id), idleTimeoutMs)
  state.timer.unref()
}

function sessionFor(sender: WebContents) {
  const existing = sessions.get(sender.id)
  if (existing) return existing
  const id = sender.id
  const requests = new Map<string, SessionRequest>()
  sessions.set(id, requests)
  const cancelAll = () => {
    for (const requestId of requests.keys()) finish(requests, requestId)
  }
  sender.once('destroyed', () => {
    cancelAll()
    sessions.delete(id)
  })
  sender.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) cancelAll()
  })
  return requests
}

export function registerLlmProxyIpc(isTrusted: (event: IpcMainInvokeEvent) => boolean) {
  const checkSender = (event: IpcMainInvokeEvent) => {
    if (!isTrusted(event)) throw new Error('Untrusted LLM IPC sender.')
  }
  ipcMain.handle('llm-network-start', async (event, payload) => {
    checkSender(event)
    const input = validateLlmProxyRequest(payload)
    const requests = sessionFor(event.sender)
    if (requests.has(input.id) || requests.size >= maxRequestsPerWindow)
      throw new Error('Too many active LLM requests.')
    const state: SessionRequest = { controller: new AbortController(), bytes: 0, reading: false }
    requests.set(input.id, state)
    resetTimer(requests, input.id, state)
    try {
      const agent = await getRequestProxyAgent(input.url.href, state.controller.signal)
      state.controller.signal.throwIfAborted()
      const response = await openLlmProxyRequest(input, agent, state.controller.signal)
      if (state.controller.signal.aborted) {
        response.close()
        throw new Error('LLM request cancelled.')
      }
      state.close = response.close
      if (response.readable) {
        state.iterator = response.readable[Symbol.asyncIterator]()
        resetTimer(requests, input.id, state)
      } else {
        requests.delete(input.id)
        clearTimeout(state.timer)
      }
      return response.metadata
    } catch (error) {
      finish(requests, input.id)
      throw new Error(safeLlmTransportError(error))
    }
  })
  ipcMain.handle('llm-network-read', async (event, id: unknown): Promise<LlmProxyChunk> => {
    checkSender(event)
    if (!isLlmRequestId(id)) throw new Error('Invalid LLM request.')
    const requests = sessions.get(event.sender.id)
    const state = requests?.get(id)
    if (!requests || !state?.iterator) throw new Error('LLM response stream is unavailable.')
    if (state.reading) throw new Error('LLM response stream already has an active reader.')
    state.reading = true
    resetTimer(requests, id, state)
    try {
      const next = await state.iterator.next()
      if (next.done) {
        finish(requests, id)
        return { done: true }
      }
      state.bytes += next.value.byteLength
      if (state.bytes > MAX_RESPONSE_BYTES) {
        finish(requests, id)
        throw new Error('LLM response exceeds the size limit.')
      }
      resetTimer(requests, id, state)
      return { done: false, data: Uint8Array.from(next.value) }
    } catch (error) {
      finish(requests, id)
      throw new Error(safeLlmTransportError(error))
    } finally {
      state.reading = false
    }
  })
  ipcMain.handle('llm-network-cancel', (event, id: unknown) => {
    checkSender(event)
    const requests = sessions.get(event.sender.id)
    if (requests && isLlmRequestId(id)) finish(requests, id)
  })
}
