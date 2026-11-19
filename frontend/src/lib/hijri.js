/** Hijri (Umm al-Qura, the Saudi official calendar) date for a yyyy-mm-dd string or Date. */
export function hijri(value, lang = 'ar', opts = { day: 'numeric', month: 'long', year: 'numeric' }) {
  if (!value) return ''
  const d = typeof value === 'string' && value.length === 10 ? new Date(value + 'T12:00:00') : new Date(value)
  try {
    return new Intl.DateTimeFormat(`${lang === 'ar' ? 'ar-SA' : 'en'}-u-ca-islamic-umalqura`, opts).format(d)
  } catch { return '' }
}

/** Hijri month number (1-12) for a date, used to mark Ramadan (9) and the Eid days. */
export function hijriParts(value) {
  const d = typeof value === 'string' && value.length === 10 ? new Date(value + 'T12:00:00') : new Date(value)
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric' }).formatToParts(d)
    return { day: +parts.find((p) => p.type === 'day').value, month: +parts.find((p) => p.type === 'month').value }
  } catch { return { day: 0, month: 0 } }
}

/** Saudi seasons a host or guest should notice on a calendar. */
export function season(value) {
  const { day, month } = hijriParts(value)
  if (month === 9) return ['رمضان', 'Ramadan']
  if (month === 10 && day <= 4) return ['عيد الفطر', 'Eid al-Fitr']
  if (month === 12 && day >= 9 && day <= 13) return ['عيد الأضحى', 'Eid al-Adha']
  const d = typeof value === 'string' ? value.slice(5) : ''
  if (d === '09-23') return ['اليوم الوطني', 'National Day']
  if (d === '02-22') return ['يوم التأسيس', 'Founding Day']
  return null
}
