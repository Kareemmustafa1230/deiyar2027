import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useAuth } from '../lib/store'
import { useLang } from '../lib/i18n'

const seenKey = (userId) => `messages-intro-seen:${userId}`
const PEOPLE = { priority: 'https://i.pravatar.cc/240?img=47', first: 'https://i.pravatar.cc/240?img=12', second: 'https://i.pravatar.cc/240?img=45' }

function wasSeen(userId) {
  try { return localStorage.getItem(seenKey(userId)) === '1' } catch { return true }
}

function markSeen(userId) {
  try { localStorage.setItem(seenKey(userId), '1') } catch { /* Private browsing: the intro may show again next time. */ }
}

function PreviewRow({ photo, unread }) {
  return (
    <div className={`relative flex items-center gap-4 rounded-3xl px-5 py-4 ${unread ? 'bg-[#f7f7f7]' : ''}`}>
      {unread && <span className="absolute start-1 top-1/2 size-2 -translate-y-1/2 rounded-full bg-[#e8384f]" />}
      <img src={photo} alt="" className="size-14 shrink-0 rounded-full object-cover md:size-16" />
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex justify-between gap-4"><span className="h-2.5 w-1/4 rounded-full bg-black/10" /><span className="h-2 w-12 rounded-full bg-black/10" /></div>
        <span className="block h-2.5 w-full rounded-full bg-black/10" />
        <span className="block h-2.5 w-3/5 rounded-full bg-black/10" />
      </div>
    </div>
  )
}

function InboxPreview() {
  return (
    <div dir="ltr" className="relative h-64 overflow-hidden bg-[#f7f7f7] md:h-auto" aria-hidden="true">
      <div className="absolute start-8 top-8 w-[34rem] rounded-ss-3xl bg-white shadow-[0_8px_40px_rgba(0,0,0,.08)] md:start-14 md:top-16">
        <div className="border-b border-black/10 px-8 py-6 text-3xl font-bold tracking-tight">Messages</div>
        <div className="px-3 pb-4 pt-4">
          <div className="mb-2 px-5 font-semibold">Priority</div>
          <PreviewRow photo={PEOPLE.priority} unread />
          <div className="mx-5 my-4 border-t border-black/10" />
          <div className="mb-1 px-5 font-semibold">Recent</div>
          <PreviewRow photo={PEOPLE.first} />
          <PreviewRow photo={PEOPLE.second} />
        </div>
      </div>
    </div>
  )
}

/** Explains the priority inbox the first time each user opens their messages. */
export default function MessagesIntro({ ready = true }) {
  const { t } = useLang()
  const { user } = useAuth()
  const userId = user?.id
  const [dismissed, setDismissed] = useState(() => !userId || wasSeen(userId))
  const open = ready && !dismissed
  const setOpen = (value) => setDismissed(!value)
  const confirm = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    markSeen(userId)
    confirm.current?.focus()
    const onKey = (e) => e.key === 'Escape' && setDismissed(true)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, userId])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[1500] flex items-end justify-center bg-black/45 sm:items-center sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="messages-intro-title"
            initial={{ y: 32, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 32, opacity: 0 }} transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            className="relative grid max-h-[94vh] w-full max-w-4xl overflow-y-auto rounded-t-[2rem] bg-white shadow-float sm:rounded-[2rem] md:min-h-[32rem] md:grid-cols-2 md:overflow-hidden">
            <InboxPreview />
            <div className="flex flex-col px-6 pb-6 pt-8 md:p-8 md:pt-24">
              <div className="flex-1 text-center">
                <h2 id="messages-intro-title" className="text-2xl font-bold leading-[1.6] md:text-3xl md:leading-[1.6]">{t('الآن، تظهر الرسائل العاجلة في الجزء العلوي', 'Priority messages now appear at the top')}</h2>
                <p className="mx-auto mt-3 max-w-sm leading-8 text-ink/60">{t('تعرّف بسهولة على الرسائل التي قد تتطلب اهتمامك الفوري.', 'Easily spot the messages that may need your attention right away.')}</p>
              </div>
              <button ref={confirm} type="button" className="mt-8 w-full rounded-2xl bg-[#222] py-4 font-semibold text-white transition hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink" onClick={() => setOpen(false)}>{t('حسنًا', 'Got it')}</button>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label={t('إغلاق', 'Close')} className="absolute end-4 top-4 z-10 grid size-10 place-items-center rounded-full bg-white/80 transition hover:bg-black/5 md:end-auto md:left-4">
              <X className="size-5" />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
