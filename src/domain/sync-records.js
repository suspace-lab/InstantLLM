function recordTimestamp(record) {
  return String(record?.deletedAt || record?.updatedAt || '')
}

function shouldReplace(existing, incoming) {
  const existingTimestamp = recordTimestamp(existing)
  const incomingTimestamp = recordTimestamp(incoming)
  if (incomingTimestamp !== existingTimestamp) return incomingTimestamp > existingTimestamp
  if (Boolean(incoming?.deletedAt) !== Boolean(existing?.deletedAt)) return Boolean(incoming?.deletedAt)
  // Cloud records are merged second, so they remain authoritative for legacy
  // same-id records that predate per-record timestamps.
  return true
}

export function mergeSyncRecords(localRecords, cloudRecords) {
  const merged = new Map()
  for (const record of [...(localRecords || []), ...(cloudRecords || [])]) {
    if (!record || typeof record !== 'object' || !record.id) continue
    const existing = merged.get(record.id)
    if (!existing || shouldReplace(existing, record)) merged.set(record.id, record)
  }
  return [...merged.values()]
}

export function splitSyncRecords(records) {
  const active = []
  const tombstones = []
  for (const record of records || []) {
    if (!record || typeof record !== 'object') continue
    if (record.deletedAt) tombstones.push(record)
    else active.push(record)
  }
  return { active, tombstones }
}

export function createTombstone(id, timestamp = new Date().toISOString()) {
  return { id, updatedAt: timestamp, deletedAt: timestamp }
}
