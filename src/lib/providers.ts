import type { LLMConfig } from '../types'

export interface Provider {
  id: string
  name: string
  kind: 'api' | 'chatgpt'
  enabled: boolean
  baseURL: string
}
export interface ProviderModel {
  id: string
  providerId: string
  displayName?: string
  model: string
  supportsImages: boolean
}
export interface ProviderConfigV2 {
  version: 2
  providers: Provider[]
  models: ProviderModel[]
  order: string[]
}
export interface ProviderDraft extends ProviderConfigV2 {
  keys: Record<string, string>
}
export interface Candidate extends LLMConfig {
  providerId: string
  id: string
  name: string
  kind: Provider['kind']
}
export interface Route {
  candidates: Candidate[]
  supportsImages: boolean
  onAttempt?: (candidate: Candidate, error?: string) => void
}
export type ModelConfig = Route | LLMConfig
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
export function candidates(draft: ProviderDraft): Candidate[] {
  return [...new Set(draft.order)].flatMap((id) => {
    const m = draft.models.find((model) => model.id === id)
    const p = draft.providers.find((provider) => provider.id === m?.providerId)
    if (!m || !p?.enabled || !m.model.trim()) return []
    const apiKey = draft.keys[p.id] ?? ''
    if (p.kind === 'chatgpt' ? !isDesktop : !apiKey || !p.baseURL) return []
    return [{ ...m, kind: p.kind, name: p.name, baseURL: p.baseURL, apiKey }]
  })
}
export const emptyProviders = (): ProviderDraft => ({
  version: 2,
  providers: [],
  models: [],
  order: [],
  keys: {},
})
