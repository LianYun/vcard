import { createPortal } from 'react-dom'
import { currentLanguage, localizedMessage, t } from '../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { authorizeCloudSync, loadCloudStatus, type CloudStatus } from '../lib/storage'
import { IDLE_POLL_MS, observeCloudSyncStatus } from '../lib/cloudSyncRefresh'

export function CloudSyncStatus({ onChange, visible, compactTarget }: { onChange: () => void; visible: boolean; compactTarget?: HTMLElement | null }) {
  const [status, setStatus] = useState<CloudStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const action = useRef(0)
  const inFlight = useRef(false)
  const [actionError, setActionError] = useState('')
  const [manualSyncAt, setManualSyncAt] = useState(0)
  const [cancelled, setCancelled] = useState(false)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  useEffect(() => {
    setContainer(visible ? document.getElementById('settings-cloud-status') : null)
  }, [visible])
  const revision = useRef<string>()

  function applyStatus(next: CloudStatus | null): number {
    if (!next) return IDLE_POLL_MS
    setStatus(next)
    if (!next.enabled || next.needsAuthorization) setManualSyncAt(0)
    const decision = observeCloudSyncStatus(revision.current, next)
    revision.current = decision.nextRevision
    if (decision.shouldRefresh) {
      onChange()
      window.dispatchEvent(new Event('vibe-library-changed'))
    }
    return decision.pollDelayMs
  }

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const generation = action.current
      let nextDelay = IDLE_POLL_MS
      try {
        const next = await loadCloudStatus()
        if (stopped || !next) return
        if (!inFlight.current && generation === action.current) {
          nextDelay = applyStatus(next)
          setError(null)
        }
      } catch (err) { if (!stopped && !inFlight.current && generation === action.current) setError(String(err)) }
      if (!stopped) timer = setTimeout(poll, nextDelay)
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [onChange])

  async function check(authorize = false) {
    if (inFlight.current) return
    inFlight.current = true
    action.current++
    setChecking(true)
    setError(null)
    setActionError('')
    setCancelled(false)
    setManualSyncAt(0)
    try {
      const next = await (authorize ? authorizeCloudSync() : loadCloudStatus(true))
      applyStatus(next)
      setCancelled(authorize && !next)
      if (next?.lastSyncAt && next.enabled && !next.needsAuthorization && !next.message.startsWith('同步未完成')) {
        setManualSyncAt(next.lastSyncAt)
      }
    } catch (err) { setActionError(String(err)) }
    finally {
      action.current++
      inFlight.current = false
      setChecking(false)
    }
  }
  const busy = checking || Boolean(status?.syncing)
  const failed = Boolean(error || actionError || status?.message.startsWith('同步未完成'))
  const summary = busy ? t('正在同步…') : localizedMessage(actionError || error || status?.message || t('本地存储'))
  return <>
    {compactTarget && createPortal(<span className="workspace-sync-summary" title={summary}><span className={`workspace-status-dot${failed || (status?.enabled && status.needsAuthorization) ? ' has-error' : ''}`} aria-hidden="true"/>{summary}</span>, compactTarget)}
    {visible && container && (status || error || actionError || checking) && createPortal(<aside className="app-surface settings-section" aria-labelledby="cloud-sync-heading">
    <div className="settings-heading"><h3 id="cloud-sync-heading" className="section-title">{t('同步状态')}</h3></div>
    <p className={`section-copy break-words${failed ? ' text-red-600' : ''}`} role="status" aria-live="polite">{cancelled && status?.needsAuthorization ? t('已取消授权，请重新选择同步目录。') : summary}</p>
    {status?.enabled && !!status.lastSyncAt && <p className="section-copy" role="status">{t(manualSyncAt ? '手动同步已完成 · {0}' : '最近一次本机同步完成于 {0}', new Date(manualSyncAt || status.lastSyncAt).toLocaleTimeString(currentLanguage()))}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" className="btn-secondary min-h-11" onClick={() => void check(Boolean(status?.needsAuthorization))} disabled={checking || status?.enabled === false}>
        {checking ? t("正在同步…") : t(status?.enabled && status.needsAuthorization ? "重新授权同步目录" : "立即同步")}
      </button>
    </div>
  </aside>, container)}
  </>
}
