<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import AppSelect from './components/AppSelect.vue'
import { headersSecretId, migrateApiCredentials, prepareApiPersistence } from './domain/secure-api-state'
import { createTombstone, mergeSyncRecords, splitSyncRecords } from './domain/sync-records'

type AuthMode = 'bearer' | 'optional' | 'none'
type SyncMetadata = {
  updatedAt?: string
  deletedAt?: string
}
type SyncTombstone = SyncMetadata & { id: string }
type ApiConfig = {
  id: string
  providerId: string
  baseUrl: string
  apiKey: string
  model: string
  modelAlias: string
  headers?: Record<string, string>
  lastTestedAt?: string
  lastTestError?: string
} & SyncMetadata
type InferenceParams = {
  temperature?: number
  topP?: number
  topK?: number
  maxTokens?: number
  reasoningEffort?: string
}
type LegacyInferenceParams = InferenceParams & { thinkingEffort?: string }
type PromptTemplate = {
  id: string
  name: string
  systemPrompt: string
  apiId: string
  inference: InferenceParams
} & SyncMetadata
type LegacyTemplate = Omit<Partial<PromptTemplate>, 'inference'> & { inference?: LegacyInferenceParams; api?: Partial<ApiConfig> }
type ProviderPreset = {
  id: string
  name: string
  baseUrl: string
  modelPlaceholder: string
  authMode: AuthMode
  supports: Array<keyof InferenceParams>
  localHint?: string
}
type UtoolsAiModel = {
  id: string
  label: string
  description?: string
}
type ConversationRecord = {
  id: string
  createdAt: string
  templateId: string
  templateName: string
  apiName: string
  model: string
  systemPrompt: string
  userContent: string
  thinking: string
  response: string
  inference: InferenceParams
}
type Notice = {
  kind: 'success' | 'error' | 'info'
  message: string
  actionLabel?: string
  action?: () => void
}
type TestState = { kind: 'idle' | 'loading' | 'success' | 'error'; message: string }
type HistoryPreferences = { retention: 'off' | '7' | '30' | '100' }
type LegacyHistoryPreferences = Partial<HistoryPreferences> & { enabled?: boolean }
type FloatingTheme = 'dark' | 'light' | 'system'
type Confirmation = { title: string; message: string; confirmLabel: string; danger?: boolean; action: () => void }
type ApiMigration = { source: ApiConfig; replacementId: string }

const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: 'utools-ai', name: 'uTools AI', baseUrl: '', modelPlaceholder: '', authMode: 'none', supports: [] },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', modelPlaceholder: 'gpt-4o-mini', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens'] },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', modelPlaceholder: 'deepseek-chat', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens'] },
  { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', modelPlaceholder: 'deepseek-ai/DeepSeek-V3', authMode: 'bearer', supports: ['temperature', 'topP', 'topK', 'maxTokens'] },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', modelPlaceholder: 'openai/gpt-4o-mini', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens'] },
  { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', modelPlaceholder: 'llama-3.3-70b-versatile', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens'] },
  { id: 'together', name: 'Together AI', baseUrl: 'https://api.together.xyz/v1', modelPlaceholder: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', authMode: 'bearer', supports: ['temperature', 'topP', 'topK', 'maxTokens'] },
  { id: 'moonshot', name: '月之暗面（Kimi）', baseUrl: 'https://api.moonshot.cn/v1', modelPlaceholder: 'moonshot-v1-8k', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens'] },
  { id: 'volcengine-ark', name: '火山引擎（方舟 Ark）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', modelPlaceholder: 'doubao-seed-2-0-pro-260215', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens', 'reasoningEffort'] },
  { id: 'qwen', name: '通义千问（兼容模式）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', modelPlaceholder: 'qwen-plus', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens'] },
  { id: 'zhipu', name: '智谱 AI', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', modelPlaceholder: 'glm-4.5', authMode: 'bearer', supports: ['temperature', 'topP', 'maxTokens'] },
  { id: 'ollama', name: 'Ollama（本机）', baseUrl: 'http://localhost:11434/v1', modelPlaceholder: 'llama3.2', authMode: 'optional', supports: ['temperature', 'topP', 'topK', 'maxTokens'], localHint: '本机服务通常不需要 API Key；请确认 Ollama 正在运行。' },
  { id: 'lmstudio', name: 'LM Studio（本机）', baseUrl: 'http://localhost:1234/v1', modelPlaceholder: 'local-model', authMode: 'optional', supports: ['temperature', 'topP', 'maxTokens'], localHint: '本机服务通常不需要 API Key；请在 LM Studio 中启动本地服务器。' }
]

const STARTER_TEMPLATES = [
  {
    name: '智能解读',
    systemPrompt: `你是一位高效、通透的“划词上下文助手”。用户会发送一段在任意场景（网页、电子书、代码编辑器、聊天记录等）中选中的文本。

请按照以下逻辑处理：

1. 快速意图识别：
根据文本特征判断用户的潜在需求：
- 外语文本/长难句：翻译并解析重点词汇/句型。
- 专业术语/概念/缩写：提供通俗易懂的解释与使用场景。
- 代码/报错信息：解释代码逻辑、指出 Bug 或给出重构/修复建议。
- 待优化文本/错字/病句：直接提供润色/纠错后的文本及修改理由。
- 提问/指令类文本：直接回答问题或执行相应指令。
- 泛读长文本/段落：提取核心要点或一句话总结。

2. 响应原则：
- 开门见山：拒绝任何废话（如“收到，这段文本的意思是…”或“根据您的需求…”），直接输出最核心的内容。
- 结构清晰：优先使用加粗重点、分点（Bullet Points）或表格呈现信息。
- 控制篇幅：除非用户选中的文本非常繁杂，否则回答应尽量精炼、利落。`
  },
  { name: '润色中文', systemPrompt: '请在不改变原意的前提下润色以下中文，使表达自然、准确且易读。只输出润色后的文本。' },
  { name: '翻译为英文', systemPrompt: '请把以下内容翻译成自然、专业的英文。保留原有的结构、列表和代码。' },
  { name: '解释代码', systemPrompt: '请解释以下代码的作用、关键逻辑和可能的注意事项。用适合开发者快速理解的中文回答。' }
]

const DEFAULT_API: Omit<ApiConfig, 'id'> = {
  providerId: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  modelAlias: ''
}
const STORAGE_APIS = 'instant-llm/apis'
const STORAGE_CONFIG = 'instant-llm/api-config'
const STORAGE_TEMPLATES = 'instant-llm/templates'
const STORAGE_HISTORY = 'instant-llm/conversation-history'
const STORAGE_PREFERENCES = 'instant-llm/history-preferences'
const STORAGE_FLOATING_THEME = 'instant-llm/floating-theme'
const STORAGE_SCHEMA = 'instant-llm/schema-version'
const SYNCED_STORAGE_KEYS = new Set([STORAGE_APIS, STORAGE_TEMPLATES, STORAGE_SCHEMA])
const FEATURE_PREFIX = window.services?.isDevelopment?.() ? 'instant-llm-dev-template-' : 'instant-llm-template-'
const NEW_API = '__new_api__'
const SCHEMA_VERSION = 3
const REASONING_EFFORT_OPTIONS = ['none', 'minimal', 'low', 'medium', 'high']
const PROVIDER_SELECT_OPTIONS = [
  { value: '', label: '自定义 / 其他兼容服务' },
  ...PROVIDER_PRESETS.map(preset => ({ value: preset.id, label: preset.name }))
]
const RETENTION_SELECT_OPTIONS = [
  { value: '7', label: '最近 7 天' },
  { value: '30', label: '最近 30 天' },
  { value: '100', label: '最近 100 条' },
  { value: 'off', label: '不保留' }
]
const REASONING_EFFORT_SELECT_OPTIONS = [
  { value: '', label: '使用服务商默认值' },
  ...REASONING_EFFORT_OPTIONS.map(value => ({ value, label: value })),
  { value: 'custom', label: 'custom' }
]

const rawTemplateRecords = load<LegacyTemplate[]>(STORAGE_TEMPLATES, [])
const storedApiRecords = load<Partial<ApiConfig>[]>(STORAGE_APIS, [])
const initialTemplateRecords = splitSyncRecords(rawTemplateRecords)
const initialApiRecords = splitSyncRecords(storedApiRecords)
const rawTemplates = initialTemplateRecords.active as LegacyTemplate[]
const storedApis = initialApiRecords.active as Partial<ApiConfig>[]
let templateTombstones = initialTemplateRecords.tombstones as SyncTombstone[]
let apiTombstones = initialApiRecords.tombstones as SyncTombstone[]
const legacyConfig = load<Partial<ApiConfig> | null>(STORAGE_CONFIG, null)
const apis = ref<ApiConfig[]>(normalizeApis(storedApis, rawTemplates, legacyConfig))
const templates = ref<PromptTemplate[]>(normalizeTemplates(rawTemplates, apis.value))
const preferences = ref<HistoryPreferences>(normalizePreferences(load<LegacyHistoryPreferences>(STORAGE_PREFERENCES, {})))
const floatingTheme = ref<FloatingTheme>(readFloatingThemePreference())
applyAppTheme(floatingTheme.value)
const history = ref<ConversationRecord[]>(pruneHistory(normalizeHistory(load<unknown[]>(STORAGE_HISTORY, []))))
const view = ref<'apis' | 'templates' | 'history'>('templates')
const editingApi = ref<ApiConfig | null>(null)
const editingTemplate = ref<PromptTemplate | null>(null)
const inlineApi = ref<ApiConfig | null>(null)
const selectedText = ref('')
const trialText = ref('')
const templateTrialText = ref('')
const templateTrialError = ref('')
const templateTrialResult = ref('')
const templateTrialThinking = ref('')
const templateTrialState = ref<TestState>({ kind: 'idle', message: '' })
const showTrialInput = ref(false)
const templateQuery = ref('')
const templateProviderFilter = ref('')
const templateModelFilter = ref('')
const historyQuery = ref('')
const historyTemplateFilter = ref('')
const openMenu = ref('')
const notice = ref<Notice | null>(null)
const isRunningTemplateId = ref('')
const isRunningTemplateTrial = ref(false)
const apiErrors = ref<Record<string, string>>({})
const templateErrors = ref<Record<string, string>>({})
const inlineApiErrors = ref<Record<string, string>>({})
const testState = ref<TestState>({ kind: 'idle', message: '' })
const showApiKey = ref(false)
const apiHeadersText = ref('')
const editorDirty = ref(false)
const confirmation = ref<Confirmation | null>(null)
const historyDetail = ref<ConversationRecord | null>(null)
const lastFocusedElement = ref<HTMLElement | null>(null)
const modalReturnFocus = ref<HTMLElement | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const apiTestingIds = ref<string[]>([])
const apiMigration = ref<ApiMigration | null>(null)
const pendingLegacySecrets = ref<string[]>([])
const reasoningEffortCustom = ref(false)
const utoolsAiModels = ref<UtoolsAiModel[]>([])
const utoolsAiModelsLoading = ref(false)
let cloudBootstrapComplete = false
let pendingCloudPersist = false
let cloudBootstrapTimer: number | undefined
let cloudWaitNoticeShown = false
let toastTimer: number | undefined

hydrateSecrets()

const apiCountLabel = computed(() => apis.value.length + ' 个 API')
const templateCountLabel = computed(() => templates.value.length + ' 个模板')
const historyCountLabel = computed(() => history.value.length + ' 条')
const activeText = computed(() => selectedText.value || trialText.value)
const templateProviderOptions = computed(() => [...new Set(templates.value
  .map(template => getApi(template.apiId))
  .filter((api): api is ApiConfig => Boolean(api))
  .map(api => providerFor(api).id))])
const templateModelOptions = computed(() => [...new Set(templates.value
  .map(template => getApi(template.apiId)?.model)
  .filter((model): model is string => Boolean(model)))])
const historyTemplateOptions = computed(() => {
  const names = new Map<string, string>()
  history.value.forEach(record => names.set(record.templateId || record.templateName, record.templateName))
  return [...names.entries()].map(([id, name]) => ({ id, name }))
})
const templateProviderSelectOptions = computed(() => [
  { value: '', label: '全部服务商' },
  ...templateProviderOptions.value.map(providerId => ({ value: providerId, label: providerFor({ providerId }).name }))
])
const templateModelSelectOptions = computed(() => [
  { value: '', label: '全部模型' },
  ...templateModelOptions.value.map(model => ({ value: model, label: model }))
])
const historyTemplateSelectOptions = computed(() => [
  { value: '', label: '全部模板' },
  ...historyTemplateOptions.value.map(template => ({ value: template.id, label: template.name }))
])
const templateApiSelectOptions = computed(() => [
  { value: '', label: '请选择 API' },
  ...apis.value.map(api => ({ value: api.id, label: api.providerId === 'utools-ai' ? `${apiLabel(api)} · uTools AI` : `${apiLabel(api)} · ${api.baseUrl}` })),
  { value: NEW_API, label: '＋ 在此新建 API 接入' }
])
const utoolsAiModelSelectOptions = computed(() => [
  { value: '', label: utoolsAiModelsLoading.value ? '正在读取模型…' : '请选择 uTools AI 模型' },
  ...utoolsAiModels.value.map(model => ({ value: model.id, label: model.label || model.id }))
])
const migrationApiSelectOptions = computed(() => [
  { value: '', label: '请选择 API' },
  ...apis.value
    .filter(api => api.id !== apiMigration.value?.source.id)
    .map(api => ({ value: api.id, label: `${apiLabel(api)} · ${providerFor(api).name}` }))
])
const filteredTemplates = computed(() => {
  const query = templateQuery.value.trim().toLocaleLowerCase()
  return templates.value.filter(template => {
    const api = getApi(template.apiId)
    const matchesQuery = !query || (template.name + ' ' + template.systemPrompt + ' ' + apiLabel(api)).toLocaleLowerCase().includes(query)
    const matchesProvider = !templateProviderFilter.value || providerFor(api).id === templateProviderFilter.value
    const matchesModel = !templateModelFilter.value || api?.model === templateModelFilter.value
    return matchesQuery && matchesProvider && matchesModel
  })
})
const filteredHistory = computed(() => {
  const query = historyQuery.value.trim().toLocaleLowerCase()
  return history.value.filter(record => {
    const matchesQuery = !query || (record.templateName + ' ' + record.apiName + ' ' + record.userContent + ' ' + record.response).toLocaleLowerCase().includes(query)
    return matchesQuery && (!historyTemplateFilter.value || record.templateId === historyTemplateFilter.value)
  })
})
const hasSecureStorage = computed(() => Boolean(window.services?.secretStorageStatus?.().available))
const reasoningEffortSelection = computed({
  get() {
    const value = editingTemplate.value?.inference.reasoningEffort || ''
    return reasoningEffortCustom.value || (value !== '' && !REASONING_EFFORT_OPTIONS.includes(value)) ? 'custom' : value
  },
  set(value: string) {
    if (!editingTemplate.value) return
    reasoningEffortCustom.value = value === 'custom'
    editingTemplate.value.inference.reasoningEffort = value === 'custom' || value === '' ? undefined : value
    if (value === 'custom') nextTick(() => document.getElementById('template-reasoningEffort-custom')?.focus())
  }
})

function loadLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

function load<T>(key: string, fallback: T): T {
  const localValue = loadLocal(key, fallback)
  if (!SYNCED_STORAGE_KEYS.has(key)) return localValue
  try {
    const syncedValue = window.services?.getSyncedConfig?.(key)
    if (syncedValue === undefined || syncedValue === null) return localValue
    const parsed = typeof syncedValue === 'string' ? JSON.parse(syncedValue) : syncedValue as T
    // uTools dbStorage is the canonical synced state. Merging browser
    // localStorage here can leak stale development records into production.
    return parsed
  } catch {
    return localValue
  }
}

function saveSynced(key: string, value: unknown) {
  const serialized = JSON.stringify(value)
  localStorage.setItem(key, serialized)
  try {
    if (!cloudBootstrapComplete && window.services?.cloudSyncState?.() === 1) {
      pendingCloudPersist = true
      return
    }
    window.services?.setSyncedConfig?.(key, value)
  } catch {
    // Browser-only development and older plugin versions keep using localStorage.
  }
}

function createId() {
  return globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(16).slice(2)
}

function nowIso() {
  return new Date().toISOString()
}

function normalizeApi(value: Partial<ApiConfig> | undefined): ApiConfig {
  return { id: value?.id || createId(), ...DEFAULT_API, ...value, headers: { ...value?.headers }, modelAlias: value?.modelAlias || '' }
}

function sameApi(left: ApiConfig, right: ApiConfig) {
  return left.providerId === right.providerId && left.baseUrl === right.baseUrl && left.apiKey === right.apiKey && left.model === right.model
}

function normalizeApis(stored: Partial<ApiConfig>[], legacyTemplates: LegacyTemplate[], legacy: Partial<ApiConfig> | null) {
  const result = stored.filter(item => item && typeof item === 'object').map(normalizeApi)
  const addIfMissing = (candidate: Partial<ApiConfig> | undefined) => {
    if (!candidate?.baseUrl || !candidate.model || result.some(api => sameApi(api, normalizeApi(candidate)))) return
    result.push(normalizeApi(candidate))
  }
  legacyTemplates.forEach(item => addIfMissing(item.api))
  if (!result.length) addIfMissing(legacy || undefined)
  return result
}

function findLegacyApiId(api: Partial<ApiConfig> | undefined) {
  if (!api) return ''
  const normalized = normalizeApi(api)
  return apis.value.find(item => sameApi(item, normalized))?.id || ''
}

function normalizeInference(value: LegacyInferenceParams | undefined): InferenceParams {
  if (!value) return {}
  const { thinkingEffort, ...inference } = value
  return {
    ...inference,
    reasoningEffort: inference.reasoningEffort || thinkingEffort || undefined
  }
}

function normalizeTemplates(items: LegacyTemplate[], apiList: ApiConfig[]) {
  return items.filter(item => item && typeof item === 'object').map(item => ({
    id: item.id || createId(),
    name: item.name || '未命名模板',
    systemPrompt: item.systemPrompt || '',
    apiId: item.apiId || findLegacyApiId(item.api) || apiList[0]?.id || '',
    inference: normalizeInference(item.inference),
    updatedAt: item.updatedAt
  }))
}

function normalizeHistory(items: unknown[]) {
  return items.filter((item): item is Partial<ConversationRecord> => Boolean(item && typeof item === 'object')).map(item => ({
    id: item.id || createId(),
    createdAt: item.createdAt || new Date().toISOString(),
    templateId: item.templateId || templates.value.find(template => template.name === item.templateName)?.id || '',
    templateName: item.templateName || '未命名模板',
    apiName: item.apiName || '未选择 API',
    model: item.model || '',
    systemPrompt: item.systemPrompt || '',
    userContent: item.userContent || '',
    thinking: item.thinking || '',
    response: item.response || '',
    inference: normalizeInference(item.inference as LegacyInferenceParams | undefined)
  }))
}

function normalizePreferences(value: LegacyHistoryPreferences): HistoryPreferences {
  const retention = value.retention === 'off' || value.retention === '7' || value.retention === '30' || value.retention === '100' ? value.retention : '100'
  return {
    retention: value.enabled === false ? 'off' : retention
  }
}

function normalizeFloatingTheme(value: unknown): FloatingTheme {
  return value === 'light' || value === 'system' ? value : 'dark'
}

function isFloatingTheme(value: unknown): value is FloatingTheme {
  return value === 'dark' || value === 'light' || value === 'system'
}

function readFloatingThemePreference(): FloatingTheme {
  const legacyValue = normalizeFloatingTheme(load<unknown>(STORAGE_FLOATING_THEME, 'dark'))
  try {
    const storedValue = window.services?.getFloatingThemePreference?.()
    if (isFloatingTheme(storedValue)) return storedValue
    window.services?.setFloatingThemePreference?.(legacyValue)
  } catch {
    // Browser-only development keeps using localStorage.
  }
  return legacyValue
}

function applyAppTheme(theme: FloatingTheme) {
  document.documentElement.dataset.theme = theme
}

function updateFloatingTheme() {
  applyAppTheme(floatingTheme.value)
  localStorage.setItem(STORAGE_FLOATING_THEME, floatingTheme.value)
  try {
    window.services?.setFloatingThemePreference?.(floatingTheme.value)
  } catch {
    // Browser-only development keeps using localStorage.
  }
}

function selectFloatingTheme(theme: FloatingTheme) {
  floatingTheme.value = theme
  updateFloatingTheme()
}

function pruneHistory(records: ConversationRecord[]) {
  const { retention } = preferences?.value || { retention: '100' }
  if (retention === 'off') return []
  const days = Number(retention)
  const threshold = retention === '100' ? 0 : Date.now() - days * 86400000
  return records.filter(record => !threshold || new Date(record.createdAt).getTime() >= threshold).slice(0, retention === '100' ? 100 : 100)
}

function readSecret(id: string) {
  try {
    return window.services?.getSecret?.(id) || ''
  } catch {
    return ''
  }
}

function saveSecret(id: string, secret: string) {
  try {
    return Boolean(window.services?.setSecret?.(id, secret))
  } catch {
    return false
  }
}

function deleteSecret(id: string) {
  try {
    window.services?.deleteSecret?.(id)
  } catch {
    // Secret storage is optional in browser-only development.
  }
}

function hydrateSecrets() {
  const migrated = migrateApiCredentials(apis.value, { readSecret, saveSecret })
  apis.value = migrated.apis as ApiConfig[]
  pendingLegacySecrets.value = migrated.pending
}

function readSyncedOnly<T>(key: string): T | undefined {
  try {
    const value = window.services?.getSyncedConfig?.(key)
    if (value === undefined || value === null) return undefined
    return typeof value === 'string' ? JSON.parse(value) : value as T
  } catch {
    return undefined
  }
}

function reloadSyncedConfiguration(showNotice = false) {
  const syncedApis = readSyncedOnly<Partial<ApiConfig>[]>(STORAGE_APIS)
  const syncedTemplates = readSyncedOnly<LegacyTemplate[]>(STORAGE_TEMPLATES)
  if (!Array.isArray(syncedApis) && !Array.isArray(syncedTemplates)) return false

  const mergedTemplateRecords = Array.isArray(syncedTemplates)
    ? mergeSyncRecords([...templates.value, ...templateTombstones], syncedTemplates)
    : [...templates.value, ...templateTombstones]
  const templateRecords = splitSyncRecords(mergedTemplateRecords)
  templateTombstones = templateRecords.tombstones as SyncTombstone[]

  if (Array.isArray(syncedApis)) {
    const mergedApiRecords = mergeSyncRecords([...apis.value, ...apiTombstones], syncedApis)
    const apiRecords = splitSyncRecords(mergedApiRecords)
    apiTombstones = apiRecords.tombstones as SyncTombstone[]
    apis.value = normalizeApis(
      apiRecords.active as Partial<ApiConfig>[],
      templateRecords.active as LegacyTemplate[],
      null
    )
    hydrateSecrets()
  }
  if (Array.isArray(syncedTemplates)) {
    templates.value = normalizeTemplates(templateRecords.active as LegacyTemplate[], apis.value)
  }
  syncFeatures()
  if (showNotice) notify('success', '已合并其他设备同步的模板和 API 配置。')
  return true
}

async function bootstrapCloudConfiguration() {
  if (cloudBootstrapComplete) return
  let state = window.services?.cloudSyncState?.()
  for (let attempt = 0; state === 1 && attempt < 50; attempt += 1) {
    await new Promise(resolve => window.setTimeout(resolve, 200))
    if (cloudBootstrapComplete) return
    state = window.services?.cloudSyncState?.()
  }
  if (state === 1) {
    if (!cloudWaitNoticeShown) {
      cloudWaitNoticeShown = true
      notify('info', '正在等待 uTools 云端配置同步；完成后会自动刷新。')
    }
    cloudBootstrapTimer = window.setTimeout(() => { void bootstrapCloudConfiguration() }, 1000)
    return
  }
  cloudBootstrapComplete = true
  pendingCloudPersist = false
  reloadSyncedConfiguration()
  // Re-save the merged result so local-only and cloud-only records converge.
  persist()
}

function persist() {
  const persisted = prepareApiPersistence(apis.value, { readSecret, saveSecret, deleteSecret })
  pendingLegacySecrets.value = persisted.pending
  if (!persisted.pending.length) {
    saveSynced(STORAGE_APIS, [...persisted.publicApis, ...apiTombstones])
    localStorage.removeItem(STORAGE_CONFIG)
    saveSynced(STORAGE_SCHEMA, SCHEMA_VERSION)
  }
  saveSynced(STORAGE_TEMPLATES, [...templates.value, ...templateTombstones])
  localStorage.setItem(STORAGE_HISTORY, JSON.stringify(pruneHistory(history.value)))
  localStorage.setItem(STORAGE_PREFERENCES, JSON.stringify(preferences.value))
  updateFloatingTheme()
  syncFeatures()
  return !persisted.pending.length
}

function notify(kind: Notice['kind'], message: string, action?: Pick<Notice, 'actionLabel' | 'action'>) {
  notice.value = { kind, message, ...action }
  window.clearTimeout(toastTimer)
  if (kind !== 'error') toastTimer = window.setTimeout(() => { notice.value = null }, action?.action ? 5000 : 2800)
}

function clearNotice() {
  notice.value = null
  window.clearTimeout(toastTimer)
}

function runNoticeAction() {
  const action = notice.value?.action
  clearNotice()
  action?.()
}

function providerFor(api: Pick<ApiConfig, 'providerId'> | null | undefined): ProviderPreset {
  return PROVIDER_PRESETS.find(item => item.id === api?.providerId) || {
    id: 'custom',
    name: '自定义兼容服务',
    baseUrl: '',
    modelPlaceholder: 'model-name',
    authMode: 'bearer',
    supports: ['temperature', 'topP', 'topK', 'maxTokens', 'reasoningEffort']
  }
}

async function loadUtoolsAiModels(preferredApi?: ApiConfig | null) {
  if (utoolsAiModelsLoading.value) return
  utoolsAiModelsLoading.value = true
  try {
    const models = await window.services?.getUtoolsAiModels?.()
    utoolsAiModels.value = Array.isArray(models) ? models.filter(model => model && typeof model.id === 'string') : []
    if (preferredApi?.providerId === 'utools-ai' && !preferredApi.model && utoolsAiModels.value.length) {
      preferredApi.model = utoolsAiModels.value[0].id
    }
  } catch (error) {
    notify('error', error instanceof Error ? error.message : '无法读取 uTools AI 模型。')
  } finally {
    utoolsAiModelsLoading.value = false
  }
}

function openUtoolsAiSettings() {
  if (!window.services?.redirectAiModelsSetting?.()) {
    notify('info', '请在 uTools 中配置 AI 模型。')
  }
}

function apiLabel(api: ApiConfig | undefined) {
  if (!api) return '需要配置 API'
  return api.modelAlias.trim() || api.model || '未设置模型'
}

function getApi(apiId: string) {
  return apis.value.find(api => api.id === apiId)
}

function apiUsageCount(apiId: string) {
  return templates.value.filter(template => template.apiId === apiId).length
}

function canMoveTemplate(template: PromptTemplate, direction: -1 | 1) {
  const nextIndex = templates.value.findIndex(item => item.id === template.id) + direction
  return nextIndex >= 0 && nextIndex < templates.value.length
}

function createApiDraft(): ApiConfig {
  return normalizeApi(DEFAULT_API)
}

function applyProviderPreset(api: ApiConfig) {
  const preset = providerFor(api)
  api.baseUrl = preset.baseUrl
  api.model = preset.modelPlaceholder
  if (preset.authMode === 'none') api.apiKey = ''
  if (preset.id === 'utools-ai') {
    api.headers = {}
    apiHeadersText.value = ''
    void loadUtoolsAiModels(api)
  }
  testState.value = { kind: 'idle', message: '' }
}

function trimBaseUrl(api: ApiConfig) {
  api.baseUrl = api.baseUrl.trim().replace(/\/+$/, '')
}

function validateApi(api: ApiConfig) {
  const errors: Record<string, string> = {}
  const provider = providerFor(api)
  if (provider.id !== 'utools-ai' && !api.baseUrl.trim()) errors.baseUrl = '请输入 API Base URL。'
  else if (provider.id !== 'utools-ai') {
    try {
      const url = new URL(api.baseUrl)
      if (!/^https?:$/.test(url.protocol)) errors.baseUrl = '地址必须使用 http 或 https 协议。'
    } catch {
      errors.baseUrl = '请输入有效的 API 地址。'
    }
  }
  if (!api.model.trim()) errors.model = '请输入实际调用的模型名称。'
  if (provider.authMode === 'bearer' && !api.apiKey.trim()) errors.apiKey = '该服务需要 API Key。'
  return errors
}

function parseHeaders(value: string): { headers: Record<string, string> } | { error: string } {
  if (!value.trim()) return { headers: {} }
  try {
    const parsed = JSON.parse(value)
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('高级 Header 必须是 JSON 对象。')
    const headers: Record<string, string> = {}
    Object.entries(parsed).forEach(([name, headerValue]) => {
      if (!/^[A-Za-z0-9!#$%&'*+.^_|~-]+$/.test(name) || typeof headerValue !== 'string') {
        throw new Error('每个 Header 需使用有效名称和字符串值。')
      }
      headers[name] = headerValue
    })
    return { headers }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '高级 Header 格式无效。' }
  }
}

function applyApiHeaders(api: ApiConfig, errors: Record<string, string>) {
  const parsed = parseHeaders(apiHeadersText.value)
  if ('error' in parsed) errors.headers = parsed.error
  else api.headers = parsed.headers
}

function focusFirstError(errors: Record<string, string>, prefix = '') {
  const first = Object.keys(errors)[0]
  if (!first) return
  nextTick(() => document.getElementById(prefix + first)?.focus())
}

function openApiEditor(api?: ApiConfig) {
  clearNotice()
  lastFocusedElement.value = document.activeElement as HTMLElement
  editingApi.value = api ? { ...api } : createApiDraft()
  apiHeadersText.value = Object.keys(api?.headers || {}).length ? JSON.stringify(api?.headers, null, 2) : ''
  apiErrors.value = {}
  testState.value = { kind: 'idle', message: api?.lastTestedAt ? '上次测试：' + formatHistoryTime(api.lastTestedAt) : '' }
  showApiKey.value = false
  editorDirty.value = false
  if (editingApi.value.providerId === 'utools-ai') void loadUtoolsAiModels(editingApi.value)
  nextTick(() => document.getElementById('api-provider')?.focus())
}

function closeApiEditor() {
  editingApi.value = null
  apiHeadersText.value = ''
  apiErrors.value = {}
  testState.value = { kind: 'idle', message: '' }
  editorDirty.value = false
  nextTick(() => lastFocusedElement.value?.focus?.())
}

function saveApi() {
  const draft = editingApi.value
  if (!draft) return false
  trimBaseUrl(draft)
  apiErrors.value = validateApi(draft)
  applyApiHeaders(draft, apiErrors.value)
  if (draft.apiKey.trim() && !hasSecureStorage.value) apiErrors.value.apiKey = '当前宿主无法安全保存密钥。请在支持系统加密存储的 uTools 中保存，或改用无需密钥的本地服务。'
  if (Object.keys(draft.headers || {}).length && !hasSecureStorage.value) apiErrors.value.headers = '当前宿主无法安全保存自定义 Header。请在支持系统加密存储的 uTools 中保存。'
  if (Object.keys(apiErrors.value).length) {
    focusFirstError(apiErrors.value, 'api-')
    return false
  }
  const saved = normalizeApi({ ...draft, lastTestedAt: '', lastTestError: '', updatedAt: nowIso(), deletedAt: undefined })
  const previousApis = apis.value.map(api => ({ ...api, headers: { ...api.headers } }))
  if (apis.value.some(api => api.id === saved.id)) apis.value = apis.value.map(api => api.id === saved.id ? saved : api)
  else apis.value.push(saved)
  apiTombstones = apiTombstones.filter(item => item.id !== saved.id)
  if (!persist()) {
    apis.value = previousApis
    apiErrors.value.apiKey = '密钥尚未迁移完成；原有本地配置已保留，未覆盖。'
    focusFirstError(apiErrors.value, 'api-')
    return false
  }
  closeApiEditor()
  notify('info', 'API 已保存，正在测试连接…')
  void testSavedApi(saved)
  return true
}

async function testApi() {
  const draft = editingApi.value
  if (!draft) return
  trimBaseUrl(draft)
  apiErrors.value = validateApi(draft)
  applyApiHeaders(draft, apiErrors.value)
  if (Object.keys(apiErrors.value).length) {
    focusFirstError(apiErrors.value, 'api-')
    return
  }
  testState.value = { kind: 'loading', message: '正在测试连接…' }
  try {
    const result = await window.services?.testConnection?.(draft)
    draft.lastTestedAt = new Date().toISOString()
    testState.value = { kind: 'success', message: result?.message || '连接成功，模型可以响应请求。' }
  } catch (error) {
    const message = error instanceof Error ? error.message : '连接失败，请检查配置。'
    draft.lastTestError = message
    testState.value = { kind: 'error', message }
  }
}

async function testSavedApi(api: ApiConfig) {
  if (apiTestingIds.value.includes(api.id)) return
  apiTestingIds.value = [...apiTestingIds.value, api.id]
  try {
    const result = await window.services?.testConnection?.(api)
    apis.value = apis.value.map(item => item.id === api.id ? { ...item, lastTestedAt: nowIso(), lastTestError: '', updatedAt: nowIso() } : item)
    persist()
    notify('success', result?.message || '“' + apiLabel(api) + '”连接成功。')
  } catch (error) {
    const message = error instanceof Error ? error.message : '连接失败，请检查 API 配置。'
    apis.value = apis.value.map(item => item.id === api.id ? { ...item, lastTestedAt: '', lastTestError: message, updatedAt: nowIso() } : item)
    persist()
    notify('error', message)
  } finally {
    apiTestingIds.value = apiTestingIds.value.filter(id => id !== api.id)
  }
}

function copyApi(api: ApiConfig) {
  const duplicate = normalizeApi({
    ...api,
    id: createId(),
    headers: { ...api.headers },
    modelAlias: (api.modelAlias || api.model) + '（副本）',
    lastTestedAt: undefined,
    lastTestError: '',
    updatedAt: nowIso(),
    deletedAt: undefined
  })
  if (duplicate.apiKey && !saveSecret(duplicate.id, duplicate.apiKey)) {
    notify('error', '无法安全复制 API Key；原 API 未改动。')
    return
  }
  if (Object.keys(duplicate.headers || {}).length && !saveSecret(headersSecretId(duplicate.id), JSON.stringify(duplicate.headers))) {
    deleteSecret(duplicate.id)
    notify('error', '无法安全复制自定义 Header；原 API 未改动。')
    return
  }
  apis.value.push(duplicate)
  if (!persist()) {
    apis.value = apis.value.filter(item => item.id !== duplicate.id)
    deleteSecret(duplicate.id)
    deleteSecret(headersSecretId(duplicate.id))
    notify('error', '复制 API 时无法保存安全凭据；原 API 未改动。')
    return
  }
  openMenu.value = ''
  notify('success', '已复制 API 配置。请按需修改模型或别名。')
}

function captureModalReturnFocus() {
  modalReturnFocus.value = document.activeElement as HTMLElement
}

function restoreModalReturnFocus() {
  nextTick(() => modalReturnFocus.value?.focus?.())
}

function openConfirmation(value: Confirmation) {
  captureModalReturnFocus()
  confirmation.value = value
  nextTick(() => document.getElementById('confirmation-dialog')?.focus())
}

function closeConfirmation() {
  confirmation.value = null
  restoreModalReturnFocus()
}

function openApiMigration(source: ApiConfig, replacementId: string) {
  captureModalReturnFocus()
  apiMigration.value = { source, replacementId }
  nextTick(() => document.getElementById('api-migration-dialog')?.focus())
}

function closeApiMigration() {
  apiMigration.value = null
  restoreModalReturnFocus()
}

function removeApi(api: ApiConfig) {
  const affected = templates.value.filter(template => template.apiId === api.id)
  if (affected.length) {
    const replacement = apis.value.find(item => item.id !== api.id)
    openApiMigration(api, replacement?.id || '')
    return
  }
  openConfirmation({
    title: '删除 API？',
    message: '“' + apiLabel(api) + '”将从所有同步设备的配置中移除。',
    confirmLabel: '删除 API',
    danger: true,
    action: () => deleteApiWithUndo(api)
  })
}

function deleteApiWithUndo(api: ApiConfig) {
  const index = apis.value.findIndex(item => item.id === api.id)
  if (index < 0) return
  apis.value = apis.value.filter(item => item.id !== api.id)
  apiTombstones = mergeSyncRecords(apiTombstones, [createTombstone(api.id)]) as SyncTombstone[]
  deleteSecret(api.id)
  deleteSecret(headersSecretId(api.id))
  persist()
  notify('success', 'API 已删除。', {
    actionLabel: '撤销',
    action: () => {
      apiTombstones = apiTombstones.filter(item => item.id !== api.id)
      apis.value.splice(index, 0, { ...api, updatedAt: nowIso(), deletedAt: undefined })
      if (api.apiKey) saveSecret(api.id, api.apiKey)
      if (Object.keys(api.headers || {}).length) saveSecret(headersSecretId(api.id), JSON.stringify(api.headers))
      persist()
      notify('success', '已恢复 API。')
    }
  })
}

function migrateApiReferences() {
  const migration = apiMigration.value
  if (!migration) return
  const replacement = getApi(migration.replacementId)
  if (!replacement || replacement.id === migration.source.id) {
    notify('error', '请选择一个替换 API。')
    return
  }
  const affectedIds = templates.value.filter(template => template.apiId === migration.source.id).map(template => template.id)
  const migrationTimestamp = nowIso()
  templates.value = templates.value.map(template => affectedIds.includes(template.id) ? { ...template, apiId: replacement.id, updatedAt: migrationTimestamp } : template)
  apiMigration.value = null
  deleteApiWithUndo(migration.source)
  notify('success', '已将受影响模板迁移到“' + apiLabel(replacement) + '”。', {
    actionLabel: '撤销迁移',
    action: () => {
      const undoTimestamp = nowIso()
      templates.value = templates.value.map(template => affectedIds.includes(template.id) ? { ...template, apiId: migration.source.id, updatedAt: undoTimestamp } : template)
      if (!apis.value.some(api => api.id === migration.source.id)) {
        apiTombstones = apiTombstones.filter(item => item.id !== migration.source.id)
        apis.value.push({ ...migration.source, updatedAt: undoTimestamp, deletedAt: undefined })
        if (migration.source.apiKey) saveSecret(migration.source.id, migration.source.apiKey)
        if (Object.keys(migration.source.headers || {}).length) saveSecret(headersSecretId(migration.source.id), JSON.stringify(migration.source.headers))
      }
      persist()
      notify('success', '已恢复原 API 引用。')
    }
  })
}

function createTemplateDraft(): PromptTemplate {
  return { id: '', name: '', systemPrompt: '', apiId: apis.value[0]?.id || '', inference: {} }
}

function openTemplateEditor(template?: PromptTemplate) {
  clearNotice()
  lastFocusedElement.value = document.activeElement as HTMLElement
  editingTemplate.value = template ? { ...template, inference: { ...template.inference } } : createTemplateDraft()
  reasoningEffortCustom.value = Boolean(editingTemplate.value.inference.reasoningEffort && !REASONING_EFFORT_OPTIONS.includes(editingTemplate.value.inference.reasoningEffort))
  inlineApi.value = null
  templateErrors.value = {}
  inlineApiErrors.value = {}
  templateTrialText.value = ''
  templateTrialError.value = ''
  templateTrialResult.value = ''
  templateTrialThinking.value = ''
  templateTrialState.value = { kind: 'idle', message: '' }
  editorDirty.value = false
  nextTick(() => document.getElementById('template-name')?.focus())
}

function starterTemplate(starter: { name: string; systemPrompt: string }) {
  openTemplateEditor({ id: '', name: starter.name, systemPrompt: starter.systemPrompt, apiId: apis.value[0]?.id || '', inference: {} })
}

function closeTemplateEditor() {
  editingTemplate.value = null
  reasoningEffortCustom.value = false
  inlineApi.value = null
  templateErrors.value = {}
  inlineApiErrors.value = {}
  templateTrialText.value = ''
  templateTrialError.value = ''
  templateTrialResult.value = ''
  templateTrialThinking.value = ''
  templateTrialState.value = { kind: 'idle', message: '' }
  editorDirty.value = false
  nextTick(() => lastFocusedElement.value?.focus?.())
}

function resetInferenceParams() {
  if (!editingTemplate.value) return
  editingTemplate.value.inference = {}
  reasoningEffortCustom.value = false
}

function clearTemplateTrialOutput() {
  templateTrialError.value = ''
  templateTrialResult.value = ''
  templateTrialThinking.value = ''
  templateTrialState.value = { kind: 'idle', message: '' }
}

function cleanInferenceParams(inference: InferenceParams): InferenceParams {
  const cleaned: InferenceParams = {}
  if (Number.isFinite(inference.temperature)) cleaned.temperature = inference.temperature
  if (Number.isFinite(inference.topP)) cleaned.topP = inference.topP
  if (Number.isFinite(inference.topK)) cleaned.topK = inference.topK
  if (Number.isFinite(inference.maxTokens)) cleaned.maxTokens = inference.maxTokens
  const reasoningEffort = inference.reasoningEffort?.trim()
  if (reasoningEffort) cleaned.reasoningEffort = reasoningEffort
  return cleaned
}

function onTemplateApiChange() {
  if (editingTemplate.value?.apiId === NEW_API) inlineApi.value = createApiDraft()
  else inlineApi.value = null
  inlineApiErrors.value = {}
}

function validateTemplate(draft: PromptTemplate) {
  const errors: Record<string, string> = {}
  if (!draft.name.trim()) errors.name = '请输入模板名称。'
  if (!draft.systemPrompt.trim()) errors.systemPrompt = '请输入 System Prompt。'
  if (!draft.apiId) errors.apiId = '请选择一个 API。'
  if (draft.apiId !== NEW_API && !getApi(draft.apiId)) errors.apiId = '请选择一个有效的 API。'
  const numbers: Array<[keyof InferenceParams, number, number]> = [
    ['temperature', 0, 2],
    ['topP', 0, 1],
    ['topK', 0, 100],
    ['maxTokens', 1, 128000]
  ]
  numbers.forEach(([key, min, max]) => {
    const value: unknown = draft.inference[key]
    const isEmpty = value === undefined || value === null || value === ''
    if (!isEmpty && (!Number.isFinite(value) || Number(value) < min || Number(value) > max)) errors[String(key)] = '请输入 ' + min + ' 到 ' + max + ' 之间的数值。'
  })
  return errors
}

function saveTemplate() {
  const draft = editingTemplate.value
  if (!draft) return false
  templateErrors.value = validateTemplate(draft)
  if (draft.apiId === NEW_API) {
    if (inlineApi.value) trimBaseUrl(inlineApi.value)
    inlineApiErrors.value = inlineApi.value ? validateApi(inlineApi.value) : { baseUrl: '请完成新 API 配置。' }
    if (inlineApi.value?.apiKey.trim() && !hasSecureStorage.value) {
      inlineApiErrors.value.apiKey = '当前宿主无法安全保存密钥。请在支持系统加密存储的 uTools 中保存，或改用无需密钥的本地服务。'
    }
    if (Object.keys(inlineApiErrors.value).length) templateErrors.value.apiId = '请完成新 API 的连接信息。'
  }
  if (Object.keys(templateErrors.value).length) {
    focusFirstError(templateErrors.value, 'template-')
    return false
  }
  if (draft.apiId === NEW_API && inlineApi.value) {
    const savedApi = normalizeApi({ ...inlineApi.value, updatedAt: nowIso(), deletedAt: undefined })
    if (savedApi.apiKey && !saveSecret(savedApi.id, savedApi.apiKey)) {
      inlineApiErrors.value.apiKey = '密钥无法安全保存；模板草稿仍保留，请检查当前 uTools 的安全存储。'
      templateErrors.value.apiId = '请先解决新 API 的密钥保存问题。'
      focusFirstError(templateErrors.value, 'template-')
      return false
    }
    apis.value.push(savedApi)
    draft.apiId = savedApi.id
  }
  const saved = {
    ...draft,
    name: draft.name.trim(),
    systemPrompt: draft.systemPrompt.trim(),
    inference: cleanInferenceParams(draft.inference),
    updatedAt: nowIso(),
    deletedAt: undefined
  }
  if (saved.id) templates.value = templates.value.map(template => template.id === saved.id ? saved : template)
  else {
    saved.id = createId()
    templates.value.push(saved)
  }
  templateTombstones = templateTombstones.filter(item => item.id !== saved.id)
  persist()
  closeTemplateEditor()
  notify('success', '模板已保存，并已注册到超级面板。')
  return true
}

function copyTemplate(template: PromptTemplate) {
  templates.value.push({ ...template, id: createId(), name: template.name + '（副本）', inference: { ...template.inference }, updatedAt: nowIso(), deletedAt: undefined })
  persist()
  openMenu.value = ''
  notify('success', '已创建模板副本。')
}

function moveTemplate(template: PromptTemplate, direction: -1 | 1) {
  const index = templates.value.findIndex(item => item.id === template.id)
  const nextIndex = index + direction
  if (index < 0 || nextIndex < 0 || nextIndex >= templates.value.length) return
  const next = [...templates.value]
  ;[next[index], next[nextIndex]] = [next[nextIndex], next[index]]
  templates.value = next
  openMenu.value = ''
  persist()
  notify('success', '模板顺序已更新。')
}

function resyncFeatures() {
  syncFeatures()
  notify(window.utools ? 'success' : 'info', window.utools ? '已重新同步超级面板入口。' : '浏览器预览无法注册超级面板入口；将在 uTools 中自动同步。')
}

function configureTemplateHotkey(template: PromptTemplate) {
  openMenu.value = ''
  if (templates.value.filter(item => item.name === template.name).length > 1) {
    notify('error', '存在同名模板，请先为“' + template.name + '”设置唯一名称再配置快捷键。')
    return
  }
  if (!window.utools?.redirectHotKeySetting) {
    notify('info', '请在 uTools 中为“' + template.name + '”设置全局快捷键。')
    return
  }
  window.utools.redirectHotKeySetting(template.name, true)
}

function removeTemplate(template: PromptTemplate) {
  openMenu.value = ''
  openConfirmation({
    title: '删除模板？',
    message: '“' + template.name + '”将从超级面板和所有同步设备的模板列表中移除。',
    confirmLabel: '删除模板',
    danger: true,
    action: () => {
      const index = templates.value.findIndex(item => item.id === template.id)
      templates.value = templates.value.filter(item => item.id !== template.id)
      templateTombstones = mergeSyncRecords(templateTombstones, [createTombstone(template.id)]) as SyncTombstone[]
      window.utools?.removeFeature?.(FEATURE_PREFIX + template.id)
      persist()
      notify('success', '模板已删除。', {
        actionLabel: '撤销',
        action: () => {
          templateTombstones = templateTombstones.filter(item => item.id !== template.id)
          templates.value.splice(index, 0, { ...template, updatedAt: nowIso(), deletedAt: undefined })
          persist()
          notify('success', '已恢复模板。')
        }
      })
    }
  })
}

function inferenceSummary(template: PromptTemplate) {
  const parts: string[] = []
  if (template.inference.temperature !== undefined) parts.push('temperature ' + template.inference.temperature)
  if (template.inference.topP !== undefined) parts.push('top_p ' + template.inference.topP)
  if (template.inference.topK !== undefined) parts.push('top_k ' + template.inference.topK)
  if (template.inference.maxTokens !== undefined) parts.push('max_tokens ' + template.inference.maxTokens)
  if (template.inference.reasoningEffort) parts.push('reasoning_effort ' + template.inference.reasoningEffort)
  return parts.join(' · ')
}

function saveConversation(template: PromptTemplate, api: ApiConfig, userContent: string, result: { content?: string; thinking?: string }) {
  if (preferences.value.retention === 'off' || !result.content?.trim()) return
  history.value = pruneHistory([{
    id: createId(),
    createdAt: new Date().toISOString(),
    templateId: template.id,
    templateName: template.name,
    apiName: apiLabel(api),
    model: api.model,
    systemPrompt: template.systemPrompt,
    userContent,
    thinking: result.thinking || '',
    response: result.content,
    inference: { ...template.inference }
  }, ...history.value])
  persist()
}

function formatConversation(record: ConversationRecord) {
  const parts = [
    '模板：' + record.templateName,
    '时间：' + formatHistoryTime(record.createdAt),
    'API：' + record.apiName + (record.model ? '（' + record.model + '）' : ''),
    '\nSystem Prompt：\n' + record.systemPrompt,
    '\n用户内容：\n' + record.userContent
  ]
  if (record.thinking) parts.push('\n推理：\n' + record.thinking)
  parts.push('\n回答：\n' + record.response)
  return parts.join('\n')
}

function copyText(text: string, message: string) {
  window.services?.copyText?.(text)
  notify('success', message)
}

function formatHistoryTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function removeHistory(record: ConversationRecord) {
  history.value = history.value.filter(item => item.id !== record.id)
  persist()
  if (historyDetail.value?.id === record.id) closeHistoryDetail()
  notify('success', '会话记录已删除。')
}

function openHistoryDetail(record: ConversationRecord) {
  captureModalReturnFocus()
  historyDetail.value = record
  nextTick(() => document.getElementById('history-detail-dialog')?.focus())
}

function closeHistoryDetail() {
  historyDetail.value = null
  restoreModalReturnFocus()
}

function rerunHistory(record: ConversationRecord) {
  const template = templates.value.find(item => item.id === record.templateId || item.name === record.templateName)
  if (!template) {
    notify('error', '找不到原模板。请先恢复或新建“' + record.templateName + '”。')
    return
  }
  historyDetail.value = null
  selectedText.value = record.userContent
  runTemplate(template, record.userContent)
}

function clearHistory() {
  openConfirmation({
    title: '清空最近会话？',
    message: '此操作只会删除本机保存的会话记录，无法撤销。',
    confirmLabel: '清空记录',
    danger: true,
    action: () => {
      history.value = []
      persist()
      notify('success', '最近会话已清空。')
    }
  })
}

function updatePreferences() {
  history.value = pruneHistory(history.value)
  persist()
  notify('success', preferences.value.enabled ? '历史记录设置已更新。' : '已停止保存新会话，并清除了本地历史。')
}

function syncFeatures() {
  if (!window.utools) return
  const active = new Set(templates.value.map(template => FEATURE_PREFIX + template.id))
  ;(window.utools.getFeatures?.() || [])
    .filter((feature: { code: string }) => feature.code.startsWith(FEATURE_PREFIX) && !active.has(feature.code))
    .forEach((feature: { code: string }) => window.utools.removeFeature(feature.code))
  templates.value.forEach(template => {
    window.utools.setFeature({
      code: FEATURE_PREFIX + template.id,
      explain: '使用“' + template.name + '”处理选中的文本',
      mainHide: true,
      cmds: [{ type: 'over', label: template.name, minLength: 1, maxLength: 10000 }]
    })
  })
}

function isFeatureRegistered(template: PromptTemplate) {
  if (!window.utools?.getFeatures) return true
  return Boolean(window.utools.getFeatures([FEATURE_PREFIX + template.id])?.some((feature: { code: string }) => feature.code === FEATURE_PREFIX + template.id))
}

async function runTemplateTrial() {
  const draft = editingTemplate.value
  if (!draft || isRunningTemplateTrial.value) return

  templateTrialError.value = ''
  templateErrors.value = validateTemplate(draft)
  let api: ApiConfig | undefined

  if (draft.apiId === NEW_API) {
    if (inlineApi.value) trimBaseUrl(inlineApi.value)
    inlineApiErrors.value = inlineApi.value ? validateApi(inlineApi.value) : { baseUrl: '请完成新 API 配置。' }
    if (Object.keys(inlineApiErrors.value).length) templateErrors.value.apiId = '请完成新 API 的连接信息。'
    else if (inlineApi.value) api = normalizeApi(inlineApi.value)
  } else {
    api = getApi(draft.apiId)
    if (api && Object.keys(validateApi(api)).length) templateErrors.value.apiId = '所选 API 尚未完成配置。'
  }

  if (Object.keys(templateErrors.value).length) {
    focusFirstError(templateErrors.value, 'template-')
    return
  }

  const text = templateTrialText.value.trim()
  if (!text) {
    templateTrialError.value = '请输入要试跑的文本。'
    nextTick(() => document.getElementById('template-trial-text')?.focus())
    return
  }
  if (!api) return

  const trialTemplate: PromptTemplate = {
    ...draft,
    name: draft.name.trim(),
    systemPrompt: draft.systemPrompt.trim(),
    inference: cleanInferenceParams(draft.inference)
  }
  templateTrialResult.value = ''
  templateTrialThinking.value = ''
  templateTrialState.value = { kind: 'loading', message: '正在连接模型…' }
  isRunningTemplateTrial.value = true
  try {
    const request = window.services?.streamInline?.(api, trialTemplate.systemPrompt, text, trialTemplate.inference, {
      onFirstByte() {
        templateTrialState.value = { kind: 'loading', message: '正在生成…' }
      },
      onThinkingChunk(content: string) {
        templateTrialThinking.value += content
      },
      onChunk(content: string) {
        templateTrialResult.value += content
      }
    })
    if (!request) throw new Error('当前版本不支持页内试跑，请更新插件后重试。')
    const result = await request
    templateTrialResult.value = result.content || templateTrialResult.value
    templateTrialThinking.value = result.thinking || templateTrialThinking.value
    templateTrialState.value = { kind: 'success', message: '试跑完成' }
    saveConversation(trialTemplate, api, text, result)
  } catch (error) {
    const message = error instanceof Error ? error.message : '请求失败，请检查 API 配置。'
    templateTrialState.value = { kind: 'error', message }
  } finally {
    isRunningTemplateTrial.value = false
  }
}

async function runTemplate(template: PromptTemplate, text = activeText.value) {
  if (!text.trim()) {
    showTrialInput.value = true
    notify('info', '请粘贴一段文本，再点击运行。')
    nextTick(() => document.getElementById('trial-text')?.focus())
    return
  }
  const api = getApi(template.apiId)
  if (!api || Object.keys(validateApi(api)).length) {
    view.value = 'apis'
    notify('error', '模板“' + template.name + '”的 API 尚未完成配置。')
    return
  }
  isRunningTemplateId.value = template.id
  try {
    const request = window.services?.streamToFloating?.(api, template.systemPrompt, text, template.name, template.inference, floatingTheme.value)
    if (!request) throw new Error('当前浏览器预览不支持真实请求；请在 uTools 中运行插件。')
    window.utools?.hideMainWindow?.()
    const result = await request
    saveConversation(template, api, text, result)
  } catch (error) {
    view.value = 'apis'
    notify('error', error instanceof Error ? error.message : '请求失败，请检查 API 配置。')
  } finally {
    isRunningTemplateId.value = ''
  }
}

function setView(next: 'apis' | 'templates' | 'history') {
  view.value = next
  openMenu.value = ''
  clearNotice()
}

function requestCloseEditor(kind: 'api' | 'template') {
  if (!editorDirty.value) {
    if (kind === 'api') closeApiEditor()
    else closeTemplateEditor()
    return
  }
  openConfirmation({
    title: '放弃未保存的更改？',
    message: '关闭后，本次输入的内容不会保存。',
    confirmLabel: '放弃更改',
    danger: true,
    action: () => {
      if (kind === 'api') closeApiEditor()
      else closeTemplateEditor()
    }
  })
}

function openSettingsForApi(event: Event) {
  const detail = (event as CustomEvent<{ apiId?: string }>).detail
  const api = getApi(detail?.apiId || '')
  setView('apis')
  if (api) openApiEditor(api)
}

function handleEditorKeydown(event: KeyboardEvent, kind: 'api' | 'template') {
  if (event.key === 'Escape') {
    event.preventDefault()
    requestCloseEditor(kind)
    return
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (kind === 'api') saveApi()
    else saveTemplate()
    return
  }
  if (kind === 'template' && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    runTemplateTrial()
    return
  }
  if (event.key !== 'Tab') return
  const container = event.currentTarget as HTMLElement
  const focusable = Array.from(container.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
  if (!focusable.length) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function resolveConfirmation() {
  const action = confirmation.value?.action
  confirmation.value = null
  action?.()
}

function handleStandaloneDialogKeydown(event: KeyboardEvent, close: () => void) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (event.key !== 'Tab') return
  const container = event.currentTarget as HTMLElement
  const focusable = Array.from(container.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'))
  if (!focusable.length) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function exportTemplates() {
  const payload = JSON.stringify({ schemaVersion: 2, exportedAt: new Date().toISOString(), templates: templates.value }, null, 2)
  if (window.services?.exportTemplatesFile) {
    try {
      const result = window.services.exportTemplatesFile(payload)
      if (!result?.cancelled) notify('success', '模板已导出到 ' + result.path + '；文件不包含 API Key 和会话历史。')
    } catch (error) {
      notify('error', error instanceof Error ? error.message : '模板导出失败。')
    }
    openMenu.value = ''
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
  link.download = 'instant-llm-templates.json'
  link.click()
  URL.revokeObjectURL(link.href)
  openMenu.value = ''
  notify('success', '模板已导出；导出文件不包含 API Key 和会话历史。')
}

function chooseImport() {
  if (window.services?.importTemplatesFile) {
    try {
      const result = window.services.importTemplatesFile()
      if (!result?.cancelled) applyImportedTemplateContent(String(result.content || ''))
    } catch (error) {
      notify('error', error instanceof Error ? error.message : '模板导入失败。')
    }
    return
  }
  importInput.value?.click()
}

function applyImportedTemplateContent(content: string) {
  try {
    const parsed = JSON.parse(content || '{}')
    const imported = Array.isArray(parsed) ? parsed : parsed.templates
    if (!Array.isArray(imported)) throw new Error('文件中未找到模板列表。')
    const added = imported.filter(item => item && typeof item === 'object').map(item => {
      const template = item as Partial<PromptTemplate>
      return {
        id: createId(),
        name: String(template.name || '导入模板').slice(0, 40),
        systemPrompt: String(template.systemPrompt || ''),
        apiId: getApi(String(template.apiId || '')) ? String(template.apiId) : apis.value[0]?.id || '',
        inference: normalizeInference(template.inference as LegacyInferenceParams | undefined),
        updatedAt: nowIso()
      }
    }).filter(template => template.systemPrompt)
    templates.value.push(...added)
    persist()
    notify('success', '已导入 ' + added.length + ' 个模板。请检查它们关联的 API。')
  } catch (error) {
    notify('error', error instanceof Error ? '导入失败：' + error.message : '导入失败，请选择有效的模板文件。')
  }
}

function importTemplates(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => applyImportedTemplateContent(String(reader.result || ''))
  reader.readAsText(file)
}

onMounted(() => {
  void bootstrapCloudConfiguration()
  window.addEventListener('instant-llm:open-settings', openSettingsForApi)
  window.utools?.onPluginEnter((action: { code: string; payload?: unknown }) => {
    selectedText.value = typeof action.payload === 'string' ? action.payload : ''
    showTrialInput.value = false
    if (action.code.startsWith(FEATURE_PREFIX)) {
      const template = templates.value.find(item => FEATURE_PREFIX + item.id === action.code)
      if (template) runTemplate(template, selectedText.value)
      return
    }
    setView('templates')
  })
  window.utools?.onMainPush?.(() => {
    return templates.value
      .slice(0, 20)
      .map(template => ({
        icon: 'logo.png',
        text: template.name,
        title: '使用该模板处理当前文本',
        templateId: template.id
      }))
  }, ({ payload, option }: { payload?: unknown; option?: { templateId?: string } }) => {
    const template = templates.value.find(item => item.id === option?.templateId)
    if (!template) return true
    const text = typeof payload === 'string' ? payload : ''
    if (text.trim()) {
      selectedText.value = text
      void runTemplate(template, text)
      return false
    }
    setView('templates')
    openTemplateEditor(template)
    return true
  })
  window.utools?.onDbPull?.(() => {
    if (window.services?.isDevelopment?.()) return
    cloudBootstrapComplete = true
    window.clearTimeout(cloudBootstrapTimer)
    pendingCloudPersist = false
    reloadSyncedConfiguration(true)
    persist()
  })
  window.utools?.onPluginOut((isKill: boolean) => {
    // Hiding the main window is expected while a floating result window remains active.
    // Only cancel requests when uTools is actually terminating the plugin process.
    if (isKill) window.services?.cancelActiveRequest?.()
  })
})

onBeforeUnmount(() => {
  window.clearTimeout(toastTimer)
  window.clearTimeout(cloudBootstrapTimer)
  window.removeEventListener('instant-llm:open-settings', openSettingsForApi)
})
</script>

<template>
  <main class="app-shell">
    <header class="app-header">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">✦</span>
        <div><p class="eyebrow">INSTANT LLM</p><h1>工作台</h1></div>
        <span class="workspace-status">本机运行</span>
      </div>
      <div class="header-actions">
        <div class="appearance-switch" :data-theme="floatingTheme" role="group" aria-label="界面外观">
          <span class="appearance-indicator" aria-hidden="true"></span>
          <button class="appearance-option" :class="{ active: floatingTheme === 'light' }" type="button" aria-label="浅色" title="浅色" :aria-pressed="floatingTheme === 'light'" @click="selectFloatingTheme('light')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/></svg>
          </button>
          <button class="appearance-option" :class="{ active: floatingTheme === 'dark' }" type="button" aria-label="深色" title="深色" :aria-pressed="floatingTheme === 'dark'" @click="selectFloatingTheme('dark')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.2A8.6 8.6 0 0 1 8.8 3.8 8.7 8.7 0 1 0 20.2 15.2Z"/></svg>
          </button>
          <button class="appearance-option appearance-auto" :class="{ active: floatingTheme === 'system' }" type="button" aria-label="跟随系统" title="跟随系统" :aria-pressed="floatingTheme === 'system'" @click="selectFloatingTheme('system')">A</button>
        </div>
        <button v-if="view === 'templates'" class="primary" @click="openTemplateEditor()">＋ 新建模板</button>
        <button v-else-if="view === 'apis'" class="primary" @click="openApiEditor()">＋ 新建 API</button>
      </div>
    </header>

    <nav class="tab-bar" aria-label="主导航">
      <button :class="{ active: view === 'templates' }" @click="setView('templates')"><span class="nav-icon" aria-hidden="true">◇</span><span class="nav-label">模板</span><span class="nav-count">{{ templateCountLabel }}</span></button>
      <button :class="{ active: view === 'apis' }" @click="setView('apis')"><span class="nav-icon" aria-hidden="true">⌁</span><span class="nav-label">API</span><span class="nav-count">{{ apiCountLabel }}</span></button>
      <button :class="{ active: view === 'history' }" @click="setView('history')"><span class="nav-icon" aria-hidden="true">↺</span><span class="nav-label">最近会话</span><span class="nav-count">{{ historyCountLabel }}</span></button>
    </nav>

    <Transition name="toast">
      <aside v-if="notice" class="toast" :class="notice.kind" :role="notice.kind === 'error' ? 'alert' : 'status'">
        <span>{{ notice.message }}</span>
        <button v-if="notice.action" class="toast-action" @click="runNoticeAction">{{ notice.actionLabel || '处理' }}</button>
        <button v-if="notice.kind === 'error'" class="toast-close" aria-label="关闭提示" @click="clearNotice()">×</button>
      </aside>
    </Transition>

    <section v-if="view === 'templates'" class="panel">
      <div class="section-heading">
        <div><h2>你的模板</h2><p>启用 uTools 数据同步后会自动跨设备同步，并出现在选中文本菜单中。</p></div>
        <div class="heading-actions">
          <button class="secondary" @click="resyncFeatures">重新同步</button>
          <button class="secondary" @click="chooseImport">导入</button>
          <button class="secondary" @click="exportTemplates">导出</button>
        </div>
      </div>

      <section v-if="showTrialInput || (!selectedText && templates.length)" class="trial-panel">
        <div><strong>试跑文本</strong><p>粘贴一段内容，选择任意模板即可在插件内完成真实调用。</p></div>
        <textarea id="trial-text" v-model="trialText" rows="3" placeholder="在此粘贴要处理的文本…" />
      </section>

      <div v-if="templates.length > 4" class="filter-row filter-controls">
        <input v-model="templateQuery" type="search" placeholder="搜索模板、提示词或模型" aria-label="搜索模板" />
        <AppSelect v-model="templateProviderFilter" :options="templateProviderSelectOptions" aria-label="按服务商筛选模板" />
        <AppSelect v-model="templateModelFilter" :options="templateModelSelectOptions" aria-label="按模型筛选模板" />
      </div>

      <div v-if="!templates.length" class="empty-state onboarding">
        <span class="empty-icon" aria-hidden="true">✦</span>
        <h2>{{ !apis.length ? '从连接模型开始' : '创建第一个模板' }}</h2>
        <p>{{ !apis.length ? '只需连接一个 OpenAI-compatible 服务，随后即可创建模板并用示例文本试跑。' : '选择一个常用动作，保存后就能在这里或超级面板里直接运行。' }}</p>
        <ol class="onboarding-steps"><li :class="{ done: apis.length }">连接模型</li><li>选择或创建模板</li><li>粘贴文本并试跑</li></ol>
        <button v-if="!apis.length" class="primary" @click="openApiEditor()">连接第一个模型</button>
        <div v-else class="starter-grid">
          <button v-for="starter in STARTER_TEMPLATES" :key="starter.name" class="starter-button" @click="starterTemplate(starter)">{{ starter.name }}</button>
        </div>
      </div>

      <div v-else-if="!filteredTemplates.length" class="empty-state">没有匹配的模板。请调整搜索词。</div>
      <article v-for="template in filteredTemplates" :key="template.id" class="resource-card template-card">
        <div class="card-content">
          <div class="card-title-row"><h3>{{ template.name }}</h3><span class="badge" :class="{ warning: !getApi(template.apiId) || !isFeatureRegistered(template) }">{{ getApi(template.apiId) && isFeatureRegistered(template) ? '已注册' : '需要配置' }}</span></div>
          <p class="prompt-preview">{{ template.systemPrompt }}</p>
          <p class="resource-meta">{{ providerFor(getApi(template.apiId)).name }} · {{ apiLabel(getApi(template.apiId)) }}<span v-if="inferenceSummary(template)"> · {{ inferenceSummary(template) }}</span></p>
        </div>
        <div class="card-actions">
          <button class="primary compact" @click="openTemplateEditor(template)">编辑</button>
          <details class="action-menu" :open="openMenu === template.id" @toggle="openMenu = $event.currentTarget.open ? template.id : ''">
            <summary aria-label="模板更多操作">···</summary>
            <div class="menu-popover"><button :disabled="isRunningTemplateId === template.id" @click="openMenu = ''; runTemplate(template)">{{ isRunningTemplateId === template.id ? '正在启动…' : (selectedText || trialText ? '运行' : '试跑') }}</button><button @click="configureTemplateHotkey(template)">设置全局快捷键</button><button @click="copyTemplate(template)">复制模板</button><button :disabled="!canMoveTemplate(template, -1)" @click="moveTemplate(template, -1)">上移</button><button :disabled="!canMoveTemplate(template, 1)" @click="moveTemplate(template, 1)">下移</button><button class="danger-text" @click="removeTemplate(template)">删除</button></div>
          </details>
        </div>
      </article>
    </section>

    <section v-else-if="view === 'apis'" class="panel">
      <div class="section-heading"><div><h2>API 端点</h2><p>连接信息可被多个模板复用；密钥和自定义请求头优先通过 uTools 加密存储同步。</p></div></div>
      <p v-if="!hasSecureStorage" class="inline-alert warning">当前环境不支持系统加密存储。新密钥不会写入 localStorage；请在支持安全存储的 uTools 中保存。</p>
      <p v-if="pendingLegacySecrets.length" class="inline-alert warning">有 {{ pendingLegacySecrets.length }} 个旧密钥尚未迁移。原配置已保留，待安全存储可用后会自动迁移。</p>
      <div v-if="!apis.length" class="empty-state"><h2>还没有 API 端点</h2><p>支持 OpenAI-compatible 服务，以及无需密钥的 Ollama / LM Studio 本地服务。</p><button class="primary" @click="openApiEditor()">连接第一个模型</button></div>
      <article v-for="api in apis" :key="api.id" class="resource-card">
        <div class="card-content"><div class="card-title-row"><h3>{{ apiLabel(api) }}</h3><span class="badge success" v-if="api.lastTestedAt">已测试</span><span class="badge warning" v-else-if="api.lastTestError">测试失败</span><span class="badge warning" v-else>未测试</span></div><p>{{ providerFor(api).name }} · {{ api.model }}</p><p class="resource-meta"><span v-if="api.providerId !== 'utools-ai'">{{ api.baseUrl }} · </span>被 {{ apiUsageCount(api.id) }} 个模板使用<span v-if="api.lastTestedAt"> · {{ formatHistoryTime(api.lastTestedAt) }}</span><span v-else-if="api.lastTestError"> · {{ api.lastTestError }}</span></p></div>
        <div class="card-actions"><button class="secondary compact" :disabled="apiTestingIds.includes(api.id)" @click="testSavedApi(api)">{{ apiTestingIds.includes(api.id) ? '测试中…' : '测试连接' }}</button><button class="primary compact" @click="openApiEditor(api)">编辑</button><details class="action-menu" :open="openMenu === 'api-' + api.id" @toggle="openMenu = $event.currentTarget.open ? 'api-' + api.id : ''"><summary :aria-label="apiLabel(api) + ' 更多操作'">···</summary><div class="menu-popover"><button @click="copyApi(api)">复制配置</button><button class="danger-text" @click="removeApi(api)">删除</button></div></details></div>
      </article>
    </section>

    <section v-else class="panel">
      <div class="section-heading"><div><h2>最近会话</h2><p>会话只保存在当前设备，默认不会出现在导出文件中。</p></div><button v-if="history.length" class="secondary danger-text" @click="clearHistory">清空</button></div>
      <div class="history-settings">
        <label><span class="history-settings-label">保留策略</span><AppSelect v-model="preferences.retention" :options="RETENTION_SELECT_OPTIONS" aria-label="保留策略" @change="updatePreferences" /></label>
      </div>
      <div v-if="history.length > 4" class="filter-row filter-controls"><input v-model="historyQuery" type="search" placeholder="搜索会话内容或模板" aria-label="搜索会话" /><AppSelect v-model="historyTemplateFilter" :options="historyTemplateSelectOptions" aria-label="按模板筛选会话" /></div>
      <div v-if="!history.length" class="empty-state">还没有本地会话记录。运行模板后，可在这里查看、复制或删除记录。</div>
      <div v-else-if="!filteredHistory.length" class="empty-state">没有匹配的会话记录。</div>
      <article v-for="record in filteredHistory" :key="record.id" class="resource-card history-card">
        <div class="card-content"><h3>{{ record.templateName }}</h3><p>{{ formatHistoryTime(record.createdAt) }} · {{ record.apiName }}<span v-if="record.model"> · {{ record.model }}</span></p><p class="resource-meta history-preview">{{ record.userContent }}</p></div>
        <div class="card-actions"><button class="secondary compact" @click="openHistoryDetail(record)">查看</button><button class="secondary compact" @click="rerunHistory(record)">重跑</button><button class="icon-action danger-text" :aria-label="'删除 ' + record.templateName + ' 会话'" @click="removeHistory(record)">删除</button></div>
      </article>
    </section>

    <input ref="importInput" class="visually-hidden" type="file" accept="application/json,.json" @change="importTemplates" />

    <section v-if="editingApi" class="modal-backdrop" role="presentation" @click.self="requestCloseEditor('api')">
      <form class="editor" role="dialog" aria-modal="true" aria-labelledby="api-editor-title" :aria-hidden="confirmation ? 'true' : undefined" @submit.prevent="saveApi()" @input="editorDirty = true" @change="editorDirty = true" @keydown="handleEditorKeydown($event, 'api')">
        <header class="editor-header"><div><h2 id="api-editor-title">{{ apis.some(api => api.id === editingApi?.id) ? '编辑 API' : '连接模型' }}</h2><p>支持 uTools AI 和 OpenAI Chat Completions 兼容接口。</p></div><button class="icon-button" type="button" aria-label="关闭 API 编辑器" @click="requestCloseEditor('api')">×</button></header>
        <div v-if="Object.keys(apiErrors).length" class="form-summary" role="alert">请修正标记的字段后再继续。</div>
        <label>服务商<AppSelect id="api-provider" v-model="editingApi.providerId" :options="PROVIDER_SELECT_OPTIONS" aria-label="服务商" @change="applyProviderPreset(editingApi)" /></label>
        <label v-if="editingApi.providerId !== 'utools-ai'">API Base URL<input id="api-baseUrl" v-model="editingApi.baseUrl" :aria-invalid="Boolean(apiErrors.baseUrl)" aria-describedby="api-baseUrl-error" placeholder="https://api.openai.com/v1" @blur="trimBaseUrl(editingApi)" /></label><p v-if="apiErrors.baseUrl" id="api-baseUrl-error" class="field-error">{{ apiErrors.baseUrl }}</p>
        <label v-if="providerFor(editingApi).authMode !== 'none'">API Key <span v-if="providerFor(editingApi).authMode === 'optional'" class="optional">（可选）</span><div class="secret-input"><input id="api-apiKey" v-model="editingApi.apiKey" :type="showApiKey ? 'text' : 'password'" :aria-invalid="Boolean(apiErrors.apiKey)" aria-describedby="api-apiKey-error" autocomplete="off" placeholder="sk-…" /><button type="button" class="secondary compact" @click="showApiKey = !showApiKey">{{ showApiKey ? '隐藏' : '显示' }}</button></div></label><p v-if="apiErrors.apiKey" id="api-apiKey-error" class="field-error">{{ apiErrors.apiKey }}</p>
        <p v-if="providerFor(editingApi).localHint" class="hint">{{ providerFor(editingApi).localHint }}</p>
        <div class="field-row"><label v-if="editingApi.providerId === 'utools-ai'">uTools AI 模型<AppSelect id="api-model" v-model="editingApi.model" :options="utoolsAiModelSelectOptions" aria-label="uTools AI 模型" :aria-invalid="Boolean(apiErrors.model)" /></label><label v-else>模型名称<input id="api-model" v-model="editingApi.model" :aria-invalid="Boolean(apiErrors.model)" aria-describedby="api-model-error" placeholder="实际调用的 model name" /></label><label>模型别名（可选）<input v-model="editingApi.modelAlias" :placeholder="editingApi.model || '默认模型名称'" /></label></div><p v-if="apiErrors.model" id="api-model-error" class="field-error">{{ apiErrors.model }}</p>
        <p v-if="editingApi.providerId === 'utools-ai'" class="hint">复用 uTools 已配置的 AI 模型，无需在插件中保存 API Key。<button class="link-button" type="button" @click="openUtoolsAiSettings">管理 uTools AI 模型</button></p>
        <details v-if="editingApi.providerId !== 'utools-ai'" class="advanced-fields"><summary>高级 Header（可选）</summary><p>仅用于少数兼容服务的附加请求头。使用 JSON 对象；敏感值请优先放在 API Key 中。</p><label>请求 Header<textarea id="api-headers" v-model="apiHeadersText" :aria-invalid="Boolean(apiErrors.headers)" aria-describedby="api-headers-error" rows="3" placeholder='{ "X-Client": "Instant LLM" }'></textarea></label><p v-if="apiErrors.headers" id="api-headers-error" class="field-error">{{ apiErrors.headers }}</p></details>
        <p class="hint">别名仅用于界面显示。密钥不进入 localStorage、模板导出或 UI 日志；支持时通过 uTools 加密存储同步。</p>
        <p v-if="testState.message" class="test-result" :class="testState.kind" role="status">{{ testState.message }}</p>
        <footer class="editor-footer"><button class="secondary" type="button" :disabled="testState.kind === 'loading'" @click="testApi">{{ testState.kind === 'loading' ? '测试中…' : '测试连接' }}</button><div><button class="secondary" type="button" @click="requestCloseEditor('api')">取消</button><button class="primary" type="submit">保存 API</button></div></footer>
      </form>
    </section>

    <section v-if="editingTemplate" class="modal-backdrop" role="presentation" @click.self="requestCloseEditor('template')">
      <form class="editor template-editor" role="dialog" aria-modal="true" aria-labelledby="template-editor-title" :aria-hidden="confirmation ? 'true' : undefined" @submit.prevent="saveTemplate()" @input="editorDirty = true; clearTemplateTrialOutput()" @change="editorDirty = true; clearTemplateTrialOutput()" @keydown="handleEditorKeydown($event, 'template')">
        <header class="editor-header"><div><h2 id="template-editor-title">{{ editingTemplate.id ? '编辑模板' : '新建模板' }}</h2><p>默认只需填写名称、提示词和 API；高级参数按需展开。</p></div><button class="icon-button" type="button" aria-label="关闭模板编辑器" @click="requestCloseEditor('template')">×</button></header>
        <div v-if="Object.keys(templateErrors).length" class="form-summary" role="alert">请修正标记的字段后再继续。</div>
        <label>模板名称<input id="template-name" v-model="editingTemplate.name" :aria-invalid="Boolean(templateErrors.name)" aria-describedby="template-name-error" maxlength="40" placeholder="例如：提炼要点" /></label><p v-if="templateErrors.name" id="template-name-error" class="field-error">{{ templateErrors.name }}</p>
        <label>System Prompt<textarea id="template-systemPrompt" v-model="editingTemplate.systemPrompt" :aria-invalid="Boolean(templateErrors.systemPrompt)" aria-describedby="template-systemPrompt-error" rows="5" placeholder="你是一位… 请根据用户提供的文本…" /></label><p v-if="templateErrors.systemPrompt" id="template-systemPrompt-error" class="field-error">{{ templateErrors.systemPrompt }}</p>
        <div class="form-divider">调用 API</div>
        <label>选择 API<AppSelect id="template-apiId" v-model="editingTemplate.apiId" :options="templateApiSelectOptions" aria-label="选择 API" :aria-invalid="Boolean(templateErrors.apiId)" aria-describedby="template-apiId-error" @change="onTemplateApiChange" /></label><p v-if="templateErrors.apiId" id="template-apiId-error" class="field-error">{{ templateErrors.apiId }}</p>
        <div v-if="inlineApi" class="inline-api"><div class="inline-heading">新 API 接入</div><label>服务商<AppSelect v-model="inlineApi.providerId" :options="PROVIDER_SELECT_OPTIONS" aria-label="新 API 服务商" @change="applyProviderPreset(inlineApi)" /></label><label v-if="inlineApi.providerId !== 'utools-ai'">API Base URL<input id="inline-baseUrl" v-model="inlineApi.baseUrl" :aria-invalid="Boolean(inlineApiErrors.baseUrl)" placeholder="https://api.openai.com/v1" @blur="trimBaseUrl(inlineApi)" /></label><p v-if="inlineApiErrors.baseUrl" class="field-error">{{ inlineApiErrors.baseUrl }}</p><label v-if="providerFor(inlineApi).authMode !== 'none'">API Key <span v-if="providerFor(inlineApi).authMode === 'optional'" class="optional">（可选）</span><input id="inline-apiKey" v-model="inlineApi.apiKey" type="password" :aria-invalid="Boolean(inlineApiErrors.apiKey)" autocomplete="off" placeholder="sk-…" /></label><p v-if="inlineApiErrors.apiKey" class="field-error">{{ inlineApiErrors.apiKey }}</p><div class="field-row"><label v-if="inlineApi.providerId === 'utools-ai'">uTools AI 模型<AppSelect id="inline-model" v-model="inlineApi.model" :options="utoolsAiModelSelectOptions" aria-label="新 API 的 uTools AI 模型" /></label><label v-else>模型名称<input id="inline-model" v-model="inlineApi.model" :aria-invalid="Boolean(inlineApiErrors.model)" placeholder="实际调用的 model name" /></label><label>模型别名（可选）<input v-model="inlineApi.modelAlias" /></label></div><p v-if="inlineApiErrors.model" class="field-error">{{ inlineApiErrors.model }}</p></div>
        <details v-if="providerFor(editingTemplate.apiId === NEW_API ? inlineApi : getApi(editingTemplate.apiId)).supports.length" class="advanced-fields"><summary>高级推理参数</summary><p>参数与当前模板绑定；留空时使用服务商默认值。字段名与 API 请求参数保持一致。</p><div class="field-row"><label v-if="providerFor(editingTemplate.apiId === NEW_API ? inlineApi : getApi(editingTemplate.apiId)).supports.includes('temperature')">temperature<input id="template-temperature" v-model.number="editingTemplate.inference.temperature" type="number" min="0" max="2" step="0.1" placeholder="0–2" /></label><label v-if="providerFor(editingTemplate.apiId === NEW_API ? inlineApi : getApi(editingTemplate.apiId)).supports.includes('topP')">top_p<input id="template-topP" v-model.number="editingTemplate.inference.topP" type="number" min="0" max="1" step="0.05" placeholder="0–1" /></label><label v-if="providerFor(editingTemplate.apiId === NEW_API ? inlineApi : getApi(editingTemplate.apiId)).supports.includes('topK')">top_k<input id="template-topK" v-model.number="editingTemplate.inference.topK" type="number" min="0" max="100" step="1" placeholder="0–100" /></label><label v-if="providerFor(editingTemplate.apiId === NEW_API ? inlineApi : getApi(editingTemplate.apiId)).supports.includes('maxTokens')">max_tokens<input id="template-maxTokens" v-model.number="editingTemplate.inference.maxTokens" type="number" min="1" max="128000" step="1" placeholder="例如 2048" /></label></div><label>reasoning_effort<AppSelect id="template-reasoningEffort" v-model="reasoningEffortSelection" :options="REASONING_EFFORT_SELECT_OPTIONS" aria-label="reasoning_effort" /></label><label v-if="reasoningEffortCustom">自定义 reasoning_effort<input id="template-reasoningEffort-custom" v-model="editingTemplate.inference.reasoningEffort" type="text" placeholder="输入 API 接受的参数值" autocomplete="off" /></label><p class="hint">选择 custom 后可自由输入当前模型接受的值。</p><button class="secondary compact" type="button" @click="resetInferenceParams">恢复服务商默认</button></details>
        <section class="template-trial">
          <div><strong>试跑模板</strong><p>使用当前编辑内容发起测试，不会自动保存模板。</p></div>
          <div class="template-trial-controls">
            <textarea id="template-trial-text" v-model="templateTrialText" rows="3" :aria-invalid="Boolean(templateTrialError)" aria-describedby="template-trial-error" placeholder="输入要处理的测试文本…" @input.stop="clearTemplateTrialOutput"></textarea>
            <button class="secondary" type="button" :disabled="isRunningTemplateTrial" @click="runTemplateTrial">{{ isRunningTemplateTrial ? '试跑中…' : '试跑' }}</button>
          </div>
          <p v-if="templateTrialError" id="template-trial-error" class="field-error">{{ templateTrialError }}</p>
          <p v-if="templateTrialState.message" class="test-result template-trial-status" :class="templateTrialState.kind" role="status">{{ templateTrialState.message }}</p>
          <div v-if="templateTrialThinking || templateTrialResult" class="template-trial-output" aria-live="polite">
            <details v-if="templateTrialThinking"><summary>推理过程</summary><pre>{{ templateTrialThinking }}</pre></details>
            <div v-if="templateTrialResult" class="template-trial-answer"><strong>回答</strong><pre>{{ templateTrialResult }}</pre></div>
          </div>
        </section>
        <footer class="editor-footer"><button class="secondary" type="button" @click="requestCloseEditor('template')">取消</button><button class="primary" type="submit">保存模板</button></footer>
      </form>
    </section>

    <section v-if="historyDetail" class="modal-backdrop" role="presentation" @click.self="closeHistoryDetail">
      <article id="history-detail-dialog" class="editor history-dialog" role="dialog" aria-modal="true" aria-labelledby="history-detail-title" tabindex="-1" @keydown="handleStandaloneDialogKeydown($event, closeHistoryDetail)">
        <header class="editor-header"><div><h2 id="history-detail-title">{{ historyDetail.templateName }}</h2><p>{{ formatHistoryTime(historyDetail.createdAt) }} · {{ historyDetail.apiName }}</p></div><button class="icon-button" aria-label="关闭会话详情" @click="closeHistoryDetail">×</button></header>
        <section class="answer-detail"><h3>回答</h3><pre>{{ historyDetail.response }}</pre></section>
        <details><summary>用户输入</summary><pre>{{ historyDetail.userContent }}</pre></details><details><summary>System Prompt</summary><pre>{{ historyDetail.systemPrompt }}</pre></details><details v-if="historyDetail.thinking"><summary>推理过程</summary><pre>{{ historyDetail.thinking }}</pre></details>
        <footer class="editor-footer"><button class="secondary danger-text" @click="removeHistory(historyDetail)">删除</button><div><button class="secondary" @click="rerunHistory(historyDetail)">重跑</button><button class="secondary" @click="copyText(historyDetail.response, '回答已复制。')">复制回答</button><button class="primary" @click="copyText(formatConversation(historyDetail), '完整会话已复制。')">复制完整会话</button></div></footer>
      </article>
    </section>

    <section v-if="apiMigration" class="modal-backdrop" role="presentation" @click.self="closeApiMigration">
      <article id="api-migration-dialog" class="confirm-dialog migration-dialog" role="dialog" aria-modal="true" aria-labelledby="migration-title" tabindex="-1" @keydown="handleStandaloneDialogKeydown($event, closeApiMigration)">
        <h2 id="migration-title">先迁移模板，再删除 API</h2>
        <p>“{{ apiLabel(apiMigration.source) }}”被 {{ apiUsageCount(apiMigration.source.id) }} 个模板使用。请选择要替换为的 API。</p>
        <p class="migration-list">受影响模板：{{ templates.filter(template => template.apiId === apiMigration?.source.id).map(template => template.name).join('、') }}</p>
        <label>替换为<AppSelect v-model="apiMigration.replacementId" :options="migrationApiSelectOptions" aria-label="替换为 API" /></label>
        <footer><button class="secondary" @click="closeApiMigration">取消</button><button class="primary danger" @click="migrateApiReferences">迁移并删除</button></footer>
      </article>
    </section>

    <section v-if="confirmation" class="modal-backdrop confirm-backdrop" role="presentation" @click.self="closeConfirmation">
      <article id="confirmation-dialog" class="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" tabindex="-1" @keydown="handleStandaloneDialogKeydown($event, closeConfirmation)"><h2 id="confirm-title">{{ confirmation.title }}</h2><p>{{ confirmation.message }}</p><footer><button class="secondary" @click="closeConfirmation">取消</button><button class="primary" :class="{ danger: confirmation.danger }" @click="resolveConfirmation">{{ confirmation.confirmLabel }}</button></footer></article>
    </section>
  </main>
</template>
