const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.vue'), 'utf8')
const preload = fs.readFileSync(path.join(__dirname, '..', 'public', 'preload', 'services.js'), 'utf8')
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'plugin.json'), 'utf8'))

test('templates and public API config use uTools synced storage as the canonical state', () => {
  assert.match(app, /SYNCED_STORAGE_KEYS = new Set\(\[STORAGE_APIS, STORAGE_TEMPLATES, STORAGE_SCHEMA\]\)/)
  assert.match(app, /getSyncedConfig\?\.\(key\)/)
  assert.match(app, /setSyncedConfig\?\.\(key, value\)/)
  assert.match(app, /const value = localStorage\.getItem\(key\)/)
  assert.doesNotMatch(app, /mergeSyncRecords\(localValue, parsed\)/)
  assert.match(app, /saveSynced\(STORAGE_APIS, \[\.\.\.persisted\.publicApis, \.\.\.apiTombstones\]\)/)
  assert.match(app, /saveSynced\(STORAGE_TEMPLATES, \[\.\.\.templates\.value, \.\.\.templateTombstones\]\)/)
  assert.match(preload, /SYNCED_CONFIG_KEYS = new Set\(\[[\s\S]*?'instant-llm\/apis'[\s\S]*?'instant-llm\/templates'/)
})

test('API credentials prefer encrypted uTools database sync over device-only safeStorage', () => {
  assert.match(preload, /function secretStorageBackend\(\) \{\s*if \(utoolsCryptoStorage\(\)\) return 'utools-db-crypto'\s*if \(safeStorageAvailable\(\)\) return 'electron-safe-storage'/)
  assert.match(app, /密钥和自定义请求头优先通过 uTools 加密存储同步/)
  assert.match(app, /密钥不进入 localStorage、模板导出或 UI 日志；支持时通过 uTools 加密存储同步/)
})

test('cloud configuration waits for initial replication and refreshes on later pulls', () => {
  assert.match(preload, /replicateStateFromCloud/)
  assert.match(app, /bootstrapCloudConfiguration\(\)/)
  assert.match(app, /onDbPull\?\.\(/)
  assert.match(app, /reloadSyncedConfiguration\(true\)/)
  assert.match(app, /if \(window\.services\?\.isDevelopment\?\.\(\)\) return/)
})

test('template shortcuts and main search push reuse uTools entry points', () => {
  assert.equal(manifest.features[0].mainPush, true)
  assert.match(app, /redirectHotKeySetting\(template\.name, true\)/)
  assert.match(app, /onMainPush\?\.\(/)
  assert.match(app, /templateId: template\.id/)
})

test('starter templates offer the intent-aware selected-text interpreter', () => {
  assert.match(app, /name: '智能解读'/)
  assert.match(app, /你是一位高效、通透的“划词上下文助手”/)
  assert.match(app, /外语文本\/长难句：翻译并解析重点词汇\/句型/)
  assert.match(app, /代码\/报错信息：解释代码逻辑、指出 Bug 或给出重构\/修复建议/)
  assert.match(app, /泛读长文本\/段落：提取核心要点或一句话总结/)
  assert.doesNotMatch(app, /name: '提炼要点'/)
})

test('uTools AI and native file dialogs are exposed without replacing compatible APIs', () => {
  assert.match(app, /\{ id: 'utools-ai', name: 'uTools AI'/)
  assert.match(preload, /window\.utools\.ai\(/)
  assert.match(preload, /showOpenDialog/)
  assert.match(preload, /showSaveDialog/)
  assert.match(app, /importTemplatesFile/)
  assert.match(app, /exportTemplatesFile/)
})
