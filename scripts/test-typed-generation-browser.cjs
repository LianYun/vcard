const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const [idiom] = require('../ios/Tests/VibeWordCoreTests/Fixtures/card-generation-v2.json')

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    let images = 0
    await page.route('https://typed.fixture/**', async route => {
      if (route.request().url().endsWith('/images/generations')) {
        if (++images === 1) return route.fulfill({ status: 500 })
        return route.fulfill({ json: { data: [{ b64_json: fs.readFileSync('src-tauri/icons/128x128.png').toString('base64') }] } })
      }
      const { messages } = route.request().postDataJSON()
      assert.equal(JSON.parse(messages.at(-1).content).type, 'phrase')
      return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(idiom) } }] } })
    })
    await page.addInitScript(() => {
      localStorage.setItem('vibe-word:language:v1', '"zh-Hans"')
      localStorage.setItem('vibe-word:llm:v1', JSON.stringify({ baseURL: 'https://typed.fixture/v1', apiKey: 'model-fixture', model: 'text' }))
      localStorage.setItem('vibe-word:image-gen:v1', JSON.stringify({ baseURL: 'https://typed.fixture/v1', apiKey: 'image-fixture', model: 'image' }))
    })
    await page.goto(process.env.STUDY_TEST_URL || 'http://127.0.0.1:5193')
    const nav = name => page.getByRole('navigation').getByRole('button', { name })
    await nav('添加').click()
    await page.getByRole('tab', { name: 'AI 生成', exact: true }).click()
    await page.getByRole('textbox', { name: '学习内容', exact: true }).fill('rock the boat')
    await page.getByRole('combobox', { name: '卡片类型' }).click()
    await page.getByRole('option', { name: '短语／习语' }).click()
    await page.getByRole('button', { name: '生成卡片', exact: true }).click()
    await nav(/^任务队列/).click()
    const detail = page.locator('.task-detail')
    await page.getByRole('button', { name: '待审核', exact: true }).click()
    await detail.getByText('引申解释', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vibe-word:cards:v1') || '[]').length), 0)
    await detail.getByRole('button', { name: '重试配图' }).click()
    await detail.locator('img').waitFor()
    assert.equal(images, 2)
    await detail.getByRole('button', { name: '入库当前卡' }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vibe-word:cards:v1') || '[]').length === 1)
    const replaced = await page.evaluate(async () => {
      const { generationQueue } = await import('/src/lib/generationQueue.ts')
      const [before] = JSON.parse(localStorage.getItem('vibe-word:cards:v1'))
      const progress = localStorage.getItem('vibe-word:study:v3')
      const task = await generationQueue.enqueueReplacement(before, '保留原录音和配图', 'phrase')
      const ready = await new Promise((resolve, reject) => {
        const check = () => {
          const current = generationQueue.getSnapshot().find(item => item.id === task.id)
          if (current?.status === 'review') { unsubscribe(); resolve(current.drafts[0]) }
          if (current?.status === 'failed') { unsubscribe(); reject(new Error(current.error)) }
        }
        const unsubscribe = generationQueue.subscribe(check)
        check()
      })
      const countBefore = JSON.parse(localStorage.getItem('vibe-word:cards:v1')).length
      await generationQueue.confirm(task.id, ready.id)
      const [after] = JSON.parse(localStorage.getItem('vibe-word:cards:v1'))
      return {
        countBefore, sameID: after.id === before.id, sameStudy: localStorage.getItem('vibe-word:study:v3') === progress,
        imageRetained: after.back.includes('data:image/'), cards: JSON.parse(localStorage.getItem('vibe-word:cards:v1')).length,
      }
    })
    assert.deepEqual(replaced, { countBefore: 1, sameID: true, sameStudy: true, imageRetained: true, cards: 1 })
    assert.equal(images, 2)
    console.log('PASS browser type selection, image-only retry, confirmation and progress-preserving replacement')
  } catch (error) {
    const page = browser.contexts()[0]?.pages()[0]
    if (page) console.error(await page.locator('.task-detail').innerText().catch(() => ''))
    throw error
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
