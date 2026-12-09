import { useRef, type ChangeEvent } from 'react'
import { ChevronRight, Download, FileUp, HelpCircle, Shield, Trash2 } from 'lucide-react'
import { version } from '../../package.json'
import { ALL_DATES, HISTORY_RETENTION, LANGUAGES, LIMIT, SORT_ORDERS, type AppState, type Backup, type Settings } from '../core/model'
import { AppError } from '../core/search'
import { parseBackup } from '../core/state'
import { dateLabel, type Text, type Translate } from '../i18n'
import { Check, DropSelect } from './ui'

const languageNames = { en: 'English', 'zh-CN': '简体中文', fr: 'Français' } as const

export function SettingsPage({ app, t, onChange, onImport, onAction, onNotice }: {
  app: AppState; t: Translate; onChange: (patch: Partial<Settings>) => void;
  onImport: (backup: Backup) => void; onAction: (action: 'privacy' | 'compatibility' | 'clearHistory' | 'reset') => void;
  onNotice: (key: Text) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const { settings } = app
  const periods = Array.from(new Set([...ALL_DATES, settings.defaultDatePostedSeconds]))

  async function checkFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > LIMIT.backupBytes) throw new AppError('invalidBackup')
      onImport(parseBackup(JSON.parse(await file.text()) as unknown))
    } catch (error) {
      onNotice(error instanceof AppError ? error.issue : 'invalidBackup')
    }
  }

  function download() {
    const { lastLaunch: _lastLaunch, settings: { highlightLinkedInJobs: _highlightLinkedInJobs, ...settings }, ...data } = app
    const backup = { ...data, settings }
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    const today = new Date()
    const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((value) => String(value).padStart(2, '0')).join('-')
    link.href = url
    link.download = `job-search-pro-backup-${date}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <main className="view settings-view" aria-label={t('settings')}>
    <h2>{t('settings')}</h2>
    <section className="settings-group">
      <h3>{t('general')}</h3>
      <DropSelect label={t('language')} value={settings.language}
        options={LANGUAGES.map((value) => ({ value, label: languageNames[value] }))} onChange={(language) => onChange({ language })} />
      <DropSelect label={t('defaultDate')} value={String(settings.defaultDatePostedSeconds)}
        options={periods.map((value) => ({ value: String(value), label: dateLabel(value, t, true) }))}
        onChange={(value) => onChange({ defaultDatePostedSeconds: value === 'null' ? null : Number(value) })} />
      <DropSelect label={t('defaultSort')} value={settings.defaultSortOrder}
        options={SORT_ORDERS.map((value) => ({ value, label: t(value) }))} onChange={(defaultSortOrder) => onChange({ defaultSortOrder })} />
      <Check checked={settings.rememberLastSearch} onChange={() => onChange({ rememberLastSearch: !settings.rememberLastSearch })}>{t('remember')}</Check>
      <Check checked={settings.openTabsInBackground} onChange={() => onChange({ openTabsInBackground: !settings.openTabsInBackground })}>{t('backgroundTabs')}</Check>
    </section>
    <section className="settings-group" aria-labelledby="linkedin-job-settings">
      <h3 id="linkedin-job-settings">{t('linkedinJobs')}</h3>
      <button type="button" className="settings-switch" role="switch" aria-checked={settings.highlightLinkedInJobs}
        aria-describedby="linkedin-job-settings-hint" onClick={() => onChange({ highlightLinkedInJobs: !settings.highlightLinkedInJobs })}>
        <span>{t('highlightLinkedInJobs')}</span>
        <span className="settings-switch-track" aria-hidden="true" />
      </button>
      <p className="settings-hint" id="linkedin-job-settings-hint">{t('highlightLinkedInJobsHint')}</p>
    </section>
    <section className="settings-group">
      <h3>{t('storage')}</h3>
      <Check checked={settings.saveHistory} onChange={() => onChange({ saveHistory: !settings.saveHistory })}>{t('saveHistory')}</Check>
      <DropSelect label={t('retention')} value={String(settings.historyRetentionDays)}
        options={HISTORY_RETENTION.map((value) => ({ value: String(value), label: t('days', { n: value }) }))}
        onChange={(value) => onChange({ historyRetentionDays: Number(value) as Settings['historyRetentionDays'] })} />
      <div className="settings-actions">
        <button type="button" className="settings-action" onClick={download}><Download size={15} />{t('export')}<ChevronRight size={14} /></button>
        <button type="button" className="settings-action" onClick={() => fileInput.current?.click()}><FileUp size={15} />{t('import')}<ChevronRight size={14} /></button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(event) => void checkFile(event)} />
        <button type="button" className="settings-action text-error" onClick={() => onAction('clearHistory')}
          disabled={!app.searchHistory.length}><Trash2 size={15} />{t('clearHistory')}<ChevronRight size={14} /></button>
        <button type="button" className="settings-action text-error" onClick={() => onAction('reset')}><Trash2 size={15} />{t('resetData')}<ChevronRight size={14} /></button>
      </div>
    </section>
    <section className="settings-group">
      <h3>{t('about')}</h3>
      <p className="settings-version">{t('version')} <span>{version}</span></p>
      <div className="settings-actions">
        <button type="button" className="settings-action" onClick={() => onAction('privacy')}><Shield size={15} />{t('privacy')}<ChevronRight size={14} /></button>
        <button type="button" className="settings-action" onClick={() => onAction('compatibility')}><HelpCircle size={15} />{t('compatibility')}<ChevronRight size={14} /></button>
      </div>
    </section>
  </main>
}
