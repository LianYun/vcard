import assert from 'node:assert/strict'
import { build } from 'esbuild'

// Exercise both storage entry points with isolated module state for each platform.
const bundle = await build({
  stdin: { contents: "export * from './src/lib/storage'; export * from './src/lib/modelRouter'", resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
})
const url = 'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
const records = new Map()
globalThis.localStorage = {
  getItem: key => records.get(key) ?? null,
  setItem: (key, value) => records.set(key, value),
}
globalThis.window = new EventTarget()
const primary = { id: 'a', name: 'Primary', kind: 'api', enabled: true, baseURL: 'https://primary.invalid' }
const backup = { ...primary, id: 'b', enabled: false }
const catalog = {
  version: 2, providers: [primary, backup],
  models: [{ id: 'one', providerId: 'a', model: 'one', supportsImages: false }], order: ['one'],
}
const browser = await import(url + '#browser')
await browser.saveProviders({ ...catalog, keys: { a: 'local', b: 'unused' } })
for (const invalid of ['{', JSON.stringify({ baseURL: backup.baseURL, value: 123 })]) {
  records.set('nuci.device.provider:b', invalid)
  assert.deepEqual((await browser.loadProviders()).keys, { a: 'local', b: '' })
}
const route = await browser.loadLLMConfig()
route.candidates.push({ ...route.candidates[0], id: 'two', model: 'two' })
const attempts = []
globalThis.fetch = async (_url, opts) => {
  attempts.push(JSON.parse(opts.body).model)
  return attempts.length === 1
    ? Response.json({ error: { code: 'unsupported_parameter' } }, { status: 400 })
    : Response.json({ choices: [{ message: { content: 'done' } }] })
}
assert.equal(await browser.runModel([], route, String), 'done')
assert.deepEqual(attempts, ['one', 'two'])

let image
let providerCatalog
const legacy = { baseURL: primary.baseURL, apiKey: 'legacy-secret', model: 'one' }
const credentials = new Map()
window.__TAURI_INTERNALS__ = { invoke: async (cmd, args) => {
  if (cmd === 'native_cloud_storage') return true
  if (cmd === 'provider_secret') {
    if (args.record !== null) credentials.set(args.account, args.record)
    return credentials.get(args.account) ?? ''
  }
  if (cmd === 'cloud_storage') {
    if (args.command === 'savePreferences') { image = args.args.image; return }
    if (args.command === 'image') return image
    if (args.command === 'saveProviderCatalog') { providerCatalog = args.args.catalog; return }
    if (args.command === 'llm' || args.command === 'legacyImage') return legacy
    if (args.command === 'providerCatalog') return providerCatalog ?? {
      ...catalog, providers: [primary, { ...backup, enabled: true, kind: 'chatgpt' }],
      models: [...catalog.models, { ...catalog.models[0], id: 'chat', providerId: 'b' }], order: ['one', 'chat'],
    }
  }
  throw Error('Unexpected command: ' + cmd)
} }
const native = await import(url + '#native')
await native.savePreferences({ image: {
  baseURL: primary.baseURL, model: 'one', apiKey: 'active-secret',
  imageProviders: { ...catalog, keys: { a: 'active-secret', b: 'disabled-secret' } },
} })
assert.doesNotMatch(JSON.stringify(image), /active-secret|disabled-secret/)
assert.equal((await native.loadImageGenConfig()).apiKey, 'active-secret')
assert.equal((await native.loadImageSettings()).imageProviders.keys.b, 'disabled-secret')
credentials.set('a', JSON.stringify({ baseURL: primary.baseURL, value: 'local' }))
assert.deepEqual((await native.loadLLMConfig()).candidates.map(c => c.kind), ['api', 'chatgpt'])


// Another device synced the catalog before this device first opened settings.
const migrated = { ...primary, id: 'legacy-api' }
providerCatalog = { ...catalog, providers: [migrated] }
assert.deepEqual((await native.loadProviders(false)).keys, {})
assert.equal(await native.readProviderKey(migrated), legacy.apiKey)
await native.saveProviders({ ...providerCatalog, keys: { [migrated.id]: '' } })
assert.equal((await native.loadProviders()).keys[migrated.id], '', 'An explicit clear survives migration')
credentials.delete(migrated.id)
providerCatalog = { ...providerCatalog, providers: [{ ...migrated, baseURL: backup.baseURL + '/changed' }] }
assert.equal((await native.loadProviders()).keys[migrated.id], '', 'A changed endpoint cannot inherit the key')

image = {
  baseURL: '', apiKey: '', model: '',
  imageProviders: { ...catalog, providers: [{ ...primary, id: 'legacy-image' }],
    models: [{ ...catalog.models[0], providerId: 'legacy-image' }], keys: {} },
}
assert.equal((await native.loadImageGenConfig()).apiKey, legacy.apiKey)
credentials.set('image-legacy-image', JSON.stringify({ baseURL: primary.baseURL, value: '' }))
assert.equal(await native.loadImageGenConfig(), null, 'An explicit image key clear survives migration')
console.log('PASS image sync payload, local credential migration, explicit clears, and model fallback')
