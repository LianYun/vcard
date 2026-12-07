import { TodayBackButton } from './TodayBackButton'
import type { LibrarySnapshot } from '../hooks/useLibrarySnapshot'
import { selectStudyCards } from '../lib/study'
import { localizedMessage, t } from '../lib/i18n'
import { DeckPicker } from './DeckEditor'
import { inDeck } from '../lib/decks'
import { TagSelector } from './TagSelector'
import './TagStudyPage.css'

export function TagStudyPage({ value, onChange, onStart, onExit, source, error, deck }: {
  deck?: { value: string; onChange: (id: string) => void; onStart: (id: string) => void }
  value: string[]; onChange: (tags: string[]) => void; onStart: (tags: string[]) => void; onExit: () => void; source: LibrarySnapshot | null; error: string | null
}) {
  const selection = source && selectStudyCards(deck ? source.cards.filter(card => source.decks.some(d => d.id === deck.value) && inDeck(card, deck.value, source.decks)) : source.cards, source.data, source.settings, source.meta, deck ? null : value, source.decks)
  const total = selection ? selection.reviews.length + selection.fresh.length : 0
  const emptyHint = selection && total === 0
    ? (!deck && !value.length
        ? t('请至少选择一个标签')
        : selection.matching.length === 0
          ? t(deck ? '没有匹配卡片，请选择其他牌组' : '没有匹配卡片，请选择其他标签')
          : selection.freshCount > 0 && selection.budget === 0
            ? t('今日新卡额度已用完')
            : t('当前范围暂无待学卡片'))
    : null

  return <section className="browse-page">
    <header className="browse-header" data-tauri-drag-region><div className="browse-header-inner"><TodayBackButton onExit={onExit} />
    <h1 className="focus-page-title">{t(deck ? '按牌组学习' : '按标签学习')}</h1></div></header>
    <div className="browse-content space-y-5">
      <p className="section-copy">{t('仅用于本次学习，不修改默认学习范围。')}</p>
      {error && <p role="alert">{localizedMessage(error)}</p>}
      {!source ? <p role="status">{t('准备中…')}</p> : <div className="app-surface scope-study-card">
        <div className="scope-study-picker">
          {deck ? <>
            <DeckPicker decks={source.decks} value={deck.value} onChange={deck.onChange} />
            <p className="section-copy">{t('包含所选牌组及其子牌组。')}</p>
          </> : <TagSelector cards={source.cards} value={value} onChange={onChange} />}
        </div>

        {selection && (
          <dl className="scope-study-metrics" aria-live="polite">
            <div><dt>{t('范围内卡片')}</dt><dd>{selection.matching.length}</dd></div>
            <div className={selection.reviews.length > 0 ? 'is-accent' : undefined}><dt>{t('待复习')}</dt><dd>{selection.reviews.length}</dd></div>
            <div><dt>{t('新卡')}</dt><dd>{selection.fresh.length}</dd></div>
            <div><dt>{t('今日新卡剩余')}</dt><dd>{selection.budget}</dd></div>
          </dl>
        )}

        <footer className="scope-study-footer">
          <div className="scope-study-summary" aria-live="polite">
            {selection && (
              <>
                <strong>{t('本次可学：待复习 {0} 张 · 新卡 {1} 张', selection.reviews.length, selection.fresh.length)}</strong>
                {emptyHint ? <p className="section-copy">{emptyHint}</p> : <p className="section-copy">{t('评分计入正式复习进度，按今天更新排程。')}</p>}
              </>
            )}
          </div>
          <button
            className="study-start-button scope-study-start"
            disabled={total === 0 || !!error}
            onClick={() => deck ? deck.onStart(deck.value) : onStart(value)}
          >
            <span className="study-start-icon" aria-hidden="true">▶</span>
            {t('开始学习 · {0} 张', total)}
          </button>
        </footer>
      </div>}
    </div>
  </section>
}

export function DeckStudyPage({ value, onChange, onStart, onExit, source, error }: {
  value: string; onChange: (id: string) => void; onStart: (id: string) => void; onExit: () => void; source: LibrarySnapshot | null; error: string | null
}) {
  return <TagStudyPage value={[]} onChange={() => {}} onStart={() => {}} onExit={onExit} source={source} error={error} deck={{ value, onChange, onStart }} />
}
