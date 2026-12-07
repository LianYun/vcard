import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { DEFAULT_SCHEDULER, rescheduleProjection, reviewTrainingSample, validateConfig } from '../lib/fsrs'
import { loadSchedulerConfig, loadStudyData, rescheduleAll, saveSchedulerConfig } from '../lib/storage'
import { addDays, todayKey } from '../lib/date'
import type { OptimizationResult, SchedulerConfig, StudyData } from '../types'
import { localizedMessage, t } from '../lib/i18n'
import './SchedulerSettings.css'

export interface SchedulerSettingsHandle { save: () => Promise<boolean> }

const MIN_OPTIMIZE_SAMPLES = 200
const MIN_OPTIMIZE_FORGOTTEN = 20
const MIN_OPTIMIZE_RECALLED = 20

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

function parseStepsInput(raw: string): number[] | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const values = trimmed.split(/[\s,，]+/).map(Number)
  if (!values.length || values.length > 4) return null
  for (let i = 0; i < values.length; i++) {
    const value = values[i]
    if (!Number.isFinite(value) || value < 0.1 || value >= 1440) return null
    if (i > 0 && value <= values[i - 1]) return null
  }
  return values
}

function buildDraftConfig(
  config: SchedulerConfig,
  learningInput: string,
  relearningInput: string,
  maxIntervalInput: string,
): { config: SchedulerConfig | null; error: string } {
  const learningSteps = parseStepsInput(learningInput)
  if (!learningSteps) {
    return { config: null, error: '新卡步骤格式无效：请填写 1 至 4 个递增分钟数（0.1–1439），用空格分隔。' }
  }
  const relearningSteps = parseStepsInput(relearningInput)
  if (!relearningSteps) {
    return { config: null, error: '重学步骤格式无效：请填写 1 至 4 个递增分钟数（0.1–1439），用空格分隔。' }
  }
  const maxText = maxIntervalInput.trim()
  const maximumInterval = /^\d+$/.test(maxText) ? Number(maxText) : NaN
  if (!Number.isInteger(maximumInterval) || maximumInterval < 1 || maximumInterval > 36500) {
    return { config: null, error: '最大间隔必须是 1 到 36500 之间的整数。' }
  }
  try {
    return {
      config: validateConfig({ ...config, learningSteps, relearningSteps, maximumInterval }),
      error: '',
    }
  } catch (reason) {
    return { config: null, error: errorText(reason) }
  }
}

function formatDateLabel(timestamp: number): string {
  return todayKey(new Date(timestamp))
}

function sameWeights(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

export const SchedulerSettings = forwardRef<SchedulerSettingsHandle, { onDirty: (dirty: boolean) => void }>(
  function SchedulerSettings({ onDirty }, ref) {
    const [config, setConfig] = useState<SchedulerConfig>(() => structuredClone(DEFAULT_SCHEDULER))
    const [baseline, setBaseline] = useState<SchedulerConfig>(config)
    const [data, setData] = useState<StudyData | null>(null)
    const [learningInput, setLearningInput] = useState(DEFAULT_SCHEDULER.learningSteps.join(' '))
    const [relearningInput, setRelearningInput] = useState(DEFAULT_SCHEDULER.relearningSteps.join(' '))
    const [maxIntervalInput, setMaxIntervalInput] = useState(String(DEFAULT_SCHEDULER.maximumInterval))
    const [saving, setSaving] = useState(false)
    const [optimizing, setOptimizing] = useState(false)
    const [rescheduling, setRescheduling] = useState(false)
    const [progress, setProgress] = useState(0)
    const [message, setMessage] = useState('')
    const [error, setError] = useState('')
    const [optimizeError, setOptimizeError] = useState('')
    const [result, setResult] = useState<OptimizationResult | null>(null)
    const [advancedOpen, setAdvancedOpen] = useState(false)
    const [confirmOpen, setConfirmOpen] = useState(false)
    const confirmDialog = useRef<HTMLDialogElement>(null)
    const workerRef = useRef<Worker | null>(null)
    const dirtyRef = useRef(false)
    const busyRef = useRef(false)

    const busy = saving || optimizing || rescheduling
    busyRef.current = busy

    async function reload(preserveConfig = false) {
      const [nextConfig, studyData] = await Promise.all([loadSchedulerConfig(), loadStudyData()])
      setData(studyData)
      if (!preserveConfig) {
        setConfig(nextConfig)
        setBaseline(nextConfig)
        setLearningInput(nextConfig.learningSteps.join(' '))
        setRelearningInput(nextConfig.relearningSteps.join(' '))
        setMaxIntervalInput(String(nextConfig.maximumInterval))
      }
    }

    useEffect(() => {
      let stopped = false
      void reload().catch(reason => {
        if (!stopped) setError(errorText(reason))
      })
      const onLibraryChanged = () => {
        if (busyRef.current) return
        void reload(dirtyRef.current).catch(reason => {
          if (!stopped) setError(errorText(reason))
        })
      }
      window.addEventListener('vibe-library-changed', onLibraryChanged)
      return () => {
        stopped = true
        window.removeEventListener('vibe-library-changed', onLibraryChanged)
        workerRef.current?.terminate()
        workerRef.current = null
      }
    }, [])

    useEffect(() => {
      if (!confirmOpen) return
      const dialog = confirmDialog.current
      dialog?.showModal()
      return () => dialog?.close()
    }, [confirmOpen])

    const dirty =
      config.retention !== baseline.retention ||
      learningInput !== baseline.learningSteps.join(' ') ||
      relearningInput !== baseline.relearningSteps.join(' ') ||
      maxIntervalInput !== String(baseline.maximumInterval) ||
      !sameWeights(config.weights, baseline.weights) ||
      config.optimizedAt !== baseline.optimizedAt
    dirtyRef.current = dirty

    const isDefault =
      config.retention === DEFAULT_SCHEDULER.retention &&
      learningInput.trim() === DEFAULT_SCHEDULER.learningSteps.join(' ') &&
      relearningInput.trim() === DEFAULT_SCHEDULER.relearningSteps.join(' ') &&
      maxIntervalInput.trim() === String(DEFAULT_SCHEDULER.maximumInterval) &&
      !config.optimizedAt &&
      sameWeights(config.weights, DEFAULT_SCHEDULER.weights)

    const draft = useMemo(
      () => buildDraftConfig(config, learningInput, relearningInput, maxIntervalInput),
      [config, learningInput, relearningInput, maxIntervalInput],
    )

    const states = useMemo(
      () => Object.values(data?.progress ?? {}).filter(state => !data?.controls[state.cardId]?.suspended),
      [data],
    )
    const projection = useMemo(
      () => (advancedOpen && data ? rescheduleProjection(states, data.reviews, draft.config ?? baseline) : []),
      [advancedOpen, data, states, draft.config, baseline],
    )
    const end = addDays(todayKey(), 7)
    const before = states.filter(state => state.lastReviewedAt != null && state.learningDue == null && state.due <= end).length
    const after = projection.filter(state => state.due <= end).length
    const delta = after - before
    const training = useMemo(() => reviewTrainingSample(data?.reviews ?? []), [data])
    const retention = Math.round(config.retention * 100)
    const savedRetention = Math.round(baseline.retention * 100)

    useEffect(() => {
      onDirty(dirty)
    }, [dirty, onDirty])

    async function save(): Promise<boolean> {
      if (!dirty) return true
      if (!draft.config) {
        setError(draft.error)
        setAdvancedOpen(true)
        return false
      }
      setSaving(true)
      setError('')
      setMessage('')
      try {
        const next: SchedulerConfig = { ...draft.config, id: crypto.randomUUID() }
        await saveSchedulerConfig(next, baseline.id)
        await reload()
        setResult(null)
        setMessage(t('已保存智能复习设置；新设置从下次评分开始生效，现有到期日保持不变。'))
        return true
      } catch (reason) {
        setError(errorText(reason))
        return false
      } finally {
        setSaving(false)
      }
    }

    useImperativeHandle(ref, () => ({ save }))

    function optimize() {
      if (busy || !data || !!training.reason || dirty) return
      setOptimizing(true)
      setProgress(0)
      setError('')
      setOptimizeError('')
      setMessage('')
      setResult(null)
      const worker = new Worker(new URL('../lib/fsrs.worker.ts', import.meta.url), { type: 'module' })
      workerRef.current = worker
      worker.onmessage = ({ data: reply }) => {
        if (reply.progress != null) {
          setProgress(reply.progress)
          return
        }
        worker.terminate()
        workerRef.current = null
        setOptimizing(false)
        if (reply.error) {
          setOptimizeError(String(reply.error))
        } else {
          setResult(reply.result)
        }
      }
      worker.onerror = event => {
        setOptimizeError(event.message || t('优化过程出现异常，请稍后重试'))
        worker.terminate()
        workerRef.current = null
        setOptimizing(false)
      }
      worker.postMessage({ history: data.reviews, config: baseline })
    }

    function cancelOptimize() {
      workerRef.current?.terminate()
      workerRef.current = null
      setOptimizing(false)
    }

    async function applyOptimization(candidate: SchedulerConfig) {
      if (busy || dirty) return
      setSaving(true)
      setError('')
      setOptimizeError('')
      setMessage('')
      try {
        const next: SchedulerConfig = validateConfig({
          ...baseline,
          id: crypto.randomUUID(),
          weights: [...candidate.weights],
          optimizedAt: candidate.optimizedAt,
        })
        await saveSchedulerConfig(next, baseline.id)
        await reload()
        setResult(null)
        setMessage(t('已应用个人记忆参数；从下次评分开始生效，现有到期日保持不变。'))
      } catch (reason) {
        setOptimizeError(errorText(reason))
      } finally {
        setSaving(false)
      }
    }

    async function reschedule() {
      setRescheduling(true)
      setError('')
      setMessage('')
      try {
        await rescheduleAll(baseline.id)
        await reload()
        setMessage(t('已自动备份并重新安排已学卡片的到期日。'))
      } catch (reason) {
        setError(errorText(reason))
      } finally {
        setConfirmOpen(false)
        setRescheduling(false)
      }
    }

    function revertToDefaultWeights() {
      setError('')
      setOptimizeError('')
      setResult(null)
      setConfig(current => ({
        ...current,
        weights: [...DEFAULT_SCHEDULER.weights],
        optimizedAt: undefined,
      }))
    }

    function resetAllToDefaults() {
      setError('')
      setOptimizeError('')
      setMessage('')
      setResult(null)
      setConfig(structuredClone(DEFAULT_SCHEDULER))
      setLearningInput(DEFAULT_SCHEDULER.learningSteps.join(' '))
      setRelearningInput(DEFAULT_SCHEDULER.relearningSteps.join(' '))
      setMaxIntervalInput(String(DEFAULT_SCHEDULER.maximumInterval))
    }

    return (
      <section id="settings-smart-review" className="app-surface settings-section fsrs-settings" aria-labelledby="smart-review-title">
        <div className="settings-heading fsrs-heading">
          <h3 id="smart-review-title" className="section-title">{t('智能复习')}</h3>
          <span className={`fsrs-chip ${baseline.optimizedAt ? 'is-personal' : ''}`}>
            FSRS-6 · {baseline.optimizedAt ? t('个人参数') : t('默认参数')}
          </span>
        </div>
        <p className="section-copy">{t('每次评分后，系统会根据你的记忆牢固度，自动计算这张卡片下次何时出现。')}</p>

        {error && <p role="alert" className="fsrs-banner is-error">{localizedMessage(error)}</p>}
        {message && <p role="status" className="fsrs-banner is-success">{message}</p>}

        <fieldset className="fsrs-retention" disabled={busy || !data}>
          <div className="fsrs-retention-control">
            <div className="fsrs-retention-heading">
              <label htmlFor="fsrs-retention">{t('目标记忆率')}</label>
              <output htmlFor="fsrs-retention">{retention}%</output>
            </div>
            <p className="section-copy" id="fsrs-retention-help">
              {t('希望卡片下次到期时，每 100 张大约能想起 {0} 张。', retention)}
            </p>
            <input
              id="fsrs-retention"
              type="range"
              min="70"
              max="97"
              step="1"
              aria-describedby="fsrs-retention-help fsrs-retention-scale fsrs-retention-timing"
              aria-valuetext={`${retention}%`}
              value={retention}
              onChange={event => setConfig(current => ({ ...current, retention: Number(event.target.value) / 100 }))}
            />
            <div className="fsrs-retention-scale" id="fsrs-retention-scale">
              <span>{t('间隔更长 · 复习较少')}</span>
              <span>{t('间隔更短 · 复习较多')}</span>
            </div>
            <div className="fsrs-retention-footer">
              <p className="section-copy">
                {retention !== savedRetention ? t('已保存的目标为 {0}%。', savedRetention) : t('默认目标为 90%。')}
              </p>
              {config.retention !== DEFAULT_SCHEDULER.retention && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setConfig(current => ({ ...current, retention: DEFAULT_SCHEDULER.retention }))}
                >
                  {t('恢复到 90%')}
                </button>
              )}
            </div>
          </div>
          <div className="fsrs-timing">
            <strong>{t('何时生效')}</strong>
            <p className="section-copy" id="fsrs-retention-timing">
              {t('保存后，每张卡片在下次评分时按新设置排程，已排好的到期日保持不变。如需立即更新所有已学卡片的到期日，可展开下方「高级选项」。')}
            </p>
          </div>
        </fieldset>

        <details
          className="fsrs-advanced-panel"
          open={advancedOpen}
          onToggle={event => setAdvancedOpen(event.currentTarget.open)}
        >
          <summary>
            <span>
              <strong>{t('高级选项')}</strong>
              <small>{t('学习步骤与最大间隔 · 根据记录优化参数 · 重新安排已学卡片')}</small>
            </span>
          </summary>

          <div className="fsrs-advanced-body">
            <fieldset className="fsrs-subsection" disabled={busy || !data}>
              <div className="fsrs-subsection-head">
                <h4>{t('学习步骤与间隔')}</h4>
              </div>
              <p>{t('调整新卡与忘记卡片在当天重练的分钟间隔，以及长期复习的最长天数。')}</p>
              <div className="fsrs-fields">
                <div>
                  <label htmlFor="fsrs-learning-steps">{t('新卡步骤（分钟）')}</label>
                  <input
                    id="fsrs-learning-steps"
                    aria-describedby="fsrs-learning-help"
                    className="app-field"
                    value={learningInput}
                    onChange={event => setLearningInput(event.target.value)}
                    placeholder="1 10"
                  />
                  <small id="fsrs-learning-help">
                    {t('例如 1 10。新卡点「重来」后 1 分钟再出现，点「良好」可进入 10 分钟的下一步。')}
                  </small>
                </div>
                <div>
                  <label htmlFor="fsrs-relearning-steps">{t('重学步骤（分钟）')}</label>
                  <input
                    id="fsrs-relearning-steps"
                    aria-describedby="fsrs-relearning-help"
                    className="app-field"
                    value={relearningInput}
                    onChange={event => setRelearningInput(event.target.value)}
                    placeholder="10"
                  />
                  <small id="fsrs-relearning-help">{t('已学卡片点「重来」后，先按这些分钟数重新练习。')}</small>
                </div>
                <div>
                  <label htmlFor="fsrs-maximum-interval">{t('最大间隔（天）')}</label>
                  <input
                    id="fsrs-maximum-interval"
                    aria-describedby="fsrs-interval-help"
                    className="app-field"
                    type="number"
                    min="1"
                    max="36500"
                    value={maxIntervalInput}
                    onChange={event => setMaxIntervalInput(event.target.value)}
                  />
                  <small id="fsrs-interval-help">{t('两次长期复习最多间隔多少天。')}</small>
                </div>
              </div>
              <p>{t('用空格分隔递增的分钟数。困难表示费力想起；忘记请选重来。')}</p>
              {dirty && draft.error && (
                <p role="alert" className="fsrs-banner is-error">{localizedMessage(draft.error)}</p>
              )}
            </fieldset>

            <section className="fsrs-subsection" aria-labelledby="fsrs-optimize-heading">
              <div className="fsrs-subsection-head">
                <h4 id="fsrs-optimize-heading">{t('根据复习记录优化参数')}</h4>
                <span className={`fsrs-chip ${baseline.optimizedAt ? 'is-personal' : ''}`}>
                  {baseline.optimizedAt
                    ? t('当前：个人参数（{0}）', formatDateLabel(baseline.optimizedAt))
                    : t('当前：默认参数')}
                </span>
              </div>
              <p>{t('默认算法使用通用记忆曲线。积累足够多的复习记录后，可在本地分析你的遗忘规律并微调算法参数，让间隔估算更贴合个人记忆。')}</p>
              <p>{t('只优化算法参数，不会改动目标记忆率，也不会改变已有到期日。')}</p>

              {data && (
                <dl className="fsrs-counts">
                  <div>
                    <dt>{t('跨日复习')}</dt>
                    <dd className={training.samples >= MIN_OPTIMIZE_SAMPLES ? 'is-ready' : ''}>
                      {training.samples}
                      <span className="fsrs-target">/ {MIN_OPTIMIZE_SAMPLES}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>{t('忘记')}</dt>
                    <dd className={training.forgotten >= MIN_OPTIMIZE_FORGOTTEN ? 'is-ready' : ''}>
                      {training.forgotten}
                      <span className="fsrs-target">/ {MIN_OPTIMIZE_FORGOTTEN}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>{t('记住')}</dt>
                    <dd className={training.recalled >= MIN_OPTIMIZE_RECALLED ? 'is-ready' : ''}>
                      {training.recalled}
                      <span className="fsrs-target">/ {MIN_OPTIMIZE_RECALLED}</span>
                    </dd>
                  </div>
                </dl>
              )}

              {data && training.reason && <p>{localizedMessage(training.reason)}</p>}
              {dirty && <p>{t('请先点击页面底部「保存配置」，再开始优化参数。')}</p>}
              {optimizeError && <p role="alert" className="fsrs-banner is-error">{localizedMessage(optimizeError)}</p>}

              <div className="fsrs-actions">
                {optimizing ? (
                  <div className="fsrs-progress" role="status">
                    <progress aria-label={t('优化个人参数')} value={progress} max="1" />
                    <span>{Math.round(progress * 100)}%</span>
                    <button type="button" className="btn-ghost" onClick={cancelOptimize}>{t('取消')}</button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy || !data || !!training.reason || dirty}
                      onClick={optimize}
                    >
                      {t('开始分析并优化')}
                    </button>
                    {config.optimizedAt != null && (
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={busy}
                        onClick={revertToDefaultWeights}
                      >
                        {t('改回默认参数')}
                      </button>
                    )}
                  </>
                )}
              </div>

              {result && (
                <div className="fsrs-result" role="status">
                  <strong>{t(result.accepted ? '找到更贴合你的记忆参数' : '当前参数表现更稳，建议继续使用')}</strong>
                  <p>
                    {result.accepted
                      ? t('经 {0} 条较晚记录验证，预测误差从 {1} 降至 {2}（越低越准）。应用后立即保存，不改动已有到期日。', result.validation, result.baselineLoss.toFixed(4), result.candidateLoss.toFixed(4))
                      : t('经 {0} 条较晚记录验证，预测误差为 {1} → {2}，未达到明显提升门槛。', result.validation, result.baselineLoss.toFixed(4), result.candidateLoss.toFixed(4))}
                  </p>
                  {result.accepted && (
                    <div className="fsrs-actions">
                      <button
                        type="button"
                        disabled={busy || dirty}
                        className="btn-primary"
                        onClick={() => void applyOptimization(result.config)}
                      >
                        {t('应用个人参数')}
                      </button>
                      <button type="button" className="btn-ghost" disabled={busy} onClick={() => setResult(null)}>
                        {t('暂不应用')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className="fsrs-subsection" aria-labelledby="fsrs-reschedule-heading">
              <div className="fsrs-subsection-head">
                <h4 id="fsrs-reschedule-heading">{t('重新安排已学卡片')}</h4>
              </div>
              <p>{t('平时修改目标记忆率或优化参数后，只对卡片下次评分生效。只有当你希望把当前设置立即套用到所有已学卡片、重算它们现有到期日时，才需要执行此操作。')}</p>
              <p>{t('执行前会自动备份；暂停中和仍在短间隔学习步骤里的卡片会跳过。')}</p>

              {data && advancedOpen && (
                projection.length > 0 ? (
                  <div className="fsrs-forecast">
                    <strong>{t('重排影响预览（未来 7 天到期，含逾期）')}</strong>
                    <dl className="fsrs-counts">
                      <div>
                        <dt>{t('可重排卡片')}</dt>
                        <dd>{t('共 {0} 张卡片', projection.length)}</dd>
                      </div>
                      <div>
                        <dt>{t('未来 7 天现有到期')}</dt>
                        <dd>{t('共 {0} 张卡片', before)}</dd>
                      </div>
                      <div>
                        <dt>{t('重排后预计到期')}</dt>
                        <dd>
                          {t('共 {0} 张卡片', after)}
                          <span className="fsrs-delta">
                            {delta === 0 ? t('无变化') : delta > 0 ? `+${delta}` : String(delta)}
                          </span>
                        </dd>
                      </div>
                    </dl>
                    <p>{t('仅估算每张卡片的下一次到期日。')}</p>
                  </div>
                ) : (
                  <p>{t('目前没有可重新安排的已学卡片。')}</p>
                )
              )}

              {dirty && <p>{t('请先点击页面底部「保存配置」，再执行重新安排。')}</p>}

              <div className="fsrs-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy || dirty || !projection.length}
                  onClick={() => setConfirmOpen(true)}
                >
                  {t('重新安排已学卡片…')}
                </button>
              </div>
            </section>

            <div className="fsrs-advanced-footer">
              <p>{t('需要将目标记忆率、步骤、最大间隔与算法参数全部恢复为默认值？')}</p>
              <button
                type="button"
                className="btn-ghost"
                disabled={busy || isDefault}
                onClick={resetAllToDefaults}
              >
                {t('恢复全部默认设置')}
              </button>
            </div>
          </div>
        </details>

        <dialog
          ref={confirmDialog}
          className="deck-dialog"
          aria-labelledby="fsrs-confirm-title"
          onCancel={event => {
            event.preventDefault()
            if (!busy) setConfirmOpen(false)
          }}
        >
          <header>
            <h2 id="fsrs-confirm-title">{t('重新安排已学卡片')}</h2>
          </header>
          <p>{t('将按当前已保存的设置重新计算 {0} 张已学卡片的到期日，未来 7 天到期量（含逾期）预计由 {1} 张变为 {2} 张。执行前会自动创建备份。', projection.length, before, after)}</p>
          <footer>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>
              {t('取消')}
            </button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void reschedule()}>
              {t('备份并重新安排')}
            </button>
          </footer>
        </dialog>
      </section>
    )
  },
)
