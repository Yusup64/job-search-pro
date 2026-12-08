import { Controller, type Message, type Reply, type SearchRequest } from './core/controller'
import type { AppState, Launch } from './core/model'
import { parseLinkedInLocationUrl } from './core/linkedin-location'
import { AppError } from './core/search'
import type { Change } from './core/state'

export const inExtension = location.protocol === 'chrome-extension:'
const PREVIEW_KEY = 'job-search-pro-preview-v1'
const listeners = new Set<() => void>()

const localPreview = inExtension ? undefined : new Controller(
  {
    read: async () => JSON.parse(localStorage.getItem(PREVIEW_KEY) ?? '{}') as Partial<AppState>,
    write: async (patch) => {
      const current = JSON.parse(localStorage.getItem(PREVIEW_KEY) ?? '{}')
      localStorage.setItem(PREVIEW_KEY, JSON.stringify({ ...current, ...patch }))
      for (const listener of listeners) listener()
    },
  },
  async (url) => {
    const tab = window.open('about:blank', '_blank')
    if (!tab) throw new Error('Browser blocked the tab')
    tab.opener = null
    tab.location.href = url
    return undefined
  },
)

async function send<T extends AppState | Launch>(message: Message): Promise<T> {
  const result = (inExtension
    ? await chrome.runtime.sendMessage(message)
    : await localPreview?.handle(message)) as Reply | undefined
  if (!result) throw new AppError('storageError')
  if (!result.ok) throw new AppError(result.issue)
  return result.data as T
}

export const readState = () => send<AppState>({ type: 'read' })
export const changeState = (change: Change) => send<AppState>({ type: 'change', change })
export const launchSearch = (request: SearchRequest) => send<Launch>({ type: 'launch', request })

export async function activeLocationUrl() {
  if (!inExtension) return undefined
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const url = tab?.url
  return url && parseLinkedInLocationUrl(url) ? url : undefined
}

export function subscribe(callback: (patch: Partial<AppState>) => void) {
  if (inExtension) {
    const handle = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return
      callback(Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value.newValue])))
    }
    chrome.storage.onChanged.addListener(handle)
    return () => chrome.storage.onChanged.removeListener(handle)
  }
  const handle = () => {
    const raw = localStorage.getItem(PREVIEW_KEY)
    if (raw) callback(JSON.parse(raw) as AppState)
  }
  listeners.add(handle)
  window.addEventListener('storage', handle)
  return () => {
    listeners.delete(handle)
    window.removeEventListener('storage', handle)
  }
}
