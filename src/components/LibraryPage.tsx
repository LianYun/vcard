import { useEffect, useMemo, useRef, useState } from 'react'
import type { LibrarySnapshot } from '../hooks/useLibrarySnapshot'
import { allCards, deleteCard, updateCard } from '../lib/cardStore'
import { addDays, todayKey } from '../lib/date'
import { deckPath, inDeck } from '../lib/decks'
import { cardsToObsidianMd, downloadMarkdown } from '../lib/export'
import { t } from '../lib/i18n'
import { loadStudyData, setCardControl } from '../lib/storage'
import { FILTERS, matchesStudy, selectStudyCards } from '../lib/study'
import { matchesTag, normalizeTags } from '../lib/tags'
import type { Card, Deck, StudyData, StudyFilter } from '../types'
import { AnkiNoteEditor } from './AnkiNoteEditor'
import { AppSelect } from './AppSelect'
import { useCardEditor } from './CardEditor'
import { CardsJSONAction } from './CardsJSONAction'
import { DeckManager } from './DeckManager'
import { Markdown } from './Markdown'
import { SpeakButton } from './SpeakButton'

interface Group {
  label: string
  cards: Card[]
}

const DEFAULT_OPEN: Record<string, boolean> = {
  今天: true,
  昨天: true,
  本周: true,
  本月: false,
  更早: false,
  未知: false,
}

function groupCardsByDate(cards: Card[]): Group[] {
  const sorted = [...cards].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
  const today = todayKey()
  const yesterday = addDays(today, -1)
  const weekAgo = addDays(today, -7)
  const monthAgo = addDays(today, -30)
  const groups: Record<string, Card[]> = { 今天: [], 昨天: [], 本周: [], 本月: [], 更早: [], 未知: [] }

  for (const c of sorted) {
    if (c.createdAt == null) {
      groups['未知'].push(c)
      continue
    }
    const day = todayKey(new Date(c.createdAt * 1000))
    if (day >= today) groups['今天'].push(c)
    else if (day >= yesterday) groups['昨天'].push(c)
    else if (day >= weekAgo) groups['本周'].push(c)
    else if (day >= monthAgo) groups['本月'].push(c)
    else groups['更早'].push(c)
  }

  return Object.entries(groups)
    .filter(([, list]) => list.length > 0)
    .map(([label, list]) => ({ label, cards: list }))
}

function matchesQuery(card: Card, q: string): boolean {
  if (!q) return true
  const haystack = `${card.front}\n${card.back}\n${card.example ?? ''}`.toLowerCase()
  return haystack.includes(q.toLowerCase())
}

interface Props {
  active: boolean
  snapshot: LibrarySnapshot | null
  managementRequest: { view: 'decks' | 'tags'; revision: number } | null
  deckReturn: { id: string; revision: number } | null
  onDeckAdd: (id: string) => void
  onDeckStudy: (id: string) => void
  onChanged?: () => void
  highlightCardId?: string | null
  onHighlightConsumed?: () => void
}

export function LibraryPage({
  active, snapshot, managementRequest, deckReturn, onDeckAdd, onDeckStudy, onChanged, highlightCardId, onHighlightConsumed,
}: Props) {
  const [studyData, setStudyData] = useState<StudyData | null>(snapshot?.data ?? null)
  const [decks, setDecks] = useState<Deck[]>(snapshot?.decks ?? [])
  const [activeDeck, setActiveDeck] = useState<string | null>(null)
  const [studyFilter, setStudyFilter] = useState<StudyFilter>('all')
  const [cards, setCards] = useState<Card[]>(snapshot?.cards ?? [])
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const openEditor = useCardEditor()
  const [flashId, setFlashId] = useState<string | null>(null)
  const cardRefs = useRef<Map<string, HTMLLIElement>>(new Map())

  const exportMenu = useRef<HTMLDetailsElement>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<Card | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const deleteInFlight = useRef(false)

  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkTagOpen, setBulkTagOpen] = useState(false)
  const [bulkTagValue, setBulkTagValue] = useState('')
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const bulkTagDialog = useRef<HTMLDialogElement>(null)
  const bulkDeleteDialog = useRef<HTMLDialogElement>(null)

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(DEFAULT_OPEN)

  useEffect(() => {
    if (deleteTarget && !deleteDialog.current?.open) deleteDialog.current?.showModal()
    if (!deleteTarget) deleteDialog.current?.close()
  }, [deleteTarget])
  useEffect(() => {
    if (bulkTagOpen && !bulkTagDialog.current?.open) bulkTagDialog.current?.showModal()
    if (!bulkTagOpen) bulkTagDialog.current?.close()
  }, [bulkTagOpen])
  useEffect(() => {
    if (bulkDeleteOpen && !bulkDeleteDialog.current?.open) bulkDeleteDialog.current?.showModal()
    if (!bulkDeleteOpen) bulkDeleteDialog.current?.close()
  }, [bulkDeleteOpen])

  const tags = [...new Set(cards.flatMap(card => normalizeTags(card.tags)))].sort((a, b) => a.localeCompare(b))

  useEffect(() => {
    if (!snapshot) return
    setCards(snapshot.cards)
    setStudyData(snapshot.data)
    setDecks(snapshot.decks)
    setActiveDeck(id => snapshot.decks.some(d => d.id === id) ? id : null)
  }, [snapshot])

  useEffect(() => {
    if (!active || studyFilter !== 'forgotten') return
    let cancelled = false
    void loadStudyData().then(data => {
      if (!cancelled) setStudyData(data)
    }).catch(error => { if (!cancelled) setSaveError(String(error)) })
    return () => { cancelled = true }
  }, [active, studyFilter, snapshot])

  const filteredCards = useMemo(() => {
    return active ? cards.filter(c => inDeck(c, activeDeck, decks) && matchesTag(c, tag) && matchesQuery(c, query.trim()) && (!studyData || matchesStudy(c, studyFilter, studyData.progress, studyData.controls, studyData.reviews))) : []
  }, [active, cards, query, tag, studyData, studyFilter, activeDeck, decks])

  const groups = useMemo(() => groupCardsByDate(filteredCards), [filteredCards])
  const hasFilters = activeDeck !== null || Boolean(query.trim()) || tag !== null || studyFilter !== 'all'
  const selectedCards = useMemo(() => filteredCards.filter(card => selectedIds.has(card.id)), [filteredCards, selectedIds])
  const visibleIds = useMemo(() => filteredCards.map(c => c.id), [filteredCards])
  const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.has(id))
  const exportTargets = useMemo<Card[]>(() => selectMode ? selectedCards : filteredCards, [filteredCards, selectMode, selectedCards])

  useEffect(() => {
    if (!query.trim()) return
    setOpenGroups(prev => {
      const next = { ...prev }
      for (const g of groups) next[g.label] = true
      return next
    })
  }, [query, groups])

  useEffect(() => {
    if (!highlightCardId) return
    setActiveDeck(null)
    setQuery('')
    setTag(null)
    setStudyFilter('all')
  }, [highlightCardId])

  useEffect(() => {
    if (!highlightCardId) return
    const target = filteredCards.find(c => c.id === highlightCardId)
    if (!target) return
    setExpandedIds(prev => new Set(prev).add(target.id))
    const group = groups.find(g => g.cards.some(c => c.id === target.id))
    if (group) setOpenGroups(prev => ({ ...prev, [group.label]: true }))
  }, [highlightCardId, filteredCards, groups])

  useEffect(() => {
    if (!highlightCardId) return
    const el = cardRefs.current.get(highlightCardId)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setFlashId(highlightCardId)
    onHighlightConsumed?.()
    const timer = setTimeout(() => setFlashId(null), 2000)
    return () => clearTimeout(timer)
  }, [highlightCardId, cards, openGroups, expandedIds, onHighlightConsumed, active])

  function toggleCard(id: string) {
    setExpandedIds(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next })
  }
  function toggleGroup(label: string) {
    setOpenGroups(prev => ({ ...prev, [label]: !(prev[label] ?? DEFAULT_OPEN[label] ?? false) }))
  }
  function isOpen(label: string): boolean {
    return openGroups[label] ?? DEFAULT_OPEN[label] ?? false
  }
  function setAllOpen(open: boolean) {
    setOpenGroups({ 今天: open, 昨天: open, 本周: open, 本月: open, 更早: open, 未知: open })
  }
  function enterSelectMode() { setSelectMode(true); setSelectedIds(new Set()) }
  function exitSelectMode() { setSelectMode(false); setSelectedIds(new Set()) }
  function toggleSelected(id: string) {
    setSelectedIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  function toggleSelectAll() {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (allSelected) for (const id of visibleIds) next.delete(id)
      else for (const id of visibleIds) next.add(id)
      return next
    })
  }
  async function refresh() { setCards(await allCards()) }

  async function handleDelete() {
    if (!deleteTarget || deleteInFlight.current) return
    deleteInFlight.current = true; setDeleting(true); setDeleteError(null)
    try {
      await deleteCard(deleteTarget.id)
      await refresh()
      setDeleteTarget(null)
      onChanged?.()
    } catch (error) { setDeleteError(String(error)) }
    finally { deleteInFlight.current = false; setDeleting(false) }
  }

  async function handleBulkSuspend(suspended: boolean) {
    if (bulkBusy || !selectedCards.length) return
    setBulkBusy(true); setSaveError(null)
    try {
      for (const card of selectedCards) await setCardControl(card.id, { suspended })
      setStudyData(await loadStudyData())
      exitSelectMode(); onChanged?.()
    } catch (error) { setSaveError(String(error)) }
    finally { setBulkBusy(false) }
  }

  async function handleBulkAddTag() {
    const tagToAdd = bulkTagValue.trim()
    if (bulkBusy || !selectedCards.length || !tagToAdd) return
    setBulkBusy(true); setSaveError(null)
    try {
      for (const card of selectedCards) await updateCard(card.id, { tags: normalizeTags([...(card.tags ?? []), tagToAdd]) })
      await refresh(); setBulkTagValue(''); setBulkTagOpen(false); exitSelectMode(); onChanged?.()
    } catch (error) { setSaveError(String(error)) }
    finally { setBulkBusy(false) }
  }

  async function handleBulkDelete() {
    if (bulkBusy || !selectedCards.length) return
    setBulkBusy(true); setSaveError(null)
    try {
      for (const card of selectedCards) await deleteCard(card.id)
      await refresh(); setBulkDeleteOpen(false); exitSelectMode(); onChanged?.()
    } catch (error) { setSaveError(String(error)) }
    finally { setBulkBusy(false) }
  }

  function handleExport() {
    if (exportTargets.length === 0) return
    const md = cardsToObsidianMd(exportTargets)
    const date = new Date().toISOString().slice(0, 10)
    const suffix = selectMode || query.trim() ? `-${exportTargets.length}` : ''
    downloadMarkdown(md, `vibe-word-${date}${suffix}.md`)
  }

  return (
    <section hidden={!active} className="library-browser app-surface" aria-label={t('卡片浏览')}>
      <dialog ref={bulkTagDialog} className="deck-dialog" aria-labelledby="bulk-tag-title"
        onCancel={event => { event.preventDefault(); if (!bulkBusy) setBulkTagOpen(false) }}>
        {bulkTagOpen && <>
          <header><h2 id="bulk-tag-title">{t('批量添加标签')}</h2></header>
          <p className="section-copy">{t('为选中的 {0} 张卡片添加一个标签（可从已有标签选择或直接输入新标签）。', selectedCards.length)}</p>
          <input type="text" className="app-field mt-3 w-full" list="bulk-tag-suggestions" autoFocus disabled={bulkBusy}
            placeholder={t('输入标签名…')} value={bulkTagValue} onChange={e => setBulkTagValue(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void handleBulkAddTag() } }} />
          <datalist id="bulk-tag-suggestions">{tags.map(item => <option key={item} value={item} />)}</datalist>
          <footer>
            <button type="button" className="btn-secondary" disabled={bulkBusy} onClick={() => setBulkTagOpen(false)}>{t('取消')}</button>
            <button type="button" className="btn-primary" disabled={bulkBusy || !bulkTagValue.trim()} onClick={() => void handleBulkAddTag()}>{bulkBusy ? t('保存中…') : t('确认添加')}</button>
          </footer>
        </>}
      </dialog>

      <dialog ref={bulkDeleteDialog} className="deck-dialog" aria-labelledby="bulk-delete-title"
        onCancel={event => { event.preventDefault(); if (!bulkBusy) setBulkDeleteOpen(false) }}>
        {bulkDeleteOpen && <>
          <header><h2 id="bulk-delete-title">{t('批量删除卡片')}</h2></header>
          <p>{t('确定删除选中的 {0} 张卡片？相关学习进度也会被清除，此操作无法撤销。', selectedCards.length)}</p>
          <footer>
            <button type="button" className="btn-secondary" autoFocus disabled={bulkBusy} onClick={() => setBulkDeleteOpen(false)}>{t('取消')}</button>
            <button type="button" className="btn-danger" disabled={bulkBusy} onClick={() => void handleBulkDelete()}>{bulkBusy ? t('正在删除…') : t('确认删除')}</button>
          </footer>
        </>}
      </dialog>

      <dialog ref={deleteDialog} className="deck-dialog" aria-labelledby="delete-card-title"
        onCancel={event => { event.preventDefault(); if (!deleteInFlight.current) setDeleteTarget(null) }}>
        {deleteTarget && <>
          <header><h2 id="delete-card-title">{t('确认删除')}</h2></header>
          <p className="break-words">{t('确定删除「{0}」？相关学习进度也会被清除。', deleteTarget.front)}</p>
          {deleteError && <p role="alert" className="mt-3 text-red-600">{deleteError}</p>}
          <footer>
            <button type="button" className="btn-secondary" autoFocus disabled={deleting} onClick={() => setDeleteTarget(null)}>{t('取消')}</button>
            <button type="button" className="btn-danger" disabled={deleting} onClick={() => void handleDelete()}>{t('确认删除')}</button>
          </footer>
        </>}
      </dialog>

      <DeckManager
        managementRequest={managementRequest}
        onTagSelect={value => { setActiveDeck(null); setQuery(''); setStudyFilter('all'); setTag(value); exitSelectMode() }}
        deckReturn={deckReturn}
        onAdd={onDeckAdd}
        onStudy={onDeckStudy}
        showAll={highlightCardId}
        studyCount={id => { if (!snapshot) return 0; const result = selectStudyCards(cards.filter(c => inDeck(c, id, decks)), snapshot.data, snapshot.settings, snapshot.meta, null, decks); return result.reviews.length + result.fresh.length }}
        decks={decks}
        cards={cards}
        active={activeDeck}
        onSelect={id => { setActiveDeck(id); setQuery(''); setTag(null); setStudyFilter('all'); exitSelectMode() }}
        selected={selectedCards.map(c => c.id)}
        onMoved={exitSelectMode}
        onChanged={() => onChanged?.()}
        bulkActions={<>
          <button type="button" className="btn-secondary" disabled={bulkBusy} onClick={() => { setBulkTagValue(''); setBulkTagOpen(true) }}>{t('添加标签')}</button>
          <button type="button" className="btn-secondary" disabled={bulkBusy} onClick={() => void handleBulkSuspend(true)}>{t('暂停')}</button>
          <button type="button" className="btn-secondary" disabled={bulkBusy} onClick={() => void handleBulkSuspend(false)}>{t('恢复学习')}</button>
          <button type="button" className="btn-danger" disabled={bulkBusy} onClick={() => setBulkDeleteOpen(true)}>{t('删除')}</button>
        </>}
      >
        <div className="library-controls" aria-label={t('卡片筛选与操作')}>
          <div className="library-filters library-filters-with-deck">
            <div className="library-search">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
              <input type="search" value={query} onChange={e => setQuery(e.target.value)}
                aria-label={t('搜索单词、释义或例句…')} placeholder={t('搜索单词、释义或例句…')} className="app-field" />
              {query && <button onClick={() => setQuery('')} aria-label={t('清除搜索')} className="library-search-clear">✕</button>}
            </div>
            <label className="library-filter"><span>{t('牌组')}</span>
              <AppSelect label={t('按牌组筛选')} value={activeDeck ?? ''}
                onChange={value => { setActiveDeck(value || null); exitSelectMode() }}
                options={[{ value: '', label: t('全部牌组') },
                  ...[...decks].sort((a, b) => deckPath(a.id, decks).localeCompare(deckPath(b.id, decks)))
                    .map(deck => ({ value: deck.id, label: deckPath(deck.id, decks) }))]} />
            </label>
            <label className="library-filter"><span>{t('标签')}</span>
              <AppSelect label={t('按标签筛选')} value={tag === null ? 'all' : `tag:${tag}`}
                onChange={value => setTag(value === 'all' ? null : value.slice(4))}
                options={[{ value: 'all', label: t('全部标签') }, { value: 'tag:', label: t('未打标签') },
                  ...tags.map(value => ({ value: `tag:${value}`, label: value })),
                  ...(tag && !tags.includes(tag) ? [{ value: `tag:${tag}`, label: tag }] : [])]} />
            </label>
            <label className="library-filter"><span>{t('卡片状态')}</span>
              <AppSelect label={t('卡片状态')} value={studyFilter} onChange={setStudyFilter} options={FILTERS.map(f => ({ value: f.value, label: t(f.label) }))} />
            </label>
          </div>

          <div className="library-toolbar">
            <div className="library-result-summary">
              <p aria-live="polite" className="text-xs text-slate-500">
                {selectMode
                  ? t('已选 {0} / {1}', selectedCards.length, filteredCards.length)
                  : hasFilters
                  ? t('匹配 {0} / {1} 张', filteredCards.length, cards.length)
                  : t('共 {0} 张卡片', cards.length)}
              </p>
              {hasFilters && <button className="library-reset" onClick={() => { setActiveDeck(null); setQuery(''); setTag(null); setStudyFilter('all'); exitSelectMode() }}>{t('清除筛选')}</button>}
            </div>
            <div className="card-manager-actions">
              {selectMode ? <>
                <button onClick={toggleSelectAll} disabled={filteredCards.length === 0} className="btn-ghost text-xs">
                  {allSelected ? t('取消全选') : t('全选')}
                </button>
                <button onClick={exitSelectMode} className="card-manager-action card-manager-action-export">{t('退出')}</button>
              </> : (
                <button onClick={enterSelectMode} disabled={filteredCards.length === 0} className="card-manager-action card-manager-action-export">{t('批量选择')}</button>
              )}
              <details ref={exportMenu} className="library-export"
                onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}
                onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus() } }}>
                <summary className="card-manager-action card-manager-action-export">{t('导出')} <span aria-hidden="true">⌄</span></summary>
                <div className="library-export-options">
                  <button disabled={exportTargets.length === 0} onClick={() => { handleExport(); if (exportMenu.current) exportMenu.current.open = false }}>
                    <strong>{t('Obsidian Markdown')}</strong>
                    <span>{selectMode ? t('导出选中 {0} 张卡片', exportTargets.length) : t('导出当前列表 {0} 张卡片', exportTargets.length)}</span>
                  </button>
                  <CardsJSONAction kind="exportCards" compact />
                </div>
              </details>
              {groups.length > 1 && (
                <button onClick={() => setAllOpen(!groups.every(group => isOpen(group.label)))} className="card-manager-action">
                  {groups.every(group => isOpen(group.label)) ? t('全部折叠') : t('全部展开')}
                </button>
              )}
            </div>
          </div>
        </div>

        {snapshot && cards.length === 0 && (
          <div className="app-surface-muted p-6 text-center space-y-3"><p>{t('从第一张卡片开始')}</p><button className="btn-primary" onClick={() => onDeckAdd(activeDeck ?? 'default')}>{t('创建第一张卡片')}</button></div>
        )}
        {saveError && <p role="alert" className="text-red-600">{saveError}</p>}
        {cards.length > 0 && filteredCards.length === 0 && (
          <p className="app-surface-muted p-6 text-center text-sm text-slate-500">{t('没有符合筛选条件的卡片')}</p>
        )}

        <div className="space-y-3">
          {groups.map(group => {
            const open = isOpen(group.label)
            return (
              <section key={group.label} className="space-y-2">
                <button type="button" onClick={() => toggleGroup(group.label)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-slate-200/70" aria-expanded={open}>
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}>
                    <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z" clipRule="evenodd" />
                  </svg>
                  <h3 className="text-sm font-semibold text-slate-700">{t(group.label)}</h3>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-500">{group.cards.length}</span>
                </button>
                {open && (
                  <ul className="library-list">
                    {group.cards.map(card => {
                      const expanded = expandedIds.has(card.id)
                      const isFlashing = flashId === card.id
                      const isSelected = selectedIds.has(card.id)
                      return (
                        <li key={card.id}
                          ref={el => { if (el) cardRefs.current.set(card.id, el); else cardRefs.current.delete(card.id) }}
                          onClick={selectMode ? () => toggleSelected(card.id) : undefined}
                          className={`library-row ${expanded ? 'is-expanded' : ''} ${isFlashing ? 'is-flashing' : isSelected ? 'is-selected' : ''} ${selectMode ? 'cursor-pointer' : ''}`}>
                          <div>
                            <div className="library-summary">
                              {selectMode && (
                                <input type="checkbox" aria-label={card.front} checked={isSelected}
                                  onChange={() => toggleSelected(card.id)} onClick={event => event.stopPropagation()}
                                  className="h-4 w-4 shrink-0 cursor-pointer accent-brand-600" />
                              )}
                              <button type="button" aria-expanded={expanded}
                                onClick={event => { event.stopPropagation(); toggleCard(card.id) }} className="library-toggle">
                                <span aria-hidden="true" className={`shrink-0 text-slate-400 transition-transform ${expanded ? 'rotate-90' : ''}`}>▸</span>
                                <span className="library-title">{card.front.split(/\r\n|\r|\n/)[0]}</span>
                              </button>
                              <span className="library-row-badges">
                                {!activeDeck && card.deckId && card.deckId !== 'default' && (
                                  <span className="library-badge">{deckPath(card.deckId, decks)}</span>
                                )}
                                {studyData?.controls[card.id]?.marked && (
                                  <span className="library-badge is-marked" title={t('已标记')}>★</span>
                                )}
                                {studyData?.controls[card.id]?.suspended && (
                                  <span className="library-badge is-suspended">{t('已暂停')}</span>
                                )}
                              </span>
                            </div>
                            {normalizeTags(card.tags).length > 0 && (
                              <div className="library-tags">{normalizeTags(card.tags).map(value => <span key={value}>{value}</span>)}</div>
                            )}
                            {expanded && <div className="library-details">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <Markdown content={card.front} className="min-w-0 break-words font-semibold text-slate-900" />
                                  {/^[a-zA-Z]/.test(card.front) && <SpeakButton text={card.front} lang="en" />}
                                </div>
                                {card.anki && <AnkiNoteEditor card={card} onSaved={onChanged} />}
                                <Markdown content={card.back} className="mt-1 text-sm leading-6 text-slate-600" />
                                {card.example && (
                                  <div className="library-example">
                                    <p className="whitespace-pre-line text-sm italic leading-6 text-slate-500">{card.example}</p>
                                    <SpeakButton text={card.example} lang="en" className="shrink-0" />
                                  </div>
                                )}
                              </div>
                              {!selectMode && (
                                <div className="library-actions">
                                  <button onClick={() => openEditor({ kind: 'card', id: card.id, card, onSaved: onChanged })} className="btn-ghost px-2.5 py-1 text-xs">{t('编辑')}</button>
                                  <button className="btn-secondary" onClick={async () => { try { await setCardControl(card.id, { suspended: !studyData?.controls[card.id]?.suspended }); setStudyData(await loadStudyData()); onChanged?.() } catch (e) { setSaveError(String(e)) } }}>{studyData?.controls[card.id]?.suspended ? t('恢复学习') : t('暂停')}</button>
                                  <button className="btn-secondary" onClick={async () => { try { await setCardControl(card.id, { marked: !studyData?.controls[card.id]?.marked }); setStudyData(await loadStudyData()); onChanged?.() } catch (e) { setSaveError(String(e)) } }}>{studyData?.controls[card.id]?.marked ? t('取消标记') : t('标记')}</button>
                                  <button onClick={() => { setDeleteError(null); setDeleteTarget(card) }} className="btn-danger px-2.5 py-1 text-xs">{t('删除')}</button>
                                </div>
                              )}
                            </div>}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      </DeckManager>
    </section>
  )
}
