import { cleanText, geoIdSchema, LIMIT, textKey, type SearchLocation } from './model'

export const LINKEDIN_ORIGIN = 'https://www.linkedin.com'

// City and region IDs verified in the LinkedIn Jobs location picker.
export const starterLocations = ([
  ['Paris', 'city', '101240143'], ['Île-de-France', 'region', '104246759'],
  ['Lyon', 'city', '103815258'], ['France', 'country', '105015875'],
  ['Bordeaux', 'city', '104787182'], ['Toulouse', 'city', '105073465'],
  ['Nantes', 'city', '102565100'], ['Lille', 'city', '100323840'],
  ['Marseille', 'city', '103857854'], ['Nice', 'city', '105282085'],
  ['Strasbourg', 'city', '105580607'], ['Montpellier', 'city', '106719766'],
] as const).map(([name, type, geoId]) => ({
  name, type, geoId, countryCode: 'FR', countryName: 'France',
  searchText: type === 'country' ? name : `${name}, France`,
}))

const verifiedGeoIds = new Map<string, string>(starterLocations.map((place) => [textKey(place.searchText), place.geoId]))

export function resolveGeoLocation<T extends SearchLocation>(place: T, library: readonly SearchLocation[] = []): T {
  if (place.geoId) return place
  const key = textKey(place.searchText)
  const geoId = library.find((entry) => entry.geoId && textKey(entry.searchText) === key)?.geoId ?? verifiedGeoIds.get(key)
  return geoId ? { ...place, geoId } : place
}

export function parseLinkedInLocationUrl(value: string) {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if ((url.origin !== LINKEDIN_ORIGIN && url.origin !== 'https://linkedin.com') || url.username || url.password
    || !/^\/jobs\/search(?:-results)?\/?$/u.test(url.pathname)) return null

  const geoIds = url.searchParams.getAll('geoId')
  const geoId = geoIdSchema.safeParse(geoIds[0])
  if (geoIds.length !== 1 || !geoId.success) return null

  const searchText = cleanText(url.searchParams.get('location') ?? '')
  return { geoId: geoId.data, searchText: searchText.length <= LIMIT.placeLength ? searchText : '' }
}
