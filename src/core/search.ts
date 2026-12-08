import {
  cleanTerm, configSchema, EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, LIMIT, locationKey, textKey, uniqueBy, WORKPLACES,
  type SearchConfig, type SearchLocation,
} from './model'
import { LINKEDIN_ORIGIN, resolveGeoLocation } from './linkedin-location'

const LINKEDIN_JOBS_URL = `${LINKEDIN_ORIGIN}/jobs/search/`
const LINKEDIN_JOB_RESULTS_URL = `${LINKEDIN_ORIGIN}/jobs/search-results/`
const WORKPLACE_MAP = { onsite: '1', remote: '2', hybrid: '3' }
const EMPLOYMENT_MAP = { 'full-time': 'F', 'part-time': 'P', contract: 'C', temporary: 'T', internship: 'I', volunteer: 'V' }
const EXPERIENCE_MAP = { internship: '1', entry: '2', associate: '3', 'mid-senior': '4', director: '5', executive: '6' }
const SORT_MAP = { recent: 'DD', relevance: 'R' }

export type Issue =
  | 'noJobs' | 'noLocations' | 'invalidConfig' | 'urlTooLong'
  | 'invalidJob' | 'invalidLocation' | 'invalidKeyword' | 'jobLimit' | 'locationLimit' | 'libraryLimit'
  | 'alreadyInLibrary' | 'invalidName' | 'savedLimit' | 'missingItem'
  | 'invalidBackup' | 'versionMismatch' | 'confirmRequired' | 'launchBusy' | 'storageError' | 'linkedinAccessRequired'

export class AppError extends Error {
  constructor(public readonly issue: Issue) {
    super(issue)
  }
}

function normalizedTerms(terms: readonly string[]) {
  return uniqueBy(terms.map(cleanTerm).filter(Boolean), textKey)
}

function quotedOr(terms: string[]) {
  return terms.map((term) => `"${term}"`).join(' OR ')
}

export function buildQuery(config: SearchConfig): string {
  const jobs = normalizedTerms(config.jobTitles)
  if (jobs.length === 0) return ''
  const contracts = normalizedTerms(config.contractKeywords)
  const excludes = normalizedTerms(config.excludeKeywords)
  const andTerms = normalizedTerms(config.includeKeywords).map((term) => `"${term}"`)
  const jobQuery = jobs.length === 1 ? quotedOr(jobs) : `(${quotedOr(jobs)})`
  const parts = [jobQuery, ...andTerms]
  if (contracts.length) parts.push(`(${quotedOr(contracts)})`)
  const excluded = excludes.length ? ` NOT (${quotedOr(excludes)})` : ''
  return parts.join(' AND ') + excluded
}

function effectiveFilters<T extends string>(values: readonly T[], options: readonly T[]) {
  const selected = options.filter((option) => values.includes(option))
  return selected.length === options.length ? [] : selected
}

function setFilter<T extends string>(
  params: URLSearchParams, name: string, values: readonly T[], mapping: Record<T, string>,
) {
  const options = Object.keys(mapping) as T[]
  const selected = effectiveFilters(values, options)
  if (selected.length) params.set(name, selected.map((value) => mapping[value]).sort().join(','))
}

export function normalizeConfig(config: SearchConfig, locations: readonly SearchLocation[] = []) {
  const parsed = configSchema.safeParse(config)
  if (!parsed.success) throw new AppError('invalidConfig')
  return {
    ...parsed.data,
    jobTitles: normalizedTerms(parsed.data.jobTitles),
    locations: uniqueBy(parsed.data.locations.map((place) => resolveGeoLocation(place, locations)), locationKey),
    workplace: uniqueBy(parsed.data.workplace, String),
    employmentTypes: uniqueBy(parsed.data.employmentTypes, String),
    experienceLevels: uniqueBy(parsed.data.experienceLevels, String),
    includeKeywords: normalizedTerms(parsed.data.includeKeywords),
    excludeKeywords: normalizedTerms(parsed.data.excludeKeywords),
    contractKeywords: normalizedTerms(parsed.data.contractKeywords),
  }
}

export type SearchUrl = { location: SearchLocation; url: string }

export function buildSearch(config: SearchConfig, locations: readonly SearchLocation[] = []): {
  config: SearchConfig; query: string; links: SearchUrl[];
} {
  const cleaned = normalizeConfig(config, locations)
  const query = buildQuery(cleaned)
  if (!query) throw new AppError('noJobs')
  if (!cleaned.locations.length) throw new AppError('noLocations')

  const params = new URLSearchParams()
  params.set('keywords', query)
  if (cleaned.datePostedSeconds !== null) params.set('f_TPR', `r${cleaned.datePostedSeconds}`)
  setFilter(params, 'f_WT', cleaned.workplace, WORKPLACE_MAP)
  setFilter(params, 'f_JT', cleaned.employmentTypes, EMPLOYMENT_MAP)
  setFilter(params, 'f_E', cleaned.experienceLevels, EXPERIENCE_MAP)
  if (cleaned.easyApplyOnly) params.set('f_AL', 'true')
  params.set('sortBy', SORT_MAP[cleaned.sortOrder])

  const links = cleaned.locations.map((location) => {
    const url = new URL(location.geoId ? LINKEDIN_JOB_RESULTS_URL : LINKEDIN_JOBS_URL)
    url.search = params.toString()
    if (location.geoId) url.searchParams.set('geoId', location.geoId)
    else url.searchParams.set('location', location.searchText)
    const value = url.toString()
    if (value.length > LIMIT.urlLength) throw new AppError('urlTooLong')
    return { location, url: value }
  })
  return { config: cleaned, query, links }
}

export function configKey(config: SearchConfig, locations: readonly SearchLocation[] = []) {
  const terms = (values: string[]) => uniqueBy(values.map(textKey).filter(Boolean), String).sort()
  return JSON.stringify([
    terms(normalizedTerms(config.jobTitles)),
    terms(config.locations.map((place) => locationKey(resolveGeoLocation(place, locations)))),
    effectiveFilters(config.workplace, WORKPLACES),
    effectiveFilters(config.employmentTypes, EMPLOYMENT_TYPES),
    effectiveFilters(config.experienceLevels, EXPERIENCE_LEVELS),
    config.datePostedSeconds,
    config.sortOrder,
    config.easyApplyOnly,
    terms(normalizedTerms(config.includeKeywords)),
    terms(normalizedTerms(config.excludeKeywords)),
    terms(normalizedTerms(config.contractKeywords)),
  ])
}
