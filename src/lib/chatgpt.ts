import { invoke } from '@tauri-apps/api/core'
export interface ChatModel {
  model: string
  displayName?: string
  inputModalities?: string[]
}
export function chatGPTSupported(): Promise<boolean> {
  return invoke('chatgpt_action', { id: crypto.randomUUID(), action: 'supported' })
}
let pending: Promise<ChatModel[]> | undefined
let expires = 0
export function chatModels(refresh = false): Promise<ChatModel[]> {
  if (refresh || !pending || Date.now() >= expires) {
    expires = Date.now() + 30_000
    pending = invoke<ChatModel[]>('chatgpt_action', { id: crypto.randomUUID(), action: 'models' })
  }
  return pending
}
export function resetChatModels() {
  pending = undefined
}
