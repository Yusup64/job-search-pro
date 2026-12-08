import { useState, type MouseEvent, type ReactNode } from 'react'
import { Bookmark, CirclePlay, Clock3, Copy, Ellipsis, MapPin, Pencil, Pin, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { LIMIT, locationLabel, textKey, WORKPLACES, type SavedSearch, type SearchConfig, type SearchHistory, type Settings } from '../core/model'
import { counts, dateLabel, type Text, type Translate } from '../i18n'
import { Check, Dialog, EmptyState, FilterInput, IconButton } from './ui'

export type SavedAction = 'edit' | 'run' | 'load' | 'rename' | 'duplicate' | 'pin' | 'delete'
export type HistoryAction = 'reuse' | 'run' | 'save' | 'delete'

export function searchName(config: SearchConfig, t: Translate) {
  const role = config.jobTitles[0] ?? ''
  const location = config.locations[0]
  return role && location ? t('namedSearch', { role, location: locationLabel(location, config.locations) }) : role
}

export function searchFacts(config: SearchConfig, t: Translate) {
  const work = !config.workplace.length || config.workplace.length === WORKPLACES.length
    ? t('anyWorkplace') : config.workplace.map((value) => t(value)).join(' · ')
  const employment = !config.employmentTypes.length || config.employmentTypes.length === 6
    ? t('anyEmployment') : config.employmentTypes.map((value) => t(value)).join(', ')
  return { work, employment, date: dateLabel(config.datePostedSeconds, t, true) }
}

function matchesSearch(config: SearchConfig, filter: string, name = '') {
  const tokens = [name, ...config.jobTitles, ...config.locations.flatMap((location) => [location.name, location.searchText]),
    ...config.includeKeywords, ...config.excludeKeywords, ...config.contractKeywords]
  const haystack = textKey(tokens.join(' '))
  return textKey(filter).split(' ').every((token) => haystack.includes(token))
}

function LocationLine({ config }: { config: SearchConfig }) {
  return <p className="card-locations">
    <MapPin size={13} aria-hidden="true" />
    <span>{config.locations.map((location) => locationLabel(location, config.locations)).join(', ')}</span>
  </p>
}

export function SavedPage({ items, t, busy, onNew, onSearch, onAction }: {
  items: SavedSearch[]; t: Translate; busy: boolean; onNew: () => void; onSearch: () => void;
  onAction: (action: SavedAction, item: SavedSearch) => void;
}) {
  const [filter, setFilter] = useState('')
  const shown = items.filter((item) => matchesSearch(item.config, filter, item.name))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)

  function handleMenu(event: MouseEvent<HTMLButtonElement>, action: SavedAction, item: SavedSearch) {
    event.currentTarget.closest('details')?.removeAttribute('open')
    onAction(action, item)
  }

  return <main className="view list-view" aria-label={t('savedSearches')}>
    <div className="list-heading">
      <h2>{t('savedSearches')}</h2>
      <button type="button" className="button primary small" onClick={onNew}><Plus size={14} />{t('new')}</button>
    </div>
    <FilterInput label={t('findSaved')} value={filter} onChange={setFilter} />
    {!items.length && <EmptyState icon={Bookmark} title={t('emptySaved')} body={t('emptySavedBody')}
      action={<button type="button" className="button secondary small ink-blue" onClick={onSearch}>{t('search')}</button>} />}
    {!!items.length && !shown.length && <EmptyState icon={Bookmark} title={t('noMatches')} />}
    <div className="card-list">
      {shown.map((item) => {
        const { work, employment, date } = searchFacts(item.config, t)
        return <article className="search-card" key={item.id}>
          <div className="card-heading">
            <h3>{item.pinned ? <Pin size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />}<span>{item.name}</span></h3>
            <details className="card-menu" name="preset-menu">
              <summary aria-label={t('moreActions', { name: item.name })}><Ellipsis size={17} /></summary>
              <div className="menu-options">
                {([
                  ['load', 'loadFilters', RotateCcw], ['rename', 'rename', Pencil],
                  ['duplicate', 'duplicate', Copy], ['pin', item.pinned ? 'unpin' : 'pin', Pin], ['delete', 'delete', Trash2],
                ] as const).map(([action, label, Icon]) => <button type="button" key={action}
                  className={action === 'delete' ? 'text-error' : ''} onClick={(event) => handleMenu(event, action, item)}>
                  <Icon size={14} aria-hidden="true" />{t(label)}
                </button>)}
              </div>
            </details>
          </div>
          <div className="card-meta">
            <p>{item.config.jobTitles.join(' · ')}</p>
            <LocationLine config={item.config} />
            <p>{[work, date, employment, ...item.config.contractKeywords].join(' · ')}</p>
          </div>
          <div className="action-pair card-actions">
            <button type="button" className="button primary small" disabled={busy} onClick={() => onAction('run', item)}>
              <CirclePlay size={14} />{t('runSearch')}
            </button>
            <button type="button" className="button secondary small" onClick={() => onAction('edit', item)}>
              <Pencil size={13} />{t('edit')}
            </button>
          </div>
        </article>
      })}
    </div>
  </main>
}

function midnight(now: Date, daysAgo = 0) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime()
}

export function HistoryPage({ items, language, t, busy, onClear, onAction }: {
  items: SearchHistory[]; language: Settings['language']; t: Translate; busy: boolean;
  onClear: () => void; onAction: (action: HistoryAction, item: SearchHistory) => void;
}) {
  const [filter, setFilter] = useState('')
  const [range, setRange] = useState(0)
  const now = new Date()
  const today = midnight(now)
  const yesterday = midnight(now, 1)
  const start = range ? midnight(now, range - 1) : 0
  const shown = items.filter((item) => item.lastRunAt >= start && matchesSearch(item.config, filter))
  const groups = [
    { label: 'today', items: shown.filter((item) => item.lastRunAt >= today) },
    { label: 'yesterday', items: shown.filter((item) => item.lastRunAt < today && item.lastRunAt >= yesterday) },
    { label: 'earlier', items: shown.filter((item) => item.lastRunAt < yesterday) },
  ] as const
  const timeOnly = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const dayAndTime = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

  return <main className="view list-view" aria-label={t('searchHistory')}>
    <div className="list-heading">
      <h2>{t('searchHistory')}</h2>
      <IconButton icon={Trash2} label={t('clearHistory')} onClick={onClear} disabled={items.length === 0} />
    </div>
    <FilterInput label={t('findHistory')} value={filter} onChange={setFilter} />
    <div className="history-ranges">
      {[0, 1, 7, 30].map((days) => <button key={days} type="button" className="date-button"
        aria-pressed={range === days} onClick={() => setRange(days)}>
        {days === 0 ? t('all') : days === 1 ? t('today') : t('days', { n: days })}
      </button>)}
    </div>
    {!items.length && <EmptyState icon={Clock3} title={t('emptyHistory')} body={t('emptyHistoryBody')} />}
    {!!items.length && !shown.length && <EmptyState icon={Clock3} title={t('noMatches')} />}
    {groups.filter((group) => group.items.length > 0).map((group) => <section key={group.label} className="history-group">
      <h3>{t(group.label)}</h3>
      <div className="card-list">
        {group.items.map((item) => {
          const { work, date } = searchFacts(item.config, t)
          return <article className="search-card history-card" key={item.id}>
            <div className="card-heading">
              <h4>{searchName(item.config, t)}</h4>
              <time dateTime={new Date(item.lastRunAt).toISOString()}>
                {(group.label === 'earlier' ? dayAndTime : timeOnly).format(item.lastRunAt)}
              </time>
            </div>
            <div className="card-meta">
              <LocationLine config={item.config} />
              <p>{[date, work, counts(item.lastLaunchResult.successCount, 'tabCount', t),
                item.runCount > 1 ? t('runs', { n: item.runCount }) : ''].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="history-actions">
              <div className="flex items-center">
                <IconButton icon={Bookmark} label={t('saveSearch')} onClick={() => onAction('save', item)} />
                <IconButton icon={Trash2} label={t('deleteHistory')} onClick={() => onAction('delete', item)} />
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className="button secondary small ink-blue" onClick={() => onAction('reuse', item)}>{t('reuse')}</button>
                <button type="button" className="button primary small" disabled={busy} onClick={() => onAction('run', item)}>{t('runAgain')}</button>
              </div>
            </div>
          </article>
        })}
      </div>
    </section>)}
  </main>
}

export function NameDialog({ title, name: initial, config, pinned: initialPinned, t, onClose, onSubmit, confirm = 'save' }: {
  title: string; name: string; config?: SearchConfig; pinned?: boolean; t: Translate; onClose: () => void;
  onSubmit: (name: string, pinned: boolean) => Promise<void>; confirm?: Text;
}) {
  const [name, setName] = useState(initial.slice(0, LIMIT.savedName))
  const [pinned, setPinned] = useState(initialPinned ?? false)
  const [pending, setPending] = useState(false)
  const facts = config ? searchFacts(config, t) : undefined
  let summary: ReactNode
  if (config && facts) {
    summary = <div className="save-summary">
      <span>{t('configuration')}</span>
      <p>{counts(config.jobTitles.length, 'jobCount', t)} · {counts(config.locations.length, 'locationCount', t)}</p>
      <span>{facts.work} · {facts.date}</span>
    </div>
  }
  async function submit() {
    if (pending) return
    setPending(true)
    try {
      await onSubmit(name, pinned)
    } finally {
      setPending(false)
    }
  }
  return <Dialog title={title} t={t} onClose={onClose}>
    <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <label className="labeled-input">
        <span>{t('searchName')}</span>
        <input required data-autofocus value={name} onChange={(event) => setName(event.target.value)} maxLength={LIMIT.savedName} />
      </label>
      {summary}
      {config && <Check checked={pinned} onChange={() => setPinned((value) => !value)}>{t('pin')}</Check>}
      <div className="action-pair">
        <button type="button" className="button secondary" onClick={onClose}>{t('cancel')}</button>
        <button type="submit" className="button primary" disabled={pending || !name.trim()}>{t(confirm)}</button>
      </div>
    </form>
  </Dialog>
}
