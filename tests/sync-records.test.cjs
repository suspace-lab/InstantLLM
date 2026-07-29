const assert = require('node:assert/strict')
const test = require('node:test')

async function syncRecords() {
  return import('../src/domain/sync-records.js')
}

test('different local and cloud records are both retained', async () => {
  const { mergeSyncRecords } = await syncRecords()
  const local = [{ id: 'local-template', name: '本地模板', updatedAt: '2026-07-29T10:00:00.000Z' }]
  const cloud = [{ id: 'cloud-template', name: '云端模板', updatedAt: '2026-07-29T11:00:00.000Z' }]

  assert.deepEqual(mergeSyncRecords(local, cloud), [...local, ...cloud])
})

test('the newer version wins when both devices changed the same record', async () => {
  const { mergeSyncRecords } = await syncRecords()
  const local = [{ id: 'api-1', model: 'local-model', updatedAt: '2026-07-29T12:00:00.000Z' }]
  const cloud = [{ id: 'api-1', model: 'cloud-model', updatedAt: '2026-07-29T11:00:00.000Z' }]

  assert.deepEqual(mergeSyncRecords(local, cloud), local)
  assert.deepEqual(mergeSyncRecords(cloud, local), local)
})

test('a deletion tombstone prevents stale records from being resurrected', async () => {
  const { createTombstone, mergeSyncRecords, splitSyncRecords } = await syncRecords()
  const stale = [{ id: 'template-1', name: '旧模板', updatedAt: '2026-07-29T10:00:00.000Z' }]
  const tombstone = createTombstone('template-1', '2026-07-29T12:00:00.000Z')
  const merged = mergeSyncRecords(stale, [tombstone])

  assert.deepEqual(merged, [tombstone])
  assert.deepEqual(splitSyncRecords(merged), { active: [], tombstones: [tombstone] })
})

test('cloud wins same-id legacy conflicts while different legacy ids are merged', async () => {
  const { mergeSyncRecords } = await syncRecords()
  const local = [
    { id: 'shared', name: '本地旧版本' },
    { id: 'local-only', name: '仅本地' }
  ]
  const cloud = [
    { id: 'shared', name: '云端旧版本' },
    { id: 'cloud-only', name: '仅云端' }
  ]

  assert.deepEqual(mergeSyncRecords(local, cloud), [
    cloud[0],
    local[1],
    cloud[1]
  ])
})
