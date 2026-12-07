import { TodayBackButton } from './TodayBackButton'
import { AppSelect } from './AppSelect'
import { useCardEditor } from './CardEditor'
import { allCards } from '../lib/cardStore'
import { useShortcuts } from '../hooks/useShortcuts'
import { shortcutAction } from '../lib/shortcuts'
import { useEffect, useState } from 'react'
import type { Card, Deck, StudyData, StudyFilter } from '../types'
import { t } from '../lib/i18n'
import { deckPath, inDeck } from '../lib/decks'
import { matchesTag, normalizeTags } from '../lib/tags'
import { loadDecks, loadStudyData } from '../lib/storage'
import { FILTERS, matchesStudy, shuffleStudyCards } from '../lib/study'
import { CardView } from './CardView'
import './BrowseSession.css'

// This session only holds cards and presentation state; it never issues or grades cards.
export function BrowsePage({ cards, decks: initialDecks, onExit, focused = false }: { cards: Card[]; decks?: Deck[]; onExit: () => void; focused?: boolean }) {
  const openEditor = useCardEditor()
  const shortcuts = useShortcuts()
  const [filter,setFilter]=useState<StudyFilter>('all')
  const [deckId, setDeckId] = useState<string>('')
  const [decks, setDecks] = useState<Deck[]>(initialDecks ?? [])
  const [limit,setLimit]=useState(20)
  const [data,setData]=useState<StudyData|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    loadStudyData().then(setData).catch(e=>setError(String(e)))
    if (!initialDecks) loadDecks().then(setDecks).catch(() => {})
  },[initialDecks])
  const [all, setAll] = useState(true)
  const [selected, setSelected] = useState<string[]>([])
  const [session, setSession] = useState<Card[] | null>(() => focused ? [...cards] : null)
  useEffect(() => {
    let live = true
    const refresh = () => { void allCards().then(latest => { if (live) setSession(previous => previous?.flatMap(card => { const updated = latest.find(c => c.id === card.id); return updated ? [updated] : [] }) ?? null) }).catch(e => { if (live) setError(String(e)) }) }
    window.addEventListener('vibe-library-changed', refresh)
    return () => { live = false; window.removeEventListener('vibe-library-changed', refresh) }
  }, [])
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const tags = [...new Set(cards.flatMap(card => normalizeTags(card.tags)))].sort((a, b) => a.localeCompare(b))
  const matching = cards.filter(card => inDeck(card, deckId || null, decks) && (all || selected.some(tag => matchesTag(card, tag))) && (data ? matchesStudy(card,filter,data.progress,data.controls,data.reviews) : filter==='all'))
  useEffect(() => { setIndex(previous => Math.min(previous, Math.max(0, (session?.length ?? 1) - 1))) }, [session?.length])
  const current = session?.[index]
  const position = session?.length ? Math.min(index + 1, session.length) : 0
  function move(next: number) {
    if (!session || next < 0 || next >= session.length) return
    setIndex(next); setFlipped(false)
  }
  useEffect(() => {
    if (!session) return
    function keydown(event: KeyboardEvent) {
      const action = shortcutAction(event, shortcuts)
      if (action === 'previous' || action === 'next') {
        event.preventDefault(); move(index + (action === 'previous' ? -1 : 1))
      } else if (action === 'flip') {
        event.preventDefault(); setFlipped(value => !value)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [session, index, shortcuts])
  return <section className={session ? "browse-page browse-active" : "browse-page"}>
    <header className="browse-header" data-tauri-drag-region><div className="browse-header-inner">
      <TodayBackButton onExit={onExit} />
      {session && !focused && <button className="browse-header-action btn-ghost" onClick={() => { setSession(null); setFlipped(false) }}>{t('调整筛选')}</button>}
    </div></header>
    <div className="browse-content">
      <div className="browse-heading">
        <h1>{t(focused ? '最近反复忘记的卡片' : '卡片浏览')}</h1>
        {!session && <p>{t('自由翻看卡片，不记录掌握程度，也不计入每日学习额度。')}</p>}
      </div>
      {!session ? <>
        {error && <p className="status-error" role="alert">{error}</p>}
        <div className="browse-setup">
          <fieldset className="app-surface browse-scope" aria-describedby="browse-scope-hint">
            <legend className="sr-only">{t('选择浏览范围')}</legend>
            <h2>{t('选择浏览范围')}</h2>
            <p id="browse-scope-hint" className="section-copy">{t('可多选标签，包含任一所选标签的卡片都会加入')}</p>
            <label className={`browse-all${all ? ' is-selected' : ''}`}>
              <input type="checkbox" checked={all} onChange={event => { setAll(event.target.checked); setSelected([]) }} />
              <span>{t('全部卡片')}</span><span className="browse-count">{cards.length}</span>
            </label>
            <div className="browse-tags" role="group" aria-label={t('选择浏览范围')}>{['', ...tags].map(tag => <label key={tag} className={`browse-tag${!all && selected.includes(tag) ? ' is-selected' : ''}`}>
              <input type="checkbox" checked={!all && selected.includes(tag)} onChange={() => {
                setAll(false); setSelected(previous => previous.includes(tag) ? previous.filter(value => value !== tag) : [...previous, tag])
              }} />
              <span className="browse-tag-name">{tag || t('未打标签')}</span>
              <span className="browse-count">{cards.filter(card => matchesTag(card, tag)).length}</span>
            </label>)}</div>
          </fieldset>
          <div className="app-surface browse-options">
            <h2>{t('本轮设置')}</h2>
            <div className="browse-settings">
              {decks.length > 0 && <div className="browse-setting">
                <span>{t('牌组')}</span>
                <AppSelect label={t('牌组')} value={deckId} onChange={setDeckId} options={[
                  { value: '', label: t('全部牌组') },
                  ...[...decks].sort((a, b) => deckPath(a.id, decks).localeCompare(deckPath(b.id, decks))).map(d => ({ value: d.id, label: deckPath(d.id, decks) })),
                ]} />
              </div>}
              <div className="browse-setting">
                <span>{t('专项范围')}</span>
                <AppSelect label={t('专项范围')} value={filter} onChange={setFilter} options={FILTERS.filter(item => item.value !== 'suspended').map(item => ({ value: item.value, label: t(item.label) }))} />
              </div>
              <fieldset className="browse-setting">
                <legend>{t('每轮数量')}</legend>
                <div className="browse-quantity">
                  {[10, 20, 50].map(number => <button key={number} type="button" aria-pressed={limit === number} onClick={() => setLimit(number)}>{number}</button>)}
                </div>
              </fieldset>
            </div>
            <div className="browse-summary">
              <div role="status" aria-live="polite">
                <p className="browse-total">{t('共 {0} 张卡片', matching.length)}</p>
                <p className="section-copy">{matching.length ? t('本轮浏览 {0} 张', Math.min(matching.length, limit)) : t('暂无符合条件的卡片，请调整范围或标签')}</p>
              </div>
              <button className="btn-primary browse-start" disabled={!matching.length} onClick={() => { setSession(shuffleStudyCards(matching).slice(0,limit)); setIndex(0); setFlipped(false) }}>
                {t('开始浏览')}<span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </div>
      </> : <div className="browse-session">
        <div className="browse-session-toolbar">
          <div className="browse-session-progress">
            <span id="browse-position" role="status"><strong>{position}</strong> / {session.length}</span>
            <progress aria-labelledby="browse-position" value={position} max={session.length || 1} />
          </div>
          {current && <button className="browse-edit" onClick={() => openEditor({ kind: 'card', id: current.id, card: current })}>{t('编辑内容')}</button>}
        </div>
        {current && <CardView key={current.id} card={current} flipped={flipped} onFlipChange={setFlipped} showSideLabel />}
        <div className="browse-session-actions">
          <button className="btn-secondary" disabled={index === 0} onClick={() => move(index - 1)}><span aria-hidden="true">←</span> {t('上一张')}</button>
          {current && <button className="browse-flip" onClick={() => setFlipped(value => !value)}><span aria-hidden="true">↻</span> {t(flipped ? '翻面' : '显示答案')}</button>}
          {focused && index >= session.length - 1
            ? <button className="btn-primary" onClick={onExit}>{t('完成本轮')}</button>
            : <button className="btn-primary" disabled={index >= session.length - 1} onClick={() => move(index + 1)}>{t('下一张')} <span aria-hidden="true">→</span></button>}
        </div>
        <p className="browse-session-note">{t('不记录掌握程度，不影响学习进度和每日额度')}</p>
      </div>}
    </div>
  </section>
}
