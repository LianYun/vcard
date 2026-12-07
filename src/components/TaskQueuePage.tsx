import { CardTypeSelect } from './CardTypeSelect'
import { cardTypes, type CardType } from '../lib/typedGeneration'
import { AppSelect } from './AppSelect'
import { useEffect, useId, useRef, useState } from 'react'
import { useGenerationQueue } from '../hooks/useGenerationQueue'
import { generationQueue } from '../lib/generationQueue'
import type { CardDraft, GenerationTask } from '../lib/aiTaskTypes'
import { useCardEditor } from './CardEditor'
import { Markdown } from './Markdown'
import type { Deck } from '../types'
import { deckPath } from '../lib/decks'
import { loadDecks, loadImportImage } from '../lib/storage'
import { localizedMessage, t } from '../lib/i18n'

export const TASK_LABELS = { queued: '排队中', running: '生成中', paused: '已暂停', review: '待审核', done: '已结束', failed: '失败', cancelled: '已取消' }
function preferredFilter(tasks: GenerationTask[]) {
  if (tasks.some(task => ['queued', 'running'].includes(task.status))) return 'active'
  if (tasks.some(task => task.drafts.some(draft => draft.status === 'ready'))) return 'review'
  if (tasks.some(task => ['failed', 'paused'].includes(task.status))) return 'attention'
  return tasks.length ? 'finished' : 'active'
}
function SourceImage({ id }: { id: string }) {
  const [src, setSrc] = useState(''), [error, setError] = useState('')
  useEffect(() => { let alive = true; loadImportImage(id).then(s => { if (alive) setSrc(s) }).catch(e => { if (alive) setError(String(e)) }); return () => { alive = false } }, [id])
  return error ? <p role="alert">{localizedMessage(error)}</p> : src ? <img src={src} alt={t('原文出处')} /> : <p>{t('准备中…')}</p>
}
export function TaskQueuePage({ onChanged }: { onChanged: () => void }) {
  const { tasks } = useGenerationQueue()
  const [selectedFilter, setFilter] = useState<string | null>(null)
  const filter = selectedFilter ?? preferredFilter(tasks)
  const [search, setSearch] = useState('')
  const [selectedTask, setSelectedTask] = useState<string | null>(null)
  const [selectedDraft, setSelectedDraft] = useState<string | null>(null)
  const detailBody = useRef<HTMLDivElement>(null)
  const directionTabs = useRef<(HTMLButtonElement | null)[]>([])
  const panelId = useId()
  const actionPending = useRef(false)
  const [mobileDetail, setMobileDetail] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<GenerationTask | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const clearDialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (deleteTarget && !deleteDialog.current?.open) deleteDialog.current?.showModal()
    if (!deleteTarget) deleteDialog.current?.close()
  }, [deleteTarget])
  useEffect(() => {
    if (confirmClear && !clearDialog.current?.open) clearDialog.current?.showModal()
    if (!confirmClear) clearDialog.current?.close()
  }, [confirmClear])
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(timer) }, [notice])
  function requestDelete(item: GenerationTask) { setError(''); setDeleteTarget(item) }
  const [cardType, setCardType] = useState<CardType>()
  const [guidance, setGuidance] = useState('')
  const [showRegenerate, setShowRegenerate] = useState(false)
  const openEditor = useCardEditor()
  const [decks, setDecks] = useState<Deck[]>([])
  useEffect(() => { const refresh = () => { void loadDecks().then(setDecks).catch(e => setError(String(e))) }; refresh(); window.addEventListener('vibe-library-changed', refresh); return () => window.removeEventListener('vibe-library-changed', refresh) }, [])
  useEffect(() => {
    let alive = true
    void generationQueue.initialize().then(() => {
      // Choose once per visit after loading, without overriding a manual selection.
      if (alive) setFilter(current => current ?? preferredFilter(generationQueue.getSnapshot()))
    }).catch(e => { if (alive) setError(String(e)) })
    return () => { alive = false }
  }, [])
  const filterCounts = {
    active: tasks.filter(item => ['queued', 'running'].includes(item.status)).length,
    review: tasks.filter(item => item.drafts.some(d => d.status === 'ready')).length,
    attention: tasks.filter(item => ['failed', 'paused'].includes(item.status)).length,
    finished: tasks.filter(item => ['done', 'cancelled'].includes(item.status) && !item.drafts.some(d => d.status === 'ready')).length,
  }
  const visible = tasks.filter(task => {
    // Keep the task just completed on screen until the user chooses another task/filter.
    const matchesStatus = filter === 'review' ? task.drafts.some(d => d.status === 'ready') || (task.id === selectedTask && task.status === 'done' && task.drafts.length > 0) : filter === 'active' ? ['queued', 'running'].includes(task.status) : filter === 'attention' ? ['failed', 'paused'].includes(task.status) : ['done', 'cancelled'].includes(task.status)
    return matchesStatus && task.word.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  }).sort((a, b) => b.enqueuedAt - a.enqueuedAt)
  const task = visible.find(item => item.id === selectedTask) ?? visible[0]
  const drafts = task?.drafts ?? []
  const draft = drafts.find(item => item.id === selectedDraft) ?? drafts.find(item => item.status === 'ready') ?? drafts[0]
  const draftIndex = drafts.findIndex(item => item.id === draft?.id)
  const hasDirectionTabs = drafts.length === 2 && drafts.some(item => item.direction === 'enToCn') && drafts.some(item => item.direction === 'cnToEn')
  const pendingCount = drafts.filter(item => item.status === 'ready').length
  const allReadyDecksValid = drafts.filter(item => item.status === 'ready').every(item => decks.some(d => d.id === (item.card.deckId ?? 'default')))
  const reviewComplete = task?.status === 'done' && drafts.length > 0 && pendingCount === 0
  useEffect(() => {
    detailBody.current?.scrollTo({ top: 0 })
    setGuidance('')
    setShowRegenerate(false)
  }, [task?.id, draft?.id])

  async function action(work: () => Promise<unknown>, advance = false) {
    if (actionPending.current) return
    actionPending.current = true
    setBusy(true); setError('')
    try {
      await work()
      if (advance && task && draft) {
        // Advance within this task, keeping processed cards available for review.
        const latest = generationQueue.getSnapshot()
        const remaining = latest.find(item => item.id === task.id)?.drafts.filter(item => item.status === 'ready') ?? []
        const nextDraft = remaining.find(item => task.drafts.findIndex(d => d.id === item.id) > task.drafts.findIndex(d => d.id === draft.id)) ?? remaining[0]
        setSelectedTask(task.id)
        setSelectedDraft(nextDraft?.id ?? draft.id)
        onChanged()
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { actionPending.current = false; setBusy(false) }
  }
  function stopTask(id: string) {
    void action(async () => {
      await generationQueue.pause(id)
      setNotice(t('任务已暂停，可在「需处理」中继续。'))
    })
  }
  function draftLabel(item: CardDraft) {
    if (item.generation && ['comparison', 'pronunciation', 'sentence'].includes(item.generation.type) && item.direction !== 'replacement') return t(cardTypes[item.generation.type])
    return t(item.direction === 'enToCn' ? '英 → 中' : item.direction === 'cnToEn' ? '中 → 英' : '新版本')
  }
  function draftStatus(item: CardDraft) {
    return t(item.status === 'ready' ? '待审核' : item.status === 'accepted' ? '已入库' : '已丢弃')
  }
  function chooseDraft(id: string) { setSelectedTask(task.id); setSelectedDraft(id); setError(''); setGuidance(''); setCardType(undefined); setShowRegenerate(false) }
  return <section className="task-page" data-block-study-shortcuts>
    <dialog ref={deleteDialog} className="deck-dialog" aria-labelledby={`${panelId}-delete-title`}
      onCancel={event => { event.preventDefault(); if (!actionPending.current) setDeleteTarget(null) }}>
      {deleteTarget && <>
        <header><h2 id={`${panelId}-delete-title`}>{t('删除任务')}</h2></header>
        <p className="break-words">{t('确定删除任务「{0}」？任务及其草稿将被移除，已入库的卡片会保留。此操作无法撤销。', deleteTarget.word)}</p>
        {error && <p role="alert" className="status-error">{localizedMessage(error)}</p>}
        <footer>
          <button className="btn-secondary" autoFocus disabled={busy} onClick={() => setDeleteTarget(null)}>{t('取消')}</button>
          <button className="btn-danger" disabled={busy} onClick={() => void action(async () => {
            await generationQueue.deleteTask(deleteTarget.id)
            setDeleteTarget(null); setSelectedTask(null); setSelectedDraft(null); setMobileDetail(false)
          })}>{t(busy ? '正在删除…' : '确认删除')}</button>
        </footer>
      </>}
    </dialog>
    <dialog ref={clearDialog} className="deck-dialog" aria-labelledby={`${panelId}-clear-title`}
      onCancel={event => { event.preventDefault(); if (!actionPending.current) setConfirmClear(false) }}>
      <header><h2 id={`${panelId}-clear-title`}>{t('清理已结束记录')}</h2></header>
      <p>{t('将移除 {0} 个已结束或已取消的任务记录，已入库的卡片会保留。', filterCounts.finished)}</p>
      <footer>
        <button className="btn-secondary" autoFocus disabled={busy} onClick={() => setConfirmClear(false)}>{t('取消')}</button>
        <button className="btn-danger" disabled={busy} onClick={() => void action(async () => {
          await generationQueue.clearFinished()
          setConfirmClear(false)
          setNotice(t('已清理结束的任务记录。'))
        })}>{t('确认清理')}</button>
      </footer>
    </dialog>
    {notice && <p className="status-info" role="status">{notice}</p>}
    {(error || generationQueue.error) && <p className="status-error" role="alert">{localizedMessage(error || generationQueue.error!)}<button className="btn-secondary" onClick={() => void action(() => generationQueue.initialize())}>{t('重新加载')}</button></p>}
    <div className={`task-layout${mobileDetail && task ? ' task-show-detail' : ''}`}>
      <aside className="app-surface task-list" aria-label={t('任务列表')}>
        <header className="task-list-header">
          <div className="task-list-title"><div><h2>{t('任务列表')}</h2><span>{t('{0} 个任务', visible.length)}</span></div><button className="btn-secondary" disabled={busy || filterCounts.finished === 0} onClick={() => setConfirmClear(true)}>{t('清理已结束记录')}</button></div>
          <div className="task-filters" role="group" aria-label={t('筛选任务')}>{([['active', '进行中'], ['review', '待审核'], ['attention', '需处理'], ['finished', '已结束']] as const).map(([key, label]) => <button key={key} disabled={busy} className={filter === key ? 'btn-primary' : 'btn-secondary'} aria-pressed={filter === key} onClick={() => { setFilter(key); setSelectedTask(null); setSelectedDraft(null); setMobileDetail(false); setError('') }}><span>{t(label)}</span>{filterCounts[key] > 0 && <small className="task-filter-count">{filterCounts[key]}</small>}</button>)}</div>
          <input type="search" className="app-field" aria-label={t('搜索任务')} placeholder={t('搜索单词或任务…')} value={search} disabled={busy} onChange={e => { setSearch(e.target.value); setSelectedTask(null); setSelectedDraft(null); setMobileDetail(false); setError('') }} />
        </header>
        <div className="task-list-scroll" tabIndex={0} aria-label={t('任务列表')}>
          {!visible.length && <p className="section-copy task-empty">{t(search.trim() ? '没有匹配的任务' : '此状态下暂无任务')}</p>}
          {visible.map(item => <div key={item.id} className="task-row-container" data-selected={task?.id === item.id} data-action={filter === 'active' || filter === 'attention'}><button disabled={busy} aria-current={task?.id === item.id ? 'true' : undefined} className="task-row" onClick={() => { setSelectedTask(item.id); setSelectedDraft(null); setMobileDetail(true); setError('') }}>
            <span className="task-row-title"><strong title={item.word}>{item.word}</strong><small className={`task-status task-status-${item.status}`}>{t(TASK_LABELS[item.status])}</small></span>
            <span className="task-row-meta"><time dateTime={new Date(item.enqueuedAt).toISOString()}>{new Date(item.enqueuedAt).toLocaleString()}</time><span>{t('{0} 张待审核', item.drafts.filter(d => d.status === 'ready').length)}</span></span>
          </button>
          {filter === 'active' && <button className="task-row-action" title={t('暂停')} disabled={busy} aria-label={t('暂停任务「{0}」', item.word)} onClick={() => stopTask(item.id)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M9 6v12M15 6v12" strokeLinecap="round" /></svg></button>}
          {filter === 'attention' && <button className="task-row-action task-row-action-danger" title={t('删除任务')} disabled={busy} aria-label={t('删除任务「{0}」', item.word)} onClick={() => requestDelete(item)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg></button>}
          </div>)}
        </div>
        <p className="task-list-footer">{t('按创建时间倒序 · 每个任务独立展示')}</p>
      </aside>
      <article className="app-surface task-detail" aria-label={t('审核卡片')} aria-busy={busy}>
        {task ? <>
          <header className={`task-detail-header${hasDirectionTabs ? ' task-detail-header-tabs' : ''}`}>
            <button className="btn-secondary task-back" onClick={() => setMobileDetail(false)}>{t('‹ 返回')}</button>
            <p className="task-detail-eyebrow">{t(task.kind === 'replacement' ? '审核新版本' : '审核卡片')}</p>
            <div className="task-detail-title"><h2 title={task.word}>{task.word}</h2>{drafts.length > 0 && <span className="task-review-count" role="status">{t(reviewComplete ? '审核完成' : '{0} 张待审核', pendingCount)}</span>}</div>
            <p className="section-copy task-detail-meta">{t(task.kind === 'document' ? '导入文件' : task.kind === 'replacement' ? '重新生成卡片' : 'AI 生成')} · {task.model ? `${task.model} · ` : ''}{t(TASK_LABELS[task.status])}{draft && <> · {t('牌组')} · {deckPath(draft.card.deckId ?? 'default', decks)}{draft.card.tags?.length ? <> · {t('标签')} · {draft.card.tags.join(', ')}</> : null}</>}</p>
            {!!task.modelAttempts?.length && <details><summary>{t('模型调用记录')}</summary><ol>{task.modelAttempts.map((a, i) => <li key={i}>{a.provider} / {a.model} · {a.error ?? t('成功')}</li>)}</ol></details>}
            {hasDirectionTabs ? <div className="task-direction-tabs" role="tablist" aria-label={t('卡片方向')}>
              {drafts.map((item, i) => <button key={item.id} ref={el => { directionTabs.current[i] = el }} id={`${panelId}-tab-${i}`} type="button" role="tab" disabled={busy} className="task-direction-tab" aria-selected={draft?.id === item.id} aria-controls={panelId} tabIndex={draft?.id === item.id ? 0 : -1} onClick={() => chooseDraft(item.id)} onKeyDown={event => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                event.preventDefault()
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? drafts.length - 1 : (i + (event.key === 'ArrowRight' ? 1 : drafts.length - 1)) % drafts.length
                chooseDraft(drafts[next].id)
                directionTabs.current[next]?.focus()
              }}>{draftLabel(item)}<span className={`task-direction-status task-direction-status-${item.status}`}>{draftStatus(item)}</span></button>)}
            </div> : drafts.length > 0 && <div className="task-draft-switcher" role="group" aria-label={t('选择草稿')}>
              {drafts.length === 1 ? <span className="task-single-draft">{draftLabel(drafts[0])} · {draftStatus(drafts[0])}</span> : <>
                <AppSelect label={t('选择草稿')} value={draft?.id ?? ''} disabled={busy} onChange={chooseDraft} options={drafts.map((item, i) => ({ value: item.id, label: `${i + 1}. ${draftLabel(item)} · ${item.card.front.slice(0, 80)} · ${draftStatus(item)}` }))} />
                <button className="btn-secondary" aria-label={t('上一张')} disabled={busy || draftIndex <= 0} onClick={() => chooseDraft(drafts[draftIndex - 1].id)}>‹</button>
                <button className="btn-secondary" aria-label={t('下一张')} disabled={busy || draftIndex >= drafts.length - 1} onClick={() => chooseDraft(drafts[draftIndex + 1].id)}>›</button>
              </>}
              {drafts.length > 1 && <span className="task-draft-count">{draftIndex + 1} / {drafts.length}</span>}
            </div>}
          </header>
          <div className="task-detail-body" id={panelId} role={hasDirectionTabs ? 'tabpanel' : undefined} aria-labelledby={hasDirectionTabs ? `${panelId}-tab-${draftIndex}` : undefined} ref={detailBody} tabIndex={0} aria-label={hasDirectionTabs ? undefined : t('卡片内容')}>
            {task.requirements && <details><summary>{t('生成要求')}</summary><p className="whitespace-pre-wrap">{task.requirements}</p></details>}
            {task.document && <p className="section-copy">{t('文档分析进度')} · {task.document.analyzed} / {task.document.document.sections.length} · {t('已生成 {0} 张卡片', task.drafts.length)}</p>}
            {task.error && <p role="alert" className="status-error">{localizedMessage(task.error)}</p>}
            {task.warning && <p className="status-info">{localizedMessage(task.warning)}</p>}
            <div className="task-actions">
              {['running', 'queued'].includes(task.status) && <><button className="btn-secondary" disabled={busy} onClick={() => stopTask(task.id)}>{t('暂停')}</button><button className="btn-secondary" disabled={busy} onClick={() => void action(() => generationQueue.cancel(task.id))}>{t('取消生成')}</button></>}
              {['failed', 'paused'].includes(task.status) && <button className="btn-danger" disabled={busy} onClick={() => requestDelete(task)}>{t('删除任务')}</button>}
              {['failed', 'paused', 'cancelled'].includes(task.status) && <button className="btn-primary" disabled={busy} onClick={() => void action(() => generationQueue.resume(task.id))}>{t(task.status === 'paused' ? '继续' : '重试')}</button>}
            </div>
            {draft && <>
              {draft.generation && <div className="task-generation-detail">
                <p>{t(cardTypes[draft.generation.type])}</p>
                {draft.generation.audioWarning && <p>{t('原录音已保留，请核对其读音和当前考点。')}</p>}
                {draft.generation.imageFailed && draft.status === 'ready' && <p>{t('图片生成失败，文字草稿可审核。')} <button className="btn-secondary" disabled={busy} onClick={() => void action(() => generationQueue.retryImage(task.id, draft.id))}>{t('重试配图')}</button></p>}
              </div>}
              {!draft.generation && draft.direction !== 'replacement' && <p className="task-direction-hint">{t(draft.direction === 'enToCn' ? '看英文，回忆中文含义' : '看中文，回忆英文表达')}</p>}
              {task.kind === 'replacement' && task.expected && <details><summary>{t('查看原卡片')}</summary><Markdown content={task.expected.front} /><Markdown content={task.expected.back} /></details>}
              <div className="task-card-preview">{(['front', 'back', 'example'] as const).map((side, i) => draft.card[side] && <section className="task-face" key={side}><h3>{t(['题面', '答案', '例句'][i])}{i < 2 && <span>{t(i === 0 ? '学习时先展示' : '回忆后揭晓')}</span>}</h3><Markdown content={draft.card[side]!} /></section>)}</div>
              {draft.source && <details><summary>{t('原文出处')} · {draft.source.label}</summary>{draft.source.imageId && <SourceImage id={draft.source.imageId} />}<blockquote>{draft.quote}</blockquote><p className="whitespace-pre-wrap">{draft.source.text}</p></details>}
              {draft.status === 'ready' && <>
                {!decks.some(d => d.id === (draft.card.deckId ?? 'default')) && <p role="alert">{t('牌组不存在，请重新选择')}</p>}

              </>}
            </>}
          </div>
          {draft?.status === 'ready' && <footer className="task-review-footer">
              {showRegenerate && <div className="task-regenerate-panel" id={`${panelId}-regenerate`}>
                <CardTypeSelect value={cardType} onChange={setCardType} />
                <label htmlFor={`${panelId}-guidance`}>{t('生成要求')}</label>
                <textarea id={`${panelId}-guidance`} className="app-field" rows={3} value={guidance} onChange={e => setGuidance(e.target.value)} />
                <button className="btn-secondary" disabled={busy} onClick={() => void action(async () => { await generationQueue.enqueueDraft(task.id, draft.id, guidance, cardType); setCardType(undefined); setGuidance(''); setShowRegenerate(false) })}>{t('提交重新生成任务')}</button>
              </div>}
              {draft.status === 'ready' && <div className="task-actions"><button className="btn-secondary" disabled={busy} aria-expanded={showRegenerate} aria-controls={`${panelId}-regenerate`} onClick={() => setShowRegenerate(value => !value)}>{t('重新生成草稿')}</button><button className="btn-secondary" disabled={busy} onClick={() => openEditor({ kind: 'draft', taskId: task.id, draftId: draft.id })}>{t('编辑草稿')}</button><button className="btn-danger" disabled={busy} onClick={() => void action(() => generationQueue.discard(task.id, draft.id), true)}>{t('丢弃草稿')}</button>{pendingCount > 1 && <button className="btn-secondary" disabled={busy || !allReadyDecksValid} onClick={() => void action(async () => { const count = await generationQueue.confirmAll(task.id); onChanged(); setNotice(t('已批量入库 {0} 张卡片。', count)) })}>{t('全部入库（{0} 张）', pendingCount)}</button>}<button className="btn-primary" disabled={busy || !decks.some(d => d.id === (draft.card.deckId ?? 'default'))} onClick={() => void action(() => generationQueue.confirm(task.id, draft.id), true)}>{t(busy ? '正在保存…' : draft.direction === 'replacement' && task.kind === 'replacement' ? '确认替换' : '入库当前卡')}</button></div>}

          </footer>}
        </> : <p className="section-copy task-empty">{t(!tasks.length ? '在「添加」中提交 AI 生成任务后，可在这里查看进度和审核草稿。' : visible.length ? '选择任务查看详情' : '此状态下暂无任务')}</p>}
      </article>
    </div>
  </section>
}
