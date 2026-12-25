const { app, BrowserWindow, ipcMain } = require('electron')
const { createServer } = require('node:http')
const { createConnection } = require('node:net')
const path = require('node:path')
const assert = require('node:assert/strict')
const { mkdir, writeFile } = require('node:fs/promises')
const {
  captureAnalyticsBatches, flushAnalytics, registerAnalyticsIpc, registerAnalyticsWindow,
  registerLlmProxyIpc, setProxySettings, startAnalytics,
} = require('./llm-proxy.cjs')

const appDirectory = __dirname
const sockets = new Set()
const server = createServer()
let windowInstance
let finished = false
let timeoutId
let tunneledRequests = 0

app.setName('short-video-factory-llm-test')
app.setPath('userData', path.join(appDirectory, '.user-data'))
app.disableHardwareAcceleration()
registerLlmProxyIpc((event) => {
  return (
    event.sender === windowInstance?.webContents && event.senderFrame === event.sender.mainFrame
  )
})

server.on('connection', (socket) => {
  sockets.add(socket)
  socket.on('close', () => sockets.delete(socket))
})

server.on('connect', (req, socket, head) => {
  if (req.url !== 'svf-llm-fixture.test:80') {
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    return
  }
  tunneledRequests++
  const upstream = createConnection(server.address().port, '127.0.0.1', () => {
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head.length) upstream.write(head)
    socket.pipe(upstream).pipe(socket)
  })
  socket.once('error', () => upstream.destroy())
  socket.once('close', () => upstream.destroy())
  upstream.once('error', () => socket.destroy())
  upstream.once('close', () => socket.destroy())
})

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, anthropic-version, x-api-key, x-requested-with',
  'access-control-max-age': '600',
}

const writeSse = (response, events) => {
  response.writeHead(200, {
    ...corsHeaders,
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'content-type': 'text/event-stream; charset=utf-8',
  })
  for (const { event, data } of events) {
    if (event) response.write(`event: ${event}\n`)
    response.write(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`)
  }
  response.end()
}

const chatEvents = [
  {
    data: {
      id: 'chatcmpl-electron',
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { content: 'Hello from Electron' }, finish_reason: null }],
    },
  },
  {
    data: {
      id: 'chatcmpl-electron',
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    },
  },
  { data: '[DONE]' },
]

const responsesEvents = [
  {
    event: 'response.created',
    data: {
      type: 'response.created',
      response: { id: 'resp-electron', created_at: 0, model: 'electron-test-model' },
    },
  },
  {
    event: 'response.output_item.added',
    data: {
      type: 'response.output_item.added',
      output_index: 0,
      item: { type: 'message', id: 'msg-electron', phase: 'final_answer' },
    },
  },
  {
    event: 'response.output_text.delta',
    data: {
      type: 'response.output_text.delta',
      item_id: 'msg-electron',
      output_index: 0,
      delta: 'Hello from Electron',
    },
  },
  {
    event: 'response.output_item.done',
    data: {
      type: 'response.output_item.done',
      output_index: 0,
      item: {
        type: 'message',
        id: 'msg-electron',
        status: 'completed',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Hello from Electron', annotations: [] }],
      },
    },
  },
  {
    event: 'response.completed',
    data: {
      type: 'response.completed',
      response: {
        usage: { input_tokens: 1, output_tokens: 3, total_tokens: 4 },
      },
    },
  },
]

const anthropicEvents = [
  {
    event: 'message_start',
    data: {
      type: 'message_start',
      message: {
        id: 'msg-electron',
        type: 'message',
        role: 'assistant',
        content: [],
        model: 'electron-test-model',
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 0 },
      },
    },
  },
  {
    event: 'content_block_start',
    data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  },
  {
    event: 'content_block_delta',
    data: {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'Hello from Electron' },
    },
  },
  { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
  {
    event: 'message_delta',
    data: {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 3 },
    },
  },
  { event: 'message_stop', data: { type: 'message_stop' } },
]

server.on('request', (request, response) => {
  const requestUrl = new URL(request.url || '/', 'http://127.0.0.1')
  if (request.method === 'OPTIONS') {
    response.writeHead(204, corsHeaders)
    response.end()
    return
  }

  if (requestUrl.pathname.endsWith('/models') && request.method === 'GET') {
    if (request.headers['sec-fetch-mode']) {
      response.writeHead(400).end('Expected a main-process request')
      return
    }
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'electron-test-model' }] }))
    return
  }
  const requestChunks = []
  request.on('data', (chunk) => requestChunks.push(chunk))
  request.on('end', () => {
    if (requestUrl.pathname.includes('/cancel/')) {
      response.writeHead(200, {
        ...corsHeaders,
        'content-type': 'text/event-stream; charset=utf-8',
        connection: 'keep-alive',
      })
      response.write(
        `data: ${JSON.stringify({
          id: 'chatcmpl-cancel',
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: { content: 'partial' }, finish_reason: null }],
        })}\n\n`,
      )
      return
    }

    if (requestUrl.pathname.includes('/timeout/')) {
      response.writeHead(200, {
        ...corsHeaders,
        'content-type': 'text/event-stream; charset=utf-8',
        connection: 'keep-alive',
      })
      response.flushHeaders()
      return
    }

    if (requestUrl.pathname.endsWith('/responses')) {
      writeSse(response, responsesEvents)
      return
    }
    if (requestUrl.pathname.endsWith('/messages')) {
      writeSse(response, anthropicEvents)
      return
    }
    writeSse(response, chatEvents)
  })
})

const closeServer = () => {
  for (const socket of sockets) socket.destroy()
  if (server.listening) server.close()
}

const finish = (ok, message) => {
  if (finished) return
  finished = true
  clearTimeout(timeoutId)
  if (ok) console.log(`Electron ${process.versions.electron} renderer checks passed: ${message}`)
  else console.error(`Electron renderer checks failed: ${message}`)
  closeServer()
  if (windowInstance && !windowInstance.isDestroyed()) windowInstance.destroy()
  app.exit(ok ? 0 : 1)
}

ipcMain.on('llm-harness-result', (event, result) => {
  if (!windowInstance || event.sender !== windowInstance.webContents) return
  if (result?.ok && tunneledRequests !== 1) {
    finish(false, `Expected exactly one proxied request, got ${tunneledRequests}`)
    return
  }
  finish(Boolean(result?.ok), JSON.stringify(result?.details ?? result?.error ?? 'No details'))
})

async function verifyAnalyticsIpc() {
  const capture = captureAnalyticsBatches()
  process.env.APP_ROOT = appDirectory
  const rendererDirectory = path.join(appDirectory, 'dist')
  const page = path.join(rendererDirectory, 'index.html')
  await mkdir(rendererDirectory)
  await writeFile(page, '<!doctype html><title>Analytics test</title><body></body>')
  const options = {
    show: false,
    webPreferences: {
      preload: path.join(appDirectory, 'preload.cjs'),
      nodeIntegrationInSubFrames: true,
      contextIsolation: true,
      sandbox: false,
    },
  }
  const main = new BrowserWindow(options)
  const extra = new BrowserWindow(options)
  try {
    registerAnalyticsWindow(main.webContents.id)
    registerAnalyticsIpc()
    await startAnalytics()
    await Promise.all([main.loadFile(page), extra.loadFile(page)])
    await main.webContents.executeJavaScript(`new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.onload = () => resolve(true);
      frame.src = 'index.html?child';
      document.body.append(frame);
    })`)

    const send = `Promise.all([
      llmElectronHarness.trackProviderPicker(),
      llmElectronHarness.setAnalyticsContext(),
      llmElectronHarness.markAnalyticsActive(),
    ])`
    await main.webContents.mainFrame.frames[0].executeJavaScript(send)
    await extra.webContents.executeJavaScript(send)
    await flushAnalytics()
    assert.deepEqual(capture.events.map(({ payload }) => payload.name).sort(), [
      'app_started', 'installation_first_seen',
    ])

    capture.events.length = 0
    await main.webContents.executeJavaScript(send)
    await flushAnalytics()
    assert.deepEqual(capture.events.map(({ payload }) => payload.name).sort(), [
      'app_active', 'app_ready', 'provider_picker_opened',
    ])
    console.log('Analytics IPC accepted the file-based main frame and rejected other senders.')
  } finally {
    capture.restore()
    main.destroy()
    extra.destroy()
  }
}

app.whenReady().then(async () => {
  timeoutId = setTimeout(() => finish(false, 'Timed out waiting for renderer results'), 45000)
  await verifyAnalyticsIpc()
  server.listen(0, '127.0.0.1', async () => {
    const address = server.address()
    if (!address || typeof address === 'string') {
      finish(false, 'Could not start the local mock server')
      return
    }

    const settingResult = setProxySettings({
      mode: 'custom',
      custom: { protocol: 'http', host: '127.0.0.1', port: address.port },
    })
    if (!settingResult.ok) return finish(false, 'Could not configure the harness proxy')
    windowInstance = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(appDirectory, 'preload.cjs'),
        sandbox: false,
      },
    })
    windowInstance.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) console.error(`Renderer console: ${message}`)
    })
    windowInstance.webContents.on('did-fail-load', (_event, code, description) => {
      finish(false, `Renderer failed to load (${code}): ${description}`)
    })
    await windowInstance.loadFile(path.join(appDirectory, 'index.html'), {
      query: { baseUrl: `http://127.0.0.1:${address.port}/v1` },
    })
  })
}).catch((error) => finish(false, error.stack))

app.on('window-all-closed', () => {
  if (windowInstance && !finished) finish(false, 'Renderer window closed before reporting results')
})
