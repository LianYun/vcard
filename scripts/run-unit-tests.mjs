import { spawnSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'

// All pure-Node unit tests (no browser or native Tauri binary needed).
const UNIT_TESTS = [
  'scripts/test-fsrs.mjs',
  'scripts/test-study.mjs',
  'scripts/test-tags.mjs',
  'scripts/test-decks.mjs',
  'scripts/test-deck-study.mjs',
  'scripts/test-composite-scope.mjs',
  'scripts/test-forgotten.mjs',
  'scripts/test-study-calendar.mjs',
  'scripts/test-shortcuts.mjs',
  'scripts/test-editor-audio.mjs',
  'scripts/test-ai-queue.mjs',
  'scripts/test-ai-confirmation.mjs',
  'scripts/test-card-regeneration.mjs',
  'scripts/test-generation-retry.mjs',
  'scripts/test-typed-generation.mjs',
  'scripts/test-document-import.mjs',
  'scripts/test-provider-storage.mjs',
  'scripts/test-cloud-sync-refresh.mjs',
  'scripts/test-native-http.mjs',
  'scripts/test-mobile.mjs',
  'scripts/test-localization.mjs',
]

let passed = 0
let failed = 0
const startedAt = performance.now()

for (const file of UNIT_TESTS) {
  const t0 = performance.now()
  const result = spawnSync(process.execPath, [file], { encoding: 'utf8' })
  const ms = Math.round(performance.now() - t0)
  if (result.status === 0) {
    passed++
    console.log(`PASS ${file} (${ms}ms)`)
  } else {
    failed++
    console.error(`FAIL ${file} (${ms}ms)`)
    if (result.stdout) console.error(result.stdout.trim())
    if (result.stderr) console.error(result.stderr.trim())
  }
}

const totalMs = Math.round(performance.now() - startedAt)
console.log(`\nUnit tests: ${passed} passed, ${failed} failed (${totalMs}ms)`)
if (failed > 0) process.exit(1)
