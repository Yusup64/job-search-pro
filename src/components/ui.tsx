import { useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Plus, Search, X, type LucideIcon } from 'lucide-react'
import type { Translate } from '../i18n'

export function IconButton({ icon: Icon, label, onClick, disabled, className = '' }: {
  icon: LucideIcon; label: string; onClick: () => void; disabled?: boolean; className?: string
}) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={label}
    onClick={onClick} disabled={disabled}>
    <Icon size={15} aria-hidden="true" />
  </button>
}

export function Chip({ children, onRemove, label, negative = false }: {
  children: ReactNode; onRemove: () => void; label: string; negative?: boolean
}) {
  return <span className={`chip${negative ? ' chip-negative' : ''}`}>
    <span className="chip-text">{children}</span>
    <button type="button" aria-label={label} title={label} onClick={onRemove}><X size={12} aria-hidden="true" /></button>
  </span>
}

export function AddField({ placeholder, label, onAdd, multiline = false }: {
  placeholder: string; label: string; onAdd: (value: string) => boolean | Promise<boolean>; multiline?: boolean
}) {
  const [value, setValue] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const field = useRef<HTMLInputElement>(null)
  async function submit(raw: string) {
    if (!raw.trim() || busy.current) return
    busy.current = true
    setPending(true)
    try {
      if (await onAdd(raw)) setValue('')
    } finally {
      busy.current = false
      setPending(false)
      field.current?.focus()
    }
  }

  function paste(event: ClipboardEvent<HTMLInputElement>) {
    const raw = event.clipboardData.getData('text')
    if (!multiline || !/[\r\n]/u.test(raw.trim())) return
    event.preventDefault()
    void submit(raw)
  }

  return <form className="add-field" onSubmit={(event) => { event.preventDefault(); void submit(value) }}>
    <input ref={field} value={value} onChange={(event) => setValue(event.target.value)} onPaste={paste}
      aria-label={placeholder.replace('…', '')} placeholder={placeholder} autoComplete="off" readOnly={pending} />
    <button type="submit" className="icon-button ink-blue" aria-label={label} title={label}
      onMouseDown={(event) => event.preventDefault()} disabled={pending || !value.trim()}>
      <Plus size={16} aria-hidden="true" />
    </button>
  </form>
}

export function FilterInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="filter-field">
    <Search size={14} aria-hidden="true" />
    <input type="search" aria-label={label.replace('…', '')} placeholder={label} value={value}
      onChange={(event) => onChange(event.target.value)} />
  </label>
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={onChange} /><span>{children}</span></label>
}

export function DropSelect<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void
}) {
  return <label className="select-field">
    <span>{label}</span>
    <span className="select-wrap">
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </span>
  </label>
}

export function Dialog({ title, t, onClose, children }: {
  title: string; t: Translate; onClose: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    dialog?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  return createPortal(<dialog ref={ref} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose() }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div className="dialog-inner">
      <div className="dialog-heading">
        <h2 id={id}>{title}</h2>
        <IconButton icon={X} label={t('close')} onClick={onClose} />
      </div>
      {children}
    </div>
  </dialog>, document.body)
}

export function Confirm({ title, body, t, confirmLabel, onConfirm, onClose, danger }: {
  title: string; body?: ReactNode; t: Translate; confirmLabel: string; onConfirm: () => void | Promise<void>;
  onClose: () => void; danger?: boolean
}) {
  const [pending, setPending] = useState(false)
  async function confirm(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    try {
      await onConfirm()
    } finally {
      setPending(false)
    }
  }
  return <Dialog title={title} t={t} onClose={onClose}>
    <form className="dialog-form" onSubmit={(event) => void confirm(event)}>
      {body && <div className="dialog-copy">{body}</div>}
      <div className="action-pair">
        <button type="button" className="button secondary" onClick={onClose} data-autofocus>{t('cancel')}</button>
        <button type="submit" className={`button ${danger ? 'danger' : 'primary'}`} disabled={pending}>{confirmLabel}</button>
      </div>
    </form>
  </Dialog>
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return <div className="empty-state">
    <span className="empty-icon"><Icon size={20} aria-hidden="true" /></span>
    <strong>{title}</strong>
    {body && <p>{body}</p>}
    {action}
  </div>
}
