import { describe, expect, it, vi } from 'vitest'
import { Controller, type Message, type SearchRequest } from '../src/core/controller'
import { initialState } from '../src/core/state'
import type { AppState, Launch } from '../src/core/model'

function setup(openTab = vi.fn(async (_url: string, _active: boolean) => 1), seed?: Partial<AppState>) {
  let now = Date.UTC(2026, 11, 8)
  const initial = initialState(now)
  let persisted: Partial<AppState> = structuredClone(seed ?? initial)
  const store = {
    read: async () => structuredClone(persisted),
    write: async (patch: Partial<AppState>) => { persisted = { ...persisted, ...structuredClone(patch) } },
  }
  const controller = new Controller(store, openTab, () => now)
  async function send<T extends AppState | Launch>(message: Message) {
    const reply = await controller.handle(message)
    if (!reply.ok) throw new Error(reply.issue)
    return reply.data as T
  }
  const request: SearchRequest = {
    requestId: 'run-test', config: initial.lastSearch!, source: 'search', confirmed: false,
  }
  return {
    store, openTab, send, request,
    read: () => send<AppState>({ type: 'read' }),
    restart: () => new Controller(store, openTab, () => now),
    advance: (days: number) => { now += days * 86_400_000 },
  }
}

describe('Extension orchestration', () => {
  it('retains existing data when initializing a prior schema', async () => {
    const seed = initialState(1)
    const { read, store } = setup(undefined, { jobTitles: [seed.jobTitles[0]], settings: seed.settings })
    const state = await read()
    expect(state.jobTitles).toEqual([seed.jobTitles[0]])
    expect((await store.read()).schemaVersion).toBe(1)
    expect(state.locations).toHaveLength(12)
  })

  it('migrates previously selected contract keywords into the local library', async () => {
    const { contractKeywordLibrary: _library, ...legacy } = initialState(1)
    legacy.lastSearch = { ...legacy.lastSearch!, contractKeywords: ['CDI', 'Alternance'] }
    const { read, store } = setup(undefined, legacy)
    expect((await read()).contractKeywordLibrary).toEqual(['CDI', 'Alternance'])
    expect((await store.read()).contractKeywordLibrary).toEqual(['CDI', 'Alternance'])
  })

  it('defaults legacy settings to no highlighting and preserves the local switch setting on import', async () => {
    const seed = initialState(1)
    const { highlightLinkedInJobs: _highlightLinkedInJobs, ...legacySettings } = seed.settings
    const { read, send } = setup(undefined, { ...seed, settings: legacySettings as AppState['settings'] })
    expect((await read()).settings.highlightLinkedInJobs).toBe(false)

    await send({ type: 'change', change: { type: 'settings', patch: { highlightLinkedInJobs: true } } })
    const replaced = await send<AppState>({ type: 'change', change: { type: 'import', mode: 'replace', data: seed } })
    expect(replaced.settings.highlightLinkedInJobs).toBe(true)

    const restored = await send<AppState>({
      type: 'change', change: { type: 'import', mode: 'replace', data: { ...seed, settings: legacySettings } },
    })
    expect(restored.settings.highlightLinkedInJobs).toBe(true)
  })

  it('merges contract keyword libraries and preserves saved search keywords when removing a term', async () => {
    const { read, send, request } = setup()
    const savedConfig = { ...request.config, contractKeywords: ['Fixed-term'] }
    await send({ type: 'change', change: { type: 'contractKeyword', action: 'add', keyword: ' Fixed-term ', draft: savedConfig } })
    await send({ type: 'change', change: { type: 'save', name: 'Fixed-term', config: savedConfig, pinned: false } })
    await send({ type: 'change', change: {
      type: 'import', mode: 'merge', data: { ...initialState(1), contractKeywordLibrary: ['fixed-term', 'Werkstudent'] },
    } })
    expect((await read()).contractKeywordLibrary).toEqual(['Fixed-term', 'Werkstudent'])
    const resetContractFilter = { ...savedConfig, contractKeywords: [] }
    await send({ type: 'change', change: {
      type: 'contractKeyword', action: 'remove', keyword: 'fixed-term', draft: resetContractFilter,
    } })
    const state = await read()
    expect(state.contractKeywordLibrary).toEqual(['Werkstudent'])
    expect(state.lastSearch?.contractKeywords).toEqual([])
    expect(state.savedSearches[0].config.contractKeywords).toEqual(['Fixed-term'])
  })

  it('requires confirmation before opening more than five tabs', async () => {
    const { request, send, openTab, read } = setup()
    const { locations } = await read()
    request.config.locations = locations.slice(0, 6)
    await expect(send({ type: 'launch', request })).rejects.toThrow('confirmRequired')
    expect(openTab).not.toHaveBeenCalled()
    await send({ type: 'launch', request: { ...request, confirmed: true } })
    expect(openTab).toHaveBeenCalledTimes(6)
  })

  it('records partial success with failed locations, merges equal searches, and respects background preference', async () => {
    const failSecond = vi.fn(async (url: string, _active: boolean) => {
      if (new URL(url).searchParams.get('geoId') === '104246759') throw new Error('test failure')
      return 1
    })
    const { request, send, read, advance } = setup(failSecond)
    await send({ type: 'change', change: { type: 'settings', patch: { openTabsInBackground: false } } })
    const launch = await send<Launch>({ type: 'launch', request })
    expect(launch.status).toBe('partial')
    expect(launch.tabs.map((tab) => tab.status)).toEqual(['success', 'failed', 'success'])
    expect(failSecond.mock.calls.map((call) => call[1])).toEqual([true, false, false])
    advance(1)
    await send({ type: 'launch', request: { ...request, requestId: 'new-run', config: {
      ...request.config, jobTitles: [...request.config.jobTitles].reverse(),
    } } })
    const { searchHistory } = await read()
    expect(searchHistory).toHaveLength(1)
    expect(searchHistory[0].runCount).toBe(2)
    expect(searchHistory[0].lastRunAt).toBeGreaterThan(searchHistory[0].createdAt)
    expect(searchHistory[0].lastLaunchResult.failedLocations.map((item) => item.name)).toEqual(['Île-de-France'])
  })

  it('deduplicates duplicate requests and serializes simultaneous local writes', async () => {
    const { request, send, read, openTab } = setup()
    await Promise.all([
      send({ type: 'launch', request }),
      send({ type: 'launch', request }),
      send({ type: 'change', change: { type: 'settings', patch: { language: 'fr' } } }),
      send({ type: 'change', change: { type: 'settings', patch: { defaultSortOrder: 'relevance' } } }),
    ])
    await send({ type: 'launch', request })
    expect(openTab).toHaveBeenCalledTimes(3)
    const state = await read()
    expect(state.searchHistory[0].runCount).toBe(1)
    expect(state.settings).toMatchObject({ language: 'fr', defaultSortOrder: 'relevance' })
  })

  it('recovers interrupted execution without reopening tabs', async () => {
    const { request, store, restart, openTab } = setup()
    await store.write({ lastLaunch: {
      requestId: request.requestId, config: request.config, source: request.source, status: 'launching', startedAt: Date.UTC(2026, 11, 8),
      tabs: request.config.locations.map((location, index) => ({ location, status: index === 0 ? 'success' : 'pending' })),
    } })
    const resumed = restart()
    const first = await resumed.handle({ type: 'read' })
    expect(first).toMatchObject({ ok: true, data: { lastLaunch: { status: 'interrupted' }, searchHistory: [{ runCount: 1 }] } })
    await resumed.handle({ type: 'launch', request })
    const second = await resumed.handle({ type: 'read' })
    expect(second).toMatchObject({ ok: true, data: { searchHistory: [{ runCount: 1 }] } })
    expect(openTab).not.toHaveBeenCalled()
  })

  it('expires history, retains saved snapshots, and honors disabling history', async () => {
    const { request, send, read, advance } = setup()
    await send({ type: 'change', change: { type: 'save', name: 'France', config: request.config, pinned: true } })
    const first = await read()
    await send({ type: 'change', change: { type: 'removeLibrary', library: 'jobTitles', id: first.jobTitles[0].id } })
    expect((await read()).savedSearches[0].config.jobTitles).toContain('Full Stack Engineer')
    await send({ type: 'launch', request: { ...request, savedSearchId: first.savedSearches[0].id, source: 'saved' } })
    expect((await read()).savedSearches[0].runCount).toBe(1)
    expect((await read()).searchHistory).toHaveLength(1)
    advance(91)
    expect((await read()).searchHistory).toHaveLength(0)
    await send({ type: 'change', change: { type: 'settings', patch: { saveHistory: false } } })
    await send({ type: 'launch', request: { ...request, requestId: 'without-history' } })
    expect((await read()).searchHistory).toHaveLength(0)
    expect((await read()).lastLaunch).toBeNull()
  })

  it('does not record failed searches when Chrome creates no tabs', async () => {
    const { request, read, send } = setup(vi.fn(async () => { throw new Error('tab creation failed') }))
    const result = await send<Launch>({ type: 'launch', request })
    expect(result.status).toBe('failed')
    expect((await read()).searchHistory).toHaveLength(0)
  })
})
