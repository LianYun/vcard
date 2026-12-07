import { CardTypeSelect } from './CardTypeSelect'
import type { CardType } from '../lib/typedGeneration'
import { localizedMessage, t } from '../lib/i18n'
import { useEffect, useId, useRef, useState } from 'react'
import { generationQueue } from '../lib/generationQueue'
import { loadLLMConfig } from '../lib/storage'
import type { Card } from '../types'


interface Props {
  targetTags?: string[]; targetDeckId?: string
  onAdded?: (card: Card) => void
  onJumpToCard?: (cardId: string) => void
  onViewTasks?: () => void
  onOpenModelSettings?: () => void
}

export function AIGenerateForm({ onViewTasks, onOpenModelSettings, targetTags = [], targetDeckId = 'default' }: Props) {
  const inputId = useId()
  const submitting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [cardType, setCardType] = useState<CardType>()
  const [front, setFront] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enqueued, setEnqueued] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null | undefined>(undefined)

  const resolveModelLabel = (cfg: Awaited<ReturnType<typeof loadLLMConfig>>) => {
    const first = cfg?.candidates?.[0]
    return first ? `${first.name} / ${first.model}` : null
  }

  useEffect(() => {
    let alive = true
    const check = () => {
      void loadLLMConfig().then(cfg => {
        if (alive) setModelName(resolveModelLabel(cfg))
      }).catch(() => {
        if (alive) setModelName(null)
      })
    }
    check()
    window.addEventListener('vibe-library-changed', check)
    window.addEventListener('focus', check)
    return () => { alive = false; window.removeEventListener('vibe-library-changed', check); window.removeEventListener('focus', check) }
  }, [])

  async function handleGenerate() {
    const word = front.trim()
    if (!word) {
      setError(t("请输入要学习的英文内容"))
      return
    }
    if (submitting.current) return
    submitting.current = true; setBusy(true); setError(null)
    try { const config = await loadLLMConfig(); if (!config) throw new Error('请先在设置页配置 AI 模型 API'); setModelName(resolveModelLabel(config)); await generationQueue.enqueue(word, undefined, targetDeckId, targetTags, cardType) } catch (e) { setError(String(e)); return } finally { submitting.current = false; setBusy(false) }
    setEnqueued(word)
    setFront(current => current.trim() === word ? '' : current)
  }

  return <form className="app-surface ai-generate" onSubmit={event => { event.preventDefault(); void handleGenerate() }}>
    <header>
      <h2>{t('AI 生成学习卡片')}</h2>
      <p className="ai-generate-copy">{t('输入英文单词、短语或句子，按考点生成学习卡片。')}</p>
    </header>
    {modelName === null && (
      <div role="status" className="ai-model-banner">
        <span>{t('尚未配置 AI 模型，请先在设置中配置文本模型。')}</span>
        {onOpenModelSettings && <button type="button" className="btn-secondary" onClick={onOpenModelSettings}>{t('前往配置 AI 模型')}</button>}
      </div>
    )}
    {modelName && (
      <p className="ai-generate-copy text-xs">{t('当前模型：{0}', modelName)}</p>
    )}
    <div>
      <label className="ai-generate-input" htmlFor={inputId}>{t('学习内容')}
        <textarea id={inputId} className="app-field" rows={4} value={front}
          aria-describedby={`${inputId}-hint`}
          onChange={event => { setFront(event.target.value); setError(null) }}
          placeholder={t('输入一个单词、短语或完整句子…')} />
      </label>
      <div className="ai-generate-examples">
        <span>{t('试试')}</span>
        {['serendipity', 'break the ice', 'Every cloud has a silver lining.'].map(example =>
          <button type="button" key={example} onClick={() => { setFront(example); setError(null); document.getElementById(inputId)?.focus() }}>{example}</button>)}
      </div>
    </div>
    <CardTypeSelect value={cardType} onChange={setCardType} showHint />
    <div className="ai-generate-actions">
      <p id={`${inputId}-hint`} className="ai-generate-copy">{t('每次提交一项内容，生成后需在任务队列审核入库。')}</p>
      <button className="btn-primary" disabled={busy || !front.trim() || modelName === null}>{t(busy ? '提交中…' : '生成卡片')}</button>
    </div>
    {enqueued && <div role="status" className="status-info flex flex-wrap items-center justify-between gap-2">
      <span>{t('已提交「{0}」到任务队列，可继续添加内容。', enqueued)}</span>
      {onViewTasks && <button type="button" className="btn-ghost text-xs" onClick={onViewTasks}>{t('查看进度与审核')} <span aria-hidden="true">→</span></button>}
    </div>}
    {error && <div role="alert" className="status-error flex flex-wrap items-center justify-between gap-2">
      <span>{localizedMessage(error)}</span>
      {onOpenModelSettings && error.includes('AI 模型') && <button type="button" className="btn-secondary text-xs" onClick={onOpenModelSettings}>{t('前往配置')}</button>}
    </div>}
    {onViewTasks && !enqueued && <footer className="ai-generate-tasks">
      <p className="ai-generate-copy">{t('生成后需逐张或批量审核，确认后才进入卡片库。')}</p>
      <button type="button" onClick={onViewTasks}>{t('查看进度与审核')} <span aria-hidden="true">→</span></button>
    </footer>}
  </form>
}
