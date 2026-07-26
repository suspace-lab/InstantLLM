export function headersSecretId(apiId) {
  return apiId + ':headers'
}

export function readSecureHeaders(readSecret, apiId) {
  try {
    const parsed = JSON.parse(readSecret(headersSecretId(apiId)))
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') return {}
    return Object.fromEntries(Object.entries(parsed).filter(([name, value]) => typeof name === 'string' && typeof value === 'string'))
  } catch {
    return {}
  }
}

export function migrateApiCredentials(apis, { readSecret, saveSecret }) {
  const pending = []
  const hydratedApis = apis.map(api => {
    const legacyKey = api.apiKey || ''
    const legacyHeaders = { ...(api.headers || {}) }
    let storedKey = readSecret(api.id)
    let storedHeaders = readSecureHeaders(readSecret, api.id)
    if (!storedKey && legacyKey) {
      if (saveSecret(api.id, legacyKey)) storedKey = legacyKey
      else pending.push(api.id)
    }
    if (!Object.keys(storedHeaders).length && Object.keys(legacyHeaders).length) {
      if (saveSecret(headersSecretId(api.id), JSON.stringify(legacyHeaders))) storedHeaders = legacyHeaders
      else if (!pending.includes(api.id)) pending.push(api.id)
    }
    return {
      ...api,
      apiKey: storedKey || legacyKey,
      headers: Object.keys(storedHeaders).length ? storedHeaders : legacyHeaders
    }
  })
  return { apis: hydratedApis, pending }
}

export function prepareApiPersistence(apis, { readSecret, saveSecret, deleteSecret }) {
  const pending = apis.flatMap(api => {
    const keyPending = Boolean(api.apiKey && readSecret(api.id) !== api.apiKey && !saveSecret(api.id, api.apiKey))
    const headerValue = JSON.stringify(api.headers || {})
    const headersPending = Boolean(Object.keys(api.headers || {}).length && readSecret(headersSecretId(api.id)) !== headerValue && !saveSecret(headersSecretId(api.id), headerValue))
    if (!Object.keys(api.headers || {}).length) deleteSecret(headersSecretId(api.id))
    return keyPending || headersPending ? [api.id] : []
  })
  return {
    pending,
    publicApis: apis.map(api => {
      const { apiKey, headers, ...publicApi } = api
      return publicApi
    })
  }
}
