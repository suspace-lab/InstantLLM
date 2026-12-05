const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'preload', 'services.js'), 'utf8')

function createPreload({
  secureStorage = true,
  utoolsCryptoStorage = false,
  firstByteTimeout,
  dbStorageValues = new Map(),
  cloudState = 0,
  aiModels = [{ id: 'utools-model', label: 'uTools Model', description: 'test model' }],
  aiImplementation,
  openDialogPath,
  saveDialogPath,
  isDev = false
} = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'instant-llm-services-'))
  const sentEvents = []
  const clipboard = []
  const createdWindows = []
  const createdWindowOptions = []
  const createdWindowStates = []
  const ipcListeners = new Map()
  const dispatchedEvents = []
  const aiCalls = []
  let mainWindowShown = 0
  const cryptoValues = new Map()
  const utools = {
    isDev: () => isDev,
    getPath: () => userData,
    getCursorScreenPoint: () => ({ x: 80, y: 80 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 900, height: 700 } }),
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 900, height: 700 } }),
    dbStorage: {
      setItem: (key, value) => dbStorageValues.set(key, value),
      getItem: key => dbStorageValues.get(key),
      removeItem: key => dbStorageValues.delete(key)
    },
    db: {
      replicateStateFromCloud: () => cloudState
    },
    allAiModels: async () => aiModels,
    ai(option, callback) {
      aiCalls.push(option)
      if (aiImplementation) return aiImplementation(option, callback)
      let rejectCall
      const call = new Promise((resolve, reject) => {
        rejectCall = reject
        queueMicrotask(() => {
          callback?.({ role: 'assistant', reasoning_content: '先想' })
          callback?.({ role: 'assistant', content: 'uTools 回答' })
          resolve(callback ? undefined : { role: 'assistant', content: 'uTools 回答' })
        })
      })
      call.abort = () => {
        const error = new Error('aborted')
        error.code = 'CANCELLED'
        rejectCall(error)
      }
      return call
    },
    showOpenDialog: () => openDialogPath ? [openDialogPath] : undefined,
    showSaveDialog: () => saveDialogPath,
    redirectAiModelsSetting() {},
    createBrowserWindow(_url, _options, ready) {
      createdWindows.push(_url)
      createdWindowOptions.push(_options)
      const state = { shown: false, shownInactive: false, shownInactiveCount: 0, hidden: false, closed: false, position: null }
      createdWindowStates.push(state)
      const win = {
        webContents: { send: (name, content) => sentEvents.push({ name, content }) },
        show() { state.shown = true; state.hidden = false },
        showInactive() { state.shown = true; state.shownInactive = true; state.shownInactiveCount += 1; state.hidden = false },
        hide() { state.hidden = true },
        close() { state.closed = true },
        isDestroyed() { return state.closed },
        getBounds() {
          const position = state.position || { x: _options.x, y: _options.y }
          return { x: position.x, y: position.y, width: _options.width, height: _options.height }
        },
        setPosition(x, y) { state.position = { x, y } },
        setAlwaysOnTop() {}
      }
      queueMicrotask(() => ready())
      return win
    },
    showMainWindow() { mainWindowShown += 1 }
  }
  if (utoolsCryptoStorage) {
    utools.dbCryptoStorage = {
      setItem: (key, value) => cryptoValues.set(key, value),
      getItem: key => cryptoValues.get(key),
      removeItem: key => cryptoValues.delete(key)
    }
  }
  const window = {
    dispatchEvent: event => dispatchedEvents.push(event),
    utools
  }
  const electron = {
    clipboard: { writeText: value => clipboard.push(value) },
    ipcRenderer: { on: (name, callback) => ipcListeners.set(name, callback) },
    safeStorage: {
      isEncryptionAvailable: () => secureStorage,
      encryptString: value => Buffer.from('encrypted:' + value),
      decryptString: value => value.toString().replace(/^encrypted:/, '')
    }
  }
  const context = {
    window,
    Buffer,
    URL,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    CustomEvent: class {
      constructor(type, init) {
        this.type = type
        this.detail = init?.detail
      }
    },
    process,
    console,
    require: id => id === 'electron' ? electron : require(id)
  }
  const runtimeSource = firstByteTimeout ? source.replace('const FIRST_BYTE_TIMEOUT = 30000', 'const FIRST_BYTE_TIMEOUT = ' + firstByteTimeout) : source
  vm.runInNewContext(runtimeSource, context, { filename: 'services.js' })
  return {
    services: window.services,
    sentEvents,
    clipboard,
    createdWindows,
    createdWindowOptions,
    createdWindowStates,
    dispatchedEvents,
    aiCalls,
    cryptoValues,
    dbStorageValues,
    userData,
    mainWindowWasShown: () => mainWindowShown > 0,
    emitResultAction(action) { ipcListeners.get('instant-llm:result-action')?.({}, action) }
  }
}

test('floating-window appearance persists in uTools dbStorage across plugin sessions', () => {
  const sharedStorage = new Map()
  const firstSession = createPreload({ dbStorageValues: sharedStorage })
  assert.equal(firstSession.services.getFloatingThemePreference(), null)
  assert.equal(firstSession.services.setFloatingThemePreference('light'), true)
  assert.equal(firstSession.services.getFloatingThemePreference(), 'light')

  const nextSession = createPreload({ dbStorageValues: sharedStorage })
  assert.equal(nextSession.services.getFloatingThemePreference(), 'light')
  nextSession.services.setFloatingThemePreference('system')
  assert.equal(nextSession.services.getFloatingThemePreference(), 'system')
})

test('template and public API config persist in uTools cloud-synced storage', () => {
  const sharedStorage = new Map()
  const firstSession = createPreload({ dbStorageValues: sharedStorage })
  const apis = [{ id: 'api-1', baseUrl: 'https://example.com/v1', model: 'demo' }]
  const templates = [{ id: 'template-1', name: '摘要', apiId: 'api-1' }]

  assert.equal(firstSession.services.setSyncedConfig('instant-llm/apis', apis), true)
  assert.equal(firstSession.services.setSyncedConfig('instant-llm/templates', templates), true)
  assert.equal(firstSession.services.setSyncedConfig('unrelated-key', 'blocked'), false)

  const nextSession = createPreload({ dbStorageValues: sharedStorage })
  assert.equal(JSON.stringify(nextSession.services.getSyncedConfig('instant-llm/apis')), JSON.stringify(apis))
  assert.equal(JSON.stringify(nextSession.services.getSyncedConfig('instant-llm/templates')), JSON.stringify(templates))
  assert.equal(nextSession.services.getSyncedConfig('unrelated-key'), undefined)
})

test('development config, theme, secrets, and cloud bootstrap are isolated from production', () => {
  const sharedStorage = new Map([
    ['instant-llm/apis', [{ id: 'prod-api', model: 'production' }]],
    ['instant-llm/floating-theme', 'light']
  ])
  const development = createPreload({ dbStorageValues: sharedStorage, utoolsCryptoStorage: true, cloudState: 1, isDev: true })

  assert.equal(development.services.isDevelopment(), true)
  assert.equal(development.services.getSyncedConfig('instant-llm/apis'), undefined)
  assert.equal(development.services.getFloatingThemePreference(), null)
  assert.equal(development.services.cloudSyncState(), null)

  development.services.setSyncedConfig('instant-llm/apis', [{ id: 'dev-api', model: 'development' }])
  development.services.setFloatingThemePreference('dark')
  development.services.setSecret('api-key', 'development-secret')

  assert.equal(sharedStorage.get('instant-llm/apis')[0].id, 'prod-api')
  assert.equal(sharedStorage.get('instant-llm/floating-theme'), 'light')
  assert.equal(sharedStorage.get('instant-llm-dev/apis')[0].id, 'dev-api')
  assert.equal(sharedStorage.get('instant-llm-dev/floating-theme'), 'dark')
  assert.equal(development.cryptoValues.has('instant-llm/secret/api-key'), false)
  assert.equal(development.cryptoValues.get('instant-llm-dev/secret/api-key'), 'development-secret')
})

test('production config writes retain rolling recovery snapshots', () => {
  const original = [{ id: 'prod-api', model: 'original' }]
  const sharedStorage = new Map([['instant-llm/apis', original]])
  const production = createPreload({ dbStorageValues: sharedStorage })

  production.services.setSyncedConfig('instant-llm/apis', [{ id: 'prod-api', model: 'updated' }])

  const backups = sharedStorage.get('instant-llm/config-backups')
  assert.equal(backups.length, 1)
  assert.equal(backups[0].key, 'instant-llm/apis')
  assert.equal(backups[0].value[0].model, 'original')
})

test('unchanged production config does not trigger another database revision', () => {
  const original = [{ id: 'prod-api', model: 'original' }]
  const sharedStorage = new Map([['instant-llm/apis', original]])
  let writes = 0
  const production = createPreload({ dbStorageValues: sharedStorage })
  const originalSet = sharedStorage.set.bind(sharedStorage)
  sharedStorage.set = (key, value) => { writes += 1; return originalSet(key, value) }

  production.services.setSyncedConfig('instant-llm/apis', JSON.parse(JSON.stringify(original)))

  assert.equal(writes, 0)
  assert.equal(sharedStorage.has('instant-llm/config-backups'), false)
})

test('cloud-synced structured config is detached from reactive-style proxy values', () => {
  const preview = createPreload()
  const source = [{ id: 'template-1', name: '摘要', inference: { temperature: 0.2 } }]
  const proxied = new Proxy(source, {})

  assert.throws(() => structuredClone(proxied), { name: 'DataCloneError' })
  assert.equal(preview.services.setSyncedConfig('instant-llm/templates', proxied), true)

  const stored = preview.dbStorageValues.get('instant-llm/templates')
  assert.equal(JSON.stringify(stored), JSON.stringify(source))
  assert.notEqual(stored, proxied)
  assert.notEqual(stored[0], source[0])

  source[0].name = '已修改'
  source[0].inference.temperature = 0.9
  assert.equal(stored[0].name, '摘要')
  assert.equal(stored[0].inference.temperature, 0.2)
})

test('preload exposes cloud replication state and uTools AI models', async () => {
  const preview = createPreload({ cloudState: 1 })
  assert.equal(preview.services.cloudSyncState(), 1)
  const models = await preview.services.getUtoolsAiModels()
  assert.equal(models[0].id, 'utools-model')
})

test('uTools AI provider streams through the existing inline result contract', async () => {
  const preview = createPreload()
  const thinking = []
  const content = []
  const result = await preview.services.streamInline(
    { id: 'utools-ai-1', providerId: 'utools-ai', model: 'utools-model' },
    '系统提示',
    '输入文本',
    {},
    {
      onThinkingChunk: chunk => thinking.push(chunk),
      onChunk: chunk => content.push(chunk)
    }
  )

  assert.deepEqual(thinking, ['先想'])
  assert.deepEqual(content, ['uTools 回答'])
  assert.equal(result.thinking, '先想')
  assert.equal(result.content, 'uTools 回答')
  assert.equal(preview.aiCalls[0].model, 'utools-model')
  assert.deepEqual(
    Array.from(preview.aiCalls[0].messages, message => [message.role, message.content]),
    [['system', '系统提示'], ['user', '输入文本']]
  )
})

test('uTools AI provider reuses the floating result window pipeline', async () => {
  const preview = createPreload()
  const result = await preview.services.streamToFloating(
    { id: 'utools-ai-floating', providerId: 'utools-ai', model: 'utools-model' },
    '系统提示',
    '输入文本',
    'uTools AI 测试',
    {}
  )

  assert.equal(result.content, 'uTools 回答')
  assert.equal(result.thinking, '先想')
  assert.equal(preview.createdWindows.length, 2)
  assert.ok(preview.sentEvents.some(event => event.name === 'instant-llm:chunk' && event.content === 'uTools 回答'))
})

test('uTools AI provider rejects thinking-only responses as empty answers', async () => {
  const preview = createPreload({
    aiImplementation(_option, callback) {
      const call = Promise.resolve().then(() => callback({ role: 'assistant', reasoning_content: '只有推理' }))
      call.abort = () => {}
      return call
    }
  })

  await assert.rejects(
    preview.services.streamInline(
      { id: 'utools-ai-empty', providerId: 'utools-ai', model: 'utools-model' },
      '系统提示',
      '输入文本',
      {}
    ),
    error => error.code === 'EMPTY_RESPONSE'
  )
})

test('uTools AI provider enforces the first-byte timeout and aborts the host call', async () => {
  let aborted = false
  const preview = createPreload({
    firstByteTimeout: 10,
    aiImplementation() {
      const call = new Promise(() => {})
      call.abort = () => { aborted = true }
      return call
    }
  })

  await assert.rejects(
    preview.services.streamInline(
      { id: 'utools-ai-timeout', providerId: 'utools-ai', model: 'utools-model' },
      '系统提示',
      '输入文本',
      {}
    ),
    error => error.code === 'FIRST_BYTE_TIMEOUT'
  )
  assert.equal(aborted, true)
})

test('native template import and export use uTools file dialogs', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'instant-llm-dialogs-'))
  const importPath = path.join(folder, 'import.json')
  const exportPath = path.join(folder, 'export.json')
  fs.writeFileSync(importPath, '{"templates":[{"name":"摘要"}]}')
  const preview = createPreload({ openDialogPath: importPath, saveDialogPath: exportPath })

  const imported = preview.services.importTemplatesFile()
  assert.equal(imported.path, importPath)
  assert.match(imported.content, /摘要/)

  const exported = preview.services.exportTemplatesFile('{"templates":[]}')
  assert.equal(exported.path, exportPath)
  assert.equal(fs.readFileSync(exportPath, 'utf8'), '{"templates":[]}')
})

function startMockServer() {
  const requests = []
  let flakyAttempts = 0
  const server = http.createServer(async (request, response) => {
    const body = []
    for await (const chunk of request) body.push(chunk)
    requests.push({ path: request.url, headers: request.headers, body: JSON.parse(Buffer.concat(body).toString()) })

    if (request.url.startsWith('/unauthorized/')) {
      response.writeHead(401, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'invalid key' } }))
      return
    }
    if (request.url.startsWith('/limited/')) {
      response.writeHead(429, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'too many requests' } }))
      return
    }
    if (request.url.startsWith('/server-error/')) {
      response.writeHead(503, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'temporarily unavailable' } }))
      return
    }
    if (request.url.startsWith('/slow/')) {
      setTimeout(() => {
        if (!response.destroyed) {
          response.writeHead(200, { 'Content-Type': 'application/json' })
          response.end(JSON.stringify({ choices: [{ message: { content: 'late' } }] }))
        }
      }, 60)
      return
    }
    if (request.url.startsWith('/hold/')) {
      setTimeout(() => {
        if (!response.destroyed) {
          response.writeHead(200, { 'Content-Type': 'text/event-stream' })
          response.end('data: {"choices":[{"delta":{"content":"late"}}]}\n\ndata: [DONE]\n\n')
        }
      }, 60)
      return
    }
    if (request.url.startsWith('/flaky/')) {
      flakyAttempts += 1
      if (flakyAttempts === 1) {
        response.writeHead(503, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'retry me' } }))
      } else {
        response.writeHead(200, { 'Content-Type': 'text/event-stream' })
        response.end('data: {"choices":[{"delta":{"content":"recovered"}}]}\n\ndata: [DONE]\n\n')
      }
      return
    }
    if (request.url.startsWith('/stream/')) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write('data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}\n\n')
      response.write('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n')
      response.end('data: [DONE]\n\n')
      return
    }
    if (request.url.startsWith('/delayed-stream/')) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.flushHeaders()
      setTimeout(() => {
        response.end('data: {"choices":[{"delta":{"content":"稍后"}}]}\n\ndata: [DONE]\n\n')
      }, 40)
      return
    }
    if (request.url.startsWith('/thinking-stream/')) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write('data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}\n\n')
      setTimeout(() => {
        response.end('data: {"choices":[{"delta":{"content":"答案"}}]}\n\ndata: [DONE]\n\n')
      }, 40)
      return
    }
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }))
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    resolve({ server, requests, baseUrl: 'http://127.0.0.1:' + port })
  }))
}

test('preload service sends API key and custom headers without allowing a content-length override', async () => {
  const mock = await startMockServer()
  try {
    const { services } = createPreload()
    await services.testConnection({
      baseUrl: mock.baseUrl,
      model: 'demo-model',
      apiKey: 'test-key',
      headers: { 'X-Client': 'Instant LLM test', 'Content-Length': '1' }
    })
    const request = mock.requests[0]
    assert.equal(request.path, '/chat/completions')
    assert.equal(request.headers.authorization, 'Bearer test-key')
    assert.equal(request.headers['x-client'], 'Instant LLM test')
    assert.notEqual(request.headers['content-length'], '1')
    assert.equal(request.body.model, 'demo-model')
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('preload service omits Authorization for keyless local-model requests', async () => {
  const mock = await startMockServer()
  try {
    const { services } = createPreload()
    await services.testConnection({ baseUrl: mock.baseUrl, model: 'local-model', apiKey: '', headers: {} })
    assert.equal(mock.requests[0].headers.authorization, undefined)
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('preload service classifies HTTP errors and streams thinking plus answer into its result window', async () => {
  const mock = await startMockServer()
  try {
    const { services, sentEvents } = createPreload()
    await assert.rejects(
      () => services.testConnection({ baseUrl: mock.baseUrl + '/unauthorized', model: 'demo', apiKey: 'bad' }),
      /认证失败（401）：invalid key/
    )
    await assert.rejects(
      () => services.testConnection({ baseUrl: mock.baseUrl + '/limited', model: 'demo', apiKey: 'key' }),
      /请求过于频繁或已触发限流（429）：too many requests/
    )
    await assert.rejects(
      () => services.testConnection({ baseUrl: mock.baseUrl + '/server-error', model: 'demo', apiKey: 'key' }),
      /服务端暂时不可用（503）：temporarily unavailable/
    )
    const result = await services.streamToFloating(
      { baseUrl: mock.baseUrl + '/stream', model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '输入文本',
      '流式测试',
      { temperature: 0.2, maxTokens: 24, reasoningEffort: 'custom-effort-v2' }
    )
    assert.equal(result.content, '你好')
    assert.equal(result.thinking, '先想')
    assert.ok(sentEvents.some(event => event.name === 'instant-llm:thinking' && event.content === '先想'))
    assert.ok(sentEvents.some(event => event.name === 'instant-llm:chunk' && event.content === '你好'))
    assert.ok(sentEvents.some(event => event.name === 'instant-llm:status' && event.content.status === 'completed'))
    const streamRequest = mock.requests.find(request => request.path === '/stream/chat/completions')
    assert.equal(streamRequest.body.stream, true)
    assert.equal(streamRequest.body.temperature, 0.2)
    assert.equal(streamRequest.body.max_tokens, 24)
    assert.equal(streamRequest.body.reasoning_effort, 'custom-effort-v2')
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('inline streaming returns thinking and answer without creating a floating window', async () => {
  const mock = await startMockServer()
  try {
    const preview = createPreload()
    const chunks = []
    const thinkingChunks = []
    const result = await preview.services.streamInline(
      { baseUrl: mock.baseUrl + '/stream', model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '输入文本',
      { temperature: 0.2 },
      {
        onThinkingChunk: chunk => thinkingChunks.push(chunk),
        onChunk: chunk => chunks.push(chunk)
      }
    )
    assert.equal(result.content, '你好')
    assert.equal(result.thinking, '先想')
    assert.deepEqual(chunks, ['你好'])
    assert.deepEqual(thinkingChunks, ['先想'])
    assert.equal(preview.createdWindows.length, 0)
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('streaming requests show only the orbit loader until the first answer token', async () => {
  const mock = await startMockServer()
  try {
    const preview = createPreload()
    const pending = preview.services.streamToFloating(
      { baseUrl: mock.baseUrl + '/delayed-stream', model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '输入文本',
      '首 token 测试',
      {},
      'light'
    )
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(preview.createdWindows.length, 1)
    assert.match(preview.createdWindows[0], /^loading\.html\?requestId=/)
    assert.equal(new URL(preview.createdWindows[0], 'http://localhost').searchParams.get('theme'), 'light')
    assert.equal(preview.createdWindowStates[0].shown, true)
    assert.equal(preview.createdWindowStates[0].closed, false)
    assert.equal(preview.createdWindowOptions[0].webPreferences.backgroundThrottling, false)

    const result = await pending
    assert.equal(result.content, '稍后')
    assert.match(preview.createdWindows[1], /^result\.html\?requestId=/)
    assert.equal(new URL(preview.createdWindows[1], 'http://localhost').searchParams.get('theme'), 'light')
    assert.equal(preview.createdWindowStates[0].closed, true)
    assert.equal(preview.createdWindowStates[1].shown, true)
    assert.equal(preview.createdWindowStates[1].shownInactive, true)
    preview.services.cancelActiveRequest()
    const statuses = preview.sentEvents.filter(event => event.name === 'instant-llm:status')
    assert.equal(statuses[statuses.length - 1].content.status, 'completed')
    assert.equal(statuses.some(event => event.content.status === 'cancelling'), false)
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('floating-window theme defaults to dark and rejects unsupported values', async () => {
  const mock = await startMockServer()
  try {
    const defaultTheme = createPreload()
    await defaultTheme.services.streamToFloating(
      { baseUrl: mock.baseUrl, model: 'demo', apiKey: '', headers: {} },
      '',
      '输入文本',
      '默认主题',
      {}
    )
    assert.equal(new URL(defaultTheme.createdWindows[0], 'http://localhost').searchParams.get('theme'), 'dark')
    assert.equal(new URL(defaultTheme.createdWindows[1], 'http://localhost').searchParams.get('theme'), 'dark')

    const invalidTheme = createPreload()
    await invalidTheme.services.streamToFloating(
      { baseUrl: mock.baseUrl, model: 'demo', apiKey: '', headers: {} },
      '',
      '输入文本',
      '无效主题',
      {},
      'sepia'
    )
    assert.equal(new URL(invalidTheme.createdWindows[0], 'http://localhost').searchParams.get('theme'), 'dark')
    assert.equal(new URL(invalidTheme.createdWindows[1], 'http://localhost').searchParams.get('theme'), 'dark')
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('thinking tokens keep the loader visible, update its capsule, and pass elapsed time to the result', async () => {
  const mock = await startMockServer()
  try {
    const preview = createPreload()
    const pending = preview.services.streamToFloating(
      { baseUrl: mock.baseUrl + '/thinking-stream', model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '输入文本',
      '推理测试',
      {}
    )
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(preview.createdWindows.length, 1)
    assert.match(preview.createdWindows[0], /^loading\.html\?requestId=/)
    assert.equal(preview.createdWindowStates[0].closed, false)
    assert.ok(preview.sentEvents.some(event => event.name === 'instant-llm:token-count' && event.content === 2))
    preview.createdWindowStates[0].position = { x: 200, y: 150 }

    const result = await pending
    assert.equal(result.thinking, '先想')
    assert.equal(result.content, '答案')
    assert.match(preview.createdWindows[1], /^result\.html\?requestId=/)
    assert.equal(preview.createdWindowOptions[1].x, 232)
    assert.equal(preview.createdWindowOptions[1].y, 158)
    assert.equal(preview.createdWindowStates[0].closed, true)
    const duration = preview.sentEvents.find(event => event.name === 'instant-llm:thinking-duration')
    assert.ok(duration)
    assert.ok(duration.content >= 30)
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('preload service ends a request when the first response byte exceeds its timeout', async () => {
  const mock = await startMockServer()
  try {
    const { services } = createPreload({ firstByteTimeout: 10 })
    await assert.rejects(
      () => services.testConnection({ baseUrl: mock.baseUrl + '/slow', model: 'demo', apiKey: '' }),
      /等待模型响应超过 30 秒/
    )
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('preload service cancels every active request when the plugin exits', async () => {
  const mock = await startMockServer()
  try {
    const { services } = createPreload()
    const request = services.streamToFloating(
      { baseUrl: mock.baseUrl + '/hold', model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '输入文本',
      '取消测试',
      {}
    )
    setTimeout(() => services.cancelActiveRequest(), 5)
    await assert.rejects(() => request, /插件已退出，已停止请求。/)
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('result-window stop and retry actions control the matching request', async () => {
  const mock = await startMockServer()
  try {
    const stopped = createPreload()
    const pending = stopped.services.streamToFloating(
      { baseUrl: mock.baseUrl + '/hold', model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '输入文本',
      '停止测试',
      {}
    )
    const stopId = new URL(stopped.createdWindows[0], 'http://localhost').searchParams.get('requestId')
    stopped.emitResultAction({ requestId: stopId, type: 'stop' })
    await assert.rejects(() => pending, /已停止请求。/)

    const retried = createPreload()
    await assert.rejects(
      () => retried.services.streamToFloating(
        { id: 'api-retry', baseUrl: mock.baseUrl + '/flaky', model: 'demo', apiKey: '', headers: {} },
        '系统提示',
        '输入文本',
        '重试测试',
        {}
      ),
      /服务端暂时不可用（503）：retry me/
    )
    const retryId = new URL(retried.createdWindows[0], 'http://localhost').searchParams.get('requestId')
    retried.emitResultAction({ requestId: retryId, type: 'retry' })
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.ok(retried.sentEvents.some(event => event.name === 'instant-llm:chunk' && event.content === 'recovered'))
    assert.ok(retried.sentEvents.some(event => event.name === 'instant-llm:status' && event.content.status === 'completed'))
    assert.ok(retried.createdWindowStates[1].shownInactiveCount >= 2)
    retried.emitResultAction({ requestId: retryId, type: 'open-settings' })
    assert.equal(retried.mainWindowWasShown(), true)
    assert.equal(retried.dispatchedEvents[0].type, 'instant-llm:open-settings')
    assert.equal(retried.dispatchedEvents[0].detail.apiId, 'api-retry')
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('result-window continue action keeps the current conversation context', async () => {
  const mock = await startMockServer()
  try {
    const preview = createPreload()
    await preview.services.streamToFloating(
      { baseUrl: mock.baseUrl + '/stream', model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '原始问题',
      '续聊测试',
      {}
    )
    const requestId = new URL(preview.createdWindows[0], 'http://localhost').searchParams.get('requestId')
    preview.emitResultAction({ requestId, type: 'continue', content: '继续追问' })
    await new Promise(resolve => setTimeout(resolve, 20))

    const requests = mock.requests.filter(request => request.path === '/stream/chat/completions')
    assert.equal(requests.length, 2)
    assert.deepEqual(
      requests[1].body.messages.map(message => [message.role, message.content]),
      [
        ['system', '系统提示'],
        ['user', '原始问题'],
        ['assistant', '你好'],
        ['user', '继续追问']
      ]
    )
    assert.ok(preview.sentEvents.some(event => event.name === 'instant-llm:follow-up' && event.content === '继续追问'))
    assert.equal(preview.createdWindows.length, 2)
    assert.equal(preview.createdWindowStates[1].hidden, false)
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('result window restores a safe size and saves the user-adjusted size on close', async () => {
  const mock = await startMockServer()
  try {
    const preview = createPreload()
    fs.writeFileSync(path.join(preview.userData, 'instant-llm-result-window.json'), JSON.stringify({ width: 9000, height: 50 }))
    await preview.services.streamToFloating(
      { id: 'api-size', baseUrl: mock.baseUrl, model: 'demo', apiKey: '', headers: {} },
      '系统提示',
      '输入文本',
      '尺寸测试',
      {}
    )
    assert.equal(preview.createdWindowOptions[0].width, 96)
    assert.equal(preview.createdWindowOptions[0].height, 78)
    assert.equal(preview.createdWindowOptions[0].x, 60)
    assert.equal(preview.createdWindowOptions[0].y, 56)
    assert.equal(preview.createdWindowOptions[0].roundedCorners, false)
    assert.equal(preview.createdWindowOptions[1].width, 876)
    assert.equal(preview.createdWindowOptions[1].height, 220)
    assert.equal(preview.createdWindowOptions[1].resizable, true)
    assert.equal(preview.createdWindowOptions[1].movable, true)
    assert.equal(preview.createdWindowOptions[1].thickFrame, true)
    assert.equal(preview.createdWindowOptions[1].roundedCorners, true)
    const requestId = new URL(preview.createdWindows[0], 'http://localhost').searchParams.get('requestId')
    preview.emitResultAction({ requestId, type: 'drag-move', position: { x: 240.4, y: 180.6 } })
    assert.deepEqual(preview.createdWindowStates[1].position, { x: 240, y: 181 })
    preview.emitResultAction({ requestId, type: 'close', size: { width: 640, height: 510 } })
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(preview.userData, 'instant-llm-result-window.json'), 'utf8')), { width: 640, height: 510 })
  } finally {
    await new Promise(resolve => mock.server.close(resolve))
  }
})

test('secret storage never falls back to plaintext when encryption is unavailable', () => {
  const secure = createPreload()
  assert.equal(secure.services.secretStorageStatus().available, true)
  assert.equal(secure.services.secretStorageStatus().backend, 'electron-safe-storage')
  assert.equal(secure.services.setSecret('api-1', 'secret-value'), true)
  assert.equal(secure.services.getSecret('api-1'), 'secret-value')
  const secretFile = path.join(secure.userData, 'instant-llm-secrets.json')
  assert.doesNotMatch(fs.readFileSync(secretFile, 'utf8'), /secret-value/)
  assert.equal(fs.statSync(secretFile).mode & 0o777, 0o600)

  const utoolsCrypto = createPreload({ secureStorage: true, utoolsCryptoStorage: true })
  assert.equal(utoolsCrypto.services.secretStorageStatus().available, true)
  assert.equal(utoolsCrypto.services.secretStorageStatus().backend, 'utools-db-crypto')
  assert.equal(utoolsCrypto.services.setSecret('api-1', 'secret-value'), true)
  assert.equal(utoolsCrypto.services.getSecret('api-1'), 'secret-value')
  assert.equal(fs.existsSync(path.join(utoolsCrypto.userData, 'instant-llm-secrets.json')), false)
  assert.equal(utoolsCrypto.services.deleteSecret('api-1'), true)
  assert.equal(utoolsCrypto.services.getSecret('api-1'), '')

  const unavailable = createPreload({ secureStorage: false, utoolsCryptoStorage: false })
  assert.equal(unavailable.services.secretStorageStatus().available, false)
  assert.equal(unavailable.services.secretStorageStatus().backend, 'unavailable')
  assert.equal(unavailable.services.setSecret('api-1', 'secret-value'), false)
  assert.equal(unavailable.services.getSecret('api-1'), '')
  assert.equal(fs.existsSync(path.join(unavailable.userData, 'instant-llm-secrets.json')), false)
})
