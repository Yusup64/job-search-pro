import { LIMIT, locationKey, SCHEMA_VERSION, textKey, uniqueBy, type AppState, type Launch, type SearchConfig } from './model'
import { resolveGeoLocation } from './linkedin-location'
import { AppError, buildSearch, type Issue } from './search'
import { initialState, recordHistory, statePatch, trimHistory, type Change } from './state'

export type SearchRequest = {
  requestId: string
  config: SearchConfig
  source: Launch['source']
  savedSearchId?: string
  confirmed: boolean
}

export type Message =
  | { type: 'read' }
  | { type: 'change'; change: Change }
  | { type: 'launch'; request: SearchRequest }

export type Reply = { ok: true; data: AppState | Launch } | { ok: false; issue: Issue }

export interface LocalStore {
  read(): Promise<Partial<AppState>>
  write(patch: Partial<AppState>): Promise<void>
}

export class Controller {
  private queue: Promise<unknown> = Promise.resolve()
  private running: { id: string; result: Promise<AppState | Launch> } | undefined

  constructor(
    private readonly store: LocalStore,
    private readonly openTab: (url: string, active: boolean) => Promise<number | undefined>,
    private readonly now = Date.now,
  ) {}

  async handle(message: Message): Promise<Reply> {
    try {
      const data = await (message.type === 'launch'
        ? this.requestLaunch(message.request)
        : this.serial(async () => {
            const state = await this.read()
            if (message.type === 'read') return state
            const patch = statePatch(state, message.change, this.now())
            if (Object.keys(patch).length) await this.store.write(patch)
            return { ...state, ...patch }
          }))
      return { ok: true, data }
    } catch (error) {
      return { ok: false, issue: error instanceof AppError ? error.issue : 'storageError' }
    }
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation)
    this.queue = next.catch(() => {})
    return next
  }

  private async read(): Promise<AppState> {
    const raw = await this.store.read()
    const version = raw.schemaVersion ?? 0
    if (version !== 0 && version !== SCHEMA_VERSION) throw new AppError('versionMismatch')
    const contractKeywordLibrary = raw.contractKeywordLibrary ?? uniqueBy(raw.lastSearch?.contractKeywords ?? [], textKey)
    const defaults = initialState(this.now())
    let state: AppState = {
      ...defaults, ...raw, schemaVersion: SCHEMA_VERSION, contractKeywordLibrary,
      settings: { ...defaults.settings, ...raw.settings },
      locations: (raw.locations ?? defaults.locations).map((place) => resolveGeoLocation(place)),
    }
    if (version === 0) {
      await this.store.write(state)
      return state
    }

    if (raw.contractKeywordLibrary === undefined) await this.store.write({ contractKeywordLibrary })
    if (state.lastLaunch?.status === 'launching') {
      const launch = { ...state.lastLaunch, status: 'interrupted' } as const
      const patch = this.finishLaunch(state, launch)
      await this.store.write(patch)
      state = { ...state, ...patch }
    }
    const searchHistory = trimHistory(state.searchHistory, state.settings, this.now())
    if (searchHistory.length < state.searchHistory.length) await this.store.write({ searchHistory })
    return { ...state, searchHistory }
  }

  private requestLaunch(request: SearchRequest) {
    if (this.running) {
      if (this.running.id === request.requestId) return this.running.result
      throw new AppError('launchBusy')
    }
    const result = this.serial(() => this.launch(request)).finally(() => {
      this.running = undefined
    })
    this.running = { id: request.requestId, result }
    return result
  }

  private async launch(request: SearchRequest): Promise<Launch> {
    const state = await this.read()
    if (state.lastLaunch?.requestId === request.requestId) return state.lastLaunch
    const { config, links } = buildSearch(request.config, state.locations)
    if (links.length > LIMIT.confirmTabs && !request.confirmed) throw new AppError('confirmRequired')

    const launch: Launch = {
      requestId: request.requestId, config, source: request.source, savedSearchId: request.savedSearchId,
      status: 'launching', startedAt: this.now(),
      tabs: links.map(({ location }) => ({ location, status: 'pending' })),
    }
    await this.store.write({ lastLaunch: launch })
    let succeeded = 0

    for (const [index, { location, url }] of links.entries()) {
      try {
        const tabId = await this.openTab(url, succeeded === 0 && !state.settings.openTabsInBackground)
        launch.tabs[index] = { location, status: 'success', ...(tabId === undefined ? {} : { tabId }) }
        succeeded += 1
      } catch {
        launch.tabs[index] = { location, status: 'failed' }
      }
      await this.store.write({ lastLaunch: launch })
    }

    launch.status = succeeded === links.length ? 'success' : succeeded ? 'partial' : 'failed'
    await this.store.write(this.finishLaunch(state, launch))
    return launch
  }

  private finishLaunch(state: AppState, launch: Launch): Partial<AppState> {
    const patch: Partial<AppState> = { lastLaunch: state.settings.saveHistory ? launch : null }
    if (!launch.tabs.some((tab) => tab.status === 'success')) return patch
    const now = this.now()

    if (state.settings.saveHistory) patch.searchHistory = recordHistory(state, launch, now)
    if (launch.savedSearchId) {
      patch.savedSearches = state.savedSearches.map((item) => item.id === launch.savedSearchId
        ? { ...item, lastRunAt: now, runCount: item.runCount + 1 }
        : item)
    }
    const jobsUsed = new Set(launch.config.jobTitles.map(textKey))
    const placesUsed = new Set(launch.tabs.filter((tab) => tab.status === 'success')
      .map((tab) => locationKey(resolveGeoLocation(tab.location, state.locations))))

    patch.jobTitles = state.jobTitles.map((job) => jobsUsed.has(textKey(job.name)) ? { ...job, lastUsedAt: now } : job)
    patch.locations = state.locations.map((place) => placesUsed.has(locationKey(place)) ? { ...place, lastUsedAt: now } : place)
    return patch
  }
}
