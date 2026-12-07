import prompt from '../../ios/VibeWord/Core/CardGenerationV2.txt?raw'
import type { ModelConfig as LLMConfig } from './providers'
import type { Card, ImageGenConfig } from '../types'
import { extractJSON, generateImage, protectRegenerationMedia, requestModel } from './llm'
import type { ModelMessage } from './llm'

export const cardTypes = {
  phrase: '短语／习语', word: '单词', pronunciation: '读音', comparison: '相似表达辨析',
  term: '术语／缩写', sentence: '长难句／整句解读',
}
export type CardType = keyof typeof cardTypes
type Example = { en: string; zh: string }
type Item = {
  question: string; answer: string; sections: Record<string, string>; examples: Example[]
  reverseQuestion?: string; reverseAnswer?: string; opaque?: boolean; literalScene?: string; meaningBridge?: string; visual?: string
  comparison?: { expression: string; distinction: string; example: Example }[]
}
export type DraftMetadata = {
  type: CardType; target: string; visual?: string; imageFailed?: boolean; audioWarning?: boolean
}
export type TypedDraft = {
  slot: number; direction: 'enToCn' | 'cnToEn' | 'replacement'; card: Card; generation: DraftMetadata
}
const labels: Record<string, string> = {
  usage: '适用语境', pattern: '搭配', partOfSpeech: '词性', ipa: '音标', difficulty: '发音难点', practice: '跟读',
  fullForm: '全称', domain: '领域', original: '原句', mainClause: '主干', chunks: '意群', translation: '译文', pitfall: '易错点',
}
const required: Record<CardType, string[]> = {
  phrase: ['usage', 'pattern'], word: ['partOfSpeech', 'pattern'], pronunciation: ['ipa', 'difficulty', 'practice'],
  comparison: [], term: ['fullForm', 'domain'], sentence: ['original', 'mainClause', 'chunks', 'translation', 'pitfall'],
}
const enrichmentSections = {
  synonyms: '同义／近义辨析', antonyms: '反义', wordFormation: '构词法', wordFamily: '词族',
  etymology: '词源', register: '语域与语气', commonMistake: '典型错误', inflection: '词形变化',
  soundContrast: '听辨对照', relatedConcepts: '相邻概念', syntaxFocus: '结构与指代', transfer: '迁移练习',
}
const validText = (value: unknown): value is string =>
  typeof value === 'string' && Boolean(value.trim()) && !/!\[|<\/?(?:audio|video|img|script)\b|(?:data:|vibe-media:|https?:\/\/)/i.test(value)
const bilingual = (value: Example) => validText(value?.en) && validText(value?.zh)
const includesAnswer = (question: string, answer: string) => {
  const escaped = answer.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(^|[^a-z0-9])' + escaped + '($|[^a-z0-9])', 'i').test(question)
}
const invalid = () => new Error('模型返回的卡片内容不符合生成规范，请重试')
export function parseTypedCards(content: string, selected?: CardType) {
  const data = JSON.parse(extractJSON(content)) as { version: number; type: CardType; target: string; items: Item[] }
  if (data?.version !== 2 || !Object.prototype.hasOwnProperty.call(required, data.type) || (selected && selected !== data.type)
      || !validText(data.target) || !Array.isArray(data.items) || !data.items.length || data.items.length > 3) throw invalid()
  const { type } = data
  if (['pronunciation', 'comparison', 'sentence'].includes(type) && data.items.length !== 1) throw invalid()
  for (const item of data.items) {
    if (!validText(item?.question) || !validText(item?.answer) || !item.sections
        || typeof item.sections !== 'object' || Array.isArray(item.sections)
        || required[type].some(key => !validText(item.sections[key]))
        || Object.keys(enrichmentSections).some(key => key in item.sections
          && (!validText(item.sections[key]) || item.sections[key].length > 700))
        || !Array.isArray(item.examples) || !item.examples.every(bilingual)
        || new Set(item.examples.map(example => normalize(example.en).toLowerCase())).size !== item.examples.length
        || (['phrase', 'word'].includes(type) && (item.examples.length < 2 || item.examples.length > 3))
        || (type === 'term' && item.examples.length < 1) || (type === 'sentence' && item.examples.length > 2)
        || (type === 'comparison' && (!Array.isArray(item.comparison) || item.comparison.length < 2
          || item.comparison.some(entry => !validText(entry?.expression) || !validText(entry?.distinction) || !bilingual(entry?.example))))
        || [item.visual, item.reverseQuestion, item.reverseAnswer, item.literalScene, item.meaningBridge].some(value => value != null && !validText(value))
        || Boolean(item.literalScene) !== Boolean(item.meaningBridge)
        || (type === 'phrase' && (typeof item.opaque !== 'boolean' || item.opaque !== Boolean(item.literalScene)))) throw invalid()
  }
  return data
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()
const escapeText = (value: string) => value.replace(/[[\]<>]/g, '')
export function renderBack(item: Item, answer: string, generation: DraftMetadata, quote?: string) {
  const blocks = [answer.trim()]
  for (const key of required[generation.type]) blocks.push(`**${labels[key]}**  ${item.sections[key].trim()}`)
  if (item.literalScene && item.meaningBridge) blocks.push(`**字面画面**  ${item.literalScene}\n\n**引申解释**  ${item.meaningBridge}`)
  if (quote) blocks.push('**原文用例**\n\n> ' + escapeText(normalize(quote)))
  if (item.comparison?.length && generation.type === 'comparison') {
    blocks.push(...item.comparison.map(entry => `**${entry.expression}**  ${entry.distinction}\n\n> ${entry.example.en}\n> ${entry.example.zh}`))
  }
  if (item.examples.length) blocks.push('**例句**\n\n' + item.examples.map(example => `> ${example.en.trim()}\n> ${example.zh.trim()}`).join('\n\n'))
  for (const [key, label] of Object.entries(enrichmentSections)) {
    const value = item.sections[key]?.trim()
    if (value) blocks.push(`**${label}**  ${value}`)
  }
  return blocks.join('\n\n')
}

export async function illustrateDraft(card: Card, generation: DraftMetadata, config: ImageGenConfig, signal: AbortSignal): Promise<Card> {
  if (!generation.visual || /!\[|<img\b/i.test(card.front + card.back)) return card
  const url = await generateImage(generation.visual + ', flat illustration, centered, no text', config, signal)
  return { ...card, back: card.back + '\n\n![' + escapeText(generation.target) + '](' + url + ')' }
}

export async function generateTypedDrafts(input: {
  word: string; type?: CardType; expected?: Card; requirements?: string; quote?: string; reverse?: boolean
  sourceMessages?: ModelMessage[]
}, config: LLMConfig, image: ImageGenConfig | null, signal: AbortSignal): Promise<TypedDraft[]> {
  const expected = input.expected
  const media = expected ? protectRegenerationMedia({ front: expected.front, back: expected.back, example: expected.example ?? '' }, input.requirements ?? '') : undefined
  const parsed = await requestModel([
    { role: 'system', content: prompt },
    ...(input.sourceMessages ?? []),
    { role: 'user', content: JSON.stringify({
      target: expected ? undefined : input.word, type: input.type, quote: input.quote,
      requirements: input.requirements, original: media?.source, replacement: Boolean(expected),
    }) },
  ], config, signal, content => {
    try {
      const cards = parseTypedCards(content, input.type)
      if (cards.type === 'sentence' && !expected && normalize(cards.items[0].sections.original) !== normalize(input.word)) throw invalid()
      return cards
    } catch { throw invalid() }
  })
  const { type, target } = parsed
  const result: TypedDraft[] = []
  for (const [slot, item] of parsed.items.entries()) {
    if (input.quote && slot > 0) break
    const replacement = slot === 0 ? expected : undefined
    const generation: DraftMetadata = { type, target }
    const back = renderBack(item, item.answer, generation, input.quote)
    const question = item.question.trim()
    const front = type === 'sentence' && !normalize(question).includes(normalize(item.sections.original))
      ? question + '\n\n> ' + normalize(item.sections.original)
      : question
    const value = { front, back, example: type === 'pronunciation' ? target : '' }
    const card: Card = replacement ? {
      ...replacement, ...media!.restore(value),
    } : { id: '', ...value }
    if (replacement && /<audio\b|data:audio\/|vibe-media:/i.test([replacement.front, replacement.back, replacement.example].join('\n'))) generation.audioWarning = true
    if (item.visual && !/!\[|<img\b/i.test(card.front + card.back)) generation.visual = item.visual
    result.push({ slot, direction: replacement ? 'replacement' : 'enToCn', card, generation })
    if (!replacement && input.reverse !== false && ['phrase', 'word', 'term'].includes(type)
        && item.reverseQuestion && item.reverseAnswer && !includesAnswer(item.reverseQuestion, item.reverseAnswer)) {
      const { visual: _visual, ...reverseMeta } = generation
      result.push({ slot, direction: 'cnToEn', card: {
        id: '', front: item.reverseQuestion.trim(), back: renderBack(item, item.reverseAnswer, reverseMeta, input.quote),
      }, generation: reverseMeta })
    }
  }
  for (const draft of result) {
    if (!image || !draft.generation.visual) continue
    try { draft.card = await illustrateDraft(draft.card, draft.generation, image, signal) }
    catch { signal.throwIfAborted(); draft.generation.imageFailed = true }
  }
  return result
}
