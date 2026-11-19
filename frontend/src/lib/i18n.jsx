import { createContext, useContext, useEffect, useMemo, useState } from 'react'

const LangCtx = createContext(null)

// Strings are written inline as t('عربي', 'English') so both languages live next to the UI that uses them.
export function LangProvider({ children }) {
  const [lang, setLang] = useState(() => localStorage.getItem('lang') || 'ar')

  useEffect(() => {
    localStorage.setItem('lang', lang)
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])

  const value = useMemo(() => {
    const ar = lang === 'ar'
    const locale = ar ? 'ar-SA-u-nu-latn' : 'en-US'
    return {
      lang,
      ar,
      dir: ar ? 'rtl' : 'ltr',
      toggle: () => setLang(ar ? 'en' : 'ar'),
      t: (a, e) => (ar ? a : e ?? a),
      // Accepts {ar,en} or {nameAr,nameEn} objects coming from the API.
      n: (o) => (!o ? '' : ar ? o.ar ?? o.nameAr ?? '' : o.en ?? o.nameEn ?? o.ar ?? o.nameAr ?? ''),
      money: (v) => `${Math.round(Number(v) || 0).toLocaleString(locale)} ${ar ? 'ر.س' : 'SAR'}`,
      num: (v) => (Number(v) || 0).toLocaleString(locale),
      // Calendar dates (YYYY-MM-DD) are shown as-is; moments are shown in Saudi time so every user sees the same
      // clock as the platform rules (check-in/out, the 48h claim window).
      date: (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => {
        if (!d) return ''
        const dateOnly = typeof d === 'string' && d.length === 10
        return new Date(dateOnly ? d + 'T00:00:00Z' : d).toLocaleDateString(locale, { ...opts, timeZone: dateOnly ? 'UTC' : 'Asia/Riyadh' })
      },
      // "ليلة / ليلتين / 3 ليالي / 11 ليلة" — counts read naturally in Arabic.
      nightsText: (n) => (ar ? (n === 1 ? 'ليلة واحدة' : n === 2 ? 'ليلتين' : n >= 3 && n <= 10 ? `${n} ليالي` : `${n} ليلة`) : `${n} ${n === 1 ? 'night' : 'nights'}`),
      time: (d) => new Date(d).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }),
    }
  }, [lang])

  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>
}

export const useLang = () => useContext(LangCtx)

export const statusText = {
  PendingPayment: ['ينتظر الدفع', 'Awaiting payment'],
  Confirmed: ['مؤكد', 'Confirmed'],
  CheckedIn: ['استلم الوحدة', 'Checked in'],
  Completed: ['انتهى', 'Completed'],
  Cancelled: ['ملغي', 'Cancelled'],
  Pending: ['تحت المراجعة', 'Pending'],
  Approved: ['منشور', 'Live'],
  Rejected: ['مرفوض', 'Rejected'],
  Hidden: ['مخفي', 'Hidden'],
  Accepted: ['مقبول', 'Accepted'],
  Arrived: ['وصل', 'Arrived'],
  Done: ['انتهى', 'Done'],
  Open: ['مفتوحة', 'Open'],
  Answered: ['تم الرد عليها', 'Answered'],
  Closed: ['مغلقة', 'Closed'],
}

export const directions = [
  ['الشمال', 'North'], ['الجنوب', 'South'], ['الشرق', 'East'], ['الغرب', 'West'],
  ['شمال شرق', 'North-east'], ['شمال غرب', 'North-west'], ['جنوب شرق', 'South-east'], ['جنوب غرب', 'South-west'],
]
export const directionKeys = ['North', 'South', 'East', 'West', 'NorthEast', 'NorthWest', 'SouthEast', 'SouthWest']
