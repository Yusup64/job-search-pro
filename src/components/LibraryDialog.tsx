import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { cleanText, LIMIT, locationKey, LOCATION_TYPES, textKey, type Job, type Location, type SearchConfig } from '../core/model'
import type { Translate } from '../i18n'
import { Check, Dialog, DropSelect, FilterInput, IconButton } from './ui'

export type Entry = Job | Location
export type LibraryKind = 'jobTitles' | 'locations'
export type PlaceFields = Pick<Location, 'name' | 'type' | 'searchText' | 'countryName' | 'countryCode' | 'geoId'>
type Mode = { kind: 'add' } | { kind: 'edit' | 'delete'; entry: Entry } | null

function entryKey(entry: Entry) {
  return 'searchText' in entry ? locationKey(entry) : textKey(entry.name)
}

export function LibraryDialog({ kind, jobs, places, draft, t, onClose, onToggle, onSelectAll, onClear, onJobs, onPlace, onDelete }: {
  kind: LibraryKind; jobs: Job[]; places: Location[]; draft: SearchConfig; t: Translate;
  onClose: () => void; onToggle: (entry: Entry) => void; onSelectAll: () => void; onClear: () => void;
  onJobs: (raw: string, editing?: Job) => Promise<boolean>;
  onPlace: (fields: PlaceFields, editing?: Location) => Promise<boolean>;
  onDelete: (kind: LibraryKind, entry: Entry) => Promise<boolean>;
}) {
  const [filter, setFilter] = useState('')
  const [mode, setMode] = useState<Mode>(null)
  const [pending, setPending] = useState(false)
  const jobLibrary = kind === 'jobTitles'
  const selected = jobLibrary ? draft.jobTitles.map(textKey) : draft.locations.map(locationKey)
  const items: Entry[] = (jobLibrary ? jobs : places).slice().sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
  const libraryValues = new Set(items.map(entryKey))
  const selectedOutside: Entry[] = jobLibrary
    ? draft.jobTitles.filter((name) => !libraryValues.has(textKey(name))).map((name) => ({ name, id: name, createdAt: 0, updatedAt: 0 }))
    : draft.locations.filter((place) => !libraryValues.has(locationKey(place)))
      .map((place) => ({ ...place, type: 'custom' as const, id: locationKey(place), createdAt: 0, updatedAt: 0 }))
  const shown = [...items, ...selectedOutside].filter((entry) => textKey(
    'searchText' in entry ? `${entry.name} ${entry.searchText} ${entry.countryName ?? ''}` : entry.name,
  ).includes(textKey(filter)))

  async function submit(action: () => Promise<boolean>) {
    if (pending) return
    setPending(true)
    try {
      if (await action()) setMode(null)
    } finally {
      setPending(false)
    }
  }

  const title = jobLibrary ? t('jobLibrary') : t('placeLibrary')
  return <Dialog title={title} t={t} onClose={onClose}>
    {mode?.kind === 'delete' ? <div className="dialog-form">
      <p className="dialog-copy">{t('deleteLibrary', { name: mode.entry.name })}</p>
      <div className="action-pair">
        <button type="button" className="button secondary" onClick={() => setMode(null)} autoFocus>{t('cancel')}</button>
        <button type="button" className="button danger" disabled={pending}
          onClick={() => void submit(() => onDelete(kind, mode.entry))}>{t('delete')}</button>
      </div>
    </div> : mode ? (jobLibrary
      ? <JobEditor key={mode.kind === 'edit' ? mode.entry.id : 'add'} entry={mode.kind === 'edit' ? mode.entry : undefined}
        t={t} onCancel={() => setMode(null)} pending={pending}
        onSubmit={(value) => void submit(() => onJobs(value, mode.kind === 'edit' ? mode.entry : undefined))} />
      : <PlaceEditor key={mode.kind === 'edit' ? mode.entry.id : 'add'}
        entry={mode.kind === 'edit' ? mode.entry as Location : undefined}
        t={t} onCancel={() => setMode(null)} pending={pending}
        onSubmit={(fields) => void submit(() => onPlace(fields, mode.kind === 'edit' ? mode.entry as Location : undefined))} />)
      : <div className="library-body">
        <div className="library-toolbar">
          <FilterInput label={t('filterLibrary')} value={filter} onChange={setFilter} />
          <button type="button" className="button primary small" onClick={() => setMode({ kind: 'add' })}>
            <Plus size={14} aria-hidden="true" />{t(jobLibrary ? 'addJob' : 'addLocation')}
          </button>
        </div>
        <div className="library-actions">
          <span>{t('selected', { n: selected.length })}</span>
          <div className="flex items-center gap-2">
            <button type="button" className="link" onClick={onSelectAll} disabled={!items.length}>{t('selectAll')}</button>
            <button type="button" className="link" onClick={onClear} disabled={!selected.length}>{t('deselectAll')}</button>
          </div>
        </div>
        <div className="library-list">
          {shown.length === 0 && <p className="muted note">{t('noLibraryMatches')}</p>}
          {shown.map((entry) => {
            const place = 'searchText' in entry ? entry : undefined
            const value = entryKey(entry)
            const fromLibrary = libraryValues.has(value)
            const metadata = place ? [t(place.type), place.countryName, place.searchText !== place.name ? place.searchText : '']
              .filter(Boolean).join(' · ') : ''
            return <div className="library-row" key={entry.id}>
              <Check checked={selected.includes(value)} onChange={() => onToggle(entry)}>
                <span className="entry-name">{entry.name}</span>
                {!fromLibrary && <small>{t('storedOnly')}</small>}
                {metadata && <small>{metadata}</small>}
              </Check>
              {fromLibrary && <div className="flex shrink-0">
                <IconButton icon={Pencil} label={`${t('edit')} ${entry.name}`} onClick={() => setMode({ kind: 'edit', entry })} />
                <IconButton icon={Trash2} label={`${t('delete')} ${entry.name}`} onClick={() => setMode({ kind: 'delete', entry })} />
              </div>}
            </div>
          })}
        </div>
        <button type="button" className="button primary library-done" onClick={onClose}>{t('done')}</button>
      </div>}
  </Dialog>
}

function EditActions({ t, onCancel, pending }: { t: Translate; onCancel: () => void; pending: boolean }) {
  return <div className="action-pair">
    <button type="button" className="button secondary" onClick={onCancel}>{t('cancel')}</button>
    <button type="submit" className="button primary" disabled={pending}>{t('save')}</button>
  </div>
}

function JobEditor({ entry, t, onCancel, onSubmit, pending }: {
  entry?: Job; t: Translate; onCancel: () => void; onSubmit: (value: string) => void; pending: boolean
}) {
  const [value, setValue] = useState(entry?.name ?? '')
  return <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); onSubmit(value) }}>
    <label className="labeled-input">
      <span>{t(entry ? 'title' : 'bulkAdd')}</span>
      {entry ? <input autoFocus required maxLength={LIMIT.termLength} value={value} onChange={(event) => setValue(event.target.value)} />
        : <textarea autoFocus required rows={5} placeholder={t('onePerLine')} value={value}
          onChange={(event) => setValue(event.target.value)} />}
    </label>
    <EditActions t={t} onCancel={onCancel} pending={pending} />
  </form>
}

function PlaceEditor({ entry, t, onCancel, onSubmit, pending }: {
  entry?: Location; t: Translate; onCancel: () => void; onSubmit: (fields: PlaceFields) => void; pending: boolean
}) {
  const [name, setName] = useState(entry?.name ?? '')
  const [type, setType] = useState<Location['type']>(entry?.type ?? 'city')
  const [country, setCountry] = useState(entry?.countryName ?? '')
  const autoText = placeText(name, country, type)
  const wasCustom = entry && entry.searchText !== placeText(entry.name, entry.countryName ?? '', entry.type)
  const [query, setQuery] = useState(wasCustom ? entry.searchText : '')

  function submit(event: FormEvent) {
    event.preventDefault()
    if (entry?.geoId) {
      const { type, countryName, searchText, countryCode, geoId } = entry
      onSubmit({ name: cleanText(name), type, countryName, searchText, countryCode, geoId })
      return
    }
    const countryName = cleanText(country)
    const countryCode = countryName === entry?.countryName ? entry.countryCode : undefined
    onSubmit({ name: cleanText(name), type, countryName: countryName || undefined, searchText: cleanText(query) || autoText, countryCode })
  }
  return <form className="dialog-form" onSubmit={submit}>
    <label className="labeled-input"><span>{t('placeName')}</span>
      <input autoFocus required maxLength={LIMIT.placeLength} value={name} onChange={(event) => setName(event.target.value)} />
    </label>
    {entry?.geoId ? <p className="muted note">{entry.searchText} · {t('locationGeoId', { id: entry.geoId })}</p> : <>
      <DropSelect label={t('placeType')} value={type} onChange={setType}
        options={LOCATION_TYPES.map((value) => ({ value, label: t(value) }))} />
      <label className="labeled-input"><span>{t('countryName')}</span>
        <input placeholder={t('countryExample')} maxLength={LIMIT.placeLength} value={country} onChange={(event) => setCountry(event.target.value)} />
      </label>
      <label className="labeled-input"><span>{t('searchText')}</span>
        <input placeholder={autoText} maxLength={LIMIT.placeLength} value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
    </>}
    <EditActions t={t} onCancel={onCancel} pending={pending} />
  </form>
}

function placeText(name: string, country: string, type: Location['type']) {
  const cleaned = cleanText(name)
  const suffix = cleanText(country)
  return cleaned && suffix && type !== 'country' && textKey(cleaned) !== textKey(suffix)
    ? `${cleaned}, ${suffix}`
    : cleaned
}
