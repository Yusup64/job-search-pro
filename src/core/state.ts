import {
  backupSchema, contractKeywordLibrarySchema, jobSchema, LIMIT, locationKey, locationSchema, savedNameSchema, SCHEMA_VERSION, settingsSchema,
  textKey, toSearchLocation, uniqueBy, type AppState, type Backup, type Job, type Launch,
  type Location, type SavedSearch, type SearchConfig, type SearchHistory, type Settings,
} from './model'
import { resolveGeoLocation, starterLocations } from './linkedin-location'
import { AppError, buildSearch, configKey, normalizeConfig } from './search'

const STARTER_JOBS = [
  'Full Stack Engineer', 'Frontend Engineer', 'Software Engineer', 'Backend Engineer',
  'Développeur Full Stack', 'React Developer',
]
const DAY_MS = 86_400_000

export function defaultDraft(settings: Settings): SearchConfig {
  return {
    jobTitles: [], locations: [], workplace: [], employmentTypes: [], experienceLevels: [],
    datePostedSeconds: settings.defaultDatePostedSeconds, sortOrder: settings.defaultSortOrder,
    easyApplyOnly: false, includeKeywords: [], excludeKeywords: [], contractKeywords: [],
  }
}

export function initialState(now = Date.now()): AppState {
  const settings: Settings = {
    language: 'en', rememberLastSearch: true, saveHistory: true, historyRetentionDays: 90,
    openTabsInBackground: true, highlightLinkedInJobs: false, defaultDatePostedSeconds: 86400, defaultSortOrder: 'recent',
  }
  const jobTitles = STARTER_JOBS.map((name, index) => ({
    id: `starter-job-${index}`, name, createdAt: now, updatedAt: now,
  }))
  const locations = starterLocations.map((place, index) => ({
    ...place, id: `starter-place-${index}`, createdAt: now, updatedAt: now,
  }))
  return {
    schemaVersion: SCHEMA_VERSION, jobTitles, locations, contractKeywordLibrary: [], savedSearches: [], searchHistory: [], settings,
    lastLaunch: null,
    lastSearch: {
      ...defaultDraft(settings),
      jobTitles: jobTitles.slice(0, 3).map((job) => job.name),
      locations: locations.slice(0, 3).map(toSearchLocation),
    },
  }
}

export function trimHistory(items: SearchHistory[], settings: Settings, now: number) {
  const cutoff = now - settings.historyRetentionDays * DAY_MS
  return items.filter((item) => item.lastRunAt >= cutoff)
    .sort((a, b) => b.lastRunAt - a.lastRunAt)
    .slice(0, LIMIT.history)
}

export function recordHistory(state: AppState, launch: Launch, now: number) {
  const key = configKey(launch.config)
  const matching = state.searchHistory.filter((item) =>
    item.configKey === key || configKey(item.config, state.locations) === key)
  const previous = matching[0]
  const matchingIds = new Set(matching.map((item) => item.id))
  const record: SearchHistory = {
    id: previous?.id ?? launch.requestId,
    configKey: key,
    config: launch.config,
    createdAt: previous?.createdAt ?? launch.startedAt,
    lastRunAt: now,
    runCount: matching.reduce((total, item) => total + item.runCount, 1),
    source: launch.source,
    savedSearchId: launch.savedSearchId,
    lastLaunchResult: {
      requestedCount: launch.tabs.length,
      successCount: launch.tabs.filter((tab) => tab.status === 'success').length,
      failedLocations: launch.tabs.filter((tab) => tab.status === 'failed').map((tab) => tab.location),
    },
  }
  return trimHistory(
    [record, ...state.searchHistory.filter((item) => !matchingIds.has(item.id))],
    state.settings,
    now,
  )
}

export type Change =
  | { type: 'draft'; config: SearchConfig }
  | { type: 'putJobs'; jobs: Job[]; draft?: SearchConfig }
  | { type: 'putLocation'; location: Location; draft?: SearchConfig }
  | { type: 'removeLibrary'; library: 'jobTitles' | 'locations'; id: string; draft?: SearchConfig }
  | { type: 'contractKeyword'; action: 'add' | 'remove'; keyword: string; draft?: SearchConfig }
  | { type: 'save'; id?: string; name: string; config: SearchConfig; pinned: boolean }
  | { type: 'rename'; id: string; name: string }
  | { type: 'pin'; id: string }
  | { type: 'duplicate'; id: string; name: string }
  | { type: 'deleteSaved'; id: string }
  | { type: 'deleteHistory'; id: string }
  | { type: 'clearHistory' }
  | { type: 'settings'; patch: Partial<Settings>; draft?: SearchConfig }
  | { type: 'import'; data: unknown; mode: 'merge' | 'replace' }
  | { type: 'reset' }

function updatedLibrary<T extends { id: string }>(current: T[], additions: T[], key: (item: T) => string) {
  const incoming = new Map(additions.map((item) => [item.id, item]))
  const merged = current.map((item) => incoming.get(item.id) ?? item)
  const ids = new Set(current.map((item) => item.id))
  merged.push(...additions.filter((item) => !ids.has(item.id)))
  if (merged.length > LIMIT.library) throw new AppError('libraryLimit')
  if (uniqueBy(merged, key).length !== merged.length) throw new AppError('alreadyInLibrary')
  return merged
}

function savedName(value: string) {
  const parsed = savedNameSchema.safeParse(value)
  if (!parsed.success) throw new AppError('invalidName')
  return parsed.data
}

function putSaved(state: AppState, name: string, config: SearchConfig, pinned: boolean, now: number, previous?: SavedSearch) {
  if (!previous && state.savedSearches.length >= LIMIT.saved) throw new AppError('savedLimit')
  const item: SavedSearch = {
    id: previous?.id ?? crypto.randomUUID(), name: savedName(name), config: buildSearch(config, state.locations).config, pinned,
    createdAt: previous?.createdAt ?? now, updatedAt: now,
    lastRunAt: previous?.lastRunAt ?? null, runCount: previous?.runCount ?? 0,
  }
  return [item, ...state.savedSearches.filter((saved) => saved.id !== item.id)]
}

function uniqueLocations(locations: Location[]) {
  const byId = uniqueBy(locations, (place) => place.id)
  return uniqueBy(uniqueBy(byId, (place) => textKey(place.searchText)), locationKey)
}

function getSaved(state: AppState, id: string) {
  const item = state.savedSearches.find((saved) => saved.id === id)
  if (!item) throw new AppError('missingItem')
  return item
}

export function parseBackup(value: unknown): Backup {
  if (typeof value === 'object' && value !== null && 'schemaVersion' in value
    && typeof value.schemaVersion === 'number' && value.schemaVersion !== SCHEMA_VERSION) {
    throw new AppError('versionMismatch')
  }
  const parsed = backupSchema.safeParse(value)
  if (!parsed.success) throw new AppError('invalidBackup')
  const backup = parsed.data
  try {
    const locations = uniqueLocations(backup.locations.map((place) => resolveGeoLocation(place)))
    return {
      ...backup,
      jobTitles: uniqueBy(uniqueBy(backup.jobTitles, (job) => job.id), (job) => textKey(job.name)),
      locations,
      lastSearch: backup.lastSearch ? normalizeConfig(backup.lastSearch, locations) : null,
      savedSearches: uniqueBy(backup.savedSearches, (item) => item.id).map((item) => ({
        ...item, config: buildSearch(item.config, locations).config,
      })),
      searchHistory: uniqueBy(backup.searchHistory.map((item) => {
        if (item.lastLaunchResult.successCount > item.lastLaunchResult.requestedCount
          || item.lastLaunchResult.requestedCount !== item.config.locations.length
          || item.lastLaunchResult.failedLocations.length > (
            item.lastLaunchResult.requestedCount - item.lastLaunchResult.successCount
          )) throw new AppError('invalidBackup')
        const { config } = buildSearch(item.config, locations)
        // Preserve the locations recorded for the original tab counts.
        const recorded = item.config.locations.map((place) => resolveGeoLocation(place, locations))
        return { ...item, config: { ...config, locations: recorded }, configKey: configKey(config) }
      }).sort((a, b) => b.lastRunAt - a.lastRunAt), (item) => item.configKey),
    }
  } catch {
    throw new AppError('invalidBackup')
  }
}

function importBackup(state: AppState, backup: Backup, mode: 'merge' | 'replace', now: number): Partial<AppState> {
  if (mode === 'replace') {
    const settings = { ...backup.settings, highlightLinkedInJobs: state.settings.highlightLinkedInJobs }
    return {
      ...backup, settings, searchHistory: trimHistory(backup.searchHistory, settings, now), lastLaunch: null,
      lastSearch: settings.rememberLastSearch ? backup.lastSearch : null,
    }
  }
  const jobTitles = uniqueBy(uniqueBy(
    [...state.jobTitles, ...backup.jobTitles], (item) => item.id,
  ), (item) => textKey(item.name))
  const locations = uniqueLocations([...state.locations, ...backup.locations]
    .map((place) => resolveGeoLocation(place, backup.locations)))
  const savedSearches = uniqueBy([...state.savedSearches, ...backup.savedSearches], (item) => item.id)
  const contractKeywordLibrary = uniqueBy([...state.contractKeywordLibrary, ...backup.contractKeywordLibrary], textKey)
  if ([jobTitles, locations, contractKeywordLibrary].some((library) => library.length > LIMIT.library)) {
    throw new AppError('libraryLimit')
  }
  if (savedSearches.length > LIMIT.saved) throw new AppError('savedLimit')
  const searchHistory = uniqueBy([...state.searchHistory, ...backup.searchHistory]
    .sort((a, b) => b.lastRunAt - a.lastRunAt), (item) => configKey(item.config, locations))
  return { jobTitles, locations, contractKeywordLibrary, savedSearches, searchHistory: trimHistory(searchHistory, state.settings, now) }
}

export function statePatch(state: AppState, change: Change, now: number): Partial<AppState> {
  const draftPatch = (config?: SearchConfig) =>
    config && state.settings.rememberLastSearch ? { lastSearch: normalizeConfig(config, state.locations) } : {}

  switch (change.type) {
    case 'draft':
      return draftPatch(change.config)
    case 'putJobs': {
      const jobs = jobSchema.array().max(LIMIT.library).safeParse(change.jobs)
      if (!jobs.success) throw new AppError('invalidJob')
      return {
        jobTitles: updatedLibrary(state.jobTitles, jobs.data, (job) => textKey(job.name)),
        ...draftPatch(change.draft),
      }
    }
    case 'putLocation': {
      const location = locationSchema.safeParse(change.location)
      if (!location.success) throw new AppError('invalidLocation')
      const locations = updatedLibrary(state.locations, [resolveGeoLocation(location.data)], (item) => textKey(item.searchText))
      if (uniqueBy(locations, locationKey).length !== locations.length) throw new AppError('alreadyInLibrary')
      return { locations, ...draftPatch(change.draft) }
    }
    case 'removeLibrary':
      return {
        [change.library]: state[change.library].filter((item) => item.id !== change.id),
        ...draftPatch(change.draft),
      }
    case 'contractKeyword': {
      const parsed = contractKeywordLibrarySchema.element.safeParse(change.keyword)
      if (!parsed.success) throw new AppError('invalidKeyword')
      const key = textKey(parsed.data)
      const contractKeywordLibrary = change.action === 'add'
        ? uniqueBy([...state.contractKeywordLibrary, parsed.data], textKey)
        : state.contractKeywordLibrary.filter((keyword) => textKey(keyword) !== key)
      if (contractKeywordLibrary.length > LIMIT.library) throw new AppError('libraryLimit')
      return { contractKeywordLibrary, ...draftPatch(change.draft) }
    }
    case 'save': {
      const previous = change.id ? getSaved(state, change.id) : undefined
      return { savedSearches: putSaved(state, change.name, change.config, change.pinned, now, previous) }
    }
    case 'rename': {
      const name = savedName(change.name)
      getSaved(state, change.id)
      return { savedSearches: state.savedSearches.map((item) => item.id === change.id ? { ...item, name, updatedAt: now } : item) }
    }
    case 'pin': {
      getSaved(state, change.id)
      return { savedSearches: state.savedSearches.map((item) => item.id === change.id ? { ...item, pinned: !item.pinned, updatedAt: now } : item) }
    }
    case 'duplicate': {
      const item = getSaved(state, change.id)
      return { savedSearches: putSaved(state, change.name, item.config, false, now) }
    }
    case 'deleteSaved':
      return { savedSearches: state.savedSearches.filter((item) => item.id !== change.id) }
    case 'deleteHistory':
      return { searchHistory: state.searchHistory.filter((item) => item.id !== change.id) }
    case 'clearHistory':
      return { searchHistory: [], lastLaunch: null }
    case 'settings': {
      const parsed = settingsSchema.safeParse({ ...state.settings, ...change.patch })
      if (!parsed.success) throw new AppError('invalidConfig')
      const settings = parsed.data
      const lastSearch = !settings.rememberLastSearch ? null : change.draft ? normalizeConfig(change.draft, state.locations) : state.lastSearch
      return {
        settings, lastSearch,
        searchHistory: trimHistory(state.searchHistory, settings, now),
        ...(settings.saveHistory ? {} : { lastLaunch: null }),
      }
    }
    case 'import':
      return importBackup(state, parseBackup(change.data), change.mode, now)
    case 'reset':
      return initialState(now)
  }
}
