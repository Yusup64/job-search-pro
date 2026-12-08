import { Controller, type Message, type Reply } from './core/controller'
import { LINKEDIN_ORIGIN } from './core/linkedin-location'
import type { AppState, Settings } from './core/model'

const linkedinAccess = { origins: [`${LINKEDIN_ORIGIN}/*`] }
const jobPages = [`${LINKEDIN_ORIGIN}/jobs`, `${LINKEDIN_ORIGIN}/jobs/*`]
const hasLinkedInAccess = () => chrome.permissions.contains(linkedinAccess)

const controller = new Controller(
  {
    read: async () => {
      const state = await chrome.storage.local.get() as Partial<AppState>
      const { settings } = state
      return settings?.highlightLinkedInJobs && !await hasLinkedInAccess()
        ? { ...state, settings: { ...settings, highlightLinkedInJobs: false } }
        : state
    },
    write: (patch) => chrome.storage.local.set(patch),
  },
  async (url, active) => (await chrome.tabs.create({ url, active })).id,
)

async function handlePopupMessage(message: Message): Promise<Reply> {
  if (message.type === 'change' && message.change?.type === 'settings' && message.change.patch?.highlightLinkedInJobs === true) {
    // Keep the permission request in the click's message handler, before any async storage work.
    const granted = await chrome.permissions.request(linkedinAccess).catch(() => false)
    if (!granted) return { ok: false, issue: 'linkedinAccessRequired' }
  }
  return controller.handle(message)
}

chrome.runtime.onMessage.addListener((message: Message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false
  if (!message || !['read', 'change', 'launch'].includes(message.type)) return false
  void handlePopupMessage(message).then(reply)
  return true
})

async function highlightingEnabled() {
  const { settings } = await chrome.storage.local.get('settings') as Pick<Partial<AppState>, 'settings'>
  return settings?.highlightLinkedInJobs === true && await hasLinkedInAccess()
}

async function decorateTab(tabId: number) {
  try {
    const [frame] = await chrome.scripting.executeScript({ target: { tabId }, files: ['linkedin-job-highlights.js'] })
    if (frame?.result === true) {
      await chrome.scripting.insertCSS({
        target: { tabId, documentIds: [frame.documentId] }, files: ['linkedin-job-highlights.css'], origin: 'USER',
      })
    }
  } catch {
    // Tabs can close, navigate or lose their site permission while we inject.
  }
}

async function decorateOpenJobTabs() {
  if (!await highlightingEnabled()) return
  const tabs = await chrome.tabs.query({ url: jobPages })
  await Promise.all(tabs.map(({ id }) => id === undefined ? undefined : decorateTab(id)))
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && change.status !== 'complete') return
  if (!/^https:\/\/www\.linkedin\.com\/jobs(?:[/?#]|$)/u.test(tab.url ?? '')) return
  void highlightingEnabled().then((enabled) => enabled ? decorateTab(tabId) : undefined)
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return
  const { oldValue, newValue } = changes.settings as { oldValue?: Settings; newValue?: Settings }
  if (newValue?.highlightLinkedInJobs === true && oldValue?.highlightLinkedInJobs !== true) void decorateOpenJobTabs()
})

chrome.permissions.onAdded.addListener(({ origins }) => {
  if (origins?.includes(linkedinAccess.origins[0])) void decorateOpenJobTabs()
})

chrome.permissions.onRemoved.addListener(({ origins }) => {
  if (origins?.includes(linkedinAccess.origins[0])) {
    void controller.handle({ type: 'change', change: { type: 'settings', patch: { highlightLinkedInJobs: false } } })
  }
})

chrome.runtime.onStartup.addListener(() => void decorateOpenJobTabs())
chrome.runtime.onInstalled.addListener(() => void decorateOpenJobTabs())
