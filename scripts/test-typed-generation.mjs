import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const fixtures = JSON.parse(fs.readFileSync('ios/Tests/VibeWordCoreTests/Fixtures/card-generation-v2.json', 'utf8'))
const fixture = fixtures[0]
let imageFails = false
let reply = fixture
let imageCalls = 0

const deps = {
  '../../ios/VibeWord/Core/CardGenerationV2.txt?raw': { default: fs.readFileSync('ios/VibeWord/Core/CardGenerationV2.txt', 'utf8') },
  './llm': {
    extractJSON: value => value,
    requestModel: async (_messages, _config, _signal, validate) => validate(JSON.stringify(reply)),
    generateImage: async () => {
      imageCalls++
      if (imageFails) throw Error('image request failed')
      return 'data:image/png;base64,fixture'
    },
  },
}
const mod = { exports: {} }
const code = ts.transpileModule(fs.readFileSync('src/lib/typedGeneration.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
vm.runInNewContext(code, {
  module: mod, exports: mod.exports, require(name) { assert.ok(name in deps, name); return deps[name] },
  URL, AbortController, setTimeout, clearTimeout,
})
const { parseTypedCards, generateTypedDrafts } = mod.exports
for (const sample of fixtures) {
  const parsed = parseTypedCards(JSON.stringify(sample), sample.type)
  assert.equal(parsed.target, sample.target)
  assert.equal(parsed.items.length, sample.items.length)
}
assert.throws(() => parseTypedCards(JSON.stringify(fixture), 'word'))
const broken = structuredClone(fixture)
broken.items[0].examples = [broken.items[0].examples[0]]
assert.throws(() => parseTypedCards(JSON.stringify(broken), 'phrase'))
const signal = new AbortController().signal
const cards = await generateTypedDrafts({ word: fixture.target, type: 'phrase' }, {}, {}, signal)
assert.equal(cards.length, 2)
assert.match(cards[0].card.back, /引申解释[\s\S]*data:image/)
assert.doesNotMatch(cards[0].card.front, /data:image/)
assert.doesNotMatch(cards[1].card.back, /data:image/)
assert.equal(imageCalls, 1)
imageFails = true
const fallback = await generateTypedDrafts({ word: fixture.target }, {}, {}, signal)
assert.equal(fallback[0].generation.imageFailed, true)
assert.match(fallback[0].card.back, /没人想打破现状/)
reply = fixtures[1]
const senses = await generateTypedDrafts({ word: 'conceit', quote: 'I say this without conceit.', reverse: false }, {}, null, signal)
assert.equal(senses.length, 1)
assert.match(senses[0].card.back, /原文用例/)
assert.match(senses[0].card.back, /例句[\s\S]*同义／近义辨析[\s\S]*arrogance[\s\S]*反义[\s\S]*modesty/)
const unsafeEnrichment = structuredClone(fixtures[1])
unsafeEnrichment.items[0].sections.etymology = 'https://example.com/unsourced'
assert.throws(() => parseTypedCards(JSON.stringify(unsafeEnrichment), 'word'))
const polysemous = await generateTypedDrafts({ word: 'conceit' }, {}, null, signal)
assert.equal(polysemous.length, 2)
assert.equal(polysemous[1].slot, 1)
reply = fixtures[5]
const [sentence] = await generateTypedDrafts({ word: reply.target }, {}, null, signal)
assert.ok(sentence.card.front.includes(reply.target))
await assert.rejects(generateTypedDrafts({ word: 'Different original.' }, {}, null, signal))
console.log('PASS six templates, polysemy, document context, image fallback')
