import { describe, expect, it } from 'vitest'
import { LIMIT, WORKPLACES } from '../src/core/model'
import { parseLinkedInLocationUrl } from '../src/core/linkedin-location'
import { buildQuery, buildSearch, configKey } from '../src/core/search'
import { initialState, parseBackup } from '../src/core/state'

const draft = initialState(1).lastSearch!

describe('Boolean and LinkedIn search URLs', () => {
  it('uses quotes, OR, AND and NOT while preserving French terms and punctuation', () => {
    const config = {
      ...draft, jobTitles: [' Développeur   C++ ', 'développeur C++', 'C# Engineer'],
      includeKeywords: ['React', 'TypeScript'], excludeKeywords: ['Senior', 'Lead'],
      contractKeywords: ['CDI', 'Alternance'],
    }
    const query = '("Développeur C++" OR "C# Engineer") AND "React" AND "TypeScript" AND ("CDI" OR "Alternance") NOT ("Senior" OR "Lead")'
    expect(buildQuery(config)).toBe(query)
    expect(buildQuery({ ...draft, jobTitles: ['Développeur'] })).toBe('"Développeur"')
    expect(buildQuery({ ...draft, jobTitles: [' ', '“”'] })).toBe('')
    expect(buildQuery({ ...draft, jobTitles: ['"Platform" Engineer'] })).toBe('"Platform Engineer"')
    const links = buildSearch(config).links
    expect(links).toHaveLength(3)
    expect(new URL(links[1].url).searchParams.get('keywords')).toBe(query)
    expect(new URL(links[1].url).searchParams.get('geoId')).toBe('104246759')
    expect(links[1].url).toContain('%2B%2B')
    expect(links[1].url).toContain('C%23')
  })

  it('encodes user-defined contract keywords in multiple scripts as a single OR group', () => {
    const contractKeywords = ['Permanent', 'Fixed-term', 'Werkstudent', '正社員', 'CDI', 'Pasantía', 'Temporär']
    const search = buildSearch({ ...draft, jobTitles: ['Developer'], contractKeywords })
    const query = '"Developer" AND ("Permanent" OR "Fixed-term" OR "Werkstudent" OR "正社員" OR "CDI" OR "Pasantía" OR "Temporär")'
    expect(search.query).toBe(query)
    expect(new URL(search.links[0].url).searchParams.get('keywords')).toBe(query)
  })

  it('generates one secure search per location, with all selected filters', () => {
    const { links } = buildSearch({
      ...draft, workplace: ['remote', 'hybrid'], employmentTypes: ['full-time', 'contract'],
      experienceLevels: ['entry', 'associate'], easyApplyOnly: true, datePostedSeconds: 3600,
    })
    expect(links.map((link) => link.location.name)).toEqual(['Paris', 'Île-de-France', 'Lyon'])
    for (const link of links) {
      const url = new URL(link.url)
      expect(url.origin + url.pathname).toBe('https://www.linkedin.com/jobs/search-results/')
      expect(url.searchParams.get('geoId')).toBe(link.location.geoId)
      expect(url.searchParams.has('location')).toBe(false)
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        f_TPR: 'r3600', f_WT: '2,3', f_JT: 'C,F', f_E: '2,3', f_AL: 'true', sortBy: 'DD',
      })
    }
  })

  it('omits filters for any date and all workplaces', () => {
    const { links } = buildSearch({ ...draft, datePostedSeconds: null, workplace: [...WORKPLACES], sortOrder: 'relevance' })
    const params = new URL(links[0].url).searchParams
    expect(params.has('f_WT')).toBe(false)
    expect(params.has('f_TPR')).toBe(false)
    expect(params.get('sortBy')).toBe('R')
  })

  it('resolves old preset and linked library names without assigning IDs to a different city of the same name', () => {
    const lyon = { name: 'Lyon', searchText: 'Lyon, France' }
    const parisTexas = { name: 'Paris', searchText: 'Paris, Texas, United States' }
    const shanghai = { name: 'Shanghai', searchText: 'Shanghai, China' }
    const legacy = { ...draft, locations: [lyon, parisTexas, shanghai] }
    const linked = [{ ...shanghai, geoId: '102772228' }]
    const { links } = buildSearch(legacy, linked)
    expect(links.map((link) => new URL(link.url).searchParams.get('geoId'))).toEqual(['103815258', null, '102772228'])
    expect(new URL(links[1].url).pathname).toBe('/jobs/search/')
    expect(new URL(links[1].url).searchParams.get('location')).toBe(parisTexas.searchText)
    expect(configKey(legacy, linked)).toBe(configKey({ ...legacy, locations: [lyon, parisTexas, linked[0]] }))
  })

  it('validates missing inputs, selection limits, time ranges, and URL length', () => {
    expect(() => buildSearch({ ...draft, jobTitles: [] })).toThrow('noJobs')
    expect(() => buildSearch({ ...draft, locations: [] })).toThrow('noLocations')
    expect(() => buildSearch({ ...draft, datePostedSeconds: 1 })).toThrow('invalidConfig')
    expect(() => buildSearch({ ...draft, jobTitles: Array.from({ length: LIMIT.jobs + 1 }, (_, i) => String(i)) })).toThrow('invalidConfig')
    const long = Array.from({ length: 10 }, (_, i) => '開発'.repeat(48) + i)
    expect(() => buildSearch({ ...draft, jobTitles: long })).toThrow('urlTooLong')
  })

  it('normalizes search identity across case, ordering, duplicate inputs and equivalent workplace filters', () => {
    const same = {
      ...draft, jobTitles: [...draft.jobTitles.map((name) => name.toUpperCase()), draft.jobTitles[0]].reverse(),
      locations: [...draft.locations].reverse().map((place) => ({ ...place, searchText: place.searchText.toLowerCase() })),
      workplace: [...WORKPLACES],
    }
    expect(configKey(same)).toBe(configKey(draft))
    expect(configKey({ ...same, datePostedSeconds: 3600 })).not.toBe(configKey(draft))
  })
})

describe('LinkedIn location import', () => {
  it('reads one numeric geoId and the optional display text from a search link', () => {
    const url = 'https://www.linkedin.com/jobs/search-results/?keywords=Engineer&geoId=103815258&location=Lyon%2C+France&trackingId=ignore'
    expect(parseLinkedInLocationUrl(url)).toEqual({ geoId: '103815258', searchText: 'Lyon, France' })
    expect(parseLinkedInLocationUrl('https://linkedin.com/jobs/search?geoId=101240143')).toEqual({ geoId: '101240143', searchText: '' })
  })

  it('rejects links outside LinkedIn Jobs and ambiguous or missing IDs', () => {
    const root = 'https://www.linkedin.com/jobs/search-results/'
    for (const url of [
      'https://www.linkedin.com.example.org/jobs/search/?geoId=103815258',
      'http://www.linkedin.com/jobs/search/?geoId=103815258',
      'https://account@www.linkedin.com/jobs/search/?geoId=103815258',
      'https://www.linkedin.com/jobs/view/100/?geoId=103815258',
      `${root}?geoId=103815258&geoId=101240143`, `${root}?geoId=103815258%2C101240143`,
      `${root}?geoId=0`, `${root}?location=Lyon`, `${root}#geoId=103815258`,
    ]) expect(parseLinkedInLocationUrl(url)).toBeNull()
  })
})

describe('Backups', () => {
  it('rejects invalid formats and versions', () => {
    expect(() => parseBackup({})).toThrow('invalidBackup')
    expect(() => parseBackup({ schemaVersion: 999 })).toThrow('versionMismatch')
    expect(() => parseBackup({ ...initialState(1), locations: [{ searchText: '' }] })).toThrow('invalidBackup')
  })

  it('accepts old backups and restores their existing contract selections', () => {
    const { contractKeywordLibrary: _library, ...legacy } = initialState(1)
    const lastSearch = { ...draft, contractKeywords: ['CDD'] }
    expect(parseBackup({ ...legacy, lastSearch }).contractKeywordLibrary).toEqual(['CDD'])
    expect(parseBackup({ ...legacy, lastSearch, contractKeywordLibrary: [] }).contractKeywordLibrary).toEqual([])
  })

  it('strips unknown fields and deduplicates entries without affecting starter data', () => {
    const state = initialState(1)
    const clean = parseBackup({
      ...state, unexpected: 'ignored', jobTitles: [...state.jobTitles, { ...state.jobTitles[0], id: 'another' }],
    })
    expect(clean).not.toHaveProperty('lastLaunch')
    expect(clean).not.toHaveProperty('unexpected')
    expect(clean.jobTitles).toEqual(state.jobTitles)
  })
})
