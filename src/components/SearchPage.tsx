import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Bookmark, ChevronDown, Copy, ExternalLink, LibraryBig, Link2, MapPin, Search, SlidersHorizontal, X } from 'lucide-react'
import {
  ALL_DATES, cleanTerm, EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, LIMIT, locationKey, locationLabel,
  QUICK_DATES, SORT_ORDERS, textKey, uniqueBy, WORKPLACES, type SearchConfig, type SearchLocation,
} from '../core/model'
import { AppError, buildQuery, buildSearch } from '../core/search'
import { defaultDraft } from '../core/state'
import { counts, dateLabel, type Text, type Translate } from '../i18n'
import type { Settings } from '../core/model'
import type { LibraryKind } from './LibraryDialog'
import { AddField, Check, Chip, IconButton } from './ui'

type SearchProps = {
  draft: SearchConfig; places: SearchLocation[]; contractKeywordLibrary: string[]; settings: Settings; t: Translate; busy: boolean; editName?: string;
  onDraft: (config: SearchConfig) => void; onLibrary: (kind: LibraryKind) => void;
  onJobs: (raw: string) => Promise<boolean>; onPlace: (raw: string) => Promise<boolean>;
  onImportLocation: () => void;
  onContractKeyword: (action: 'add' | 'remove', keyword: string) => Promise<boolean>;
  onRun: (config: SearchConfig) => void; onSave: () => void; onCancelEdit: () => void;
  onCopy: (value: string) => void; onNotice: (key: Text) => void;
}

export function SearchPage({
  draft, places, contractKeywordLibrary, settings, t, busy, editName, onDraft, onLibrary, onJobs, onPlace, onImportLocation, onContractKeyword, onRun,
  onSave, onCancelEdit, onCopy, onNotice,
}: SearchProps) {
  const update = (patch: Partial<SearchConfig>) => onDraft({ ...draft, ...patch })
  const query = buildQuery(draft)
  const { links, error } = searchPreview(draft, places)
  const n = draft.locations.length

  return <>
    <main className="view search-view" aria-label={t('search')}>
      {editName && <div className="editor-banner">
        <span>{t('editSaved', { name: editName })}</span>
        <button type="button" className="link" onClick={onCancelEdit}>{t('cancel')}</button>
      </div>}

      <section className="search-section" aria-labelledby="job-heading">
        <div className="section-heading">
          <h2 id="job-heading">{t('jobTitles')}</h2>
          <div className="inline-meta">
            <span>{t('selected', { n: draft.jobTitles.length })}</span>
            <IconButton icon={LibraryBig} label={t('jobLibrary')} onClick={() => onLibrary('jobTitles')} />
          </div>
        </div>
        {draft.jobTitles.length > 0 && <div className="chips">
          {draft.jobTitles.map((name) => <Chip key={name} label={t('remove', { name })}
            onRemove={() => update({ jobTitles: draft.jobTitles.filter((job) => job !== name) })}>{name}</Chip>)}
        </div>}
        <AddField placeholder={t('addTitle')} label={t('addJob')} onAdd={onJobs} multiline />
      </section>

      <section className="search-section" aria-labelledby="place-heading">
        <div className="section-heading">
          <h2 id="place-heading">{t('locations')}</h2>
          <div className="inline-meta">
            <span>{t('selected', { n })}</span>
            <IconButton icon={LibraryBig} label={t('placeLibrary')} onClick={() => onLibrary('locations')} />
          </div>
        </div>
        {n > 0 && <div className="chips">
          {draft.locations.map((location) => {
            const name = locationLabel(location, draft.locations)
            return <Chip key={locationKey(location)} label={t('remove', { name })}
              onRemove={() => update({ locations: draft.locations.filter((place) => locationKey(place) !== locationKey(location)) })}>
              <MapPin size={12} aria-hidden="true" />{name}
            </Chip>
          })}
        </div>}
        <AddField placeholder={t('addPlace')} label={t('addLocation')} onAdd={onPlace} />
        <button type="button" className="link mt-1 inline-flex items-center gap-1" onClick={onImportLocation}>
          <Link2 size={13} aria-hidden="true" />{t('importCurrentLocation')}
        </button>
      </section>

      <section className="search-section workplace-section" aria-labelledby="workplace-heading">
        <h2 id="workplace-heading">{t('workplace')}</h2>
        <div className="checks-inline">
          {WORKPLACES.map((kind) => <Check key={kind} checked={draft.workplace.includes(kind)}
            onChange={() => update({ workplace: toggled(draft.workplace, kind) })}>{t(kind)}</Check>)}
        </div>
        <div className="filter-grid">
          <MultiFilter title="employment" any="anyEmployment" values={draft.employmentTypes} options={EMPLOYMENT_TYPES}
            t={t} onChange={(employmentTypes) => update({ employmentTypes })} />
          <MultiFilter title="experience" any="anyExperience" values={draft.experienceLevels} options={EXPERIENCE_LEVELS}
            t={t} onChange={(experienceLevels) => update({ experienceLevels })} />
        </div>
      </section>

      <section className="search-section" aria-labelledby="date-heading">
        <h2 id="date-heading">{t('datePosted')}</h2>
        <DatePicker value={draft.datePostedSeconds} t={t} onChange={(datePostedSeconds) => update({ datePostedSeconds })} />
      </section>

      <label className="sort-row">
        <span>{t('sortBy')}</span>
        <span className="select-wrap">
          <select value={draft.sortOrder} onChange={(event) => update({ sortOrder: event.target.value as SearchConfig['sortOrder'] })}>
            {SORT_ORDERS.map((value) => <option value={value} key={value}>{t(value)}</option>)}
          </select>
          <ChevronDown size={13} aria-hidden="true" />
        </span>
      </label>

      <details className="advanced">
        <summary><SlidersHorizontal size={14} aria-hidden="true" /><span>{t('advanced')}</span><ChevronDown size={14} aria-hidden="true" /></summary>
        <div className="advanced-fields">
          <KeywordField title="include" hint="includeHint" values={draft.includeKeywords} t={t}
            onChange={(includeKeywords) => update({ includeKeywords })} onNotice={onNotice} />
          <KeywordField title="exclude" hint="excludeHint" values={draft.excludeKeywords} t={t}
            onChange={(excludeKeywords) => update({ excludeKeywords })} onNotice={onNotice} />
          <ContractKeywords library={contractKeywordLibrary} selected={draft.contractKeywords} t={t}
            onChange={(contractKeywords) => update({ contractKeywords })} onEdit={onContractKeyword} onNotice={onNotice} />
          <Check checked={draft.easyApplyOnly} onChange={() => update({ easyApplyOnly: !draft.easyApplyOnly })}>{t('easyApply')}</Check>
          <div className="boolean-preview"><span>{t('generatedQuery')}</span><p>{query || t('noQuery')}</p></div>
        </div>
      </details>

      <section className="preview" aria-labelledby="preview-heading">
        <div className="section-heading">
          <h2 id="preview-heading">{t('preview')}</h2>
          {links.length > 0 && <IconButton icon={Link2} label={t('copyUrls')} className="ink-blue"
            onClick={() => onCopy(links.map((link) => link.url).join('\n'))} />}
        </div>
        <p className="preview-query">{query || t('noQuery')}</p>
        <p className="muted">{[counts(draft.jobTitles.length, 'jobCount', t), counts(n, 'locationCount', t),
          dateLabel(draft.datePostedSeconds, t, true)].join(' · ')}</p>
        {error && <p className={error === 'urlTooLong' ? 'text-error' : 'muted note'}>{t(error)}</p>}
        {links.some(({ location }) => !location.geoId) && <p className="muted note">{t('unlinkedLocationHint')}</p>}
        {links.length > 0 && <details className="links-preview">
          <summary>{t('previewLinks')} <ChevronDown size={13} aria-hidden="true" /></summary>
          <ul>
            {links.map(({ location, url }) => <li key={url}>
              <div className="link-row">
                <span><MapPin size={13} aria-hidden="true" />{location.searchText}</span>
                <IconButton icon={ExternalLink} label={t('openLocation', { name: location.searchText })} disabled={busy}
                  onClick={() => onRun({ ...draft, locations: [location] })} />
                <IconButton icon={Copy} label={t('copyLink')} onClick={() => onCopy(url)} />
              </div>
              <details className="url-details"><summary>{t('showUrl')}</summary><code>{url}</code></details>
            </li>)}
          </ul>
        </details>}
      </section>

      <div className="reset-row">
        <button type="button" className="link" onClick={() => onDraft({
          ...defaultDraft(settings), jobTitles: draft.jobTitles, locations: draft.locations,
        })}>{t('resetFilters')}</button>
        <button type="button" className="link" onClick={() => update({ jobTitles: [], locations: [] })}
          disabled={!draft.jobTitles.length && n === 0}>{t('clearSelection')}</button>
      </div>
    </main>

    <div className="search-actions">
      <button type="button" className="button primary launch-button" disabled={busy} onClick={() => onRun(draft)}>
        <Search size={16} aria-hidden="true" />
        <span>{busy ? t('launching') : [t('searchLinkedIn'), n ? counts(n, 'tabCount', t) : ''].filter(Boolean).join(' · ')}</span>
      </button>
      <div className="action-pair">
        <button type="button" className="button secondary ink-blue" onClick={onSave}>
          <Bookmark size={14} aria-hidden="true" />{t(editName ? 'saveChanges' : 'saveSearch')}
        </button>
        <button type="button" className="button secondary ink-blue" disabled={!query} onClick={() => onCopy(query)}>
          <Copy size={14} aria-hidden="true" />{t('copyQuery')}
        </button>
      </div>
    </div>
  </>
}

function searchPreview(config: SearchConfig, places: SearchLocation[]) {
  try {
    return { links: buildSearch(config, places).links, error: null }
  } catch (error) {
    return { links: [], error: error instanceof AppError ? error.issue : 'invalidConfig' as const }
  }
}

function toggled<T>(values: readonly T[], item: T): T[] {
  return values.includes(item) ? values.filter((value) => value !== item) : [...values, item]
}

function MultiFilter<T extends Text>({ title, any, values, options, t, onChange }: {
  title: Text; any: Text; values: T[]; options: readonly T[]; t: Translate; onChange: (values: T[]) => void
}) {
  const menuId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const matches = values.length && values.length !== options.length ? values.map((value) => t(value)).join(', ') : t(any)

  useLayoutEffect(() => {
    const trigger = triggerRef.current
    const menu = menuRef.current
    if (!open || !trigger || !menu) return

    const view = trigger.closest('.search-view')
    const gap = 4
    const gutter = 8

    function positionMenu(event?: Event) {
      if (!trigger || !menu || event?.target === menu || !menu.matches(':popover-open')) return
      const anchor = trigger.getBoundingClientRect()
      const viewportHeight = window.innerHeight
      const frame = view?.getBoundingClientRect()
      const visibleTop = Math.max(0, frame?.top ?? 0)
      const visibleBottom = Math.min(viewportHeight, frame?.bottom ?? viewportHeight)

      if (anchor.bottom <= visibleTop || anchor.top >= visibleBottom) {
        menu.hidePopover()
        return
      }

      menu.style.left = `${anchor.left}px`
      menu.style.width = `${anchor.width}px`
      const naturalHeight = menu.scrollHeight + menu.offsetHeight - menu.clientHeight
      const roomBelow = viewportHeight - anchor.bottom - gap - gutter
      const roomAbove = anchor.top - gap - gutter
      const above = naturalHeight > roomBelow && roomAbove > roomBelow
      menu.style.maxHeight = `${Math.max(0, above ? roomAbove : roomBelow)}px`
      menu.style.top = above ? 'auto' : `${anchor.bottom + gap}px`
      menu.style.bottom = above ? `${viewportHeight - anchor.top + gap}px` : 'auto'
      menu.style.visibility = 'visible'
    }

    positionMenu()
    window.addEventListener('scroll', positionMenu, true)
    window.addEventListener('resize', positionMenu)
    return () => {
      menu.style.visibility = ''
      window.removeEventListener('scroll', positionMenu, true)
      window.removeEventListener('resize', positionMenu)
    }
  }, [open])

  return <div className="multi-filter">
    <span>{t(title)}</span>
    <button type="button" className="multi-trigger" ref={triggerRef} popoverTarget={menuId}
      aria-label={`${t(title)} — ${matches}`} title={matches} aria-expanded={open} aria-controls={menuId}>
      <span>{matches}</span><ChevronDown size={13} aria-hidden="true" />
    </button>
    <div id={menuId} className="multi-options" ref={menuRef} role="group" aria-label={t(title)} popover="auto"
      onToggle={(event) => setOpen(event.newState === 'open')}>
      <button type="button" className="link" onClick={() => onChange([])}>{t(any)}</button>
      {options.map((value) => <Check key={value} checked={values.includes(value)}
        onChange={() => onChange(toggled(values, value))}>{t(value)}</Check>)}
    </div>
  </div>
}

function DatePicker({ value, t, onChange }: { value: number | null; t: Translate; onChange: (value: number | null) => void }) {
  const [custom, setCustom] = useState('')
  const [unit, setUnit] = useState('60')
  const [invalid, setInvalid] = useState(false)
  const isQuick = QUICK_DATES.some((item) => item === value)
  const advanced = value !== null && ![86400, 604800, 2592000].includes(value)
  const moreDates = ALL_DATES.filter((item) => !QUICK_DATES.some((quick) => quick === item))

  function submit(event: FormEvent) {
    event.preventDefault()
    const seconds = Number(custom) * Number(unit)
    const valid = Number.isInteger(seconds) && seconds >= 60 && seconds <= 2592000
    setInvalid(!valid)
    if (valid) onChange(seconds)
  }
  return <div className="date-picker">
    <div className="date-grid">
      {QUICK_DATES.map((item) => <button key={item} type="button" className="date-button"
        aria-pressed={value === item} title={item < 86400 ? t('advancedTimeNote') : undefined}
        onClick={() => onChange(item)}>{dateLabel(item, t)}</button>)}
    </div>
    {advanced && <p className="muted note advanced-time-note">{t('advancedTimeNote')}</p>}
    <details className="more-dates">
      <summary>
        <span>{t('dateOptions')}{!isQuick && ` · ${dateLabel(value, t)}`}</span><ChevronDown size={13} aria-hidden="true" />
      </summary>
      <div className="date-grid">
        {moreDates.map((item) => <button key={String(item)} type="button" className="date-button"
          aria-pressed={value === item} onClick={() => onChange(item)}>{dateLabel(item, t)}</button>)}
      </div>
      <form className="custom-date" onSubmit={submit}>
        <label className="labeled-input">
          <span>{t('customRange')}</span>
          <input type="number" step="any" min="0" placeholder="2" value={custom} onChange={(event) => setCustom(event.target.value)} />
        </label>
        <select value={unit} aria-label={t('duration')} onChange={(event) => setUnit(event.target.value)}>
          <option value="60">{t('minutes')}</option><option value="3600">{t('hours')}</option>
        </select>
        <button type="submit" className="button secondary small">{t('apply')}</button>
      </form>
      {invalid && <p className="text-error note" role="alert">{t('invalidDuration')}</p>}
      {!advanced && <p className="muted note">{t('advancedTimeNote')}</p>}
    </details>
  </div>
}

function KeywordField({ title, hint, values, t, onChange, onNotice }: {
  title: 'include' | 'exclude'; hint: Text; values: string[]; t: Translate;
  onChange: (values: string[]) => void; onNotice: (key: Text) => void;
}) {
  function add(raw: string) {
    const terms = raw.split(/[\r\n]+/u).map(cleanTerm).filter(Boolean)
    if (!terms.length || terms.some((term) => term.length > LIMIT.termLength)) {
      onNotice('invalidKeyword')
      return false
    }
    const next = uniqueBy([...values, ...terms], textKey)
    if (next.length > LIMIT.keywordCount) {
      onNotice('keywordLimit')
      return false
    }
    onChange(next)
    return true
  }
  return <div className="keyword-field">
    <h3>{t(title)}</h3>
    {values.length > 0 && <div className="chips">{values.map((name) => <Chip key={name} negative={title === 'exclude'}
      label={t('remove', { name })} onRemove={() => onChange(values.filter((value) => value !== name))}>{name}</Chip>)}</div>}
    <AddField label={t(title)} placeholder={t('addKeyword')} onAdd={add} multiline />
    <p className="muted note">{t(hint)}</p>
  </div>
}

function ContractKeywords({ library, selected, t, onChange, onEdit, onNotice }: {
  library: string[]; selected: string[]; t: Translate; onChange: (values: string[]) => void;
  onEdit: (action: 'add' | 'remove', keyword: string) => Promise<boolean>; onNotice: (key: Text) => void;
}) {
  const options = uniqueBy([...library, ...selected], textKey)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)

  async function edit(action: 'add' | 'remove', keyword: string) {
    if (pending.current) return false
    pending.current = true
    setSaving(true)
    try {
      return await onEdit(action, keyword)
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <div className="keyword-field">
    <h3>{t('contractKeywords')}</h3>
    {options.length > 0 && <fieldset className="contract-options" disabled={saving} aria-label={t('contractKeywords')}>
      {options.map((keyword) => {
        const key = textKey(keyword)
        const active = selected.find((value) => textKey(value) === key)
        return <div className="contract-option" key={key}>
          <Check checked={active !== undefined} onChange={() => {
            const next = toggled(selected, active ?? keyword)
            if (next.length <= LIMIT.keywordCount) onChange(next)
            else onNotice('keywordLimit')
          }}>{keyword}</Check>
          <IconButton icon={X} label={t('removeContractKeyword', { name: keyword })}
            onClick={() => void edit('remove', keyword)} />
        </div>
      })}
    </fieldset>}
    <AddField placeholder={t('contractKeywordPlaceholder')} label={t('addContractKeyword')} onAdd={(raw) => edit('add', raw)} />
    <p className="muted note">{t('contractKeywordsHint')}</p>
  </div>
}
