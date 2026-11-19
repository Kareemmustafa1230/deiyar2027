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

export const defaultQuickReplies = (isHost, t) => (isHost
  ? [
    t('أهلًا وسهلًا بك. كيف يمكنني مساعدتك؟', 'Hello and welcome! How can I help?'),
    t('شكرًا لتواصلك، سأتأكد من التفاصيل وأرد عليك قريبًا.', 'Thanks for reaching out. I will check the details and reply soon.'),
    t('أهلًا بك، ونتمنى لك إقامة سعيدة.', 'Thank you for staying with us. We hope you enjoy your stay.'),
  ]
  : [
    t('السلام عليكم، أود الاستفسار عن المكان.', 'Hello, I have a question about your place.'),
    t('هل هذه التواريخ متاحة؟', 'Are these dates available?'),
    t('شكرًا لك على الرد.', 'Thank you for your reply.'),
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
