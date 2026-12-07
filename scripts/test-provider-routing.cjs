const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE })
  try {
    const page = await browser.newPage()
    const calls = []
    const replies = []
    await page.route('https://provider.fixture/**', async (route) => {
      const { model } = route.request().postDataJSON()
      calls.push(model)
      const reply = replies.shift()
      if (!reply) throw Error('Unexpected attempt: ' + model)
      await route.fulfill(reply)
    })
    await page.goto(process.env.STUDY_TEST_URL || 'http://127.0.0.1:5197')
    const migration = await page.evaluate(async () => {
      const storage = await import('/src/lib/storage.ts')
      localStorage.setItem(
        'vibe-word:llm:v1',
        JSON.stringify({ baseURL: 'https://provider.fixture/api', model: 'A', apiKey: 'fixture-only' }),
      )
      const d = await storage.loadProviders()
      const migrated = d.order.join() === 'legacy-model' && d.keys['legacy-api'] === 'fixture-only'
      d.models.push({ id: 'vision', providerId: 'legacy-api', model: 'B', supportsImages: true })
      d.providers.push({
        id: 'second',
        kind: 'api',
        name: '备用',
        enabled: true,
        baseURL: 'https://provider.fixture/backup',
      })
      d.keys.second = 'fixture-only'
      d.models.push({ id: 'backup', providerId: 'second', model: 'C', supportsImages: false })
      d.order.push('vision', 'backup')
      await storage.saveProviders(d)
      window.providerTest = async (images = false, cancel = false) => {
        const { requestModel } = await import('/src/lib/llm.ts')
        const ac = new AbortController()
        if (cancel) ac.abort()
        return requestModel(
          [
            {
              role: 'user',
              content: images
                ? [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }]
                : 'test',
            },
          ],
          await storage.loadLLMConfig(),
          ac.signal,
          JSON.parse,
        )
      }
      return migrated && !localStorage.getItem('vibe-word:providers:v2').includes('fixture-only')
    })
    assert.ok(migration)
    const ok = { json: { choices: [{ message: { content: '{"ok":true}' } }] } }
    const check = async (responses, expected, images = false) => {
      calls.length = 0
      replies.push(...responses)
      assert.deepEqual(await page.evaluate((v) => window.providerTest(v), images), { ok: true })
      assert.deepEqual(calls, expected)
    }
    await check([ok], ['A'])
    await check([{ json: { choices: [{ message: { content: 'invalid' } }] } }, ok], ['A', 'B'])
    await check([{ status: 404, json: {} }, ok], ['A', 'B'])
    await check([ok], ['B'], true)
    calls.length = 0
    replies.push({ json: { choices: [{ message: { refusal: 'refused' } }] } })
    await assert.rejects(
      page.evaluate(() => window.providerTest()),
      /拒绝/,
    )
    assert.deepEqual(calls, ['A'])
    calls.length = 0
    await assert.rejects(
      page.evaluate(() => window.providerTest(false, true)),
      /abort/i,
    )
    assert.deepEqual(calls, [])
    await check([{ status: 401, json: {} }, ok], ['A', 'C'])
    await check([ok], ['C'])
    await page.evaluate(async () => {
      const storage = await import('/src/lib/storage.ts')
      const draft = await storage.loadProviders()
      draft.keys['legacy-api'] = 'updated-fixture'
      await storage.saveProviders(draft)
    })
    await check(
      [
        { status: 429, headers: { 'Retry-After': '60' }, json: { error: { code: 'insufficient_quota' } } },
        ok,
      ],
      ['A', 'C'],
    )
    await check([ok], ['C'])
    await page.evaluate(() => {
      const key = 'vibe-word:providers:v2',
        config = JSON.parse(localStorage.getItem(key))
      config.providers[1].baseURL = 'https://changed.invalid'
      localStorage.setItem(key, JSON.stringify(config))
    })
    // Exercise the desktop adapter with a quota response, then the real HTTP fallback.
    replies.push(ok)
    const switched = await page.evaluate(async () => {
      const { runModel } = await import('/src/lib/modelRouter.ts')
      const tried = []
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd) => {
          if (cmd !== 'chatgpt_action') throw Error('Unexpected IPC command')
          delete window.__TAURI_INTERNALS__
          throw 'quota'
        },
      }
      const common = {
        name: 'Fixture',
        model: 'C',
        baseURL: 'https://provider.fixture/backup',
        apiKey: 'fixture',
        supportsImages: false,
      }
      const route = {
        candidates: [
          { ...common, id: 'chat-model', providerId: 'chat', kind: 'chatgpt' },
          { ...common, id: 'api-model', providerId: 'api', kind: 'api' },
        ],
        supportsImages: false,
        onAttempt: (candidate, error) => tried.push([candidate.kind, !!error]),
      }
      const result = await runModel([{ role: 'user', content: 'test' }], route, JSON.parse)
      return { tried, result }
    })
    assert.deepEqual(switched, {
      tried: [
        ['chatgpt', true],
        ['api', false],
      ],
      result: { ok: true },
    })
    const missing = await page.evaluate(
      async () => (await (await import('/src/lib/storage.ts')).loadProviders()).keys.second,
    )
    assert.equal(missing, '')
    console.log(
      'PASS legacy migration, ordered routing, structured validation, vision, 401/404/429, refusal, cancellation, cooldown and endpoint-bound keys',
    )
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
