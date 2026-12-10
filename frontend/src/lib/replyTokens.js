/** Placeholders a quick reply can contain, stored as {key} and shown as chips. Hosts get the full set; guests only the names. */
export const TOKEN_GROUPS = [
  ['popular', 'الأكثر شهرة', 'Most popular'],
  ['guest', 'معلومات عن الضيف', 'About the guest'],
  ['trip', 'معلومات عن الرحلة', 'About the trip'],
  ['listing', 'معلومات عن الوحدة', 'About the listing'],
]

export const TOKENS = [
  { key: 'guest_first', ar: 'الاسم الأول للضيف', en: 'Guest first name', groups: ['popular', 'guest'] },
  { key: 'guest_last', ar: 'اسم عائلة الضيف', en: 'Guest last name', groups: ['popular', 'guest'] },
  { key: 'checkin_date', ar: 'تاريخ تسجيل الوصول', en: 'Check-in date', groups: ['popular', 'trip'] },
  { key: 'checkin_time', ar: 'وقت تسجيل الوصول', en: 'Check-in time', groups: ['popular', 'trip'] },
  { key: 'checkout_date', ar: 'تاريخ تسجيل المغادرة', en: 'Check-out date', groups: ['popular', 'trip'] },
  { key: 'checkout_time', ar: 'وقت تسجيل المغادرة', en: 'Check-out time', groups: ['popular', 'trip'] },
  { key: 'nights', ar: 'عدد الليالي', en: 'Nights', groups: ['trip'] },
  { key: 'guests', ar: 'عدد الضيوف', en: 'Guests', groups: ['trip'] },
  { key: 'code', ar: 'رقم الحجز', en: 'Booking code', groups: ['trip'] },
  { key: 'nightly_price', ar: 'متوسط السعر في الليلة', en: 'Nightly price', groups: ['trip'] },
  { key: 'total', ar: 'السعر الإجمالي للرحلة', en: 'Trip total', groups: ['trip'] },
  { key: 'door_code', ar: 'كود الباب', en: 'Door code', groups: ['trip'], detail: true },
  { key: 'property', ar: 'اسم الوحدة', en: 'Listing name', groups: ['listing'] },
  { key: 'city', ar: 'المدينة', en: 'City', groups: ['listing'] },
  { key: 'district', ar: 'الحي', en: 'District', groups: ['listing'] },
  { key: 'address', ar: 'العنوان', en: 'Address', groups: ['listing'] },
  { key: 'wifi_name', ar: 'اسم شبكة الواي فاي', en: 'Wi-Fi name', groups: ['listing'], detail: true },
  { key: 'wifi_password', ar: 'كلمة مرور الواي فاي', en: 'Wi-Fi password', groups: ['listing'], detail: true },
  { key: 'arrival_guide', ar: 'دليل الوصول', en: 'Arrival guide', groups: ['listing'], detail: true },
  { key: 'bedrooms', ar: 'عدد غرف النوم', en: 'Bedrooms', groups: ['listing'] },
  { key: 'beds', ar: 'عدد الأسرّة', en: 'Beds', groups: ['listing'] },
  { key: 'bathrooms', ar: 'عدد الحمامات', en: 'Bathrooms', groups: ['listing'] },
  { key: 'host_first', ar: 'الاسم الأول للمضيف', en: 'Host first name', groups: ['listing'] },
  { key: 'host_last', ar: 'اسم عائلة المضيف', en: 'Host last name', groups: ['listing'] },
]

/** Older placeholders still understood in saved text. */
const ALIASES = { guest: 'guest_first', الاسم: 'guest_first', name: 'guest_first', المكان: 'property', place: 'property' }
/** What a guest can use: the host's name and the place. */
export const GUEST_TOKENS = [
  { key: 'الاسم', ar: 'الاسم الأول للمضيف', en: 'Host first name', groups: ['popular'] },
  { key: 'المكان', ar: 'اسم المكان', en: 'Place name', groups: ['popular'] },
]

export const TOKEN_RE = /\{([\p{L}_]+)\}/gu

export function tokenInfo(key, guestMode) {
  if (guestMode) return GUEST_TOKENS.find((x) => x.key === key) || (ALIASES[key] === 'property' ? GUEST_TOKENS[1] : ALIASES[key] ? GUEST_TOKENS[0] : null)
  return TOKENS.find((x) => x.key === (ALIASES[key] || key)) || null
}

/** Text with placeholders shown by their labels, for card previews. */
export const readable = (text, ar, guestMode) => text.replace(TOKEN_RE, (m, key) => { const info = tokenInfo(key, guestMode); return info ? (ar ? info.ar : info.en) : m })

/** Placeholders in a text that need per-listing details (Wi-Fi, door code…). */
export const detailKeys = (text) => [...new Set([...text.matchAll(TOKEN_RE)].map((m) => ALIASES[m[1]] || m[1]))].filter((k) => TOKENS.find((x) => x.key === k)?.detail)

const hhmm = (s) => { const [h, m] = (s || '00:00').split(':').map(Number); return { h, m } }
/** "10:00 ص" / "6:00 م". */
export function clock(s, ar) {
  const { h, m } = hhmm(s)
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, '0')} ${ar ? (h < 12 ? 'ص' : 'م') : (h < 12 ? 'AM' : 'PM')}`
}

/** Human description of when a reply is sent by itself. */
export function scheduleLabel(tpl, t, ar, num) {
  const days = (n) => (n === 1 ? t('يوم', '1 day') : n === 2 ? t('يومين', '2 days') : t(`${num(n)} أيام`, `${n} days`))
  const rel = (n) => (n === 0 ? t('في يوم', 'on the day of') : n < 0 ? t(`قبل ${days(-n)} من`, `${days(-n)} before`) : t(`بعد ${days(n)} من`, `${days(n)} after`))
  switch (tpl.trigger) {
    case 'BookingConfirmed': return t('بعد 5 دقائق من إتمام الضيف للحجز', '5 minutes after the guest books')
    case 'DayBeforeCheckIn': return t('الساعة 10:00 ص قبل يوم من تسجيل الوصول', '10:00 AM, 1 day before check-in')
    case 'CheckInDay': return `${tpl.sendTime ? t(`الساعة ${clock(tpl.sendTime, true)}`, clock(tpl.sendTime, false)) : t('وقت تسجيل الوصول', 'At check-in time')} ${rel(tpl.offsetDays || 0)} ${t('تسجيل الوصول', 'check-in')}`
    case 'CheckOutDay': return `${tpl.sendTime ? t(`الساعة ${clock(tpl.sendTime, true)}`, clock(tpl.sendTime, false)) : t('وقت تسجيل المغادرة', 'At check-out time')} ${rel(tpl.offsetDays || 0)} ${t('تسجيل المغادرة', 'check-out')}`
    case 'AfterCheckOut': return t('بعد تسجيل المغادرة', 'After check-out')
    default: return t('غير مجدول', 'Not scheduled')
  }
}
