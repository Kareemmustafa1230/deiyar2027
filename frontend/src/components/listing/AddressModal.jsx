import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, CircleAlert, House, LoaderCircle, Map as MapIcon, MapPin, Navigation, Pencil, Search, X } from 'lucide-react'
import { MapContainer, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import Select from '../Select'
import BaseTiles from '../BaseTiles'
import { Spinner } from '../ui'
import { addressLine } from '../../lib/listingDraft'
import { useMeta } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const GEOCODER = 'https://nominatim.openstreetmap.org'
const SEARCH_DELAY_MS = 500
const MIN_SEARCH_LENGTH = 3
const MAX_SUGGESTIONS = 6
const SEARCH_TIMEOUT_MS = 6000
const RIYADH = { lat: 24.7136, lng: 46.6753 }

function CenterTracker({ onMove }) {
  const map = useMap()
  useEffect(() => {
    const fix = () => map.invalidateSize()
    const timers = [100, 350].map((ms) => setTimeout(fix, ms))
    return () => timers.forEach(clearTimeout)
  }, [map])
  useMapEvents({ moveend: (e) => { const c = e.target.getCenter(); onMove({ lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) }) } })
  return null
}

async function searchPlaces(query, signal) {
  const url = `${GEOCODER}/search?format=jsonv2&addressdetails=1&limit=${MAX_SUGGESTIONS}&countrycodes=sa&accept-language=ar&q=${encodeURIComponent(query)}`
  const response = await fetch(url, { signal })
  return response.ok ? response.json() : []
}

async function reversePlace(lat, lng) {
  const response = await fetch(`${GEOCODER}/reverse?format=jsonv2&addressdetails=1&accept-language=ar&lat=${lat}&lon=${lng}`)
  return response.ok ? response.json() : null
}

/** Maps a geocoder result onto the cities and districts the platform works with. */
function toAddress(place, cities) {
  const a = place.address || {}
  const text = place.display_name || ''
  const city = cities.find((c) => text.includes(c.nameAr) || text.includes(c.nameEn))
  const district = city?.districts.find((d) => text.includes(d.nameAr) || text.includes(d.nameEn))
  return {
    short: a.neighbourhood || a.suburb || a.quarter || place.name || '', unit: '', street: a.road || '',
    cityId: city?.id || '', districtId: district?.id || '', postal: a.postcode || '',
  }
}

function Row({ icon: I, title, subtitle, onClick, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex w-full items-center gap-4 rounded-2xl p-3 text-start transition hover:bg-black/[.05] disabled:opacity-60">
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-black/[.05]"><I className="size-5" /></span>
      <span className="min-w-0"><span className="block truncate">{title}</span>{subtitle && <span className="block truncate text-sm text-ink/60">{subtitle}</span>}</span>
    </button>
  )
}

function Field({ label, children }) {
  return <label className="block px-4 py-2.5 focus-within:bg-black/[.02]"><span className="block text-xs text-ink/55">{label}</span>{children}</label>
}

const inputClass = 'w-full bg-transparent py-0.5 outline-none'

/** Finds the listing's address by search, device location or manual entry, then lets the owner confirm it. */
export default function AddressModal({ open, value, onClose, onDone }) {
  const { t, n } = useLang()
  const { meta } = useMeta()
  const cities = useMemo(() => meta?.cities || [], [meta])
  const [view, setView] = useState('search')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [form, setForm] = useState(value)
  const [coords, setCoords] = useState(null)
  const [checking, setChecking] = useState(false)
  const [unverified, setUnverified] = useState(false)
  const [mapPoint, setMapPoint] = useState(RIYADH)
  const [resolving, setResolving] = useState(false)

  useEffect(() => {
    if (view !== 'search' || query.trim().length < MIN_SEARCH_LENGTH) return undefined
    const controller = new AbortController()
    let current = true
    let limit
    const timer = setTimeout(async () => {
      setSearching(true)
      limit = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS)
      try {
        const found = await searchPlaces(query.trim(), controller.signal)
        if (current) setResults(found)
      } catch { if (current) setResults([]) } finally {
        clearTimeout(limit)
        if (current) setSearching(false)
      }
    }, SEARCH_DELAY_MS)
    return () => { current = false; clearTimeout(timer); clearTimeout(limit); controller.abort(); setSearching(false) }
  }, [query, view])

  const typed = query.trim().length >= MIN_SEARCH_LENGTH
  const words = query.trim().split(/\s+/).filter((w) => w.length > 1 && w !== 'حي')
  const platformMatches = typed ? cities.flatMap((c) => c.districts.filter((d) => words.some((w) => d.nameAr.includes(w) || d.nameEn.toLowerCase().includes(w.toLowerCase()))).map((d) => ({ city: c, district: d }))).slice(0, MAX_SUGGESTIONS) : []
  const city = cities.find((c) => c.id == form.cityId)
  const district = city?.districts.find((d) => d.id == form.districtId)
  const complete = city && district && (form.short.trim() || form.street.trim())
  const line = addressLine(form, city && n(city), district && n(district))
  const update = (patch) => setForm((f) => ({ ...f, ...patch }))
  const reset = () => { setView('search'); setUnverified(false); onClose() }
  const pick = (place) => { setForm({ ...value, ...toAddress(place, cities) }); setCoords({ lat: +place.lat, lng: +place.lon }); setView('confirm') }
  const pickDistrict = ({ city: c, district: d }) => { setForm({ ...value, short: `${n(d)}`, cityId: c.id, districtId: d.id }); setCoords(null); setView('confirm') }
  const manual = () => { setForm({ ...value, short: query.trim() || value.short }); setCoords(null); setView('confirm') }
  const useMyLocation = () => {
    if (!navigator.geolocation) { setLocationError(t('جهازك لا يدعم تحديد الموقع.', 'Your device does not support location.')); return }
    setLocating(true); setLocationError('')
    navigator.geolocation.getCurrentPosition(async ({ coords: c }) => {
      try {
        const place = await reversePlace(c.latitude, c.longitude)
        if (place) pick({ ...place, lat: c.latitude, lon: c.longitude })
        else manual()
      } catch { setCoords({ lat: c.latitude, lng: c.longitude }); setView('confirm') } finally { setLocating(false) }
    }, (err) => {
      setLocating(false)
      setLocationError(!window.isSecureContext
        ? t('تحديد الموقع يعمل فقط على رابط آمن (https). حدّد موقعك على الخريطة أو اكتب العنوان.', 'Location only works on a secure (https) link. Pick it on the map or type the address.')
        : err?.code === 1
          ? t('إذن الموقع مرفوض في المتصفح. اسمح به من أيقونة القفل بجانب الرابط، أو حدّد موقعك على الخريطة.', 'Location permission is blocked. Allow it from the lock icon next to the address bar, or pick it on the map.')
          : t('تعذّر تحديد موقعك الآن. حدّد موقعك على الخريطة أو اكتب العنوان.', 'We could not get your location. Pick it on the map or type the address.'))
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 })
  }
  const openMap = () => { setLocationError(''); setMapPoint(coords || RIYADH); setView('map') }
  const confirmMap = async () => {
    setResolving(true)
    try {
      const place = await reversePlace(mapPoint.lat, mapPoint.lng)
      if (place) pick({ ...place, lat: mapPoint.lat, lon: mapPoint.lng })
      else { setForm({ ...value }); setCoords(mapPoint); setView('confirm') }
    } catch { setForm({ ...value }); setCoords(mapPoint); setView('confirm') } finally { setResolving(false) }
  }
  const finish = (point) => { setView('search'); setUnverified(false); onDone({ address: form, lat: point?.lat ?? null, lng: point?.lng ?? null }) }
  const next = async () => {
    if (coords) { finish(coords); return }
    setChecking(true)
    try {
      const [place] = await searchPlaces(`${district.nameAr} ${city.nameAr}`)
      if (place) finish({ lat: +place.lat, lng: +place.lon }); else setUnverified(true)
    } catch { setUnverified(true) } finally { setChecking(false) }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[1500] flex items-end justify-center bg-black/45 sm:items-center sm:p-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && reset()}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="address-title" initial={{ y: 30 }} animate={{ y: 0 }} exit={{ y: 30 }}
            className="relative flex h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-float sm:h-[86vh] sm:rounded-[2rem]">
            <header className="relative flex h-16 shrink-0 items-center justify-between px-5">
              {view !== 'search' ? <button type="button" onClick={() => setView('search')} className="grid size-10 place-items-center rounded-full hover:bg-black/5" aria-label={t('رجوع', 'Back')}><ArrowRight className="size-5 ltr:rotate-180" /></button> : <span />}
              <button type="button" onClick={reset} className="grid size-10 place-items-center rounded-full hover:bg-black/5" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
            </header>
            <h2 id="address-title" className="px-6 pb-5 text-center text-2xl font-bold">{view === 'search' ? t('أدخل عنوانك', 'Enter your address') : view === 'map' ? t('حدّد موقعك على الخريطة', 'Pick your location on the map') : t('تأكيد عنوانك', 'Confirm your address')}</h2>

            {view === 'search' ? (
              <div className="flex min-h-0 flex-1 flex-col px-6 pb-5">
                <div className="flex items-center gap-3 rounded-full border-2 border-ink px-5 py-4">
                  <Search className="size-5 shrink-0" />
                  <input autoFocus className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink/50" placeholder={t('أدخل عنوانك', 'Enter your address')} aria-label={t('أدخل عنوانك', 'Enter your address')} value={query} onChange={(e) => { setQuery(e.target.value); if (e.target.value.trim().length < MIN_SEARCH_LENGTH) setResults([]) }} />
                  {searching && <LoaderCircle className="size-4 shrink-0 animate-spin text-ink/50" />}
                  {query && <button type="button" onClick={() => { setQuery(''); setResults([]) }} aria-label={t('مسح البحث', 'Clear search')}><X className="size-4" /></button>}
                </div>
                <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
                  {!typed && <Row icon={Navigation} title={locating ? t('جاري تحديد موقعك…', 'Finding your location…') : t('استخدام موقعي الحالي', 'Use my current location')} onClick={useMyLocation} disabled={locating} />}
                  {!typed && <Row icon={MapIcon} title={t('تحديد الموقع على الخريطة', 'Pick the location on the map')} subtitle={t('بدون الحاجة لإذن الموقع', 'No location permission needed')} onClick={openMap} />}
                  {locationError && <p className="mt-2 flex items-center gap-1.5 px-3 text-sm text-coral"><CircleAlert className="size-4 shrink-0" />{locationError}</p>}
                  {typed && platformMatches.length + results.length > 0 && <div className="px-3 pb-2 text-sm font-semibold text-ink/55">{t('الاقتراحات', 'Suggestions')}</div>}
                  {platformMatches.map((m) => <Row key={`d-${m.district.id}`} icon={MapPin} title={n(m.district)} subtitle={`${n(m.city)}، ${t('السعودية', 'Saudi Arabia')}`} onClick={() => pickDistrict(m)} />)}
                  {typed && results.map((r) => <Row key={r.place_id} icon={MapPin} title={r.name || r.display_name.split('،')[0]} subtitle={r.display_name} onClick={() => pick(r)} />)}
                  {typed && <Row icon={Pencil} title={t('إدخال العنوان يدويًا', 'Enter the address manually')} onClick={manual} />}
                </div>
              </div>
            ) : view === 'map' ? (
              <>
                <div className="relative min-h-0 flex-1 overflow-hidden">
                  <MapContainer center={[mapPoint.lat, mapPoint.lng]} zoom={coords ? 15 : 11} className="h-full w-full" zoomControl={false} scrollWheelZoom>
                    <BaseTiles />
                    <ZoomControl position="bottomright" />
                    <CenterTracker onMove={setMapPoint} />
                  </MapContainer>
                  <span className="pointer-events-none absolute left-1/2 top-1/2 z-[500] grid size-12 -translate-x-1/2 -translate-y-full place-items-center rounded-full bg-[#222] text-white shadow-float after:absolute after:-bottom-1.5 after:size-3 after:rotate-45 after:bg-[#222]"><House className="relative z-10 size-5 fill-white" /></span>
                  <span className="pointer-events-none absolute inset-x-0 top-3 z-[500] mx-auto w-fit rounded-full bg-[#222] px-4 py-2 text-sm font-medium text-white">{t('اسحب الخريطة حتى يصبح الدبوس على مكانك', 'Drag the map until the pin is on your place')}</span>
                </div>
                <footer className="shrink-0 border-t border-black/10 p-5">
                  <button type="button" disabled={resolving} onClick={confirmMap} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#222] py-4 font-semibold text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35">{resolving && <Spinner className="size-4" />}{t('استخدام هذا الموقع', 'Use this location')}</button>
                </footer>
              </>
            ) : (
              <>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-4">
                  <div className="rounded-2xl border border-black/30 px-4 py-2.5"><div className="text-xs text-ink/55">{t('البلد / المنطقة', 'Country / region')}</div><div>{t('المملكة العربية السعودية - SA', 'Saudi Arabia - SA')}</div></div>
                  <div className="divide-y divide-black/25 rounded-2xl border border-black/30">
                    <Field label={t('العنوان المختصر (إن وُجد)', 'Short address (optional)')}><input className={inputClass} value={form.short} onChange={(e) => update({ short: e.target.value })} /></Field>
                    <Field label={t('الشقة، الطابق، المبنى (إن وجد)', 'Apartment, floor, building (optional)')}><input className={inputClass} value={form.unit} onChange={(e) => update({ unit: e.target.value })} /></Field>
                    <Field label={t('عنوان الشارع', 'Street address')}><input className={inputClass} value={form.street} onChange={(e) => update({ street: e.target.value })} /></Field>
                    <Field label={t('المدينة', 'City')}>
                      <Select className={inputClass} value={form.cityId} onChange={(e) => update({ cityId: e.target.value, districtId: '' })}><option value="">{t('اختر المدينة', 'Select a city')}</option>{cities.map((c) => <option key={c.id} value={c.id}>{n(c)}</option>)}</Select>
                    </Field>
                    <Field label={t('الحي', 'District')}>
                      <Select className={inputClass} value={form.districtId} disabled={!city} onChange={(e) => update({ districtId: e.target.value })}><option value="">{t('اختر الحي', 'Select a district')}</option>{city?.districts.map((d) => <option key={d.id} value={d.id}>{n(d)}</option>)}</Select>
                    </Field>
                    <Field label={t('الرمز البريدي', 'Postal code')}><input className={inputClass} inputMode="numeric" maxLength={5} dir="ltr" style={{ textAlign: 'start' }} value={form.postal} onChange={(e) => update({ postal: e.target.value.replace(/\D/g, '') })} /></Field>
                  </div>
                  {unverified && <p className="flex items-center gap-1.5 text-sm text-coral"><CircleAlert className="size-4 shrink-0" />{t('لم نتمكن من العثور على هذا العنوان', 'We could not find this address')}</p>}
                </div>
                <footer className="shrink-0 border-t border-black/10 p-5">
                  <button type="button" disabled={!complete || checking} onClick={next} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#222] py-4 font-semibold text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35">{checking && <Spinner className="size-4" />}{t('التالي', 'Next')}</button>
                </footer>
              </>
            )}

            {unverified && (
              <div className="absolute inset-0 z-10 grid place-items-center bg-black/40 p-5">
                <div role="alertdialog" aria-modal="true" aria-labelledby="address-check" className="relative w-full max-w-md rounded-[1.75rem] bg-white shadow-float">
                  <button type="button" onClick={() => setUnverified(false)} className="absolute end-4 top-4 grid size-9 place-items-center rounded-full hover:bg-black/5" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
                  <div className="px-7 pb-6 pt-9 text-center">
                    <span className="mx-auto grid size-14 place-items-center rounded-full bg-brand-700 text-white"><House className="size-6" /></span>
                    <h3 id="address-check" className="mt-5 text-xl font-bold">{t('هل عنوانك صحيح؟', 'Is your address correct?')}</h3>
                    <p className="mt-2 text-sm font-medium leading-6 text-ink/60">{line}</p>
                  </div>
                  <div className="flex items-center justify-between border-t border-black/10 p-4">
                    <button type="button" onClick={() => setUnverified(false)} className="px-3 py-3 font-semibold">{t('تعديل العنوان', 'Edit address')}</button>
                    <button type="button" onClick={() => finish(null)} className="rounded-2xl bg-[#222] px-6 py-3 font-semibold text-white hover:bg-black">{t('نعم، إنه صحيح', 'Yes, it is correct')}</button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
