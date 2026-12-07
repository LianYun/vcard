import { invoke } from '@tauri-apps/api/core'
import { apiFetch } from './android'
import type { ModelMessage } from './llm'
import type { Candidate, ModelConfig } from './providers'

class ModelFailure extends Error {
  constructor(
    message: string,
    readonly scope: 'model' | 'provider' | 'stop' = 'model',
    readonly cooldown = 0,
  ) {
    super(message)
  }
}
const rejectedKeys = new Map<string, { endpoint: string; key: string }>()
export function requiresAuthorization(c: Candidate) {
  const record = rejectedKeys.get(c.providerId)
  return record?.endpoint === c.baseURL && record.key === c.apiKey
}
export function resetAuthorization(providerId: string) {
  rejectedKeys.delete(providerId)
}
const cooldowns = new Map<string, number>()
export function cooling(id: string) {
  return (cooldowns.get(id) ?? 0) > Date.now()
}

async function complete(c: Candidate, messages: ModelMessage[], signal: AbortSignal, temperature: number) {
  if (c.kind === 'chatgpt') {
    const id = crypto.randomUUID()
    const cancel = () => {
      void invoke('chatgpt_cancel', { id }).catch(() => {})
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      return await invoke<string>('chatgpt_action', { action: 'generate', id, model: c.model, messages })
    } catch (e) {
      const reason = String(e)
      if (reason === 'policy') throw new ModelFailure('服务拒绝生成此内容', 'stop')
      if (reason === 'quota') throw new ModelFailure('ChatGPT 额度已用尽', 'provider', Date.now() + 60_000)
      if (reason === 'unauthorized' || reason === '请先登录 ChatGPT')
        throw new ModelFailure('请重新登录 ChatGPT', 'provider')
      throw e
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
  const response = await apiFetch(c.baseURL.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.apiKey },
    body: JSON.stringify({ model: c.model, messages, temperature }),
  })
  const json = await response.json().catch(() => null)
  if (!response.ok) {
    const code = json?.error?.code
    if (code === 'content_filter' || code === 'content_policy_violation')
      throw new ModelFailure('服务拒绝生成此内容', 'stop')
    const { status } = response
    const scope =
      status === 401 || code === 'insufficient_quota'
        ? 'provider'
        : status === 400 && !['model_not_found', 'unsupported_parameter'].includes(code)
          ? 'stop'
          : 'model'
    const retry = response.headers?.get('Retry-After')
    const until = retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry ?? '')
    throw new ModelFailure(
      status === 401 ? '请更新服务凭据' : 'HTTP ' + status,
      scope,
      status === 429 ? until || Date.now() + 60_000 : 0,
    )
  }
  const choice = json?.choices?.[0]
  if (choice?.message?.refusal || choice?.finish_reason === 'content_filter')
    throw new ModelFailure('服务拒绝生成此内容', 'stop')
  const content = choice?.message?.content
  if (typeof content !== 'string' || !content.trim()) throw new ModelFailure('模型返回了空内容')
  return content
}

export async function runModel<T>(
  messages: ModelMessage[],
  config: ModelConfig,
  validate: (s: string) => T,
  signal?: AbortSignal,
  temperature = 0.3,
): Promise<T> {
  const route =
    'candidates' in config
      ? config
      : {
          candidates: [
            {
              ...config,
              kind: 'api' as const,
              name: config.model,
              id: config.model,
              providerId: config.baseURL,
            },
          ],
          onAttempt: undefined,
        }
  const vision = messages.some(
    (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'),
  )
  const list = route.candidates.filter((c) => !vision || c.supportsImages)
  const blocked = new Set<string>(),
    errors: string[] = []
  const deadline = Date.now() + 180_000
  for (const [index, c] of list.entries()) {
    signal?.throwIfAborted()
    if (requiresAuthorization(c)) {
      errors.push(c.name + ' · 请更新服务凭据')
      continue
    }
    if (blocked.has(c.providerId) || cooling(c.providerId) || cooling(c.id)) {
      errors.push(c.name + '/' + c.model + ' 暂不可用')
      continue
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, remaining / (list.length - index))
    try {
      const content = await complete(c, messages, controller.signal, temperature)
      controller.signal.throwIfAborted()
      const result = validate(content)
      route.onAttempt?.(c)
      return result
    } catch (error) {
      signal?.throwIfAborted()
      const failure =
        error instanceof ModelFailure
          ? error
          : new ModelFailure(
              controller.signal.aborted
                ? '请求超时'
                : error instanceof SyntaxError
                  ? '返回格式无效'
                  : error instanceof TypeError
                    ? '网络请求失败'
                    : String(error instanceof Error ? error.message : error),
            )
      route.onAttempt?.(c, failure.message)
      if (failure.scope === 'stop') throw failure
      if (failure.scope === 'provider') {
        blocked.add(c.providerId)
        if (!failure.cooldown && c.kind === 'api')
          rejectedKeys.set(c.providerId, { endpoint: c.baseURL, key: c.apiKey })
      }
      if (failure.cooldown)
        cooldowns.set(failure.scope === 'provider' ? c.providerId : c.id, failure.cooldown)
      errors.push(c.name + '/' + c.model + ' · ' + failure.message)
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }
  signal?.throwIfAborted()
  throw new Error(errors.join('；') || (vision ? '请配置支持图片输入的模型' : '请配置并授权模型服务'))
}
