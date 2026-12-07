import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const module = { exports: {} }
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/lib/cloudSyncRefresh.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { module, exports: module.exports },
)

const { IDLE_POLL_MS, SYNCING_POLL_MS, observeCloudSyncStatus } = module.exports

const base = { enabled: true, revision: 0, syncRevision: 0, providerRevision: '1:a', message: '', folder: 'NuciSync' }

// 1. Cold start while background sync is running: capture baseline, poll fast, do not refresh mid-sync.
const whileSyncing = observeCloudSyncStatus(undefined, { ...base, syncing: true })
assert.equal(whileSyncing.shouldRefresh, false)
assert.equal(whileSyncing.pollDelayMs, SYNCING_POLL_MS)
assert.equal(whileSyncing.nextRevision, JSON.stringify([0, '1:a']))

// Still syncing even if intermediate fields shift: wait until sync completes.
const stillSyncing = observeCloudSyncStatus(whileSyncing.nextRevision, { ...base, syncing: true, syncRevision: 2 })
assert.equal(stillSyncing.shouldRefresh, false)
assert.equal(stillSyncing.pollDelayMs, SYNCING_POLL_MS)
assert.equal(stillSyncing.nextRevision, whileSyncing.nextRevision)

// Sync completes with imported changes: refresh once and return to idle polling.
const completed = observeCloudSyncStatus(stillSyncing.nextRevision, { ...base, syncing: false, syncRevision: 2, providerRevision: '2:b' })
assert.equal(completed.shouldRefresh, true)
assert.equal(completed.pollDelayMs, IDLE_POLL_MS)
assert.equal(completed.nextRevision, JSON.stringify([2, '2:b']))

// Subsequent idle poll with unchanged revisions does not refresh.
const idleUnchanged = observeCloudSyncStatus(completed.nextRevision, { ...base, syncing: false, syncRevision: 2, providerRevision: '2:b' })
assert.equal(idleUnchanged.shouldRefresh, false)
assert.equal(idleUnchanged.pollDelayMs, IDLE_POLL_MS)

// 2. Startup race: background sync already finished and imported changes before first poll returned.
const fastStartupImport = observeCloudSyncStatus(undefined, { ...base, syncing: false, syncRevision: 5 })
assert.equal(fastStartupImport.shouldRefresh, true)
assert.equal(fastStartupImport.pollDelayMs, IDLE_POLL_MS)

// 3. Startup with no remote changes does not trigger redundant refresh.
const startupNoChanges = observeCloudSyncStatus(undefined, { ...base, syncing: false, syncRevision: 0 })
assert.equal(startupNoChanges.shouldRefresh, false)
assert.equal(startupNoChanges.pollDelayMs, IDLE_POLL_MS)

// 4. Local rating bumps revision but not syncRevision: no full-app sync refresh.
const localRatingOnly = observeCloudSyncStatus(startupNoChanges.nextRevision, { ...base, syncing: false, revision: 9, syncRevision: 0 })
assert.equal(localRatingOnly.shouldRefresh, false)

console.log('PASS: post-sync refresh waits for completion, handles fast startup sync, skips unchanged/local-only updates')
