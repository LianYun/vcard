import { WorkspaceBreadcrumb } from './WorkspaceToolbar'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Card, Deck } from '../types'
import { deleteDeck, moveCards } from '../lib/storage'
import { inDeck, ancestors } from '../lib/decks'
import { t } from '../lib/i18n'
import { DeckEditor, DeckPicker } from './DeckEditor'
import { TagManager } from './TagManager'
import { LibraryPageHeading } from './LibraryPageHeading'
import './DeckDetail.css'

type Panel = { kind: 'move' } | { kind: 'collect'; id: string } | { kind: 'delete'; deck: Deck }

function DeckIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="7" y="7" width="13" height="14" rx="2"/>
    <path d="M16 3H6a2 2 0 0 0-2 2v12m7-5h5m-5 4h3"/>
  </svg>
}

function DeckEntry({ deck, total, ready, onOpen }: { deck: Deck; total: number; ready: number; onOpen: () => void }) {
  return <button className="deck-list-entry" type="button" onClick={onOpen}>
    <span className="library-page-icon"><DeckIcon /></span>
    <span className="deck-list-label">
      <strong>{deck.name}</strong>
      <span className="deck-list-meta">
        <span>{t('{0} 张卡片', total)}</span>
        <span className={ready > 0 ? 'deck-list-ready has-cards' : 'deck-list-ready'}>{t('今日可学 {0}', ready)}</span>
      </span>
    </span>
    <span className="deck-detail-chevron" aria-hidden="true">›</span>
  </button>
}

export function DeckManager({ decks, cards, active, onSelect, selected, onMoved, onChanged, children, onAdd, onStudy, studyCount, showAll, managementRequest, deckReturn, onTagSelect }: {
  decks: Deck[]; cards: Card[]; active: string | null; onSelect: (id: string | null) => void
  selected: string[]; onMoved: () => void; onChanged: () => void; children: ReactNode
  onTagSelect: (tag: string) => void
  managementRequest: { view: 'decks' | 'tags'; revision: number } | null
  deckReturn: { id: string; revision: number } | null
  onAdd: (id: string) => void; onStudy: (id: string) => void; studyCount: (id: string) => number; showAll?: string | null
}) {
  const [view, setView] = useState<'decks' | 'cards' | 'tags'>('cards')
  const [panel, setPanel] = useState<Panel | null>(null), [editing, setEditing] = useState<Deck | null>(null)
  const [target, setTarget] = useState('default'), [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([]), [collapsed, setCollapsed] = useState(new Set<string>())
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const dialog = useRef<HTMLDialogElement>(null), lock = useRef(false)
  const previousActive = useRef(active)
  useEffect(() => { if (showAll) { setView('cards'); onSelect(null) } }, [showAll]) // Card search jumps must reveal the full library.
  useEffect(() => { if (previousActive.current && !decks.some(d => d.id === previousActive.current)) { onSelect(null); setNotice(t('牌组已删除')) }; previousActive.current = active }, [active, decks])
  useEffect(() => { if (!panel) return; const previous = document.activeElement as HTMLElement; dialog.current?.showModal(); return () => { dialog.current?.close(); previous?.focus() } }, [panel?.kind])
  useEffect(() => { if (deckReturn) { setView('decks'); onSelect(decks.some(d => d.id === deckReturn.id) ? deckReturn.id : null) } }, [deckReturn])
  useEffect(() => { if (managementRequest) { setView(managementRequest.view); onSelect(null) } }, [managementRequest])
  const sorted = [...decks].sort((a, b) => a.name.localeCompare(b.name))
  const current = decks.find(d => d.id === active)
  const detail = view === 'decks' ? current : undefined
  const overview = view === 'decks' && !current
  const browsingDeck = view === 'cards' && current
  const deckHeading = detail || browsingDeck
  const cardCount = (id: string) => cards.filter(card => inDeck(card, id, decks)).length
  const total = detail ? cardCount(detail.id) : 0
  const ready = detail ? studyCount(detail.id) : 0
  const subdecks = detail ? sorted.filter(deck => deck.parentId === detail.id) : []
  const deckOrder = new Map(sorted.map((deck, index) => [deck.id, index]))
  const overviewRows = overview ? sorted.map(deck => ({ deck, path: ancestors(deck.id, decks).reverse() }))
    .filter(({ path }) => !path.slice(0, -1).some(id => collapsed.has(id)))
    .sort((a, b) => {
      // Compare siblings at the first branch where the paths differ.
      const index = a.path.findIndex((id, index) => index < b.path.length && id !== b.path[index])
      return index === -1
        ? a.path.length - b.path.length
        : (deckOrder.get(a.path[index]) ?? -1) - (deckOrder.get(b.path[index]) ?? -1)
    }) : []
  function create(parentId?: string) { setEditing({ id: crypto.randomUUID(), name: '', parentId }) }
  function choose(id: string | null) { onSelect(id); setQuery(''); onMoved() }
  function open(next: Panel) { setError(''); setQuery(''); setPicked([]); setPanel(next) }
  async function run(work: () => Promise<void>) { if (lock.current) return; lock.current = true; setBusy(true); setError(''); try { await work(); onChanged(); onMoved(); setPanel(null) } catch(e) { setError(String(e)) } finally { lock.current = false; setBusy(false) } }
  function toggleDeck(id: string) {
    setCollapsed(previous => {
      const next = new Set(previous)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  const collecting = panel?.kind === 'collect' ? cards.filter(c => (c.deckId ?? 'default') !== panel.id && `${c.front}\n${c.back}`.toLowerCase().includes(query.toLowerCase())) : []
  return <>
    <WorkspaceBreadcrumb page="library"><nav aria-label={t('当前位置')}>
      <span>{t('内容')}</span><span aria-hidden="true">/</span>
      {view === 'cards' && !current ? <span aria-current="page">{t('卡片库')}</span> : <button aria-label={t('返回卡片库')} onClick={() => { setView('cards'); choose(null) }}>{t('卡片库')}</button>}
      {(view === 'decks' || browsingDeck) && <><span aria-hidden="true">/</span><button onClick={() => { setView('decks'); choose(null) }} aria-current={!current ? 'page' : undefined}>{t('牌组')}</button></>}
      {view === 'tags' && <><span aria-hidden="true">/</span><span aria-current="page">{t('标签')}</span></>}
      {deckHeading && ancestors(deckHeading.id, decks).reverse().map(id => {
        const name = decks.find(deck => deck.id === id)?.name ?? id
        const isCurrent = id === deckHeading.id
        return <span className="workspace-crumb" key={id}><span aria-hidden="true">/</span>
          {isCurrent && detail ? <span aria-current="page">{name}</span> : <button aria-label={t('返回 {0}', name)} onClick={() => { setView('decks'); if (!isCurrent) choose(id) }}>{name}</button>}
        </span>
      })}
      {browsingDeck && <><span aria-hidden="true">/</span><span aria-current="page">{t('卡片')}</span></>}
    </nav></WorkspaceBreadcrumb>
    {view === 'cards' && !browsingDeck && <header className="deck-library-heading">
      <h3>{t('卡片库')}</h3>
      <div className="deck-library-tools">
        <button className="btn-ghost" onClick={() => setView('decks')}>{t('管理牌组')}</button>
        <button className="btn-ghost" onClick={() => setView('tags')}>{t('管理标签')}</button>
      </div>
    </header>}
    {view === 'tags' && <TagManager cards={cards} onBack={() => setView('cards')} onChanged={() => { onSelect(null); onChanged() }} onBrowse={tag => { onTagSelect(tag); setView('cards') }} />}
    {notice && <p role="status">{notice}</p>}
    {(deckHeading || overview) && <LibraryPageHeading
      title={deckHeading ? deckHeading.name : t('牌组')}
      description={overview ? t('按主题整理卡片，选择牌组开始学习。') : undefined}
      icon={<DeckIcon />}
      back={detail
          ? <button className="btn-ghost" onClick={() => choose(null)}>{t('‹ 返回牌组')}</button>
          : <button className="btn-ghost" onClick={() => setView(overview ? 'cards' : 'decks')}>‹ {t(overview ? '返回卡片库' : '返回牌组')}</button>}
      action={view === 'decks'
          ? <button className={overview ? 'btn-primary' : 'btn-secondary'} onClick={() => create()}>＋ {t('新建牌组')}</button>
          : <button className="btn-ghost" onClick={() => setView('tags')}>{t('管理标签')}</button>}
    />}

    {overview && <nav className="deck-overview" aria-labelledby="library-page-title">
      <ul className="deck-list">
        {overviewRows.map(({ deck, path }) => {
          const hasChildren = decks.some(child => child.parentId === deck.id)
          const expanded = !collapsed.has(deck.id)
          return <li className="deck-list-branch" key={deck.id} style={{ paddingInlineStart: Math.min(path.length - 1, 4) * 16 }}>
            {hasChildren
              ? <button className="deck-list-toggle" type="button" aria-label={t('展开或折叠 {0}', deck.name)} aria-expanded={expanded} onClick={() => toggleDeck(deck.id)}>
                <span className="deck-detail-chevron" aria-hidden="true">›</span>
              </button>
              : <span className="deck-list-toggle-space" aria-hidden="true" />}
            <DeckEntry deck={deck} total={cardCount(deck.id)} ready={studyCount(deck.id)} onOpen={() => choose(deck.id)} />
          </li>
        })}
      </ul>
    </nav>}

    {detail && <section className="deck-detail" key={detail.id} aria-labelledby="library-page-title">
      <div className="deck-detail-overview">
        <div className="deck-detail-study">
          <dl className="deck-detail-stats">
            <div><dt>{t('卡片总数')}</dt><dd>{total}</dd></div>
            <div><dt>{t('今日可学')}</dt><dd>{ready}</dd></div>
          </dl>
          {total > 0 && <button className="btn-primary" disabled={ready === 0} onClick={() => onStudy(detail.id)}>{t(ready ? '开始学习' : '今日已完成')}</button>}
        </div>
        <p className="deck-detail-help">{t(total > 0
          ? '包含子牌组 · 学习使用整个牌组，浏览筛选不影响学习范围'
          : '这个牌组还没有卡片，添加新卡片或从卡片库移入。')}</p>

        <div className="deck-detail-actions">
          <button className="btn-secondary" onClick={() => setView('cards')}>{t('浏览牌组卡片')} <span aria-hidden="true">→</span></button>
          <button className="btn-secondary" onClick={() => onAdd(detail.id)}>{t('添加卡片')}</button>
          <button className="btn-ghost" onClick={() => open({ kind:'collect', id:detail.id })}>{t('从现有卡片移入')}</button>
        </div>
      </div>

      {subdecks.length > 0 && <section className="deck-detail-subdecks" aria-labelledby="deck-detail-subdecks">
        <h3 id="deck-detail-subdecks">{t('子牌组')} <span>{subdecks.length}</span></h3>
        <ul className="deck-list">{subdecks.map(deck => <li key={deck.id}>
          <DeckEntry deck={deck} total={cardCount(deck.id)} ready={studyCount(deck.id)} onOpen={() => choose(deck.id)} />
        </li>)}</ul>
      </section>}

      <details className="deck-detail-management">
        <summary>{t('管理牌组')} <span className="deck-detail-chevron" aria-hidden="true">›</span></summary>
        <div className="deck-detail-actions">
          <button className="btn-secondary" onClick={() => setEditing(detail)}>{t('编辑牌组')}</button>
          <button className="btn-secondary" onClick={() => create(detail.id)}>{t('新建子牌组')}</button>
          {detail.id !== 'default' && <button className="btn-danger" onClick={() => open({ kind:'delete', deck:detail })}>{t('删除牌组（保留卡片）')}</button>}
        </div>
      </details>
    </section>}
    {view === 'cards' && <>{selected.length > 0 && <div className="deck-selection"><span>{t('已选 {0} 张卡片',selected.length)}</span><button className="btn-secondary" onClick={() => { setTarget('default'); open({kind:'move'}) }}>{t('移动到…')}</button></div>}{children}</>}
    {editing && <DeckEditor deck={editing} decks={decks} onClose={() => setEditing(null)} onSaved={deck => { onChanged(); setEditing(null); setView('decks'); choose(deck.id) }}/>}
    <dialog ref={dialog} className="deck-dialog" aria-label={t('管理牌组')} onCancel={e => { e.preventDefault(); if (!busy) setPanel(null) }}>{panel && <>
      <header><h2>{t(panel.kind === 'delete' ? '删除牌组' : panel.kind === 'collect' ? '从现有卡片移入' : '移动卡片')}</h2></header>
      {panel.kind === 'move' && <DeckPicker value={target} onChange={setTarget} disabled={busy}/>}
      {panel.kind === 'collect' && <><input className="app-field" aria-label={t('搜索卡片')} placeholder={t('搜索卡片')} value={query} disabled={busy} onChange={e => setQuery(e.target.value)}/><div className="deck-collect">{collecting.map(c => <label key={c.id}><input type="checkbox" disabled={busy} checked={picked.includes(c.id)} onChange={e => setPicked(ids => e.target.checked ? [...ids,c.id] : ids.filter(id => id !== c.id))}/><span>{c.front}</span></label>)}{!collecting.length && <p>{t('没有匹配的卡片')}</p>}</div></>}
      {panel.kind === 'delete' && <p>{t('删除「{0}」后，直属卡片移至默认牌组，学习进度保留；子牌组提升一级。',panel.deck.name)}</p>}
      {error && <p role="alert">{error}</p>}<footer><button className="btn-secondary" disabled={busy} onClick={() => setPanel(null)}>{t('取消')}</button><button className="btn-primary" disabled={busy || (panel.kind === 'collect' && !picked.length)} onClick={() => void run(async () => { if (panel.kind === 'delete') { await deleteDeck(panel.deck.id); choose(null) } else { await moveCards(panel.kind === 'move' ? selected : picked,panel.kind === 'move' ? target : panel.id) }; setNotice(t(panel.kind === 'delete' ? '牌组已删除' : '卡片已移动')) })}>{t(busy ? '保存中…' : panel.kind === 'delete' ? '确认删除' : '确认移动')}</button></footer>
    </>}</dialog>
  </>
}
