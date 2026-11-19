import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { useLang } from '../lib/i18n'

/** Flattens <option> children (arrays, fragments, conditionals) into [{ value, label, disabled }]. */
function readOptions(children, out = []) {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return
    if (c.type === Fragment) return readOptions(c.props.children, out)
    if (c.type === 'option') {
      const label = c.props.children
      const value = c.props.value ?? (Array.isArray(label) ? label.join('') : String(label ?? ''))
      // `label` (like the native attribute) gives searchable text when the option's content is not plain text (e.g. has an image).
      out.push({ value: String(value), label, text: c.props.label ?? text(label), disabled: c.props.disabled })
    }
  })
  return out
}

function text(node) { return textOf(node) }
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : '')

/**
 * Drop-in, brand-styled replacement for <select>: same children (<option>) and the same onChange(e) with e.target.value,
 * so existing handlers keep working. The menu is portalled, so it is never clipped by scrolling tables or drawers.
 */
export default function Select({ value, onChange, children, className = 'input', disabled, title, name }) {
  const { t } = useLang()
  const options = useMemo(() => readOptions(children), [children])
  const current = options.find((o) => o.value === String(value ?? '')) || options[0]
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [q, setQ] = useState('')
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const menu = useRef(null)
  const id = useId()
  const searchable = options.length > 8
  const shown = q ? options.filter((o) => o.text.toLowerCase().includes(q.toLowerCase())) : options

  const place = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const below = window.innerHeight - r.bottom
    const height = Math.min(320, 52 + options.length * 40)
    const up = below < height + 12 && r.top > below
    const width = Math.min(Math.max(r.width, 200), window.innerWidth - 16)
    const rtl = document.documentElement.dir === 'rtl'
    // Anchor the menu to the trigger's start edge (right in Arabic) and keep it on screen.
    const left = Math.min(Math.max(8, rtl ? r.right - width : r.left), window.innerWidth - width - 8)
    setPos({ left, width, top: up ? undefined : r.bottom + 6, bottom: up ? window.innerHeight - r.top + 6 : undefined, maxHeight: Math.max(160, (up ? r.top : below) - 16) })
  }

  useLayoutEffect(() => { if (open) place() }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!menu.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false) }
    const reflow = (e) => { if (!menu.current?.contains(e.target)) place() }
    document.addEventListener('mousedown', close)
    window.addEventListener('scroll', reflow, true)
    window.addEventListener('resize', reflow)
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('scroll', reflow, true); window.removeEventListener('resize', reflow) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const show = () => {
    if (disabled) return
    setQ('')
    setActive(Math.max(0, options.indexOf(current)))
    setOpen(true)
  }
  const pick = (o) => {
    if (!o || o.disabled) return
    setOpen(false)
    btn.current?.focus()
    if (o.value !== String(value ?? '')) onChange?.({ target: { value: o.value, name } })
  }
  const onKey = (e) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show() }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.current?.focus() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]) }
    else if (e.key === 'Tab') setOpen(false)
  }
  useEffect(() => { menu.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }) }, [active, open])

  return (
    <>
      <button ref={btn} type="button" title={title} disabled={disabled} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={id}
        className={`${className} flex items-center justify-between gap-2 text-start disabled:opacity-50 ${open ? 'border-brand-400 ring-4 ring-brand-100' : ''}`}>
        <span className="min-w-0 truncate">{current?.label}</span>
        <ChevronDown className={`size-4 shrink-0 text-brand-600 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && pos && createPortal(
        <div ref={menu} id={id} role="listbox" onKeyDown={onKey}
          className="fixed z-[2000] flex flex-col overflow-hidden rounded-2xl border border-brand-100 bg-white p-1.5 text-sm text-ink shadow-[0_18px_50px_-12px_rgba(29,60,78,0.35)]"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}>
          {searchable && (
            <div className="relative mb-1">
              <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/35" />
              <input autoFocus className="w-full rounded-xl bg-sand py-2 pe-3 ps-9 text-sm outline-none focus:ring-2 focus:ring-brand-100" placeholder={t('ابحث…', 'Search…')}
                value={q} onChange={(e) => { setQ(e.target.value); setActive(0) }} />
            </div>
          )}
          <div className="overflow-y-auto">
            {shown.length === 0 && <div className="px-3 py-2 text-ink/40">{t('لا توجد نتائج', 'No results')}</div>}
            {shown.map((o, i) => {
              const sel = o.value === current?.value
              return (
                <div key={o.value + i} data-i={i} role="option" aria-selected={sel} onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 transition ${o.disabled ? 'cursor-not-allowed opacity-40' : ''} ${sel ? 'bg-brand-50 font-semibold text-brand-700' : i === active ? 'bg-sand' : ''}`}>
                  <span className="min-w-0 truncate">{o.label}</span>
                  {sel && <Check className="size-4 shrink-0 text-brand-600" />}
                </div>
              )
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
