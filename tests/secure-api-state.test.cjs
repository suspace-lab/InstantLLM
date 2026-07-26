const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const test = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '..', 'src', 'domain', 'secure-api-state.js')).href

function memorySecrets({ available = true } = {}) {
  const values = new Map()
  return {
    readSecret: id => values.get(id) || '',
    saveSecret: (id, value) => {
      if (!available) return false
      if (value) values.set(id, value)
      else values.delete(id)
      return true
    },
    deleteSecret: id => values.delete(id),
    values
  }
}

test('credential migration moves legacy keys and headers out of public API records', async () => {
  const { headersSecretId, migrateApiCredentials, prepareApiPersistence } = await import(moduleUrl)
  const secrets = memorySecrets()
  const input = [{ id: 'legacy', apiKey: 'legacy-key', headers: { 'X-Workspace': 'private-header' }, model: 'demo' }]
  const migrated = migrateApiCredentials(input, secrets)

  assert.deepEqual(migrated.pending, [])
  assert.equal(migrated.apis[0].apiKey, 'legacy-key')
  assert.deepEqual(migrated.apis[0].headers, { 'X-Workspace': 'private-header' })
  assert.equal(secrets.values.get('legacy'), 'legacy-key')
  assert.equal(secrets.values.get(headersSecretId('legacy')), '{"X-Workspace":"private-header"}')

  const persisted = prepareApiPersistence(migrated.apis, secrets)
  assert.deepEqual(persisted.pending, [])
  assert.deepEqual(persisted.publicApis, [{ id: 'legacy', model: 'demo' }])
})

test('failed credential migration preserves legacy values instead of overwriting public storage', async () => {
  const { migrateApiCredentials, prepareApiPersistence } = await import(moduleUrl)
  const unavailable = memorySecrets({ available: false })
  const input = [{ id: 'legacy', apiKey: 'legacy-key', headers: { 'X-Workspace': 'private-header' }, model: 'demo' }]
  const migrated = migrateApiCredentials(input, unavailable)

  assert.deepEqual(migrated.pending, ['legacy'])
  assert.equal(migrated.apis[0].apiKey, 'legacy-key')
  assert.deepEqual(migrated.apis[0].headers, { 'X-Workspace': 'private-header' })
  assert.deepEqual(prepareApiPersistence(migrated.apis, unavailable).pending, ['legacy'])
})
