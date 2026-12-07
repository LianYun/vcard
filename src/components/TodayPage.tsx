import { useEffect, useMemo, useRef, useState } from 'react'
import type { LibrarySnapshot, StudyDetailsSnapshot } from '../hooks/useLibrarySnapshot'
import { todayKey } from '../lib/date'
import { inDeck } from '../lib/decks'
import { recentForgottenCards } from '../lib/forgotten'
import { t } from '../lib/i18n'
import { saveSettings } from '../lib/storage'
import { selectStudyCards } from '../lib/study'
import { matchesStudyScope, validStudyScope } from '../lib/tags'
import type { Card, StudyScope } from '../types'
import { StatsBar } from './StatsBar'
import type { StudyDetails } from './StudyDetailsPage'
import { StudyHub } from './StudyHub'
import { StudyScopeEditor } from './StudyScopeEditor'
import { scopeLabel } from './TagSelector'
import { TodayCardPreview } from './TodayCardPreview'

interface Props {
  snapshot: LibrarySnapshot | null
  history: StudyDetailsSnapshot | null
  historyError: string | null
  sessionDeckLabel?: string
  sessionScope: StudyScope
  canResume?: boolean
  onDeckAdd: (id: string) => void
  onOpenDetails: (page: StudyDetails) => void
  onStudy?: (scope: StudyScope, deckId: string | null) => void
  onChooseDeckStudy: () => void
  onTagStudy: (scope: StudyScope) => void
  onEditScope: () => void
  onResume: () => void
  onBrowse: (cards: Card[], focused?: boolean) => void
  onChanged?: () => void
}

export function TodayPage({
  snapshot, history, historyError, sessionDeckLabel, sessionScope, canResume,
  onDeckAdd, onOpenDetails, onStudy, onChooseDeckStudy, onTagStudy, onEditScope, onResume, onBrowse, onChanged,
}: Props) {
  const forgottenDay = todayKey()
  const forgottenCards = useMemo(
    () => history ? recentForgottenCards(history.cards, history.data.reviews, forgottenDay) : [],
    [history, forgottenDay],
  )
  const cards = snapshot?.cards ?? []
  const decks = snapshot?.decks ?? []
  const scopeReady = Boolean(snapshot)
  const [defaultScope, setDefaultScope] = useState<StudyScope>(snapshot?.settings.studyScope ?? null)
  const defaultDeck = snapshot?.settings.studyDeckId ?? null

  useEffect(() => {
    if (!snapshot) return
    setDefaultScope(snapshot.settings.studyScope ?? null)
  }, [snapshot])

  const scopedCards = useMemo(
    () => cards.filter(card => matchesStudyScope(card, defaultScope, decks) && inDeck(card, defaultDeck, decks)),
    [cards, defaultScope, decks, defaultDeck],
  )

  const todaySelection = useMemo(() => {
    if (!snapshot || !scopeReady) return null
    const inScope = snapshot.cards.filter(card => inDeck(card, defaultDeck, snapshot.decks))
    return selectStudyCards(inScope, snapshot.data, snapshot.settings, snapshot.meta, defaultScope, snapshot.decks)
  }, [snapshot, scopeReady, defaultDeck, defaultScope])

  const [scopeDialogOpen, setScopeDialogOpen] = useState(false)
  const [draftScope, setDraftScope] = useState<StudyScope>(null)
  const [savingScope, setSavingScope] = useState(false)
  const [scopeError, setScopeError] = useState('')
  const scopeDialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (scopeDialogOpen && !scopeDialog.current?.open) scopeDialog.current?.showModal()
    if (!scopeDialogOpen) scopeDialog.current?.close()
  }, [scopeDialogOpen])

  function openScopeDialog() {
    setDraftScope(defaultScope)
    setScopeError('')
    setScopeDialogOpen(true)
  }

  async function saveInlineScope() {
    if (savingScope || !snapshot) return
    if (!validStudyScope(draftScope)) {
      setScopeError(t('请补全学习范围'))
      return
    }
    setSavingScope(true)
    setScopeError('')
    try {
      await saveSettings({ ...snapshot.settings, studyScope: draftScope, studyDeckId: null })
      setDefaultScope(draftScope)
      setScopeDialogOpen(false)
      onChanged?.()
    } catch (error) {
      setScopeError(String(error))
    } finally {
      setSavingScope(false)
    }
  }

  return (
    <div className="today-study space-y-6">
      <dialog ref={scopeDialog} className="deck-dialog scope-inline-dialog" aria-labelledby="inline-scope-title"
        onCancel={event => { event.preventDefault(); if (!savingScope) setScopeDialogOpen(false) }}>
        {scopeDialogOpen && <>
          <header><h2 id="inline-scope-title">{t('修改默认学习范围')}</h2></header>
          <p className="section-copy mb-3">{t('保存后立即更新今日学习范围，无需前往设置页。')}</p>
          <StudyScopeEditor value={draftScope} onChange={setDraftScope} cards={cards} decks={decks} />
          {scopeError && <p role="alert" className="mt-3 text-red-600">{scopeError}</p>}
          <footer>
            <button type="button" className="btn-ghost text-xs mr-auto" disabled={savingScope} onClick={() => { setScopeDialogOpen(false); onEditScope() }}>{t('更多学习设置 →')}</button>
            <button type="button" className="btn-secondary" disabled={savingScope} onClick={() => setScopeDialogOpen(false)}>{t('取消')}</button>
            <button type="button" className="btn-primary" disabled={savingScope || !validStudyScope(draftScope)} onClick={() => void saveInlineScope()}>{savingScope ? t('保存中…') : t('保存范围')}</button>
          </footer>
        </>}
      </dialog>

      <StatsBar
        stats={todaySelection ? { due: todaySelection.reviews.length, newCards: todaySelection.fresh.length, total: scopedCards.length } : snapshot?.stats}
        scoped={scopeReady && scopedCards.length !== cards.length}
        totalAll={cards.length}
      />
      <StudyHub
        onOpenDetails={onOpenDetails}
        preview={todaySelection && <TodayCardPreview reviews={todaySelection.reviews} fresh={todaySelection.fresh} decks={decks} />}
        quickStudy={<>
          <button className="btn-secondary" disabled={!scopeReady} onClick={onChooseDeckStudy}>{t('按牌组')}</button>
          <button className="btn-secondary" disabled={!scopeReady} onClick={() => onTagStudy(defaultScope)}>{t('按标签')}</button>
        </>}
        browseAction={
          <button className="btn-secondary study-browse-btn" onClick={() => onBrowse(cards)} disabled={cards.length === 0}>{t('卡片浏览 · 不计进度')}</button>
        }
      >
        <div className="study-launch">
          <div className="library-session-actions">
            <button type="button" className="btn-secondary study-scope-label" disabled={!scopeReady} onClick={openScopeDialog} title={t('修改学习范围')}>
              <span className="study-scope-prefix">{t('范围')}</span>
              <span>{scopeReady ? scopeLabel(defaultScope, decks) : t('准备中…')}</span>
              <span className="study-scope-caret" aria-hidden="true">⌄</span>
            </button>
            {scopeReady && snapshot && !cards.length ? (
              <button className="btn-primary" onClick={() => onDeckAdd('default')}>{t('创建第一张卡片')}</button>
            ) : canResume ? (
              <>
                <button className="study-start-button" onClick={onResume} title={t('继续上次学习 · {0}', sessionDeckLabel ?? scopeLabel(sessionScope, decks))}>
                  <span className="study-start-icon" aria-hidden="true">▶</span>{t('继续上次学习')}
                </button>
                {onStudy && <button className="btn-secondary" onClick={() => onStudy(defaultScope, defaultDeck)} disabled={!scopeReady || scopedCards.length === 0}>{t('重新开始')}</button>}
              </>
            ) : onStudy && (
              <button className="study-start-button" onClick={() => onStudy(defaultScope, defaultDeck)} disabled={!scopeReady || scopedCards.length === 0}>
                <span className="study-start-icon" aria-hidden="true">▶</span>{t('开始学习')}
              </button>
            )}
          </div>
          {canResume && <p className="section-copy">{t('上次学习范围：{0}', sessionDeckLabel ?? scopeLabel(sessionScope, decks))}</p>}
          {todaySelection && scopedCards.length > 0 && <p className="section-copy">{t('本次可学：待复习 {0} 张 · 新卡 {1} 张', todaySelection.reviews.length, todaySelection.fresh.length)}</p>}
          {scopeReady && cards.length > 0 && scopedCards.length === 0 && <p className="section-copy">{t('当前没有匹配卡片')}</p>}
        </div>
      </StudyHub>
      <section className="forgotten-study app-surface" aria-label={t('最近反复忘记的卡片')}>
        <div>
          <h3>{t('最近反复忘记的卡片')}</h3>
          <p role={historyError ? 'alert' : 'status'}>
            {historyError ? t('学习记录加载失败，请重新打开页面重试。') : !history ? t('准备中…') : forgottenCards.length ? t('近 7 天点过“重来”的卡片（自由翻看，不计入排程）') : t('最近没有遗忘记录。')}
          </p>
        </div>
        <button className="btn-secondary" disabled={!history || !!historyError || !forgottenCards.length} onClick={() => onBrowse(forgottenCards, true)}>
          {forgottenCards.length ? t('浏览 {0} 张遗忘卡', forgottenCards.length) : t('浏览遗忘卡')}
        </button>
      </section>
    </div>
  )
}
