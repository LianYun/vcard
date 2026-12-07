import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { candidates, isDesktop, type ProviderDraft, type Provider } from '../lib/providers'
import { chatGPTSupported, chatModels, resetChatModels, type ChatModel } from '../lib/chatgpt'
import { readProviderKey } from '../lib/storage'
import { generateImage } from '../lib/llm'
import { t } from '../lib/i18n'
import { cooling, requiresAuthorization, resetAuthorization, runModel } from '../lib/modelRouter'

export function ProviderEditor({
  draft,
  image = false,
  onChange,
}: {
  image?: boolean
  draft: ProviderDraft
  onChange: (v: ProviderDraft) => void
}) {
  const [chatSupported, setChatSupported] = useState(false)
  useEffect(() => {
    if (image || !isDesktop) return
    let active = true
    void chatGPTSupported().then(supported => { if (active) setChatSupported(supported) }).catch(() => {})
    return () => { active = false }
  }, [image])
  const [expanded, setExpanded] = useState<string[]>([])
  const allOpen = draft.providers.length > 0 && draft.providers.every(p => expanded.includes(p.id))
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [catalog, setCatalog] = useState<ChatModel[]>([])
  const patch = (v: Partial<ProviderDraft>) => onChange({ ...draft, ...v })
  const update = (id: string, fields: Partial<Provider>) => {
    const resetSavedKey = fields.baseURL !== undefined && draft.providers.some(p => p.id === id && p.baseURL !== fields.baseURL)
    if (resetSavedKey) setNotice(t('修改 API 地址后，请重新输入对应的 API Key'))
    patch({
      providers: draft.providers.map((p) => (p.id === id ? { ...p, ...fields } : p)),
      keys: resetSavedKey ? { ...draft.keys, [id]: '' } : draft.keys,
    })
  }
  function add(kind: Provider['kind']) {
    const id = crypto.randomUUID()
    const modelId = kind === 'api' ? crypto.randomUUID() : null
    setExpanded([...expanded, id])
    patch({
      keys: kind === 'api' ? { ...draft.keys, [id]: '' } : draft.keys,
      providers: [
        ...draft.providers,
        {
          id,
          kind,
          enabled: true,
          name: kind === 'api' ? 'API' : 'ChatGPT',
          baseURL: kind === 'api' ? 'https://api.openai.com/v1' : '',
        },
      ],
      models: modelId
        ? [...draft.models, { id: modelId, providerId: id, model: '', supportsImages: false }]
        : draft.models,
      order: modelId && (!image || !draft.order.length)
        ? [...draft.order, modelId]
        : draft.order,
    })
  }
  async function action(fn: () => Promise<void>) {
    setBusy(true)
    setNotice('')
    try {
      await fn()
    } catch (e) {
      setNotice(String(e))
    } finally {
      setBusy(false)
    }
  }
  async function account(action: string) {
    resetChatModels()
    if (action !== 'status') await invoke('chatgpt_action', { id: crypto.randomUUID(), action })
    if (action === 'logout') {
      setCatalog([])
      setNotice(t('已退出'))
      return
    }
    setCatalog(await chatModels(true))
    setNotice(t('已读取账号可用模型'))
  }
  const list = candidates(draft).filter(
    (c) => c.kind !== 'chatgpt' || catalog.some((m) => m.model === c.model),
  )
  const preferred = list.find((c) => !requiresAuthorization(c) && !cooling(c.id) && !cooling(c.providerId))
  return (
    <div className="provider-editor">
      <div className="provider-heading">
        <h3 className="section-title">{t(image ? '画图模型' : '文本模型')}</h3>
        {draft.providers.length > 0 && <button type="button" onClick={() => setExpanded(allOpen ? [] : draft.providers.map(p => p.id))}>{t(allOpen ? '全部收起' : '全部展开')}</button>}
      </div>
      {draft.providers.map((p) => (
        <div className="provider-card" key={p.id}>
          <button className="provider-summary" type="button" aria-expanded={expanded.includes(p.id)}
            onClick={() => setExpanded(expanded.includes(p.id) ? expanded.filter(id => id !== p.id) : [...expanded, p.id])}>
            <strong>{p.name || t('未命名服务商')}</strong>
            <small>{draft.models.filter(m => m.providerId === p.id).map(m => m.displayName || m.model || t('未命名模型')).join(' · ') || t('暂无模型')}</small>
          </button>
          {expanded.includes(p.id) && <fieldset className="space-y-2">
          <label>
            {t('服务名称')}
            <input
              className="app-field"
              value={p.name}
              onChange={(e) => update(p.id, { name: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={(e) => update(p.id, { enabled: e.target.checked })}
            />{' '}
            {t('启用')}
          </label>
          {p.kind === 'api' ? (
            <>
              <label>
                {t('API 地址')}
                <input
                  className="app-field"
                  value={p.baseURL}
                  onChange={(e) => update(p.id, { baseURL: e.target.value })}
                />
              </label>
              <label>
                {t('本机 API Key')}
                <input
                  className="app-field"
                  type="password"
                  placeholder={!(p.id in draft.keys) ? t('留空保留原密钥') : undefined}
                  autoComplete="off"
                  value={draft.keys[p.id] ?? ''}
                  onChange={(e) => patch({ keys: { ...draft.keys, [p.id]: e.target.value } })}
                />
              </label>
              {!(p.id in draft.keys) && <button type="button" onClick={() => patch({ keys: { ...draft.keys, [p.id]: '' } })}>{t('清除密钥')}</button>}
            </>
          ) : chatSupported ? (
            <div>
              <p>{t('制卡使用 ChatGPT 套餐额度；配图请单独配置画图 API。')}</p>
              {[
                ['login', '继续使用 ChatGPT'],
                ['status', '刷新模型'],
                ['logout', '退出账号'],
              ].map(([cmd, label]) => (
                <button type="button" disabled={busy} key={cmd} onClick={() => action(() => account(cmd))}>
                  {t(label)}{' '}
                </button>
              ))}
            </div>
          ) : (
            <p>{t('当前平台不可用')}</p>
          )}
          {draft.models
            .filter((m) => m.providerId === p.id)
            .map((m) => {
              const change = (fields: Partial<typeof m>) =>
                patch({ models: draft.models.map((item) => (item.id === m.id ? { ...m, ...fields } : item)) })
              return (
                <div key={m.id} className="space-y-1">
                  {p.kind === 'api' ? (
                    <label>
                      {t('模型 ID')}
                      <input
                        className="app-field"
                        placeholder={image ? 'dall-e-3 / gpt-image-1' : 'gpt-4o-mini / deepseek-chat'}
                        value={m.model}
                        onChange={(e) => change({ model: e.target.value })}
                      />
                      {!m.model.trim() && <small className="section-copy">{t('请填写模型 ID，保存后即可用于生成。')}</small>}
                    </label>
                  ) : (
                    <select
                      aria-label="ChatGPT 模型"
                      className="app-field"
                      value={m.model}
                      onChange={(e) =>
                        change({
                          model: e.target.value,
                          supportsImages: !!catalog
                            .find((x) => x.model === e.target.value)
                            ?.inputModalities?.includes('image'),
                        })
                      }
                    >
                      <option value="">{t('选择模型')}</option>
                      {Array.from(new Set([m.model, ...catalog.map((x) => x.model)].filter(Boolean))).map(
                        (v) => (
                          <option key={v} value={v}>{catalog.find(x => x.model === v)?.displayName || v}</option>
                        ),
                      )}
                    </select>
                  )}
                  <label>
                    {t('显示名称')}
                    <input
                      className="app-field"
                      value={m.displayName ?? ''}
                      placeholder={m.model}
                      onChange={(e) => change({ displayName: e.target.value })}
                    />
                  </label>
                  {!image && (
                    <label>
                      <input
                        type="checkbox"
                        checked={m.supportsImages}
                        onChange={(e) => change({ supportsImages: e.target.checked })}
                      />{' '}
                      {t('图片输入')}{' '}
                    </label>
                  )}
                  <label>
                    <input
                      type={image ? "radio" : "checkbox"}
                      checked={draft.order.includes(m.id)}
                      onChange={(e) =>
                        patch({
                          order: e.target.checked
                            ? image ? [m.id] : [...draft.order, m.id]
                            : draft.order.filter((id) => id !== m.id),
                        })
                      }
                    />{' '}
                    {t(image ? '用于卡片配图' : '加入调用顺序')}{' '}
                  </label>
                  <button
                    type="button"
                    disabled={busy || (p.kind === 'chatgpt' && !chatSupported)}
                    onClick={() =>
                      action(async () => {
                        const keys = p.kind === 'api' && !(p.id in draft.keys)
                          ? { ...draft.keys, [p.id]: await readProviderKey(p) }
                          : draft.keys
                        const only = candidates({ ...draft, keys, order: [m.id] })
                        if (!only.length) throw new Error(t('请先启用并授权服务'))
                        if (image) {
                          await generateImage('Draw a blue circle on white.', only[0])
                        } else {
                          resetAuthorization(p.id)
                          await runModel(
                            [{ role: 'user', content: 'Reply OK' }],
                            { candidates: only, supportsImages: false },
                            (s) => s,
                          )
                        }
                        setNotice(p.name + ' / ' + m.model + ' · ' + t('连接成功'))
                      })
                    }
                  >
                    {t(image ? '测试生成一张图' : '测试连接')}
                  </button>{' '}
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        models: draft.models.filter((x) => x.id !== m.id),
                        order: draft.order.filter((id) => id !== m.id),
                      })
                    }
                  >
                    {t('移除模型')}
                  </button>
                </div>
              )
            })}
          <button
            type="button"
            onClick={() => {
              const id = crypto.randomUUID()
              patch({
                order: !image || !draft.order.length ? [...draft.order, id] : draft.order,
                models: [
                  ...draft.models,
                  { id, providerId: p.id, model: '', supportsImages: false },
                ],
              })
            }}
          >
            {t('添加模型')}
          </button>{' '}
          <button
            type="button"
            onClick={() => {
              const models = draft.models.filter((m) => m.providerId !== p.id)
              patch({
                providers: draft.providers.filter((x) => x !== p),
                keys: Object.fromEntries(Object.entries(draft.keys).filter(([id]) => id !== p.id)),
                models,
                order: draft.order.filter((id) => models.some((m) => m.id === id)),
              })
            }}
          >
            {t('移除服务')}
          </button>
          </fieldset>}
        </div>
      ))}
      <div>
        <button type="button" onClick={() => add('api')}>
          {t('添加 API 服务')}
        </button>{' '}
        {!image && chatSupported && !draft.providers.some((p) => p.kind === 'chatgpt') && (
          <button type="button" onClick={() => add('chatgpt')}>
            {t('添加 ChatGPT')}
          </button>
        )}
      </div>
      {!image && draft.order.length > 0 && <><h3 className="section-title">{t('调用顺序')}</h3>
      <ol>
        {draft.order.map((id, i) => {
          const m = draft.models.find((x) => x.id === id),
            p = draft.providers.find((x) => x.id === m?.providerId)
          if (!m || !p) return null
          return (
            <li key={id}>
              {i + 1}. {p.name} / {m.displayName || m.model || t('未命名模型')} ·{' '}
              {t(
                cooling(id) || cooling(p.id)
                  ? '暂不可用'
                  : !p.enabled
                    ? '已停用'
                    : !chatSupported && p.kind === 'chatgpt'
                      ? '当前平台不可用'
                      : (p.kind === 'api' && !(p.id in draft.keys)) || (p.kind === 'chatgpt' && !catalog.length)
                        ? '需验证'
                      : !list.some((c) => c.id === id && !requiresAuthorization(c))
                        ? '需授权'
                        : preferred?.id === id
                          ? '首选'
                          : '备用',
              )}{' '}
              <button
                type="button"
                disabled={!i}
                onClick={() => {
                  const order = [...draft.order]
                  ;[order[i - 1], order[i]] = [order[i], order[i - 1]]
                  patch({ order })
                }}
              >
                {t('上移')}
              </button>{' '}
              <button
                type="button"
                disabled={i >= draft.order.length - 1}
                onClick={() => {
                  const order = [...draft.order]
                  ;[order[i + 1], order[i]] = [order[i], order[i + 1]]
                  patch({ order })
                }}
              >
                {t('下移')}
              </button>
            </li>
          )
        })}
      </ol></>}
      {notice && <p role="status">{notice}</p>}
    </div>
  )
}
