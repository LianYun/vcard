import type { CloudStatus } from './storage'

export const SYNCING_POLL_MS = 600
export const IDLE_POLL_MS = 5000

export interface CloudRefreshDecision {
  nextRevision: string | undefined
  shouldRefresh: boolean
  pollDelayMs: number
}

export function observeCloudSyncStatus(
  previousRevision: string | undefined,
  next: CloudStatus,
): CloudRefreshDecision {
  const observed = JSON.stringify([next.syncRevision ?? next.revision, next.providerRevision])
  const pollDelayMs = next.syncing ? SYNCING_POLL_MS : IDLE_POLL_MS

  // Wait until background sync finishes before triggering a whole-app refresh.
  if (next.syncing) {
    return {
      nextRevision: previousRevision ?? observed,
      shouldRefresh: false,
      pollDelayMs,
    }
  }

  // First settled observation: if background sync already imported cloud changes
  // before the initial status poll returned, refresh once so the UI does not
  // keep a stale pre-sync local snapshot.
  if (previousRevision === undefined) {
    return {
      nextRevision: observed,
      shouldRefresh: (next.syncRevision ?? 0) > 0,
      pollDelayMs,
    }
  }

  return {
    nextRevision: observed,
    shouldRefresh: observed !== previousRevision,
    pollDelayMs,
  }
}
