import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { randomUUID } from 'node:crypto'
const code = ts.transpileModule(fs.readFileSync('src/lib/android.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
function load(invoke, native = true) {
  const module = { exports: {} }
  vm.runInNewContext(code, { module, exports: module.exports, require: () => ({ invoke }), window: native ? { __TAURI_INTERNALS__: {} } : {}, Headers, Response, DOMException, Error, crypto: { randomUUID }, setTimeout, clearTimeout, fetch: async () => new Response('browser') })
  return module.exports.apiFetch
}
let calls = []
const fetchNative = load(async (command, args) => {
  calls.push([command, args])
  if (command === 'model_request') return { status: 401, body: 'denied' }
})
const response = await fetchNative('https://fixture.invalid/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: '{}' })
assert.equal(response.status, 401)
assert.equal(await response.text(), 'denied')
assert.equal(calls[1][1].headers.authorization, 'Bearer fixture')
assert.deepEqual(calls.map(c => c[0]), ['prepare_model_request', 'model_request', 'cancel_model_request'])
const controller = new AbortController()
let dispatched = false, cancelled = false
const duringPrepare = load(async command => {
  if (command === 'prepare_model_request') controller.abort()
  if (command === 'model_request') dispatched = true
  if (command === 'cancel_model_request') cancelled = true
})
await assert.rejects(duringPrepare('https://fixture.invalid', { signal: controller.signal }), { name: 'AbortError' })
assert.equal(dispatched, false)
assert.equal(cancelled, true)
assert.equal(await (await load(() => { throw Error('unexpected') }, false)('https://fixture.invalid', {})).text(), 'browser')
console.log('PASS native routing, HTTP status/body, headers, cancellation during registration, browser fallback')

const activeController = new AbortController()
let started, rejectRequest
const ready = new Promise(resolve => { started = resolve })
const activeFetch = load(async command => {
  if (command === 'model_request') return new Promise((_resolve, reject) => { rejectRequest = reject; started() })
  if (command === 'cancel_model_request') rejectRequest?.('请求已取消')
})
const activeResult = activeFetch('https://fixture.invalid', { signal: activeController.signal })
await ready
activeController.abort()
await assert.rejects(activeResult, { name: 'AbortError' })
console.log('PASS in-flight cancellation propagates to native request')
