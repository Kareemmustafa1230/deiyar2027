import { useCallback, useState } from 'react'

export const MAX_QUICK_REPLIES = 20
export const MAX_QUICK_REPLY_LENGTH = 300

const storageKey = (userId) => `inbox-prefs:${userId}`
const DEFAULTS = { quickReplies: null, suggestions: true, archived: {} }

function read(userId) {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(storageKey(userId)) || '{}') } } catch { return DEFAULTS }
}

/** Inbox preferences for one user, kept in this browser. */
export function useInboxPrefs(userId) {
  const [prefs, setPrefs] = useState(() => read(userId))
  const update = useCallback((patch) => setPrefs((current) => {
    const next = { ...current, ...patch }
    try { localStorage.setItem(storageKey(userId), JSON.stringify(next)) } catch { /* Private browsing: the choice lasts for this visit. */ }
    return next
  }), [userId])
  return [prefs, update]
}

/** A quick reply has a short title (shown on its card) and the text that goes into the message box. */
export const normalizeReply = (r) => (typeof r === 'string' ? { title: r.split(/[.،,!؟?\n]/)[0].slice(0, 40), text: r } : { title: r.title || r.text.slice(0, 40), text: r.text })

/** Fills {الاسم}/{name} with the other person's first name and {المكان}/{place} with the listing title. */
export const fillReply = (text, { name = '', place = '' } = {}) => text
  .replace(/\{(الاسم|name)\}/g, name).replace(/\{(المكان|place)\}/g, place).replace(/\s+([،,.])/g, '$1').replace(/ {2,}/g, ' ').trim()

export const defaultQuickReplies = (isHost, t) => (isHost
  ? [
    { title: t('رسالة ترحيب', 'Welcome message'), text: t('أهلًا {الاسم}، يسعدنا استضافتك في {المكان}. إذا كان لديك أي سؤال قبل وصولك فأنا في الخدمة.', 'Hi {name}, we are happy to host you at {place}. If you have any questions before you arrive, just ask.') },
    { title: t('إتاحة تسجيل الوصول مبكرًا', 'Early check-in is OK'), text: t('بالتأكيد {الاسم}، يمكنك تسجيل الوصول في الوقت الذي حدّدته.', 'Sure {name}, you can check in at the time you mentioned.') },
    { title: t('إتاحة تسجيل المغادرة في وقت متأخر', 'Late check-out is OK'), text: t('بالتأكيد {الاسم}، يمكنك تسجيل المغادرة في الوقت الذي حدّدته.', 'Sure {name}, you can check out at the time you mentioned.') },
    { title: t('بعد الليلة الأولى', 'After the first night'), text: t('مرحبًا {الاسم}، أتمنى أن يكون الدخول قد تم بسهولة وأنكم مرتاحون في المكان. إذا احتجتم أي شيء أخبروني.', 'Hi {name}, I hope check-in went smoothly and you are settling in well. Let me know if you need anything.') },
    { title: t('بعد المغادرة', 'After check-out'), text: t('مرحبًا {الاسم}، أتمنى أن تكون إقامتك قد نالت إعجابك. سيسعدني أن تضيف تقييمك لإقامتك في ديار.', 'Hi {name}, I hope you enjoyed your stay. I would appreciate it if you left a review on Diyar.') },
  ]
  : [
    { title: t('استفسار عن المكان', 'Question about the place'), text: t('السلام عليكم {الاسم}، أود الاستفسار عن {المكان}.', 'Hello {name}, I have a question about {place}.') },
    { title: t('التواريخ المتاحة', 'Available dates'), text: t('هل التواريخ التي اخترتها متاحة؟', 'Are the dates I picked available?') },
    { title: t('موعد الوصول', 'Arrival time'), text: t('مرحبًا {الاسم}، سنصل بإذن الله في الموعد المحدد لتسجيل الوصول.', 'Hi {name}, we will arrive at the usual check-in time.') },
    { title: t('شكر', 'Thank you'), text: t('شكرًا لك على الرد.', 'Thank you for your reply.') },
  ])

/** A conversation stays archived until a newer message arrives in it. */
export const isArchived = (conversation, archived) => {
  const at = archived[conversation.user.id]
  return !!at && new Date(conversation.at) <= new Date(at)
}

/** Short replies chosen by simple keyword rules. Nothing is sent until the user reviews it and presses send. */
export function suggestReplies(message, { isHost, booking, t }) {
  const text = (message || '').toLowerCase()
  const has = (pattern) => pattern.test(text)
  const out = []
  if (has(/شكر|يعطيك العافية|جزاك|thank/)) out.push(t('عفوًا، نسعد بخدمتك.', 'You are welcome!'))
  if (has(/السلام|مرحب|هلا|^hi\b|hello/)) out.push(t('وعليكم السلام، أهلًا بك. كيف يمكنني مساعدتك؟', 'Hello! How can I help?'))
  if (has(/دخول|وصول|خروج|check.?in|check.?out|arriv/) && booking?.property?.checkInTime) {
    out.push(t(`الدخول من الساعة ${booking.property.checkInTime} والخروج حتى الساعة ${booking.property.checkOutTime}.`, `Check-in is from ${booking.property.checkInTime} and check-out is by ${booking.property.checkOutTime}.`))
  }
  if (has(/متاح|فاضي|available|تواريخ/)) out.push(t('سأتأكد من التواريخ وأرد عليك قريبًا.', 'I will check the dates and get back to you soon.'))
  if (has(/\?|؟|ممكن|هل /)) out.push(isHost ? t('بالتأكيد، سأتحقق وأرد عليك قريبًا.', 'Sure, I will check and reply soon.') : t('حسنًا، شكرًا لك.', 'Great, thank you.'))
  if (out.length === 0) out.push(t('حسنًا، شكرًا لك.', 'Great, thank you.'))
  return [...new Set(out)].slice(0, 3)
}

const riyadhDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' })

/** Where a stay is today: cancelled, current (guests in the place), upcoming or past. */
export function stayPhase(b) {
  if (!b) return null
  if (b.status === 'Cancelled') return 'cancelled'
  const today = riyadhDay(new Date())
  if (b.checkIn <= today && b.checkOut > today) return 'current'
  if (b.checkIn > today) return 'upcoming'
  return 'past'
}

/** Short status shown above a conversation: "Checking in today", "Cancelled", or the dates. */
export function stayLabel(b, t, date) {
  if (!b) return null
  const today = riyadhDay(new Date())
  const range = `${date(b.checkIn, { day: 'numeric', month: 'short' })} – ${date(b.checkOut, { day: 'numeric', month: 'short' })}`
  if (b.status === 'Cancelled') return `${t('ملغى', 'Cancelled')} • ${range}`
  if (b.checkIn === today) return t('تسجيل الوصول اليوم', 'Checking in today')
  if (b.checkOut === today) return t('المغادرة اليوم', 'Checking out today')
  if (b.checkIn < today && b.checkOut > today) return t('مقيم حاليًا', 'Staying now')
  return range
}

/** "Abdulrahman's group of 2" for hosts when several guests are coming; otherwise the person's name. */
export function conversationTitle(user, booking, isHost, t, num) {
  const first = user.fullName.split(' ')[0]
  return isHost && booking?.guests > 1
    ? t(`مجموعة ${first} وعدد ضيوفها ${num(booking.guests)}`, `${first}'s group of ${booking.guests}`)
    : user.fullName
}

/** Puts text into the open conversation's message box (the booking panel's welcome card uses it). */
export const composeInsert = (text) => window.dispatchEvent(new CustomEvent('compose-insert', { detail: text }))
