import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, MapPin, X } from 'lucide-react'
import { MapContainer, Marker, TileLayer, ZoomControl } from 'react-leaflet'
import { Img, Spinner } from '../ui'
import { ClusteredMarkers, housePin } from '../MapView'
import { api, qs } from '../../lib/api'
import { useFetch } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const WEEK = [['الأحد', 'Sunday'], ['الاثنين', 'Monday'], ['الثلاثاء', 'Tuesday'], ['الأربعاء', 'Wednesday'], ['الخميس', 'Thursday'], ['الجمعة', 'Friday'], ['السبت', 'Saturday']]
const FRIDAY = 5
const SATURDAY = 6
const DAYS_SHOWN = 7
const DAY_MS = 86400000
const SAUDI_OFFSET_MS = 3 * 3600 * 1000

const priceIcon = (label, own) => housePin(label, own ? 'active' : '')
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10)

/** Real nightly prices of a similar listing for the coming week. */
function SimilarWeek({ place, onClose }) {
  const { t, money, date } = useLang()
  const [days, setDays] = useState(null)
  useEffect(() => {
    let live = true
    const start = Date.now() + SAUDI_OFFSET_MS
    const dates = Array.from({ length: DAYS_SHOWN }, (_, i) => ({ checkIn: isoDate(start + i * DAY_MS), checkOut: isoDate(start + (i + 1) * DAY_MS) }))
    Promise.all(dates.map((d) => api.get(`/api/properties/${place.id}/quote` + qs(d)).then((r) => ({ date: d.checkIn, price: r.quote.nightPrice, available: r.available })).catch(() => ({ date: d.checkIn, price: null, available: false }))))
      .then((list) => { if (live) setDays(list) })
    return () => { live = false }
  }, [place.id])
  return (
    <div className="mt-5 border-t border-black/10 pt-5">
      <div className="flex items-start gap-3">
        <Img src={place.images?.[0]} className="size-16 shrink-0 rounded-xl object-cover" />
        <div className="min-w-0 flex-1"><div className="font-semibold leading-6">{place.title}</div><Link to={`/property/${place.id}`} target="_blank" className="mt-1 inline-flex items-center gap-1 text-sm underline">{t('فتح الإعلان', 'Open listing')}<ExternalLink className="size-3.5" /></Link></div>
        <button type="button" onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-black/5" aria-label={t('إغلاق التفاصيل', 'Close details')}><X className="size-4" /></button>
      </div>
      <h3 className="mt-4 text-sm font-bold">{t('سعر كل يوم هذا الأسبوع', 'Price for each day this week')}</h3>
      {!days ? <div className="grid h-24 place-items-center"><Spinner className="size-5" /></div> : (
        <ul className="mt-2 divide-y divide-black/5 text-sm">
          {days.map((d) => <li key={d.date} className="flex justify-between gap-3 py-1.5"><span>{date(d.date, { weekday: 'long', day: 'numeric', month: 'short' })}</span><b className={d.available ? '' : 'text-ink/40'}>{d.available && d.price != null ? money(d.price) : t('محجوز', 'Booked')}</b></li>)}
        </ul>
      )}
    </div>
  )
}

function SimilarMap({ typeId, typeName, city, own, onClose }) {
  const { t, n, money } = useLang()
  const st = useFetch('/api/properties' + qs({ cityId: city.id, pageSize: 60 }), [city.id])
  const [selected, setSelected] = useState(null)
  const nearby = useMemo(() => (st.data?.items || []).filter((x) => x.lat && x.lng), [st.data])
  const sameType = useMemo(() => nearby.filter((x) => x.typeId == typeId), [nearby, typeId])
  const items = sameType.length ? sameType : nearby
  const prices = items.map((x) => x.price)
  const bounds = useMemo(() => [[own.lat, own.lng], ...items.map((x) => [x.lat, x.lng])], [own.lat, own.lng, items])
  return (
    <div className="fixed inset-0 z-[1500] bg-black/45 sm:p-8">
      <div role="dialog" aria-modal="true" aria-labelledby="similar-title" className="relative h-full overflow-hidden bg-white sm:rounded-3xl">
        {st.data && (
          <MapContainer bounds={bounds} boundsOptions={{ padding: [90, 90], maxZoom: 14 }} zoomControl={false} className="h-full w-full">
            <TileLayer url={TILES} attribution="&copy; OpenStreetMap contributors" />
            <ZoomControl position="bottomright" />
            <ClusteredMarkers items={items} active={selected?.id} renderItem={(x) => <Marker key={x.id} position={[x.lat, x.lng]} icon={priceIcon(money(x.price), selected?.id === x.id)} eventHandlers={{ click: () => setSelected(x) }} />} />
            <Marker position={[own.lat, own.lng]} zIndexOffset={1000} icon={priceIcon(money(own.price), true)} />
          </MapContainer>
        )}
        <button type="button" onClick={onClose} className="absolute end-4 top-4 z-[600] grid size-10 place-items-center rounded-full bg-white shadow-md" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
        <aside className="absolute inset-x-3 bottom-3 z-[600] max-h-[58%] overflow-y-auto rounded-3xl bg-white p-6 shadow-float sm:bottom-auto sm:start-5 sm:end-auto sm:top-5 sm:max-h-[calc(100%-2.5rem)] sm:w-96">
          <h2 id="similar-title" className="text-2xl font-bold">{t('مقارنة الأماكن المماثلة', 'Compare similar places')}</h2>
          <p className="mt-2 text-sm leading-6 text-ink/60">{sameType.length ? typeName : t('كل الأنواع', 'All types')} · {n(city)}</p>
          {items.length > 0
            ? <p className="mt-4 border-t border-black/10 pt-4 text-sm leading-6">{t(`يتراوح سعر الليلة في ${items.length} مكان مشابه بين ${money(Math.min(...prices))} و${money(Math.max(...prices))}.`, `Nightly prices across ${items.length} similar places range from ${money(Math.min(...prices))} to ${money(Math.max(...prices))}.`)}</p>
            : st.data && <p className="mt-4 border-t border-black/10 pt-4 text-sm leading-6">{t('لا توجد أماكن مشابهة في هذه المدينة حتى الآن.', 'No similar places in this city yet.')}</p>}
          {!selected && items.length > 0 && <p className="mt-3 text-sm font-semibold">{t('اضغط على أي سعر في الخريطة لعرض سعر كل يوم.', 'Select a price on the map to see each day’s price.')}</p>}
          {selected && <SimilarWeek key={selected.id} place={selected} onClose={() => setSelected(null)} />}
        </aside>
      </div>
    </div>
  )
}

/** Base price, a weekend adjustment and an optional price for every day of the week. */
export default function ListingPricing({ draft, set, typeName, city, center }) {
  const { t, num, money } = useLang()
  const [similar, setSimilar] = useState(false)
  const base = +draft.basePrice || 0
  const weekend = (price, percent) => (price > 0 && percent ? String(Math.round(price * (1 + percent / 100))) : '')
  const applyWeekend = (price, percent, prices) => prices.map((v, i) => ([FRIDAY, SATURDAY].includes(i) ? weekend(price, percent) : v))
  const changeBase = (value) => { const clean = value.replace(/\D/g, ''); set({ basePrice: clean, weekdayPrices: draft.weekendPercent ? applyWeekend(+clean, draft.weekendPercent, draft.weekdayPrices) : draft.weekdayPrices }) }
  const changeWeekend = (value) => { const percent = Math.min(+value.replace(/\D/g, '') || 0, 100); set({ weekendPercent: percent, weekdayPrices: applyWeekend(base, percent, draft.weekdayPrices) }) }
  const changeDay = (index, value) => set({ weekdayPrices: draft.weekdayPrices.map((v, i) => (i === index ? value.replace(/\D/g, '') : v)) })
  return (
    <div className="mx-auto max-w-xl px-6 py-6">
      <h1 className="text-2xl font-bold md:text-4xl">{t('والآن، حدد أسعارك', 'Now, set your prices')}</h1>
      <p className="mt-3 leading-7 text-ink/60">{t('حدد سعرًا أساسيًا، ويمكنك تخصيص سعر مختلف لكل يوم من أيام الأسبوع.', 'Set a base price, then choose a different price for any day of the week.')}</p>
      <label className="mt-7 block rounded-2xl border border-black/20 p-5 focus-within:border-ink">
        <span className="text-sm font-medium">{t('السعر الأساسي لليلة', 'Base price per night')}</span>
        <span className="mt-2 flex items-baseline gap-2 text-4xl font-bold"><input inputMode="numeric" className="min-w-0 flex-1 bg-transparent outline-none" dir="ltr" style={{ textAlign: 'start' }} value={draft.basePrice} onChange={(e) => changeBase(e.target.value)} aria-label={t('السعر الأساسي لليلة', 'Base price per night')} /><span className="text-lg">{t('ر.س', 'SAR')}</span></span>
      </label>
      <label className="mt-3 block rounded-2xl border border-black/20 p-5 focus-within:border-ink">
        <span className="text-sm font-medium">{t('تعديل سعر عطلة نهاية الأسبوع', 'Weekend price adjustment')}</span>
        <span className="mt-2 flex items-center justify-between gap-3">
          <span className="flex items-baseline text-3xl font-bold">+<input inputMode="numeric" className="w-16 bg-transparent text-center outline-none" value={draft.weekendPercent || ''} placeholder="0" onChange={(e) => changeWeekend(e.target.value)} aria-label={t('نسبة زيادة عطلة نهاية الأسبوع', 'Weekend increase percent')} />%</span>
          {draft.weekendPercent > 0 && base > 0 && <span className="text-sm text-ink/60">{money(+weekend(base, draft.weekendPercent))} {t('ليومي الجمعة والسبت', 'on Friday and Saturday')}</span>}
        </span>
      </label>
      <section className="mt-6">
        <h2 className="font-bold">{t('سعر كل يوم', 'Price for each day')}</h2>
        <p className="mt-1 text-sm text-ink/55">{t(`اترك اليوم فارغًا ليُستخدم السعر الأساسي ${base ? `(${num(base)} ر.س)` : ''}.`, 'Leave a day empty to use the base price.')}</p>
        <div className="mt-3 divide-y divide-black/10 rounded-2xl border border-black/20">
          {WEEK.map((day, i) => (
            <label key={day[1]} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span>{t(...day)}</span>
              <span className="flex items-center gap-2"><input inputMode="numeric" dir="ltr" className="w-24 rounded-lg border border-black/20 px-3 py-2 text-center outline-none focus:border-ink" placeholder={base ? String(base) : '—'} value={draft.weekdayPrices[i]} onChange={(e) => changeDay(i, e.target.value)} /><span className="text-sm text-ink/55">{t('ر.س', 'SAR')}</span></span>
            </label>
          ))}
        </div>
      </section>
      <button type="button" onClick={() => setSimilar(true)} className="mx-auto mt-6 flex items-center gap-2 rounded-full border border-black/10 px-5 py-3 font-semibold shadow-md transition hover:border-ink"><MapPin className="size-4 fill-coral text-coral" />{t('عرض الإعلانات المشابهة', 'View similar listings')}</button>
      {similar && <SimilarMap typeId={draft.typeId} typeName={typeName} city={city} own={{ ...center, price: base }} onClose={() => setSimilar(false)} />}
    </div>
  )
}
