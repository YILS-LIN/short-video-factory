export interface LlmProxyRequest {
  id: string
  url: string
  method: 'GET' | 'POST'
  headers: Array<[string, string]>
  body?: string
}

export interface LlmProxyResponse {
  status: number
  statusText: string
  headers: Array<[string, string]>
}

export type LlmProxyChunk = { done: true } | { done: false; data: Uint8Array }

export interface LlmProxyBridge {
  llmRequest: (request: LlmProxyRequest) => Promise<LlmProxyResponse>
  llmRead: (id: string) => Promise<LlmProxyChunk>
  llmCancel: (id: string) => Promise<void>
}
