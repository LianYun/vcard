import { useState } from 'react'
import { AppSelect } from './AppSelect'
import { DeckPicker } from './DeckEditor'
import { createLibraryTag } from '../lib/storage'
import { t } from '../lib/i18n'

export function CardOrganization({ deckId, onDeckChange, tags, onTagsChange, availableTags, onManage }: {
  deckId: string
  onDeckChange: (id: string) => void
  tags: string[]
  onTagsChange: (tags: string[]) => void
  availableTags: string[]
  onManage: (view: 'decks' | 'tags') => void
}) {
  const [newTag, setNewTag] = useState('')
  const [creating, setCreating] = useState(false)
  const [tagError, setTagError] = useState('')

  async function handleQuickCreateTag() {
    const trimmed = newTag.trim()
    if (!trimmed || creating) return
    if (tags.includes(trimmed)) {
      setNewTag('')
      return
    }
    setCreating(true)
    setTagError('')
    try {
      if (!availableTags.includes(trimmed)) {
        await createLibraryTag(trimmed)
      }
      onTagsChange([...tags, trimmed])
      setNewTag('')
    } catch (error) {
      setTagError(error instanceof Error ? error.message : String(error))
    } finally {
      setCreating(false)
    }
  }

  return <div className="add-organization">
    <DeckPicker value={deckId} onChange={onDeckChange} onManage={() => onManage('decks')} />
    <div className="deck-picker">
      <div className="deck-picker-select"><span>{t('标签')}</span><AppSelect
        label={t('选择标签')} value="" placeholder={t('选择已有标签')}
        options={availableTags.filter(tag => !tags.includes(tag)).sort((a, b) => a.localeCompare(b)).map(tag => ({ value: tag, label: tag }))}
        onChange={tag => onTagsChange([...tags, tag])}
      /></div>
      <div className="inline-tag-create">
        <input
          type="text"
          className="app-field"
          value={newTag}
          disabled={creating}
          placeholder={t('输入新标签名…')}
          aria-label={t('新建标签')}
          onChange={e => { setNewTag(e.target.value); setTagError('') }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void handleQuickCreateTag()
            }
          }}
        />
        <button type="button" className="btn-secondary" disabled={creating || !newTag.trim()} onClick={() => void handleQuickCreateTag()}>
          {t('添加标签')}
        </button>
      </div>
      <button type="button" className="btn-ghost text-xs" onClick={() => onManage('tags')}>{t('管理标签')}</button>
      {tagError && <p role="alert" className="status-error w-full text-xs">{tagError}</p>}
      <div className="add-selected-tags">{tags.map(tag => <button type="button" className="btn-ghost" key={tag} aria-label={t('移除标签：{0}', tag)} onClick={() => onTagsChange(tags.filter(value => value !== tag))}>{tag} ×</button>)}</div>
    </div>
  </div>
}
