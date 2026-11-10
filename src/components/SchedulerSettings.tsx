import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { DEFAULT_SCHEDULER, rescheduleProjection, reviewTrainingSample, validateConfig } from '../lib/fsrs'
import { loadSchedulerConfig, loadStudyData, rescheduleAll, saveSchedulerConfig } from '../lib/storage'
import { addDays, todayKey } from '../lib/date'
import type { OptimizationResult, SchedulerConfig, StudyData } from '../types'
import { localizedMessage, t } from '../lib/i18n'

export interface SchedulerSettingsHandle { save: () => Promise<boolean> }
export const SchedulerSettings = forwardRef<SchedulerSettingsHandle, {onDirty:(dirty:boolean)=>void}>(function SchedulerSettings({onDirty}, ref) {
  const [config,setConfig]=useState<SchedulerConfig>(structuredClone(DEFAULT_SCHEDULER))
  const [baseline,setBaseline]=useState(config)
  const [data,setData]=useState<StudyData|null>(null)
  const [learning,setLearning]=useState('1 10'),[relearning,setRelearning]=useState('10')
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0)
  const [message,setMessage]=useState(''),[error,setError]=useState('')
  const [result,setResult]=useState<OptimizationResult|null>(null),[confirm,setConfirm]=useState(false)
  const [forecastOpen, setForecastOpen] = useState(false)
  const confirmDialog = useRef<HTMLDialogElement>(null)
  const worker=useRef<Worker|null>(null)
  async function reload() {
    const [c,d]=await Promise.all([loadSchedulerConfig(),loadStudyData()])
    setConfig(c);setBaseline(c);setLearning(c.learningSteps.join(' '));setRelearning(c.relearningSteps.join(' '));setData(d)
  }
  useEffect(()=>{void reload().catch(e=>setError(String(e)));return()=>worker.current?.terminate()},[])
  useEffect(() => {
    if (!confirm) return
    const dialog = confirmDialog.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [confirm])
  const states=useMemo(()=>Object.values(data?.progress??{}).filter(s=>!data?.controls[s.cardId]?.suspended),[data])
  const projection=useMemo(()=>forecastOpen ? rescheduleProjection(states,data?.reviews??[],config) : [],[states,data,config,forecastOpen])
  const end=addDays(todayKey(),7)
  const before=states.filter(s=>s.lastReviewedAt!=null&&s.learningDue==null&&s.due<=end).length
  const after=projection.filter(s=>s.due<=end).length
  const training = useMemo(() => reviewTrainingSample(data?.reviews ?? []), [data])
  const dirty=JSON.stringify(config)!==JSON.stringify(baseline)||learning!==baseline.learningSteps.join(' ')||relearning!==baseline.relearningSteps.join(' ')
  const retention = Math.round(config.retention * 100)
  const savedRetention = Math.round(baseline.retention * 100)
  useEffect(()=>{onDirty(dirty)},[dirty,onDirty])
  useImperativeHandle(ref,()=>({save:()=>dirty?save():Promise.resolve(true)}))
  async function save(candidate?:SchedulerConfig):Promise<boolean> {
    setBusy(true);setError('');setMessage('')
    try {
      const next=validateConfig({...candidate??config,id:crypto.randomUUID(),learningSteps:learning.trim().split(/[\s,，]+/).map(Number),relearningSteps:relearning.trim().split(/[\s,，]+/).map(Number)})
      await saveSchedulerConfig(next,baseline.id);await reload();setResult(null);setMessage(t('已应用，下一次评分开始使用；现有到期日保持不变。'));return true
    }catch(e){setError(String(e));return false}finally{setBusy(false)}
  }
  function optimize() {
    setBusy(true);setProgress(0);setError('');setResult(null)
    const w=new Worker(new URL('../lib/fsrs.worker.ts',import.meta.url),{type:'module'});worker.current=w
    w.onmessage=({data:reply})=>{
      if(reply.progress!=null)setProgress(reply.progress)
      else {w.terminate();worker.current=null;setBusy(false);if(reply.error)setError(reply.error);else setResult(reply.result)}
    }
    w.onerror=e=>{setError(e.message);w.terminate();worker.current=null;setBusy(false)}
    w.postMessage({history:data?.reviews??[],config:baseline})
  }
  async function reschedule() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await rescheduleAll(baseline.id)
      await reload()
      setMessage(t('已备份并重新安排'))
    } catch (reason) {
      setError(String(reason))
    } finally {
      setConfirm(false)
      setBusy(false)
    }
  }
  return <section id="settings-smart-review" className="app-surface settings-section fsrs-settings" aria-labelledby="smart-review-title">
    <div className="settings-heading fsrs-heading">
      <h3 id="smart-review-title" className="section-title">{t('智能复习')}</h3>
      <span className="fsrs-chip">FSRS-6 · {baseline.optimizedAt ? t('个人参数') : t('默认参数')}</span>
    </div>
    <p className="section-copy">{t('每次评分后，系统会根据你记得有多牢，决定这张卡片下次何时出现。')}</p>
    {error && <p role="alert" className="text-red-600">{localizedMessage(error)}</p>}
    {message && <p role="status" className="status-success">{message}</p>}
    <fieldset className="fsrs-retention" disabled={busy || !data}>
      <div className="fsrs-retention-control">
        <div className="fsrs-retention-heading">
          <label htmlFor="fsrs-retention">{t('目标记忆率')}</label>
          <output htmlFor="fsrs-retention">{retention}%</output>
        </div>
        <p className="section-copy" id="fsrs-retention-help">{t('目标是在卡片下次到期时，每 100 张能想起约 {0} 张。', retention)}</p>
        <input id="fsrs-retention" type="range" min="70" max="97" step="1"
          aria-describedby="fsrs-retention-help fsrs-retention-scale fsrs-retention-timing"
          aria-valuetext={`${retention}%`}
          value={retention}
          onChange={event => setConfig({ ...config, retention: Number(event.target.value) / 100 })} />
        <div className="fsrs-retention-scale" id="fsrs-retention-scale"><span>{t('间隔更长 · 复习较少')}</span><span>{t('间隔更短 · 复习较多')}</span></div>
        <div className="fsrs-retention-footer">
          <p className="section-copy">{retention !== savedRetention ? t('已保存的目标为 {0}%。', savedRetention) : t('默认目标为 90%。')}</p>
          {config.retention !== DEFAULT_SCHEDULER.retention && <button className="btn-ghost" onClick={() => setConfig({ ...config, retention: DEFAULT_SCHEDULER.retention })}>{t('恢复到 90%')}</button>}
        </div>
      </div>
      <div className="fsrs-timing">
        <strong>{t('何时生效')}</strong>
        <p className="section-copy" id="fsrs-retention-timing">{t('保存后，每张卡片在下次评分时使用新设置。若要更新已排好的日期，请使用下方的「重新安排已学卡片」。')}</p>
      </div>
    </fieldset>
    <div className="fsrs-advanced">
      <h4>{t('高级选项')}</h4>
      <details>
        <summary><span><strong>{t('学习步骤与间隔')}</strong><small>{t('调整新卡或忘记的卡片多久后再出现。')}</small></span></summary>
        <fieldset className="fsrs-option-body" disabled={busy || !data}>
          <div className="fsrs-fields">
            <div>
              <label htmlFor="fsrs-learning-steps">{t('新卡步骤（分钟）')}</label>
              <input id="fsrs-learning-steps" aria-describedby="fsrs-learning-help" className="app-field" value={learning} onChange={event => setLearning(event.target.value)} placeholder="1 10" />
              <small id="fsrs-learning-help">{t('例如 1 10。新卡点「重来」后 1 分钟再出现，点「良好」可进入 10 分钟的下一步。')}</small>
            </div>
            <div>
              <label htmlFor="fsrs-relearning-steps">{t('重学步骤（分钟）')}</label>
              <input id="fsrs-relearning-steps" aria-describedby="fsrs-relearning-help" className="app-field" value={relearning} onChange={event => setRelearning(event.target.value)} placeholder="10" />
              <small id="fsrs-relearning-help">{t('已学卡片点「重来」后，先按这些分钟数重新练习。')}</small>
            </div>
            <div>
              <label htmlFor="fsrs-maximum-interval">{t('最大间隔（天）')}</label>
              <input id="fsrs-maximum-interval" aria-describedby="fsrs-interval-help" className="app-field" type="number" min="1" max="36500" value={config.maximumInterval}
                onChange={event => setConfig({ ...config, maximumInterval: Number(event.target.value) })} />
              <small id="fsrs-interval-help">{t('两次长期复习最多间隔多少天。')}</small>
            </div>
          </div>
          <p>{t('用空格分隔递增的分钟数。困难表示费力想起；忘记请选重来。')}</p>
          <button className="btn-secondary" onClick={() => {
            setConfig(structuredClone(DEFAULT_SCHEDULER))
            setLearning(DEFAULT_SCHEDULER.learningSteps.join(' '))
            setRelearning(DEFAULT_SCHEDULER.relearningSteps.join(' '))
            setResult(null)
          }}>{t('重置所有智能复习设置')}</button>
        </fieldset>
      </details>
      <details className="fsrs-personal">
        <summary><span><strong>{t('根据我的记录优化')}</strong><small>{t('用自己的复习记录测试更适合你的排程模型。')}</small></span></summary>
        <div className="fsrs-option-body">
          <p>{t('在本机训练，再用较晚的复习记录检验预测是否更准。结果更好时，你可以选择应用。')}</p>
          {data && <dl className="fsrs-counts">
            <div><dt>{t('跨日复习')}</dt><dd>{training.samples}</dd></div>
            <div><dt>{t('忘记')}</dt><dd>{training.forgotten}</dd></div>
            <div><dt>{t('记住')}</dt><dd>{training.recalled}</dd></div>
          </dl>}
          {data && training.reason && <p>{localizedMessage(training.reason)}</p>}
          {dirty && <p>{t('请先保存复习设置，再测试个人模型。')}</p>}
          <button className="btn-secondary" disabled={busy || !data || !!training.reason || dirty} onClick={optimize}>{t('测试个人模型')}</button>
          {worker.current && <div role="status">
            <progress aria-label={t('优化个人参数')} value={progress} max="1" />
            <span>{Math.round(progress * 100)}%</span>
            <button className="study-quiet" onClick={() => {
              worker.current?.terminate()
              worker.current = null
              setBusy(false)
            }}>{t('取消')}</button>
          </div>}
          {result && <div className="fsrs-result" role="status">
            <strong>{t(result.accepted ? '找到更适合你的参数' : '当前参数表现更稳，继续使用')}</strong>
            <p>{t('验证记录 {0} 次 · 预测误差 {1} → {2}（越低越好）', result.validation, result.baselineLoss.toFixed(4), result.candidateLoss.toFixed(4))}</p>
            {result.accepted && <button disabled={busy || dirty} className="btn-primary" onClick={() => void save(result.config)}>{t('应用优化结果')}</button>}
          </div>}
        </div>
      </details>
      <details onToggle={event => setForecastOpen(event.currentTarget.open)}>
        <summary><span><strong>{t('重新安排已学卡片')}</strong><small>{t('预览未来 7 天的变化，再决定是否更新已有到期日。')}</small></span></summary>
        <div className="fsrs-option-body">
          <p>{t('确认后会先自动备份，再更新已学卡片的到期日。暂停卡片和仍在学习步骤中的卡片会跳过。')}</p>
          {data && forecastOpen && (projection.length ? <div className="fsrs-forecast">
            <strong>{t('未来 7 天到期（含逾期）')}</strong>
            <dl className="fsrs-counts">
              <div><dt>{t('现有安排')}</dt><dd>{t('共 {0} 张卡片', before)}</dd></div>
              <div><dt>{t('按当前设置重排后')}</dt><dd>{t('共 {0} 张卡片', after)}</dd></div>
            </dl>
            <p>{t('仅估算每张卡片的下一次到期。')}</p>
          </div> : <p>{t('目前没有可重新安排的已学卡片。')}</p>)}
          {dirty && <p>{t('请先保存设置，再重新安排。')}</p>}
          <button className="btn-secondary" disabled={busy || dirty || !projection.length} onClick={() => setConfirm(true)}>{t('预览并重新安排')}</button>
        </div>
      </details>
    </div>
    <dialog ref={confirmDialog} className="deck-dialog" aria-labelledby="fsrs-confirm-title" onCancel={event => { event.preventDefault(); if (!busy) setConfirm(false) }}>
      <header><h2 id="fsrs-confirm-title">{t('重新安排已学卡片')}</h2></header>
      <p>{t('将更新 {0} 张卡片，未来 7 天到期量由 {1} 张变为 {2} 张。', projection.length, before, after)}</p>
      <footer>
        <button className="btn-secondary" disabled={busy} onClick={() => setConfirm(false)}>{t('取消')}</button>
        <button className="btn-primary" disabled={busy} onClick={() => void reschedule()}>{t('备份并重新安排')}</button>
      </footer>
    </dialog>
  </section>
})
