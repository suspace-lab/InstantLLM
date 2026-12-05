const fs = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const path = require('node:path')
const { clipboard, ipcRenderer, safeStorage } = require('electron')

const FIRST_BYTE_TIMEOUT = 30000
const TOTAL_TIMEOUT = 300000
const ERROR_BODY_LIMIT = 6000
const DEFAULT_RESULT_SIZE = { width: 480, height: 380 }
const MIN_RESULT_SIZE = { width: 320, height: 220 }
const LOADER_ORBIT_SIZE = 32
const LOADER_WINDOW_WIDTH = 96
const LOADER_WINDOW_HEIGHT = 78
const LOADER_ORBIT_TOP = 8
const LOADER_CURSOR_GAP = 12
const UTOOLS_SECRET_PREFIX = 'instant-llm/secret/'
const DEV_STORAGE_PREFIX = 'instant-llm-dev/'
const FLOATING_THEME_PREFERENCE_KEY = 'instant-llm/floating-theme'
const CONFIG_BACKUP_KEY = 'instant-llm/config-backups'
const SYNCED_CONFIG_KEYS = new Set([
  'instant-llm/apis',
  'instant-llm/templates',
  'instant-llm/schema-version'
])
const activeRequests = new Map()

function isDevelopment() {
  try {
    return Boolean(window.utools?.isDev?.())
  } catch {
    return false
  }
}

function scopedStorageKey(key) {
  if (!isDevelopment() || !String(key).startsWith('instant-llm/')) return key
  return DEV_STORAGE_PREFIX + String(key).slice('instant-llm/'.length)
}

function readStorageItem(key) {
  const storage = window.utools?.dbStorage
  if (!storage) return undefined
  const scopedKey = scopedStorageKey(key)
  const value = storage.getItem(scopedKey)
  return value
}

function backupProductionConfig(key) {
  if (isDevelopment() || !SYNCED_CONFIG_KEYS.has(key)) return
  const storage = window.utools?.dbStorage
  const previous = storage?.getItem(key)
  if (previous === undefined || previous === null) return
  const storedBackups = storage.getItem(CONFIG_BACKUP_KEY)
  const backups = Array.isArray(storedBackups) ? storedBackups : []
  const serialized = JSON.stringify(previous)
  const latestForKey = backups.find(entry => entry?.key === key)
  if (latestForKey && JSON.stringify(latestForKey.value) === serialized) return
  backups.unshift({ key, createdAt: new Date().toISOString(), value: JSON.parse(serialized) })
  storage.setItem(CONFIG_BACKUP_KEY, backups.slice(0, 20))
}

function getChatCompletionsUrl(baseUrl) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '')
  if (!base) throw new Error('请填写 API Base URL。')
  return base.endsWith('/chat/completions') ? base : base + '/chat/completions'
}

function alwaysOnTop(win) {
  try { win.setAlwaysOnTop(true, 'floating') } catch { win.setAlwaysOnTop(true) }
}

function workAreaFor(cursor) {
  const display = window.utools.getDisplayNearestPoint(cursor) || window.utools.getPrimaryDisplay()
  return display.workArea || display.bounds
}

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum))
}

function floatingPosition(cursor, width, height) {
  const area = workAreaFor(cursor)
  const margin = 12
  let x = cursor.x + margin
  let y = cursor.y + margin
  if (x + width > area.x + area.width - margin) x = cursor.x - width - margin
  if (y + height > area.y + area.height - margin) y = cursor.y - height - margin
  return {
    x: clamp(x, area.x + margin, area.x + area.width - width - margin),
    y: clamp(y, area.y + margin, area.y + area.height - height - margin)
  }
}

function loaderPosition(cursor) {
  const area = workAreaFor(cursor)
  const orbitLeft = (LOADER_WINDOW_WIDTH - LOADER_ORBIT_SIZE) / 2
  const orbitCenterY = LOADER_ORBIT_TOP + LOADER_ORBIT_SIZE / 2
  return {
    x: clamp(
      cursor.x + LOADER_CURSOR_GAP - orbitLeft,
      area.x,
      area.x + area.width - LOADER_WINDOW_WIDTH
    ),
    y: clamp(
      cursor.y - orbitCenterY,
      area.y,
      area.y + area.height - LOADER_WINDOW_HEIGHT
    )
  }
}

function anchoredPosition(anchor, width, height) {
  const area = workAreaFor(anchor)
  const margin = 12
  return {
    x: clamp(anchor.x, area.x + margin, area.x + area.width - width - margin),
    y: clamp(anchor.y, area.y + margin, area.y + area.height - height - margin)
  }
}

function loaderResultAnchor(loader, cursor) {
  const fallback = loaderPosition(cursor)
  let bounds = fallback
  try {
    const current = loader?.getBounds?.()
    if (Number.isFinite(current?.x) && Number.isFinite(current?.y)) bounds = current
  } catch {}
  return {
    x: bounds.x + (LOADER_WINDOW_WIDTH - LOADER_ORBIT_SIZE) / 2,
    y: bounds.y + LOADER_ORBIT_TOP
  }
}

function normalizeFloatingTheme(value) {
  return value === 'light' || value === 'system' ? value : 'dark'
}

function getFloatingThemePreference() {
  try {
    const value = readStorageItem(FLOATING_THEME_PREFERENCE_KEY)
    return value === 'dark' || value === 'light' || value === 'system' ? value : null
  } catch {
    return null
  }
}

function setFloatingThemePreference(value) {
  const normalized = normalizeFloatingTheme(value)
  try {
    if (!window.utools?.dbStorage) return false
    window.utools.dbStorage.setItem(scopedStorageKey(FLOATING_THEME_PREFERENCE_KEY), normalized)
    return true
  } catch {
    return false
  }
}

function getSyncedConfig(key) {
  if (!SYNCED_CONFIG_KEYS.has(key)) return undefined
  try {
    return readStorageItem(key)
  } catch {
    return undefined
  }
}

function setSyncedConfig(key, value) {
  if (!SYNCED_CONFIG_KEYS.has(key)) return false
  try {
    if (!window.utools?.dbStorage) return false
    // Vue state is proxied and cannot cross uTools' structured-clone boundary.
    // Persist a detached JSON snapshot so templates and any future structured
    // configuration use the same cloud-safe representation.
    const snapshot = JSON.parse(JSON.stringify(value))
    const scopedKey = scopedStorageKey(key)
    const current = window.utools.dbStorage.getItem(scopedKey)
    if (current !== undefined && current !== null && JSON.stringify(current) === JSON.stringify(snapshot)) return true
    backupProductionConfig(key)
    window.utools.dbStorage.setItem(scopedKey, snapshot)
    return true
  } catch {
    return false
  }
}

function cloudSyncState() {
  if (isDevelopment()) return null
  try {
    return window.utools?.db?.replicateStateFromCloud?.()
  } catch {
    return null
  }
}

function getUtoolsAiModels() {
  if (typeof window.utools?.allAiModels !== 'function') return Promise.resolve([])
  return window.utools.allAiModels().then(models => Array.isArray(models) ? models : [])
}

function redirectAiModelsSetting() {
  if (typeof window.utools?.redirectAiModelsSetting !== 'function') return false
  try {
    window.utools.redirectAiModelsSetting()
    return true
  } catch {
    return false
  }
}

function exportTemplatesFile(content) {
  try {
    const file = window.utools?.showSaveDialog?.({
      title: '导出 Instant LLM 模板',
      defaultPath: 'instant-llm-templates.json',
      buttonLabel: '导出',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['showOverwriteConfirmation', 'createDirectory']
    })
    if (!file) return { cancelled: true }
    fs.writeFileSync(file, String(content || ''), { encoding: 'utf8', mode: 0o600 })
    return { cancelled: false, path: file }
  } catch (error) {
    throw new Error('导出模板失败：' + (error instanceof Error ? error.message : String(error)))
  }
}

function importTemplatesFile() {
  try {
    const files = window.utools?.showOpenDialog?.({
      title: '导入 Instant LLM 模板',
      buttonLabel: '导入',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    })
    const file = files?.[0]
    if (!file) return { cancelled: true }
    return { cancelled: false, path: file, content: fs.readFileSync(file, 'utf8') }
  } catch (error) {
    throw new Error('导入模板失败：' + (error instanceof Error ? error.message : String(error)))
  }
}

function floatingWindowUrl(file, requestId, theme) {
  return file + '?requestId=' + encodeURIComponent(requestId) + '&theme=' + encodeURIComponent(normalizeFloatingTheme(theme))
}

function createWindow(url, options, onReady, showWithoutFocus = false) {
  const win = window.utools.createBrowserWindow(url, {
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    thickFrame: false,
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    closable: true,
    ...options
  }, () => {
    onReady(win)
    if (win.__instantLlmDismissed) return
    if (showWithoutFocus && typeof win.showInactive === 'function') win.showInactive()
    else win.show()
    alwaysOnTop(win)
  })
  return win
}

function createResultWindow(cursor, requestId, title, onReady, anchor, theme) {
  const { width, height } = resultWindowSize(anchor || cursor)
  const position = anchor ? anchoredPosition(anchor, width, height) : floatingPosition(cursor, width, height)
  return createWindow(floatingWindowUrl('result.html', requestId, theme), {
    width,
    height,
    x: position.x,
    y: position.y,
    minWidth: MIN_RESULT_SIZE.width,
    minHeight: MIN_RESULT_SIZE.height,
    resizable: true,
    movable: true,
    thickFrame: true,
    roundedCorners: true,
    webPreferences: { preload: 'preload/result.js' }
  }, win => {
    win.webContents.send('instant-llm:result', { title, content: '' })
    onReady(win)
  }, true)
}

function createLoaderWindow(cursor, requestId, onReady, theme) {
  const position = loaderPosition(cursor)
  return createWindow(floatingWindowUrl('loading.html', requestId, theme), {
    width: LOADER_WINDOW_WIDTH,
    height: LOADER_WINDOW_HEIGHT,
    x: position.x,
    y: position.y,
    resizable: false,
    movable: true,
    focusable: false,
    webPreferences: {
      preload: 'preload/loading.js',
      backgroundThrottling: false
    }
  }, onReady)
}

function closeWindow(win) {
  if (!win) return
  try {
    win.__instantLlmDismissed = true
    if (!win.isDestroyed?.()) win.close()
  } catch {}
}

function resultWindowStatePath() {
  const base = window.utools?.getPath?.('userData') || process.cwd()
  return path.join(base, 'instant-llm-result-window.json')
}

function savedResultWindowSize() {
  try {
    const value = JSON.parse(fs.readFileSync(resultWindowStatePath(), 'utf8'))
    if (!Number.isFinite(value?.width) || !Number.isFinite(value?.height)) return DEFAULT_RESULT_SIZE
    return { width: Math.round(value.width), height: Math.round(value.height) }
  } catch {
    return DEFAULT_RESULT_SIZE
  }
}

function resultWindowSize(cursor) {
  const saved = savedResultWindowSize()
  const area = workAreaFor(cursor)
  return {
    width: clamp(saved.width, MIN_RESULT_SIZE.width, Math.max(MIN_RESULT_SIZE.width, area.width - 24)),
    height: clamp(saved.height, MIN_RESULT_SIZE.height, Math.max(MIN_RESULT_SIZE.height, area.height - 24))
  }
}

function saveResultWindowSize(size) {
  const width = Number(size?.width)
  const height = Number(size?.height)
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false
  const value = {
    width: clamp(Math.round(width), MIN_RESULT_SIZE.width, 1200),
    height: clamp(Math.round(height), MIN_RESULT_SIZE.height, 1200)
  }
  try {
    fs.mkdirSync(path.dirname(resultWindowStatePath()), { recursive: true })
    fs.writeFileSync(resultWindowStatePath(), JSON.stringify(value), { encoding: 'utf8', mode: 0o600 })
    return true
  } catch {
    return false
  }
}

function addInferenceParams(payload, inference = {}) {
  if (Number.isFinite(inference.temperature)) payload.temperature = inference.temperature
  if (Number.isFinite(inference.topP)) payload.top_p = inference.topP
  if (Number.isFinite(inference.topK)) payload.top_k = inference.topK
  if (Number.isFinite(inference.maxTokens)) payload.max_tokens = inference.maxTokens
  if (inference.reasoningEffort) payload.reasoning_effort = inference.reasoningEffort
  return payload
}

function getResponseParts(response) {
  const choice = response?.choices?.[0]
  const message = choice?.delta || choice?.message || {}
  const thinking = textFrom(message.reasoning_content ?? message.reasoning ?? message.thinking ?? message.thinking_content)
  return { thinking, content: textFrom(message.content) }
}

function textFrom(value) {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map(part => {
    if (typeof part === 'string') return part
    if (typeof part?.text === 'string') return part.text
    return typeof part?.content === 'string' ? part.content : ''
  }).join('')
}

function estimateTokenCount(value) {
  let count = 0
  let latinLength = 0
  const flushLatin = () => {
    if (!latinLength) return
    count += Math.ceil(latinLength / 4)
    latinLength = 0
  }
  for (const character of String(value || '')) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(character)) {
      flushLatin()
      count += 1
    } else if (/[\p{L}\p{N}]/u.test(character)) {
      latinLength += 1
    } else {
      flushLatin()
      if (!/\s/u.test(character)) count += 1
    }
  }
  flushLatin()
  return count
}

function errorFromStatus(statusCode, body) {
  const safeBody = String(body || '').replace(/\s+/g, ' ').trim().slice(0, ERROR_BODY_LIMIT)
  const prefixes = {
    401: '认证失败（401）',
    403: '没有访问权限（403）',
    404: '找不到接口或模型（404）',
    408: '请求超时（408）',
    429: '请求过于频繁或已触发限流（429）'
  }
  const prefix = prefixes[statusCode] || (statusCode >= 500 ? '服务端暂时不可用（' + statusCode + '）' : 'API 请求失败（HTTP ' + statusCode + '）')
  const error = new Error(safeBody ? prefix + '：' + safeBody : prefix)
  error.code = 'HTTP_' + statusCode
  return error
}

function abortError(message) {
  const error = new Error(message || '请求已取消。')
  error.code = 'CANCELLED'
  return error
}

function timeoutError(kind) {
  const error = new Error(kind === 'first' ? '等待模型响应超过 30 秒，请检查网络、模型和 API 地址。' : '请求超过 5 分钟，已自动停止。')
  error.code = kind === 'first' ? 'FIRST_BYTE_TIMEOUT' : 'TOTAL_TIMEOUT'
  return error
}

function requestChat(url, payload, apiKey, events = {}, customHeaders = {}) {
  let request = null
  let settled = false
  let receivedFirstByte = false
  let cancelReason = ''
  let firstByteTimer
  let totalTimer
  let resolvePromise
  let rejectPromise

  const cleanup = () => {
    clearTimeout(firstByteTimer)
    clearTimeout(totalTimer)
  }
  const resolve = value => {
    if (settled) return
    settled = true
    cleanup()
    resolvePromise(value)
  }
  const reject = error => {
    if (settled) return
    settled = true
    cleanup()
    rejectPromise(error)
  }
  const markFirstByte = () => {
    if (receivedFirstByte) return
    receivedFirstByte = true
    clearTimeout(firstByteTimer)
    events.onFirstByte?.()
  }
  const cancel = reason => {
    if (settled) return
    const error = reason instanceof Error ? reason : abortError(reason || '请求已取消。')
    cancelReason = error.message
    try { request?.destroy(error) } catch {}
    reject(error)
  }
  const promise = new Promise((resolveValue, rejectValue) => {
    resolvePromise = resolveValue
    rejectPromise = rejectValue
    let target
    try {
      target = new URL(url)
    } catch {
      reject(new Error('API 地址无效。'))
      return
    }
    const body = JSON.stringify(payload)
    const transport = target.protocol === 'http:' ? http : https
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      Accept: 'text/event-stream, application/json'
    }
    if (String(apiKey || '').trim()) headers.Authorization = 'Bearer ' + String(apiKey).trim()
    Object.entries(customHeaders || {}).forEach(([name, value]) => {
      if (typeof value === 'string' && name.toLowerCase() !== 'content-length') headers[name] = value
    })
    request = transport.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: 'POST',
      headers
    }, response => {
      markFirstByte()
      let buffer = ''
      let errorBody = ''
      let receivedContent = false
      if (response.statusCode < 200 || response.statusCode >= 300) {
        response.setEncoding('utf8')
        response.on('data', chunk => { if (errorBody.length < ERROR_BODY_LIMIT) errorBody += chunk.slice(0, ERROR_BODY_LIMIT - errorBody.length) })
        response.on('end', () => {
          try { errorBody = JSON.parse(errorBody)?.error?.message || errorBody } catch {}
          reject(errorFromStatus(response.statusCode, errorBody))
        })
        response.on('error', error => reject(error))
        return
      }
      response.setEncoding('utf8')
      const consume = data => {
        if (!data || data === '[DONE]') return
        try {
          const parsed = JSON.parse(data)
          const parts = getResponseParts(parsed)
          if (parts.thinking) events.onThinkingChunk?.(parts.thinking)
          if (parts.content) {
            receivedContent = true
            events.onChunk?.(parts.content)
          }
        } catch {
          // Providers may split JSON across transport chunks; the buffer handles those cases.
        }
      }
      response.on('data', chunk => {
        buffer += chunk
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() || ''
        lines.forEach(line => {
          if (line.startsWith('data:')) consume(line.slice(5).trim())
        })
      })
      response.on('end', () => {
        const trailing = buffer.trim()
        if (trailing.startsWith('data:')) consume(trailing.slice(5).trim())
        else if (trailing) consume(trailing)
        resolve(receivedContent)
      })
      response.on('error', error => reject(error))
    })
    request.on('error', error => {
      if (cancelReason) reject(abortError(cancelReason))
      else reject(new Error('网络请求失败：' + error.message))
    })
    firstByteTimer = setTimeout(() => cancel(timeoutError('first')), FIRST_BYTE_TIMEOUT)
    totalTimer = setTimeout(() => cancel(timeoutError('total')), TOTAL_TIMEOUT)
    request.write(body)
    request.end()
  })
  return { promise, cancel }
}

function requestUtoolsAi(model, messages, events = {}) {
  let receivedContent = false
  let receivedFirstByte = false
  let call
  let settled = false
  let firstByteTimer
  let totalTimer
  let resolvePromise
  let rejectPromise

  const cleanup = () => {
    clearTimeout(firstByteTimer)
    clearTimeout(totalTimer)
  }
  const resolve = value => {
    if (settled) return
    settled = true
    cleanup()
    resolvePromise(value)
  }
  const reject = error => {
    if (settled) return
    settled = true
    cleanup()
    rejectPromise(error)
  }
  const cancel = reason => {
    if (settled) return
    const error = reason instanceof Error ? reason : abortError(reason || '请求已取消。')
    try { call?.abort?.() } catch {}
    events.onAbort?.(error)
    reject(error)
  }

  const promise = new Promise((resolveValue, rejectValue) => {
    resolvePromise = resolveValue
    rejectPromise = rejectValue
    try {
      call = window.utools.ai({
        model: model || undefined,
        messages: messages.map(message => ({ role: message.role, content: message.content }))
      }, chunk => {
        if (!receivedFirstByte) {
          receivedFirstByte = true
          events.onFirstByte?.()
        }
        const thinking = textFrom(chunk?.reasoning_content)
        const content = textFrom(chunk?.content)
        if (thinking) {
          events.onThinkingChunk?.(thinking)
        }
        if (content) {
          receivedContent = true
          events.onChunk?.(content)
        }
      })
      Promise.resolve(call).then(() => resolve(receivedContent)).catch(reject)
      firstByteTimer = setTimeout(() => cancel(timeoutError('first')), FIRST_BYTE_TIMEOUT)
      totalTimer = setTimeout(() => cancel(timeoutError('total')), TOTAL_TIMEOUT)
    } catch (error) {
      reject(error)
    }
  })
  return { promise, cancel }
}

function requestModel(config, messages, inference, events = {}) {
  if (config.providerId === 'utools-ai') {
    return requestUtoolsAi(config.model, messages, events)
  }
  return requestChat(getChatCompletionsUrl(config.baseUrl), addInferenceParams({
    model: config.model,
    messages,
    stream: true
  }, inference), config.apiKey, events, config.headers)
}

function safeStorageAvailable() {
  try {
    return Boolean(safeStorage?.isEncryptionAvailable?.())
  } catch {
    return false
  }
}

function utoolsCryptoStorage() {
  const storage = window.utools?.dbCryptoStorage
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function') return null
  return storage
}

function secretStorageBackend() {
  if (utoolsCryptoStorage()) return 'utools-db-crypto'
  if (safeStorageAvailable()) return 'electron-safe-storage'
  return 'unavailable'
}

function utoolsSecretKey(id) {
  const prefix = isDevelopment() ? DEV_STORAGE_PREFIX + 'secret/' : UTOOLS_SECRET_PREFIX
  return prefix + encodeURIComponent(String(id))
}

function secretFilePath() {
  const base = window.utools?.getPath?.('userData') || process.cwd()
  return path.join(base, isDevelopment() ? 'instant-llm-dev-secrets.json' : 'instant-llm-secrets.json')
}

function readSecrets() {
  if (!safeStorageAvailable()) return {}
  try {
    const value = fs.readFileSync(secretFilePath(), 'utf8')
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeSecrets(secrets) {
  if (!safeStorageAvailable()) return false
  try {
    const file = secretFilePath()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temporary = file + '.tmp'
    fs.writeFileSync(temporary, JSON.stringify(secrets), { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(temporary, file)
    return true
  } catch {
    return false
  }
}

function setSecret(id, value) {
  const backend = secretStorageBackend()
  if (backend === 'unavailable') return false
  try {
    if (backend === 'utools-db-crypto') {
      const storage = utoolsCryptoStorage()
      if (!storage) return false
      if (!value) storage.removeItem(utoolsSecretKey(id))
      else storage.setItem(utoolsSecretKey(id), String(value))
      return true
    }
    const secrets = readSecrets()
    if (!value) delete secrets[id]
    else secrets[id] = safeStorage.encryptString(String(value)).toString('base64')
    return writeSecrets(secrets)
  } catch {
    return false
  }
}

function getSecret(id) {
  const backend = secretStorageBackend()
  if (backend === 'unavailable') return ''
  try {
    if (backend === 'utools-db-crypto') {
      const value = utoolsCryptoStorage()?.getItem(utoolsSecretKey(id))
      if (typeof value === 'string') return value
      if (!safeStorageAvailable()) return ''
      const legacyValue = readSecrets()[id]
      if (!legacyValue) return ''
      const decrypted = safeStorage.decryptString(Buffer.from(legacyValue, 'base64'))
      utoolsCryptoStorage()?.setItem(utoolsSecretKey(id), decrypted)
      return decrypted
    }
    const value = readSecrets()[id]
    return value ? safeStorage.decryptString(Buffer.from(value, 'base64')) : ''
  } catch {
    return ''
  }
}

function deleteSecret(id) {
  const deleted = setSecret(id, '')
  if (safeStorageAvailable()) {
    const secrets = readSecrets()
    if (Object.hasOwn(secrets, id)) {
      delete secrets[id]
      writeSecrets(secrets)
    }
  }
  return deleted
}

function sendResultEvent(state, name, content) {
  if (state.ready) state.window?.webContents.send(name, content)
  else state.pending.push({ name, content })
}

function streamToFloating(config, systemPrompt, selectedText, title, inference, themePreference = 'dark') {
  const requestId = 'instant-llm-' + Date.now() + '-' + Math.random().toString(16).slice(2)
  const floatingTheme = normalizeFloatingTheme(themePreference)
  const cursor = window.utools.getCursorScreenPoint()
  const initialMessages = [{ role: 'system', content: systemPrompt }, { role: 'user', content: selectedText }]
  const state = { window: null, loader: null, loaderReady: false, streamTokenCount: 0, ready: false, pending: [] }
  let conversationMessages = initialMessages.map(message => ({ ...message }))
  let responseText = ''
  let thinkingText = ''
  let pendingAnswerPrefix = ''
  let answerStarted = false
  let requestStartedAt = 0
  let current = null
  let requestInFlight = false

  const showLoader = () => {
    if (state.loader && !state.loader.isDestroyed?.()) return
    state.window?.hide?.()
    state.loaderReady = false
    state.loader = createLoaderWindow(cursor, requestId, win => {
      state.loaderReady = true
      win.webContents.send('instant-llm:token-count', state.streamTokenCount)
    }, floatingTheme)
  }
  const revealResult = () => {
    if (state.window) {
      if (typeof state.window.showInactive === 'function') state.window.showInactive()
      else state.window.show?.()
      alwaysOnTop(state.window)
      closeWindow(state.loader)
      state.loader = null
      state.loaderReady = false
      return
    }
    const anchor = loaderResultAnchor(state.loader, cursor)
    state.window = createResultWindow(cursor, requestId, title, win => {
      state.ready = true
      state.pending.splice(0).forEach(event => win.webContents.send(event.name, event.content))
      closeWindow(state.loader)
      state.loader = null
      state.loaderReady = false
    }, anchor, floatingTheme)
  }
  showLoader()
  const setStatus = (status, message) => sendResultEvent(state, 'instant-llm:status', { status, message })
  const setError = message => sendResultEvent(state, 'instant-llm:error', message)
  const start = ({ resetWindow = true, useLoader = true } = {}) => {
    if (useLoader) showLoader()
    responseText = ''
    thinkingText = ''
    pendingAnswerPrefix = ''
    answerStarted = false
    requestStartedAt = Date.now()
    state.streamTokenCount = 0
    if (resetWindow) sendResultEvent(state, 'instant-llm:reset', null)
    setStatus('connecting', '正在连接模型…')
    const request = requestModel(config, conversationMessages.map(message => ({ ...message })), inference, {
      onFirstByte() { setStatus('streaming', '正在生成…') },
      onThinkingChunk(content) {
        thinkingText += content
        state.streamTokenCount = estimateTokenCount(thinkingText + responseText)
        if (state.loaderReady) {
          state.loader?.webContents.send('instant-llm:token-count', state.streamTokenCount)
        }
        sendResultEvent(state, 'instant-llm:thinking', content)
      },
      onChunk(content) {
        if (!answerStarted) {
          pendingAnswerPrefix += content
          state.streamTokenCount = estimateTokenCount(thinkingText + pendingAnswerPrefix)
          if (state.loaderReady) {
            state.loader?.webContents.send('instant-llm:token-count', state.streamTokenCount)
          }
          if (!pendingAnswerPrefix.trim()) return
          answerStarted = true
          content = pendingAnswerPrefix
          pendingAnswerPrefix = ''
          sendResultEvent(state, 'instant-llm:thinking-duration', Date.now() - requestStartedAt)
        }
        revealResult()
        responseText += content
        sendResultEvent(state, 'instant-llm:chunk', content)
      }
    })
    requestInFlight = true
    current = request
    activeRequests.set(requestId, {
      apiId: config.id,
      rememberSize(size) {
        saveResultWindowSize(size)
      },
      move(position) {
        const x = Number(position?.x)
        const y = Number(position?.y)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        state.window?.setPosition?.(Math.round(x), Math.round(y), false)
      },
      cancel(message) {
        if (!requestInFlight) return
        setStatus('cancelling', '正在停止…')
        current?.cancel(message || '已停止请求。')
      },
      retry() {
        if (requestInFlight) return
        conversationMessages = initialMessages.map(message => ({ ...message }))
        start().catch(() => {})
      },
      continue(content) {
        const nextUserMessage = String(content || '').trim()
        if (requestInFlight || !nextUserMessage) return
        conversationMessages.push({ role: 'user', content: nextUserMessage })
        sendResultEvent(state, 'instant-llm:follow-up', nextUserMessage)
        start({ resetWindow: false, useLoader: false }).catch(() => {})
      }
    })
    return request.promise.then(receivedContent => {
      requestInFlight = false
      if (!receivedContent || !responseText.trim()) {
        const error = new Error('模型没有返回可显示的文本。')
        error.code = 'EMPTY_RESPONSE'
        throw error
      }
      conversationMessages.push({ role: 'assistant', content: responseText })
      setStatus('completed', '已完成')
      return { content: responseText, thinking: thinkingText }
    }).catch(error => {
      requestInFlight = false
      const isCancelled = error?.code === 'CANCELLED'
      const message = error instanceof Error ? error.message : '请求失败，请检查 API 配置。'
      revealResult()
      setError(message)
      setStatus(isCancelled ? 'cancelled' : 'failed', isCancelled ? '已停止' : '请求失败')
      throw error
    })
  }
  return start()
}

function streamInline(config, systemPrompt, selectedText, inference, events = {}) {
  const requestId = 'instant-llm-inline-' + Date.now() + '-' + Math.random().toString(16).slice(2)
  let responseText = ''
  let thinkingText = ''
  const request = requestModel(config, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: selectedText }
  ], inference, {
    onFirstByte() {
      events.onFirstByte?.()
    },
    onThinkingChunk(content) {
      thinkingText += content
      events.onThinkingChunk?.(content)
    },
    onChunk(content) {
      responseText += content
      events.onChunk?.(content)
    }
  })

  activeRequests.set(requestId, {
    apiId: config.id,
    cancel(message) {
      request.cancel(message || '请求已取消。')
    }
  })

  return request.promise.then(receivedContent => {
    if (!receivedContent || !responseText.trim()) {
      const error = new Error('模型没有返回可显示的文本。')
      error.code = 'EMPTY_RESPONSE'
      throw error
    }
    return { content: responseText, thinking: thinkingText }
  }).finally(() => {
    activeRequests.delete(requestId)
  })
}

async function testConnection(config) {
  if (config.providerId === 'utools-ai') {
    const models = await getUtoolsAiModels()
    if (!models.some(model => model.id === config.model)) throw new Error('所选 uTools AI 模型不可用，请重新选择。')
    return { message: 'uTools AI 模型可用。' }
  }
  const request = requestChat(getChatCompletionsUrl(config.baseUrl), {
    model: config.model,
    messages: [{ role: 'user', content: 'ping' }],
    max_tokens: 1,
    stream: false
  }, config.apiKey, {}, config.headers)
  await request.promise
  return { message: '连接成功，模型已响应测试请求。' }
}

ipcRenderer.on('instant-llm:result-action', (_event, action) => {
  if (!action?.requestId) return
  const current = activeRequests.get(action.requestId)
  if (action.type === 'stop' || action.type === 'close') current?.cancel(action.type === 'close' ? '结果窗口已关闭，已停止请求。' : '已停止请求。')
  if (action.type === 'retry') current?.retry()
  if (action.type === 'continue') current?.continue(action.content)
  if (action.type === 'drag-move') current?.move(action.position)
  if (action.type === 'open-settings') {
    window.utools?.showMainWindow?.()
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('instant-llm:open-settings', { detail: { apiId: current?.apiId } }))
    }
  }
  if (action.type === 'close') {
    current?.rememberSize(action.size)
    activeRequests.delete(action.requestId)
  }
})

window.services = {
  isDevelopment,
  copyText(text) {
    clipboard.writeText(String(text || ''))
  },
  secretStorageStatus() {
    const backend = secretStorageBackend()
    return { available: backend !== 'unavailable', backend }
  },
  getSecret,
  setSecret,
  deleteSecret,
  getFloatingThemePreference,
  setFloatingThemePreference,
  getSyncedConfig,
  setSyncedConfig,
  cloudSyncState,
  getUtoolsAiModels,
  redirectAiModelsSetting,
  exportTemplatesFile,
  importTemplatesFile,
  testConnection,
  streamInline,
  streamToFloating,
  cancelActiveRequest() {
    activeRequests.forEach(item => item.cancel('插件已退出，已停止请求。'))
  }
}
