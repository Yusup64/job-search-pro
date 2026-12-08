import { useEffect, useRef, useState, type FormEvent } from 'react'
import { parseLinkedInLocationUrl, starterLocations } from '../core/linkedin-location'
import { cleanText, LIMIT, type Location } from '../core/model'
import { activeLocationUrl } from '../gateway'
import type { Translate } from '../i18n'
import type { PlaceFields } from './LibraryDialog'
import { Dialog } from './ui'

export function LocationImportDialog({ places, t, onClose, onSave }: {
  places: Location[]; t: Translate; onClose: () => void; onSave: (fields: PlaceFields) => Promise<boolean>;
}) {
  const [url, setUrl] = useState<string>()
  const [name, setName] = useState<string>()
  const [pending, setPending] = useState(false)
  const saving = useRef(false)
  const source = parseLinkedInLocationUrl(url ?? '')
  const known = source && (places.find((place) => place.geoId === source.geoId)
    ?? starterLocations.find((place) => place.geoId === source.geoId))
  const label = name ?? known?.name ?? source?.searchText.split(',')[0].trim() ?? ''

  useEffect(() => {
    let open = true
    void activeLocationUrl().then((current) => {
      if (open && current) setUrl((typed) => typed ?? current)
    }).catch(() => undefined)
    return () => { open = false }
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const placeName = cleanText(label)
    if (!source || !placeName || saving.current) return
    saving.current = true
    setPending(true)
    try {
      const saved = await onSave({
        name: placeName, geoId: source.geoId, type: known?.type ?? 'custom',
        searchText: known?.searchText ?? (source.searchText || placeName),
        countryName: known?.countryName, countryCode: known?.countryCode,
      })
      if (saved) onClose()
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  return <Dialog title={t('importLocationTitle')} t={t} onClose={onClose}>
    <form className="dialog-form" onSubmit={(event) => void submit(event)}>
      <p className="dialog-copy">{t('importLocationHint')}</p>
      <label className="labeled-input">
        <span>{t('locationLink')}</span>
        <input type="url" autoFocus required value={url ?? ''} disabled={pending}
          onChange={(event) => setUrl(event.target.value)} />
      </label>
      {url?.trim() && !source && <p className="text-error note" role="alert">{t('invalidLocationLink')}</p>}
      {source && <>
        <p className="muted note" role="status">{t('locationGeoId', { id: source.geoId })}</p>
        <label className="labeled-input">
          <span>{t('placeName')}</span>
          <input required maxLength={LIMIT.placeLength} value={label} disabled={pending}
            onChange={(event) => setName(event.target.value)} />
        </label>
      </>}
      <div className="action-pair">
        <button type="button" className="button secondary" onClick={onClose}>{t('cancel')}</button>
        <button type="submit" className="button primary" disabled={!source || !cleanText(label) || pending}>{t('save')}</button>
      </div>
    </form>
  </Dialog>
}
