import type { ImageGenConfig } from '../types'
import { candidates, emptyProviders, type ProviderDraft } from './providers'

export interface ImageSettings extends ImageGenConfig {
  imageProviders?: ProviderDraft
}

export function imageDraft(config: ImageSettings): ProviderDraft {
  if (config.imageProviders) return config.imageProviders
  const draft = emptyProviders()
  if (config.baseURL || config.model || config.apiKey) {
    draft.providers.push({ id: 'legacy-image', kind: 'api', name: 'Image API', enabled: true, baseURL: config.baseURL })
    draft.models.push({ id: 'legacy-image-model', providerId: 'legacy-image', model: config.model, supportsImages: false })
    draft.order.push('legacy-image-model')
    draft.keys['legacy-image'] = config.apiKey
  }
  return draft
}

export function imageSettings(draft: ProviderDraft): ImageSettings {
  const active = candidates(draft)[0]
  return { imageProviders: draft, baseURL: active?.baseURL.trim() ?? '', apiKey: active?.apiKey.trim() ?? '', model: active?.model.trim() ?? '' }
}

export function selectedImageModel(draft: ProviderDraft): Pick<ImageGenConfig, 'baseURL' | 'model'> {
  for (const id of draft.order) {
    const model = draft.models.find(m => m.id === id)
    const provider = draft.providers.find(p => p.id === model?.providerId)
    if (provider?.kind === 'api' && provider.enabled && provider.baseURL.trim() && model?.model.trim()) {
      return { baseURL: provider.baseURL.trim(), model: model.model.trim() }
    }
  }
  return { baseURL: '', model: '' }
}
