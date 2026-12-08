import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, ExternalLink, Github, Settings as SettingsIcon, X } from 'lucide-react'
import {
  cleanTerm, cleanText, LIMIT, locationKey, locationLabel, textKey, toSearchLocation, uniqueBy, type AppState, type Backup,
  type Job, type Launch, type Location, type SavedSearch, type SearchConfig, type SearchHistory, type SearchLocation, type Settings,
} from './core/model'
import { resolveGeoLocation } from './core/linkedin-location'
import { AppError, buildSearch, normalizeConfig } from './core/search'
import { defaultDraft, type Change } from './core/state'
import { changeState, launchSearch, readState, subscribe } from './gateway'
import { translator, type Text } from './i18n'
import { LibraryDialog, type Entry, type LibraryKind, type PlaceFields } from './components/LibraryDialog'
import { LocationImportDialog } from './components/LocationImportDialog'
import { SearchPage } from './components/SearchPage'
import { HistoryPage, NameDialog, SavedPage, searchName, type HistoryAction, type SavedAction } from './components/SearchLists'
import { SettingsPage } from './components/SettingsPage'
import { Confirm, Dialog, IconButton } from './components/ui'

const logoUrl = `${import.meta.env.BASE_URL}icons/logo.svg`
const repositoryUrl = 'https://github.com/Yusup64/job-search-pro'

type Page = 'search' | 'saved' | 'history' | 'settings'
type RunInfo = { config: SearchConfig; source: Launch['source']; savedSearchId?: string }
type Modal =
  | { kind: 'library'; library: LibraryKind }
  | { kind: 'locationImport' }
  | { kind: 'save'; config: SearchConfig; item?: SavedSearch }
  | { kind: 'rename' | 'duplicate' | 'deleteSaved'; item: SavedSearch }
  | { kind: 'batch'; run: RunInfo }
  | { kind: 'privacy' | 'compatibility' | 'clearHistory' | 'reset' }
  | { kind: 'import' | 'replace'; backup: Backup }

function draftFrom(state: AppState) {
  return state.settings.rememberLastSearch && state.lastSearch
    ? normalizeConfig(state.lastSearch, state.locations)
    : defaultDraft(state.settings)
}

function issueFor(error: unknown): Text {
  return error instanceof AppError ? error.issue : 'storageError'
}

export function App() {
  const [initial, setInitial] = useState<AppState | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const t = translator('en')

  async function load() {
    setError(null)
    try {
      setInitial(await readState())
    } catch (error) {
      setError(issueFor(error))
    }
  }

  useEffect(() => { void load() }, [])

  if (initial) return <Workspace initial={initial} />
  return <div className="panel boot" aria-busy={!error}>
    <img className="brand-icon" src={logoUrl} alt="" />
    <p>{t(error ?? 'loading')}</p>
    {error && <button type="button" className="button secondary small" onClick={() => void load()}>{t('retry')}</button>}
  </div>
}

function Workspace({ initial }: { initial: AppState }) {
  const [app, setApp] = useState(initial)
  const [page, setPage] = useState<Page>('search')
  const [modal, setModal] = useState<Modal | null>(null)
  const [draft, setDraft] = useState(() => draftFrom(initial))
  const [editing, setEditing] = useState<{ item: SavedSearch; previous: SearchConfig } | null>(null)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)
  const [active, setActive] = useState(false)
  const [lastOutcome, setLastOutcome] = useState<Launch | null>(null)
  const [dismissed, setDismissed] = useState<string>()
  const running = useRef(false)
  const t = translator(app.settings.language)
  const busy = active || app.lastLaunch?.status === 'launching'
  const outcome = lastOutcome ?? app.lastLaunch
  const actionable = outcome && outcome.requestId !== dismissed
    && ['partial', 'failed', 'interrupted'].includes(outcome.status)
  const failed = outcome?.tabs.filter((tab) => tab.status === 'failed').map((tab) => tab.location) ?? []

  useEffect(() => subscribe((patch) => setApp((state) => ({ ...state, ...patch }))), [])
  useEffect(() => { document.documentElement.lang = app.settings.language }, [app.settings.language])
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(null), 4200)
    return () => window.clearTimeout(timeout)
  }, [notice])

  function notify(key: Text, error = true, values?: Record<string, string | number>) {
    setNotice({ message: t(key, values), error })
  }

  function report(error: unknown) {
    notify(issueFor(error))
  }

  async function dispatch(change: Change) {
    try {
      const updated = await changeState(change)
      setApp(updated)
      return updated
    } catch (error) {
      report(error)
      return null
    }
  }

  function updateDraft(config: SearchConfig) {
    setDraft(config)
    if (!editing && app.settings.rememberLastSearch) void dispatch({ type: 'draft', config })
  }

  function cancelEdit() {
    if (editing) setDraft(normalizeConfig(editing.previous, app.locations))
    setEditing(null)
  }

  function applySnapshot(config: SearchConfig) {
    const restored = normalizeConfig(config, app.locations)
    setEditing(null)
    setDraft(restored)
    if (app.settings.rememberLastSearch) void dispatch({ type: 'draft', config: restored })
    setPage('search')
  }

  async function updateLibrary(action: Change, config: SearchConfig, changesSelection: boolean) {
    const next = await dispatch(action)
    if (!next) return false
    if (changesSelection) setDraft(config)
    return true
  }

  async function putJobs(raw: string, entry?: Job) {
    const names = uniqueBy(raw.split(/[\r\n]+/u).map(cleanTerm).filter(Boolean), textKey)
    if (!names.length || names.some((name) => name.length > LIMIT.termLength)) {
      notify('invalidJob')
      return false
    }

    const now = Date.now()
    const libraryKeys = new Set(app.jobTitles.map((job) => textKey(job.name)))
    let jobs: Job[]
    let selected: string[]
    if (entry) {
      const name = names[0]
      jobs = [{ ...entry, name, updatedAt: now }]
      selected = draft.jobTitles.map((value) => textKey(value) === textKey(entry.name) ? name : value)
    } else {
      jobs = names.filter((name) => !libraryKeys.has(textKey(name)))
        .map((name) => ({ id: crypto.randomUUID(), name, createdAt: now, updatedAt: now }))
      selected = [...draft.jobTitles, ...names]
    }
    selected = uniqueBy(selected, textKey)
    const config = { ...draft, jobTitles: selected.slice(0, LIMIT.jobs) }
    const changed = config.jobTitles.join('\n') !== draft.jobTitles.join('\n')
    if (!jobs.length && !changed) {
      notify(selected.length > LIMIT.jobs ? 'jobLimit' : 'alreadyInLibrary')
      return false
    }
    const success = await updateLibrary({
      type: 'putJobs', jobs, draft: !editing && changed ? config : undefined,
    }, config, changed)
    if (success && selected.length > LIMIT.jobs) notify('jobLimit')
    return success
  }

  function editContractKeyword(action: 'add' | 'remove', raw: string) {
    const keyword = cleanTerm(raw)
    if (!keyword || keyword.length > LIMIT.termLength) {
      notify('invalidKeyword')
      return Promise.resolve(false)
    }

    const key = textKey(keyword)
    const existing = app.contractKeywordLibrary.find((value) => textKey(value) === key)
    const selected = draft.contractKeywords.some((value) => textKey(value) === key)
    let contractKeywords = draft.contractKeywords

    if (action === 'remove') {
      contractKeywords = contractKeywords.filter((value) => textKey(value) !== key)
    } else {
      if (existing && selected) {
        notify('alreadyInLibrary')
        return Promise.resolve(false)
      }
      if (!selected && contractKeywords.length >= LIMIT.keywordCount) {
        notify('keywordLimit')
        return Promise.resolve(false)
      }
      if (!selected) contractKeywords = [...contractKeywords, existing ?? keyword]
    }

    const changesSelection = contractKeywords.length !== draft.contractKeywords.length
    const config = { ...draft, contractKeywords }
    return updateLibrary({
      type: 'contractKeyword', action, keyword, draft: !editing && changesSelection ? config : undefined,
    }, config, changesSelection)
  }

  async function putPlace(fields: PlaceFields, entry?: Location) {
    if (!fields.name || !fields.searchText || fields.name.length > LIMIT.placeLength || fields.searchText.length > LIMIT.placeLength) {
      notify('invalidLocation')
      return false
    }
    const target = resolveGeoLocation(fields, app.locations)
    const searchKey = textKey(target.searchText)
    const sameText = app.locations.find((place) => textKey(place.searchText) === searchKey)
    const sameLocation = app.locations.find((place) => locationKey(place) === locationKey(target))
    if ((entry && [sameText, sameLocation].some((match) => match && match.id !== entry.id))
      || (target.geoId && sameText?.geoId && target.geoId !== sameText.geoId)) {
      notify('alreadyInLibrary')
      return false
    }

    const existing = sameLocation ?? sameText
    const previous = entry ?? (target.geoId && existing && !existing.geoId ? existing : undefined)
    if (existing && !previous) {
      if (draft.locations.some((place) => locationKey(place) === locationKey(existing))) {
        notify('alreadyInLibrary')
        return false
      }
      if (draft.locations.length >= LIMIT.places) {
        notify('locationLimit')
        return false
      }
      toggleEntry(existing)
      return true
    }

    const now = Date.now()
    const place = { ...previous, ...target, id: previous?.id ?? crypto.randomUUID(), createdAt: previous?.createdAt ?? now, updatedAt: now }
    const newLocation = toSearchLocation(place)
    const priorKey = locationKey(previous ?? target)
    const replaces = (item: SearchLocation) => locationKey(item) === priorKey
      || (target.geoId && !item.geoId && textKey(item.searchText) === searchKey)
    const selection = entry || draft.locations.some(replaces)
      ? draft.locations.map((item) => replaces(item) ? newLocation : item)
      : [...draft.locations, newLocation]
    const locations = uniqueBy(selection, locationKey).slice(0, LIMIT.places)
    const config = { ...draft, locations }
    const changed = JSON.stringify(draft.locations) !== JSON.stringify(locations)
    const success = await updateLibrary({
      type: 'putLocation', location: place, draft: !editing && changed ? config : undefined,
    }, config, changed)
    if (success && selection.length > LIMIT.places) notify('locationLimit')
    return success
  }

  function quickPlace(raw: string) {
    const searchText = cleanText(raw)
    const [name, ...tail] = searchText.split(',')
    if (!tail.length) {
      const matches = app.locations.filter((place) => textKey(place.name) === textKey(name))
      if (matches.length === 1) return putPlace(matches[0])
      if (matches.length > 1) {
        notify('ambiguousLocation')
        return Promise.resolve(false)
      }
    }
    return putPlace({ name: cleanText(name), searchText, type: 'custom', countryName: cleanText(tail.join(',')) || undefined })
  }

  function removeEntry(library: LibraryKind, entry: Entry) {
    const config = 'searchText' in entry
      ? { ...draft, locations: draft.locations.filter((place) => locationKey(place) !== locationKey(entry)) }
      : { ...draft, jobTitles: draft.jobTitles.filter((name) => textKey(name) !== textKey(entry.name)) }
    return updateLibrary({ type: 'removeLibrary', library, id: entry.id, draft: editing ? undefined : config }, config, true)
  }

  function toggleEntry(entry: Entry) {
    if ('searchText' in entry) {
      const key = locationKey(entry)
      const selected = draft.locations.some((place) => locationKey(place) === key)
      if (!selected && draft.locations.length >= LIMIT.places) return notify('locationLimit')
      updateDraft({ ...draft, locations: selected
        ? draft.locations.filter((place) => locationKey(place) !== key)
        : [...draft.locations, toSearchLocation(entry)] })
    } else {
      const key = textKey(entry.name)
      const selected = draft.jobTitles.some((name) => textKey(name) === key)
      if (!selected && draft.jobTitles.length >= LIMIT.jobs) return notify('jobLimit')
      updateDraft({ ...draft, jobTitles: selected
        ? draft.jobTitles.filter((name) => textKey(name) !== key) : [...draft.jobTitles, entry.name] })
    }
  }

  function selectAll(kind: LibraryKind) {
    if (kind === 'locations') {
      const locations = uniqueBy([...draft.locations, ...app.locations.map(toSearchLocation)], locationKey)
      updateDraft({ ...draft, locations: locations.slice(0, LIMIT.places) })
      if (locations.length > LIMIT.places) notify('locationLimit')
    } else {
      const jobs = uniqueBy([...draft.jobTitles, ...app.jobTitles.map((job) => job.name)], textKey)
      updateDraft({ ...draft, jobTitles: jobs.slice(0, LIMIT.jobs) })
      if (jobs.length > LIMIT.jobs) notify('jobLimit')
    }
  }

  function showSave(config: SearchConfig, item?: SavedSearch) {
    try {
      setModal({ kind: 'save', config: buildSearch(config, app.locations).config, item })
    } catch (error) {
      report(error)
      setPage('search')
    }
  }

  function requestRun(run: RunInfo) {
    if (running.current || busy) return
    try {
      const { config, links } = buildSearch(run.config, app.locations)
      if (links.length > LIMIT.confirmTabs) setModal({ kind: 'batch', run: { ...run, config } })
      else void execute({ ...run, config }, false)
    } catch (error) {
      report(error)
    }
  }

  async function execute(run: RunInfo, confirmed: boolean) {
    if (running.current) return
    running.current = true
    setModal(null)
    setActive(true)
    setLastOutcome(null)
    try {
      const result = await launchSearch({ ...run, confirmed, requestId: crypto.randomUUID() })
      setLastOutcome(result)
      if (result.status === 'success') notify(result.tabs.length === 1 ? 'openedOne' : 'opened', false, { n: result.tabs.length })
    } catch (error) {
      report(error)
      try {
        setApp(await readState())
      } catch {
        // Keep the existing UI usable when the storage service is unavailable.
      }
    } finally {
      running.current = false
      setActive(false)
    }
  }

  function savedAction(action: SavedAction, item: SavedSearch) {
    switch (action) {
      case 'run': requestRun({ config: item.config, source: 'saved', savedSearchId: item.id }); break
      case 'load': applySnapshot(item.config); break
      case 'edit':
        setEditing({ item, previous: editing?.previous ?? draft })
        setDraft(normalizeConfig(item.config, app.locations))
        setPage('search')
        break
      case 'pin': void dispatch({ type: 'pin', id: item.id }); break
      case 'delete': setModal({ kind: 'deleteSaved', item }); break
      default: setModal({ kind: action, item })
    }
  }

  function historyAction(action: HistoryAction, item: SearchHistory) {
    switch (action) {
      case 'reuse': applySnapshot(item.config); break
      case 'run': requestRun({ config: item.config, source: 'history' }); break
      case 'save': showSave(item.config); break
      case 'delete': void dispatch({ type: 'deleteHistory', id: item.id }); break
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      notify('copied', false)
    } catch {
      notify('copyFailed')
    }
  }

  async function updateSettings(patch: Partial<Settings>) {
    await dispatch({ type: 'settings', patch, draft: patch.rememberLastSearch ? editing?.previous ?? draft : undefined })
  }

  async function importData(backup: Backup, mode: 'merge' | 'replace') {
    const updated = await dispatch({ type: 'import', data: backup, mode })
    if (!updated) return
    if (mode === 'replace') {
      setEditing(null)
      setDraft(draftFrom(updated))
      setLastOutcome(null)
    }
    setModal(null)
    notify('imported', false)
  }

  const close = () => setModal(null)
  const successfulTabs = outcome?.tabs.filter((tab) => tab.status === 'success').length ?? 0

  return <>
    <div className="panel">
      <header className="app-header">
        <div className="identity">
          <img className="brand-icon" src={logoUrl} alt="" />
          <div className="brand-copy"><h1>Job Search Pro</h1><p>{t('tagline')}</p></div>
          <IconButton icon={SettingsIcon} label={t('settings')} className={page === 'settings' ? 'settings-active' : ''}
            onClick={() => setPage((current) => current === 'settings' ? 'search' : 'settings')} />
        </div>
        <nav className="nav-grid" aria-label={t('navigation')}>
          {(['search', 'saved', 'history'] as const).map((next) => <button key={next} type="button"
            aria-current={page === next ? 'page' : undefined} onClick={() => setPage(next)}>{t(next)}</button>)}
        </nav>
      </header>

      {actionable && <div className="launch-banner" role="status">
        <AlertCircle size={16} aria-hidden="true" />
        <div>
          <strong>{outcome.status === 'interrupted' ? t('interrupted') : outcome.status === 'partial'
            ? t('partial', { n: successfulTabs, total: outcome.tabs.length }) : t('launchFailed')}</strong>
          {failed.length > 0 && <p>{t('failedLocations', { names: failed.map((place) => locationLabel(place, failed)).join(', ') })}</p>}
          {outcome.status !== 'interrupted' && failed.length > 0 && <button type="button" className="link" disabled={busy}
            onClick={() => requestRun({ config: { ...outcome.config, locations: failed }, source: outcome.source })}>{t('retryFailed')}</button>}
        </div>
        <IconButton icon={X} label={t('close')} onClick={() => setDismissed(outcome.requestId)} />
      </div>}

      {page === 'search' && <SearchPage draft={draft} places={app.locations} contractKeywordLibrary={app.contractKeywordLibrary}
        settings={app.settings} t={t} busy={busy} editName={editing?.item.name} onContractKeyword={editContractKeyword}
        onDraft={updateDraft} onLibrary={(library) => setModal({ kind: 'library', library })} onJobs={putJobs} onPlace={quickPlace}
        onImportLocation={() => setModal({ kind: 'locationImport' })}
        onRun={(config) => requestRun({ config, source: 'search' })} onSave={() => showSave(draft, editing?.item)} onCancelEdit={cancelEdit}
        onCopy={(value) => void copy(value)} onNotice={notify} />}
      {page === 'saved' && <SavedPage items={app.savedSearches} t={t} busy={busy}
        onNew={() => showSave(editing?.previous ?? draft)} onSearch={() => setPage('search')} onAction={savedAction} />}
      {page === 'history' && <HistoryPage items={app.searchHistory} t={t} language={app.settings.language} busy={busy}
        onClear={() => setModal({ kind: 'clearHistory' })} onAction={historyAction} />}
      {page === 'settings' && <SettingsPage app={app} t={t} onChange={(patch) => void updateSettings(patch)}
        onImport={(backup) => setModal({ kind: 'import', backup })} onAction={(kind) => setModal({ kind })} onNotice={notify} />}

      <footer className="app-footer">
        <span>{t('footer')}</span>
        <a className="source-link" href={repositoryUrl} target="_blank" rel="noopener noreferrer"
          aria-label={t('sourceOnGitHub')} title={t('sourceOnGitHub')}>
          <Github size={14} aria-hidden="true" />
        </a>
      </footer>
    </div>

    {modal?.kind === 'library' && <LibraryDialog kind={modal.library} jobs={app.jobTitles} places={app.locations} draft={draft}
      t={t} onClose={close} onToggle={toggleEntry} onSelectAll={() => selectAll(modal.library)}
      onClear={() => updateDraft({ ...draft, [modal.library]: [] })} onJobs={putJobs} onPlace={putPlace} onDelete={removeEntry} />}
    {modal?.kind === 'locationImport' && <LocationImportDialog places={app.locations} t={t} onClose={close} onSave={putPlace} />}
    {modal?.kind === 'save' && <NameDialog title={t(modal.item ? 'saveChanges' : 'saveSearch')}
      name={modal.item?.name ?? searchName(modal.config, t)} config={modal.config} pinned={modal.item?.pinned}
      t={t} confirm={modal.item ? 'saveChanges' : 'saveSearch'} onClose={close} onSubmit={async (name, pinned) => {
        const updated = await dispatch({ type: 'save', id: modal.item?.id, name, pinned, config: modal.config })
        if (!updated) return
        if (modal.item) cancelEdit()
        close()
        setPage('saved')
        notify('savedNotice', false)
      }} />}
    {(modal?.kind === 'rename' || modal?.kind === 'duplicate') && <NameDialog title={t(modal.kind)}
      name={modal.kind === 'rename' ? modal.item.name : t('copyName', { name: modal.item.name })}
      t={t} onClose={close} onSubmit={async (name) => {
        if (await dispatch({ type: modal.kind, id: modal.item.id, name })) { close(); notify('savedNotice', false) }
      }} />}
    {modal?.kind === 'deleteSaved' && <Confirm title={t('deleteSaved')} body={<p>{modal.item.name}</p>} t={t} onClose={close}
      confirmLabel={t('delete')} danger onConfirm={async () => {
        if (await dispatch({ type: 'deleteSaved', id: modal.item.id })) {
          if (editing?.item.id === modal.item.id) cancelEdit()
          close()
        }
      }} />}
    {modal?.kind === 'batch' && <Confirm title={t('openBatch', { n: modal.run.config.locations.length })} t={t}
      body={<><p>{t('batchBody')}</p><p className="batch-places">{modal.run.config.locations.map((place) => place.searchText).join(' · ')}</p></>}
      confirmLabel={t('openTabs', { n: modal.run.config.locations.length })} onClose={close} onConfirm={() => execute(modal.run, true)} />}
    {modal?.kind === 'clearHistory' && <Confirm title={t('clearHistoryConfirm')} t={t} onClose={close} confirmLabel={t('clear')} danger
      onConfirm={async () => { if (await dispatch({ type: 'clearHistory' })) { setLastOutcome(null); close() } }} />}
    {modal?.kind === 'reset' && <Confirm title={t('resetConfirm')} body={<p>{t('resetBody')}</p>} t={t}
      onClose={close} confirmLabel={t('reset')} danger onConfirm={async () => {
        const updated = await dispatch({ type: 'reset' })
        if (updated) {
          setLastOutcome(null)
          setEditing(null)
          setDraft(draftFrom(updated))
          close()
          setPage('search')
        }
      }} />}
    {modal?.kind === 'import' && <Dialog title={t('importMode')} t={t} onClose={close}>
      <div className="dialog-form">
        <p className="dialog-copy">{t('importBody')}</p>
        <div className="action-pair">
          <button type="button" className="button secondary" onClick={() => setModal({ kind: 'replace', backup: modal.backup })}>{t('replace')}</button>
          <button type="button" className="button primary" onClick={() => void importData(modal.backup, 'merge')}>{t('merge')}</button>
        </div>
      </div>
    </Dialog>}
    {modal?.kind === 'replace' && <Confirm title={t('replaceConfirm')} t={t} onClose={close}
      confirmLabel={t('replace')} danger onConfirm={() => importData(modal.backup, 'replace')} />}
    {modal?.kind === 'privacy' && <Dialog title={t('privacy')} t={t} onClose={close}>
      <p className="dialog-copy">{t('privacyBody')}</p>
    </Dialog>}
    {modal?.kind === 'compatibility' && <Dialog title={t('compatibility')} t={t} onClose={close}>
      <p className="dialog-copy">{t('compatibilityBody')}</p>
      <a className="compatibility-link" target="_blank" rel="noopener noreferrer"
        href="https://www.linkedin.com/help/linkedin/answer/a507441/filter-and-sort-job-search-results">{t('compatibility')}<ExternalLink size={13} /></a>
    </Dialog>}

    {notice && <div className={`toast${notice.error ? ' toast-error' : ''}`} popover="manual"
      ref={(element) => { if (element && !element.matches(':popover-open')) element.showPopover() }}
      role={notice.error ? 'alert' : 'status'}>
      {notice.error ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}<span>{notice.message}</span>
      <IconButton icon={X} label={t('close')} onClick={() => setNotice(null)} />
    </div>}
  </>
}
