import { useEffect, useMemo, useRef, useState } from 'react'
import { deckPath } from '../lib/decks'
import { t } from '../lib/i18n'
import { loadMedia } from '../lib/storage'
import type { Card, Deck } from '../types'
import { CardFace } from './CardView'
import { renderMarkdown } from './Markdown'
import './TodayCardPreview.css'

function findPreview(reviews: Card[], fresh: Card[]) {
  const template = document.createElement('template')
  for (const cards of [reviews, fresh]) {
    for (const card of [...cards].sort((left, right) => left.id.localeCompare(right.id))) {
      if (!/!\[|<img\b/i.test(card.front)) continue
      template.innerHTML = renderMarkdown(card.front)
      const image = template.content.querySelector('img[src]')
      const source = image?.getAttribute('src')
      if (!source) continue
      const text = template.content.textContent?.replace(/\s+/g, ' ').trim()
      return { card, source, text: text || image?.getAttribute('alt') || '' }
    }
  }
  return null
}

export function TodayCardPreview({ reviews, fresh, decks }: { reviews: Card[]; fresh: Card[]; decks: Deck[] }) {
  const preview = useMemo(() => findPreview(reviews, fresh), [reviews, fresh])
  if (!preview) return null
  return <PreviewRow key={JSON.stringify([preview.card.id, preview.source])} {...preview} decks={decks} />
}

function PreviewRow({ card, source, text, decks }: { card: Card; source: string; text: string; decks: Deck[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(source.startsWith('vibe-media:') ? '' : source)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!source.startsWith('vibe-media:')) return
    let active = true
    void loadMedia(source.slice('vibe-media:'.length))
      .then(value => { if (active) setUrl(value) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [source])
  if (failed || !url) return null

  const title = t('今日卡片')
  const deck = deckPath(card.deckId ?? 'default', decks)

  return <>
    <button type="button" className="today-card-preview" onClick={() => {
      dialog.current?.showModal()
      setOpen(true)
    }}>
      <img src={url} alt="" decoding="async" onError={() => setFailed(true)} />
      <span className="today-card-copy">
        <span className="today-card-label">{title}{deck && ` · ${deck}`}</span>
        {text && <strong>{text}</strong>}
      </span>
      <span className="today-card-arrow" aria-hidden="true">›</span>
    </button>
    <dialog ref={dialog} className="today-card-dialog app-surface" aria-label={title} onClose={() => setOpen(false)}>
      <header>
        <h3 className="section-title">{title}</h3>
        <button type="button" className="btn-secondary" autoFocus onClick={() => dialog.current?.close()}>{t('关闭')}</button>
      </header>
      {open && <CardFace card={card} editable={false} showSideLabel />}
    </dialog>
  </>
}
