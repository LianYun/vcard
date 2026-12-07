import { cardTypes, type CardType } from '../lib/typedGeneration'
import { t } from '../lib/i18n'
import { AppSelect } from './AppSelect'

const CARD_TYPE_HINTS: Record<'' | CardType, string> = {
  '': '根据输入内容自动判断最适合的题型与正反卡结构。',
  word: '生成词性、释义、常见搭配与例句（含中英双向记忆）。',
  phrase: '聚焦习语/短语的适用语境、固定搭配与真实语境例句。',
  pronunciation: '聚焦音标、发音难点、连读与跟读练习。',
  comparison: '对比容易混淆的近义/相似表达，突出使用场景差异。',
  term: '解析专业术语或缩写的全称、所属领域与核心含义。',
  sentence: '拆解长难句主干、意群、译文与常见理解易错点。',
}

export function CardTypeSelect({ value, onChange, showHint = false }: {
  value?: CardType
  onChange: (value?: CardType) => void
  showHint?: boolean
}) {
  return <div className="space-y-1.5">
    <AppSelect label={t('卡片类型')} value={value ?? ''} onChange={next => onChange((next || undefined) as CardType | undefined)}
      options={[{ value: '', label: t('自动判断') }, ...Object.entries(cardTypes).map(([value, label]) => ({ value, label: t(label) }))]} />
    {showHint && <p className="section-copy text-xs">{t(CARD_TYPE_HINTS[value ?? ''])}</p>}
  </div>
}
