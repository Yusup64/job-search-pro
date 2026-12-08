import { z } from 'zod'

export const LIMIT = {
  jobs: 10,
  places: 20,
  library: 100,
  saved: 100,
  history: 200,
  termLength: 100,
  placeLength: 150,
  savedName: 80,
  keywordCount: 20,
  urlLength: 4000,
  confirmTabs: 5,
  backupBytes: 5 * 1024 * 1024,
}

export const SCHEMA_VERSION = 1
export const WORKPLACES = ['onsite', 'hybrid', 'remote'] as const
export const EMPLOYMENT_TYPES = ['full-time', 'part-time', 'contract', 'temporary', 'internship', 'volunteer'] as const
export const EXPERIENCE_LEVELS = ['internship', 'entry', 'associate', 'mid-senior', 'director', 'executive'] as const
export const SORT_ORDERS = ['recent', 'relevance'] as const
export const LOCATION_TYPES = ['city', 'region', 'country', 'custom'] as const
export const LANGUAGES = ['en', 'zh-CN', 'fr'] as const
export const QUICK_DATES = [900, 1800, 3600, 10800, 21600, 43200, 86400, 604800] as const
export const ALL_DATES = [null, 900, 1800, 3600, 10800, 21600, 43200, 86400, 259200, 604800, 1209600, 2592000] as const
export const HISTORY_RETENTION = [30, 90, 180] as const

export function cleanText(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ')
}

export function cleanTerm(value: string) {
  return cleanText(value.replace(/["“”]/gu, ''))
}

export function textKey(value: string) {
  return cleanText(value).toLowerCase()
}

export function uniqueBy<T>(values: readonly T[], key: (value: T) => string) {
  const unique = new Map<string, T>()
  for (const value of values) {
    const id = key(value)
    if (!unique.has(id)) unique.set(id, value)
  }
  return [...unique.values()]
}

const text = (max: number) => z.string().transform(cleanText).pipe(z.string().min(1).max(max))
const term = z.string().transform(cleanTerm).pipe(z.string().min(1).max(LIMIT.termLength))
export const contractKeywordLibrarySchema = z.array(term).max(LIMIT.library)
const timestamp = z.number().int().nonnegative().max(8_640_000_000_000_000)
const id = z.string().min(1).max(100)
const dateRange = z.number().int().min(60).max(2592000).nullable()
const entryFields = { id, createdAt: timestamp, updatedAt: timestamp, lastUsedAt: timestamp.optional() }

export const jobSchema = z.object({ ...entryFields, name: term })
export const geoIdSchema = z.string().regex(/^[1-9][0-9]{0,18}$/u)
export const searchLocationSchema = z.object({
  name: text(LIMIT.placeLength),
  searchText: text(LIMIT.placeLength),
  geoId: geoIdSchema.optional(),
  countryCode: z.string().regex(/^[A-Z]{2}$/u).optional(),
})
export const locationSchema = searchLocationSchema.extend({
  ...entryFields,
  type: z.enum(LOCATION_TYPES),
  countryName: text(LIMIT.placeLength).optional(),
})
export const configSchema = z.object({
  jobTitles: z.array(term).max(LIMIT.jobs),
  locations: z.array(searchLocationSchema).max(LIMIT.places),
  workplace: z.array(z.enum(WORKPLACES)).max(WORKPLACES.length),
  employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).max(EMPLOYMENT_TYPES.length),
  experienceLevels: z.array(z.enum(EXPERIENCE_LEVELS)).max(EXPERIENCE_LEVELS.length),
  datePostedSeconds: dateRange,
  sortOrder: z.enum(SORT_ORDERS),
  easyApplyOnly: z.boolean(),
  includeKeywords: z.array(term).max(LIMIT.keywordCount),
  excludeKeywords: z.array(term).max(LIMIT.keywordCount),
  contractKeywords: z.array(term).max(LIMIT.keywordCount),
})
export const settingsSchema = z.object({
  language: z.enum(LANGUAGES),
  rememberLastSearch: z.boolean(),
  saveHistory: z.boolean(),
  historyRetentionDays: z.union([z.literal(30), z.literal(90), z.literal(180)]),
  openTabsInBackground: z.boolean(),
  highlightLinkedInJobs: z.boolean().default(false),
  defaultDatePostedSeconds: dateRange,
  defaultSortOrder: z.enum(SORT_ORDERS),
})
export const savedNameSchema = text(LIMIT.savedName)
export const savedSchema = z.object({
  id,
  name: savedNameSchema,
  config: configSchema,
  pinned: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
  lastRunAt: timestamp.nullable(),
  runCount: z.number().int().nonnegative(),
})
const launchTabSchema = z.object({
  location: searchLocationSchema,
  status: z.enum(['pending', 'success', 'failed']),
  tabId: z.number().int().optional(),
})
export const launchSchema = z.object({
  requestId: id,
  config: configSchema,
  source: z.enum(['search', 'saved', 'history']),
  savedSearchId: id.optional(),
  status: z.enum(['launching', 'success', 'partial', 'failed', 'interrupted']),
  startedAt: timestamp,
  tabs: z.array(launchTabSchema).max(LIMIT.places),
})
export const historySchema = z.object({
  id,
  configKey: z.string().min(1).max(20000),
  config: configSchema,
  createdAt: timestamp,
  lastRunAt: timestamp,
  runCount: z.number().int().positive(),
  source: launchSchema.shape.source,
  savedSearchId: id.optional(),
  lastLaunchResult: z.object({
    requestedCount: z.number().int().min(1).max(LIMIT.places),
    successCount: z.number().int().min(1).max(LIMIT.places),
    failedLocations: z.array(searchLocationSchema).max(LIMIT.places),
  }),
})
export const backupSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  jobTitles: z.array(jobSchema).max(LIMIT.library),
  locations: z.array(locationSchema).max(LIMIT.library),
  contractKeywordLibrary: contractKeywordLibrarySchema.optional(),
  lastSearch: configSchema.nullable(),
  savedSearches: z.array(savedSchema).max(LIMIT.saved),
  searchHistory: z.array(historySchema).max(LIMIT.history),
  settings: settingsSchema,
}).transform(({ contractKeywordLibrary, ...backup }) => ({
  ...backup,
  contractKeywordLibrary: uniqueBy(contractKeywordLibrary ?? backup.lastSearch?.contractKeywords ?? [], textKey),
}))

export type Job = z.infer<typeof jobSchema>
export type Location = z.infer<typeof locationSchema>
export type SearchLocation = z.infer<typeof searchLocationSchema>
export type SearchConfig = z.infer<typeof configSchema>
export type Settings = z.infer<typeof settingsSchema>
export type SavedSearch = z.infer<typeof savedSchema>
export type SearchHistory = z.infer<typeof historySchema>
export type Launch = z.infer<typeof launchSchema>
export type Backup = z.infer<typeof backupSchema>
export type AppState = Backup & { lastLaunch: Launch | null }

export function toSearchLocation({ name, searchText, geoId, countryCode }: Location): SearchLocation {
  return { name, searchText, ...(geoId ? { geoId } : {}), ...(countryCode ? { countryCode } : {}) }
}

export function locationKey(location: SearchLocation) {
  return location.geoId ? `geo:${location.geoId}` : `text:${textKey(location.searchText)}`
}

export function locationLabel(location: SearchLocation, locations: readonly SearchLocation[]) {
  const sameName = locations.filter((other) => textKey(other.name) === textKey(location.name))
  return sameName.length > 1 ? location.searchText : location.name
}
