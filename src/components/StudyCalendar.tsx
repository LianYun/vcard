import { WorkspaceToolbar } from './WorkspaceToolbar'
import { aheadCards } from '../lib/study'
import { calendarForecast } from '../lib/studyCalendar'
import { useEffect, useMemo, useState } from 'react'
import type { Card, StudyData } from '../types'
import { addDays, todayKey } from '../lib/date'
import { getDailyStats, type DailyStat } from '../lib/storage'
import { currentLanguage, t } from '../lib/i18n'

export function StudyCalendar({ cards, data, onAhead }: { cards: Card[]; data: StudyData; onAhead?: (days: number) => void }) {
  const today = todayKey()
  const [selectedDay, setSelectedDay] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [stats, setStats] = useState<DailyStat[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const first = `${month}-01`
  const [year, monthNumber] = month.split('-').map(Number)
  const next = todayKey(new Date(year, monthNumber, 1))
  const last = addDays(next, -1)
  const start = addDays(first, -(new Date(year, monthNumber - 1, 1).getDay() + 6) % 7)
  const length = Math.ceil(((new Date(year, monthNumber - 1, 1).getDay() + 6) % 7 + Number(last.slice(-2))) / 7) * 7
  useEffect(() => {
    let alive = true
    setStatus('loading')
    const request = first > today ? Promise.resolve([]) : getDailyStats(first, last < today ? last : today)
    request.then(rows => {
      if (alive) { setStats(rows); setStatus('ready') }
    }).catch(() => { if (alive) setStatus('error') })
    return () => { alive = false }
  }, [first, last, today, data])
  const actual = new Map(stats.map(row => [row.date, row]))
  const forecast = useMemo(() => {
    return calendarForecast(cards, data, today)
  }, [cards, data, today])
  const recentStart = addDays(today, -6)
  const { selectedReviews, recent } = useMemo(() => {
    const active = data.reviews.filter(review => !review.undone)
    const recent = active.filter(review => review.day >= recentStart && review.day <= today)
    return {
      selectedReviews: active.filter(review => review.day === selectedDay),
      recent,

    }
  }, [data, today, recentStart, selectedDay])
  const cardsById = useMemo(() => new Map(cards.map(c => [c.id, c])), [cards])
  const selectedDayReviewed = useMemo(() => {
    const map = new Map<string, { card: Card; forgot: boolean }>()
    for (const r of selectedReviews) {
      const card = cardsById.get(r.cardId)
      if (!card) continue
      const prev = map.get(r.cardId)
      map.set(r.cardId, { card, forgot: (prev?.forgot ?? false) || r.quality < 3 })
    }
    return [...map.values()]
  }, [selectedReviews, cardsById])
  const selectedDayDue = forecast.get(selectedDay) ?? []
  const aheadOffset = [1, 2, 3, 4, 5].find(n => addDays(today, n) === selectedDay) ?? null

  const locale = currentLanguage() === 'en' ? 'en-US' : 'zh-CN'
  const label = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'short' })
  const shortDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })
  const activityDays = stats.filter(s => s.reviewed > 0).length
  const monthDue = [...forecast].filter(([day]) => day >= first && day <= last).reduce((sum, [, list]) => sum + list.length, 0)
  function moveMonth(offset: number) {
    const date = todayKey(new Date(year, monthNumber - 1 + offset, 1))
    setMonth(date.slice(0, 7))
    setSelectedDay(date.slice(0, 7) === today.slice(0, 7) ? today : date)
  }
  return <section className="learning-calendar" aria-label={t('学习日历')}>
    <WorkspaceToolbar page="history">
      <div className="calendar-toolbar">
        <h2>{new Date(year, monthNumber - 1, 1).toLocaleDateString(locale, { year: 'numeric', month: 'long' })}</h2>
        <div>
          <button className="btn-secondary" aria-label={t('上个月')} onClick={() => moveMonth(-1)}>‹</button>
          <button className="btn-secondary" disabled={selectedDay === today} onClick={() => { setMonth(today.slice(0, 7)); setSelectedDay(today) }}>{t('回到今天')}</button>
          <button className="btn-secondary" aria-label={t('下个月')} onClick={() => moveMonth(1)}>›</button>
        </div>
      </div>
    </WorkspaceToolbar>
    {status === 'error' && <p className="calendar-notice" role="alert">{t('学习记录加载失败，请重新打开页面重试。')}</p>}
    <div className="calendar-layout">
      <section className="calendar-month" aria-label={t('月历')}>
        <div className="calendar-weekdays" aria-hidden="true">{['一','二','三','四','五','六','日'].map(day => <span key={day}>{t(`周${day}`)}</span>)}</div>
        <div className="calendar-grid">{Array.from({ length }, (_, i) => {
          const day = addDays(start, i), inside = day.slice(0, 7) === month
          const count = status === 'ready' ? actual.get(day)?.reviewed ?? 0 : 0
          const due = forecast.get(day)?.length ?? 0
          if (!inside) return <div key={day} className="calendar-day is-outside" aria-hidden="true"><span>{Number(day.slice(-2))}</span></div>
          return <button key={day} type="button" aria-pressed={day === selectedDay} aria-current={day === today ? 'date' : undefined}
            aria-label={`${label(day)} · ${status === 'ready' ? t('复习 {0} 次', count) : '—'} · ${t('待复习 {0} 张', due)}`}
            className={`calendar-day${day === today ? ' is-today' : ''}`} onClick={() => setSelectedDay(day)}>
            <span>{Number(day.slice(-2))}</span>
            <span className="calendar-day-counts">{count > 0 && <small className="calendar-actual">{count}</small>}{due > 0 && <small className="calendar-planned">{due}</small>}</span>
          </button>
        })}</div>
        <div className="calendar-legend"><span><i className="calendar-actual"/>{t('实际复习 · 次')}</span><span><i className="calendar-planned"/>{t('预计到期 · 张')}</span></div>
      </section>

      <div className="calendar-overview" aria-label={t('学习概览')}>
        <section className="calendar-overview-section">
          <h3 aria-live="polite"><time dateTime={selectedDay}>{label(selectedDay)}</time>{selectedDay === today && <span>· {t('今天')}</span>}</h3>
          <div className="calendar-overview-body">
            <dl className="calendar-metrics">
              <div><dt>{t('学习卡片')}</dt><dd>{new Set(selectedReviews.map(r => r.cardId)).size}</dd></div>
              <div><dt>{t('评分次数')}</dt><dd>{selectedReviews.length}</dd></div>
              <div><dt>{t('待复习')}</dt><dd>{selectedDayDue.length}</dd></div>
            </dl>
            {aheadOffset !== null && onAhead && aheadCards(cards, data.progress, data.controls, aheadOffset).length > 0 && (
              <button type="button" className="btn-primary mt-3 w-full" onClick={() => onAhead(aheadOffset)}>
                {t('提前学习未来 {0} 天', aheadOffset)}
              </button>
            )}
            {selectedDayReviewed.length > 0 && (
              <details className="calendar-day-cards mt-3">
                <summary>{t('查看当日复习卡片（{0} 张）', selectedDayReviewed.length)}</summary>
                <ul>
                  {selectedDayReviewed.slice(0, 20).map(({ card, forgot }) => (
                    <li key={card.id}>
                      <span>{card.front.split('\n')[0]}</span>
                      {forgot && <small className="text-rose-600">{t('重来')}</small>}
                    </li>
                  ))}
                </ul>
                {selectedDayReviewed.length > 20 && <p className="section-copy text-xs">{t('仅展示前 20 张，共 {0} 张', selectedDayReviewed.length)}</p>}
              </details>
            )}
            {selectedDayDue.length > 0 && (
              <details className="calendar-day-cards mt-2">
                <summary>{t('查看当日到期卡片（{0} 张）', selectedDayDue.length)}</summary>
                <ul>
                  {selectedDayDue.slice(0, 20).map(card => (
                    <li key={card.id}><span>{card.front.split('\n')[0]}</span></li>
                  ))}
                </ul>
                {selectedDayDue.length > 20 && <p className="section-copy text-xs">{t('仅展示前 20 张，共 {0} 张', selectedDayDue.length)}</p>}
              </details>
            )}
          </div>
        </section>
        <section className="calendar-overview-section" aria-busy={status === 'loading'}>
          <h3>{t('月度概览')}</h3>
          <dl className="calendar-metrics">
            <div><dt>{t('学习天数')}</dt><dd>{status === 'ready' ? activityDays : '—'}</dd></div>
            <div><dt>{t('复习次数')}</dt><dd>{status === 'ready' ? stats.reduce((n, s) => n + s.reviewed, 0) : '—'}</dd></div>
            <div><dt>{t('待复习')}</dt><dd>{monthDue}</dd></div>
          </dl>
        </section>
        <section className="calendar-overview-section calendar-recent">
          <h3>{t('全局 · 近 7 天评分分布')} <span>{shortDate(recentStart)}–{shortDate(today)}</span></h3>
          <div className="calendar-rating-meta"><strong>{recent.length ? `${Math.round(recent.filter(r => r.quality < 3).length / recent.length * 100)}%` : '—'}</strong><span>{t('遗忘率')}</span><span>{t('共 {0} 次评分', recent.length)}</span></div>
          <div className="calendar-ratings">{([[1, '重来'], [3, '困难'], [4, '良好'], [5, '简单']] as const).map(([quality, title]) => {
            const count = recent.filter(r => r.quality === quality).length
            return <div key={quality}><span>{t(title)}</span><div className="calendar-rating-track" aria-hidden="true"><i style={{ width: `${recent.length ? count / recent.length * 100 : 0}%` }} /></div><strong>{count}</strong></div>
          })}</div>
        </section>
      </div>
    </div>

  </section>
}
