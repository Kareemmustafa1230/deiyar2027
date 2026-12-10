import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Bell, BellOff } from 'lucide-react'
import { Spinner } from './ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/store'
import { useLang } from '../lib/i18n'

/** Bell in the header that opens the latest notifications in a drop-down, marking them read once seen. */
export default function NotificationBell({ className = '' }) {
  const { unread, setUnread } = useAuth()
  const { t, date, time } = useLang()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState(null)
  const ref = useRef()
  const nav = useNavigate()
  const { pathname } = useLocation()

  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  // New notifications arriving while the list is open appear at the top.
  useEffect(() => {
    const add = (e) => setItems((list) => (list ? [{ ...e.detail, id: e.detail.id || crypto.randomUUID(), isRead: false, createdAt: e.detail.createdAt || new Date().toISOString() }, ...list] : list))
    window.addEventListener('app-notification', add)
    return () => window.removeEventListener('app-notification', add)
  }, [])

  const toggle = async () => {
    const next = !open
    setOpen(next)
    if (!next) return
    try {
      const list = await api.get('/api/me/notifications')
      setItems(list)
      if (list.some((x) => !x.isRead)) { await api.post('/api/me/notifications/read'); setUnread(0) }
    } catch { setItems((l) => l || []) }
  }
  const go = (x) => { setOpen(false); if (x.link) nav(x.link) }

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={toggle} aria-label={t('الإشعارات', 'Notifications')} aria-expanded={open}
        className={`relative grid size-10 place-items-center rounded-full transition hover:bg-black/5 ${className}`}>
        <Bell className="size-5" />
        {unread > 0 && <span className="absolute end-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-coral px-1 text-[10px] font-bold leading-4 text-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
            className="fixed inset-x-3 top-16 z-[1100] overflow-hidden rounded-2xl bg-white text-ink shadow-float sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-2 sm:w-96">
            <div className="flex items-center justify-between border-b border-black/5 px-4 py-3">
              <span className="font-semibold">{t('الإشعارات', 'Notifications')}</span>
            </div>
            <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
              {!items ? <div className="grid place-items-center py-10"><Spinner /></div>
                : !items.length ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-sm text-ink/50"><BellOff className="size-6" />{t('لا توجد لديك إشعارات', 'No notifications')}</div>
                ) : items.map((x) => (
                  <button key={x.id} type="button" onClick={() => go(x)}
                    className={`flex w-full gap-3 border-b border-black/5 px-4 py-3 text-start transition last:border-0 hover:bg-brand-50/50 ${!x.isRead ? 'bg-brand-50/60' : ''}`}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-700"><Bell className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{x.title}</span>
                      <span className="line-clamp-2 block text-xs leading-5 text-ink/65">{x.body}</span>
                      <span className="mt-0.5 block text-[11px] text-ink/40">{date(x.createdAt, { day: 'numeric', month: 'short' })} · {time(x.createdAt)}</span>
                    </span>
                    {!x.isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" />}
                  </button>
                ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
