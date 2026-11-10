import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Card } from '../types'
import { normalizeTags } from '../lib/tags'
import { useLibraryTags } from '../hooks/useLibraryTags'
import { createLibraryTag, replaceLibraryTag } from '../lib/storage'
import { localizedMessage, t } from '../lib/i18n'
import { LibraryPageHeading } from './LibraryPageHeading'
import './TagManager.css'

function TagIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 5a2 2 0 0 1 2-2h6l9 9a2 2 0 0 1 0 3l-5 5a2 2 0 0 1-3 0l-9-9Z"/>
    <circle cx="7.5" cy="7.5" r="1"/>
  </svg>
}

export function TagManager({ cards, onBack, onBrowse, onChanged }: { cards: Card[]; onBack: () => void; onBrowse: (tag: string) => void; onChanged: () => void }) {
  const [query, setQuery] = useState(''), [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)
  const [edit, setEdit] = useState<{ tag: string; deleting: boolean } | null>(null)
  const counts = new Map<string, number>()
  for (const card of cards) for (const tag of normalizeTags(card.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  const { tags, error } = useLibraryTags([...counts.keys()])
  const search = query.trim().toLocaleLowerCase()
  const visible = tags.filter(tag => tag.toLocaleLowerCase().includes(search))
  return <section className="tag-manager" aria-labelledby="library-page-title">
    <LibraryPageHeading title={t('管理标签')} description={t('创建和整理标签，添加或编辑卡片时可选择使用。')} icon={<TagIcon />}
      back={<button className="btn-ghost" onClick={onBack}>‹ {t('返回卡片库')}</button>}
      action={<button className="btn-primary" onClick={() => setCreating(true)}>＋ {t('创建标签')}</button>} />
    {error && <p role="alert">{localizedMessage(error)}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="tag-manager-list">
      <div className="tag-manager-toolbar">
        <div className="library-search">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
          <input type="search" className="app-field" aria-label={t('搜索标签')} placeholder={t('搜索标签')} value={query} onChange={e => setQuery(e.target.value)} />
          {query && <button type="button" className="library-search-clear" aria-label={t('清除搜索')} onClick={() => setQuery('')}>✕</button>}
        </div>
        <p className="tag-manager-count" role="status">{search ? t('匹配 {0} / {1} 个标签', visible.length, tags.length) : t('共 {0} 个标签', tags.length)}</p>
      </div>
      {visible.length > 0 ? <ul>{visible.map(tag => {
        const separator = tag.lastIndexOf('/')
        const leaf = separator < tag.length - 1 ? separator + 1 : 0
        const total = counts.get(tag) ?? 0
        const count = total === 1 ? t('包含 1 张卡片') : t('包含 {0} 张卡片', total)
        return <li className="tag-manager-row" key={tag}>
          <button className="tag-manager-name" aria-label={`${tag} ${count}`} onClick={() => onBrowse(tag)}>
            <span className="library-page-icon"><TagIcon /></span>
            <span className="tag-manager-label">
              <span className="tag-manager-path">{leaf > 0 && <>{tag.slice(0, leaf)}<wbr /></>}<strong>{tag.slice(leaf)}</strong></span>
              <small>{count}</small>
            </span>
            <span className="tag-manager-chevron" aria-hidden="true">›</span>
          </button>
          <div className="tag-manager-actions">
            <button className="btn-ghost" aria-label={t('重命名标签：{0}', tag)} title={t('重命名')} onClick={() => setEdit({ tag, deleting: false })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l5-1L20 8a2 2 0 0 0-4-4L5 15z"/></svg><span>{t('重命名')}</span>
            </button>
            <button className="btn-ghost" aria-label={t('删除标签：{0}', tag)} title={t('删除')} onClick={() => setEdit({ tag, deleting: true })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/></svg><span>{t('删除')}</span>
            </button>
          </div>
        </li>
      })}</ul> : <p className="tag-manager-empty">{t(tags.length ? '没有匹配的标签' : '暂无标签，创建一个标签开始整理。')}</p>}
    </div>
    {creating && <TagCreateDialog tags={tags} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); setQuery(''); setNotice(t('标签已创建')); onChanged() }} />}
    {edit && <TagEditDialog tag={edit.tag} deleting={edit.deleting} tags={tags} count={counts.get(edit.tag) ?? 0} onClose={() => setEdit(null)} onChanged={onChanged} onSaved={() => { setEdit(null); setNotice(t(edit.deleting ? '标签已删除' : '标签已更新')) }} />}
  </section>
}

function TagEditDialog({ tag, deleting, tags, count, onClose, onChanged, onSaved }: { tag: string; deleting: boolean; tags: string[]; count: number; onClose: () => void; onChanged: () => void; onSaved: () => void }) {
  const [name, setName] = useState(tag), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null), lock = useRef(false)
  useEffect(() => { const previous = document.activeElement as HTMLElement; dialog.current?.showModal(); return () => { dialog.current?.close(); previous?.focus() } }, [])
  const merging = name.trim() !== tag && tags.includes(name.trim())
  return createPortal(<dialog className="deck-dialog" ref={dialog} aria-label={t(deleting ? '删除标签' : '重命名标签')} onCancel={e => { e.preventDefault(); if (!lock.current) onClose() }}>
    <form onSubmit={async e => { e.preventDefault(); if (lock.current) return; lock.current = true; setBusy(true); setError(''); try { await replaceLibraryTag(tag, deleting ? null : name); onSaved() } catch (reason) { setError(localizedMessage(String(reason))) } finally { onChanged(); lock.current = false; setBusy(false) } }}>
      <h2>{t(deleting ? '删除标签' : '重命名标签')}</h2>
      <p className="section-copy">{deleting ? t('从 {1} 张卡片移除「{0}」，保留卡片和学习进度。', tag, count) : t('将更新 {0} 张卡片上的标签，并同步默认学习范围。', count)}</p>
      {!deleting && <label className="deck-form">{t('标签名称')}<input autoFocus required className="app-field" disabled={busy} value={name} onChange={e => setName(e.target.value)} /></label>}
      {merging && !deleting && <p role="status">{t('该标签已存在，保存后将合并标签。')}</p>}
      {error && <p role="alert">{error}<br />{t('部分卡片可能已更新，请重试以完成操作。')}</p>}
      <footer><button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>{t('取消')}</button><button className="btn-primary" disabled={busy || (!deleting && (!name.trim() || name.trim() === tag))}>{t(busy ? '保存中…' : deleting ? '确认删除' : '保存')}</button></footer>
    </form>
  </dialog>, document.body)
}

function TagCreateDialog({ tags, onClose, onSaved }: { tags: string[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null), lock = useRef(false)
  useEffect(() => { const previous = document.activeElement as HTMLElement; const element = dialog.current; element?.showModal(); return () => { element?.close(); previous?.focus() } }, [])
  const duplicate = tags.includes(name.trim())
  return createPortal(<dialog className="deck-dialog" ref={dialog} aria-label={t('创建标签')} onCancel={e => { e.preventDefault(); if (!lock.current) onClose() }}>
    <form onSubmit={async e => { e.preventDefault(); if (lock.current || !name.trim() || duplicate) return; lock.current = true; setBusy(true); setError(''); try { await createLibraryTag(name); onSaved() } catch (reason) { setError(localizedMessage(String(reason))) } finally { lock.current = false; setBusy(false) } }}>
      <h2>{t('创建标签')}</h2>
      <label className="deck-form">{t('标签名称')}<input autoFocus required className="app-field" disabled={busy} value={name} onChange={e => { setName(e.target.value); setError('') }} /></label>
      {duplicate && <p role="status">{t('该标签已存在')}</p>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>{t('取消')}</button><button className="btn-primary" disabled={busy || !name.trim() || duplicate}>{t(busy ? '保存中…' : '创建标签')}</button></footer>
    </form>
  </dialog>, document.body)
}
