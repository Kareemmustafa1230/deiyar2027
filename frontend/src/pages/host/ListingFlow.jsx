import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Check, DoorOpen, House, LoaderCircle, MapPin, Minus, Plus, Search, UsersRound } from 'lucide-react'
import { MapContainer, ZoomControl, useMapEvents } from 'react-leaflet'
import AddressModal from '../../components/listing/AddressModal'
import BaseTiles from '../../components/BaseTiles'
import IsoHouse, { IsoExterior } from '../../components/listing/IsoHouse'
import ListingPhotos from '../../components/listing/ListingPhotos'
import ListingPricing from '../../components/listing/ListingPricing'
import { AmenitiesStep, DescriptionStep, DiscountsStep, HIGHLIGHT_COUNT, HighlightsStep, SafetyStep, TitleStep, highlightSentence, safetyNotes } from '../../components/listing/ListingSteps'
import { errorText } from '../../components/kit'
import { api } from '../../lib/api'
import { PolicyOptions, effectivePolicy, policyText } from '../../components/listing/CancellationPolicyModal'
import { Icon, Img, Logo, PageLoader } from '../../components/ui'
import { addressLine, clearListingDraft, emptyDraft, readListingDraft, saveListingDraft } from '../../lib/listingDraft'
import { useAuth, useFetch, useMeta, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const SCREENS = ['intro1', 'type', 'privacy', 'pin', 'visibility', 'basics', 'intro2', 'amenities', 'photos', 'title', 'highlights', 'description', 'intro3', 'price', 'discounts', 'policy', 'safety']
const SECTION_STARTS = [0, SCREENS.indexOf('intro2'), SCREENS.indexOf('intro3'), SCREENS.length]
const MIN_PHOTOS = 5
const DEFAULT_CHECK_IN = '16:00'
const DEFAULT_CHECK_OUT = '12:00'
const LAST_MINUTE_DAYS = 7
const DEFAULT_CENTER = { lat: 24.7136, lng: 46.6753 }
const PIN_ZOOM = 15
const MAX_COUNT = 50
const LANDING_PHOTO = 'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=900&q=80'
const MENTORS = [
  [47, 'left-[62%] top-[20%] size-44'], [12, 'left-[20%] top-[32%] size-32'], [45, 'left-[44%] top-0 size-24'], [33, 'left-[-4%] top-[18%] size-24'],
  [53, 'left-[8%] top-[68%] size-20'], [49, 'left-[40%] top-[76%] size-28'], [59, 'left-[86%] top-[-6%] size-24'], [32, 'left-[34%] top-[34%] size-10'],
  [15, 'left-[80%] top-[78%] size-16'], [68, 'left-[24%] top-[6%] size-12'], [14, 'left-[6%] top-[46%] size-12'], [60, 'left-[60%] top-[82%] size-10'],
]

function Heading({ title, subtitle }) {
  return (
    <div className="mb-8">
      <h1 className="text-2xl font-bold leading-tight md:text-4xl">{title}</h1>
      {subtitle && <p className="mt-3 leading-7 text-ink/60 md:text-lg">{subtitle}</p>}
    </div>
  )
}

function Intro({ step, title, text, furnished, exterior }) {
  const { t, num } = useLang()
  return (
    <div className="mx-auto grid min-h-full max-w-6xl items-center gap-8 px-6 py-6 md:grid-cols-2 md:gap-14">
      <div>
        <div className="font-semibold">{t(`الخطوة ${num(step)}`, `Step ${step}`)}</div>
        <h1 className="mt-3 text-4xl font-bold leading-tight md:text-6xl md:leading-[1.2]">{title}</h1>
        <p className="mt-5 text-lg leading-8 text-ink/75">{text}</p>
      </div>
      {exterior ? <IsoExterior className="mx-auto w-full max-w-xl" /> : <IsoHouse furnished={furnished} className="mx-auto w-full max-w-xl" />}
    </div>
  )
}

function PinTracker({ onMove }) {
  useMapEvents({ moveend: (e) => { const c = e.target.getCenter(); onMove({ lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) }) } })
  return null
}

function HomePin() {
  return (
    <span className="pointer-events-none absolute left-1/2 top-1/2 z-[500] grid size-14 -translate-x-1/2 -translate-y-full place-items-center rounded-full bg-[#222] text-white shadow-float after:absolute after:-bottom-1.5 after:size-3 after:rotate-45 after:bg-[#222]">
      <House className="relative z-10 size-5 fill-white" />
    </span>
  )
}

function AddressChip({ line }) {
  return (
    <div className="absolute inset-x-4 top-4 z-[500] flex items-center gap-3 rounded-[1.75rem] bg-white px-5 py-4 shadow-md">
      <MapPin className="size-5 shrink-0 fill-ink text-white" /><span className="min-w-0 truncate">{line}</span>
    </div>
  )
}

function Stepper({ label, value, min, onChange }) {
  const { t, num } = useLang()
  const button = 'grid size-10 place-items-center rounded-full bg-black/[.06] transition hover:bg-black/10 disabled:opacity-35'
  return (
    <div className="flex items-center justify-between gap-4 border-b border-black/10 py-6 last:border-b-0">
      <span className="text-lg">{label}</span>
      <div className="flex shrink-0 items-center gap-3">
        <button type="button" className={button} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={t(`تقليل ${label}`, `Decrease ${label}`)}><Minus className="size-4" /></button>
        <span className="w-7 text-center tabular-nums" aria-live="polite">{num(value)}</span>
        <button type="button" className={button} disabled={value >= MAX_COUNT} onClick={() => onChange(value + 1)} aria-label={t(`زيادة ${label}`, `Increase ${label}`)}><Plus className="size-4" /></button>
      </div>
    </div>
  )
}

function MentorDialog({ onAlone, onGuide }) {
  const { t } = useLang()
  return (
    <div className="fixed inset-0 z-[1500] grid place-items-end bg-black/45 sm:place-items-center sm:p-5">
      <motion.div role="dialog" aria-modal="true" aria-labelledby="mentor-title" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-t-[2rem] bg-white shadow-float sm:rounded-3xl">
        <div className="relative h-56 overflow-hidden bg-black sm:h-72" aria-hidden="true">
          {MENTORS.map(([img, cls]) => <img key={img} src={`https://i.pravatar.cc/320?img=${img}`} alt="" className={`absolute rounded-full object-cover ${cls}`} />)}
        </div>
        <div className="p-6 sm:p-8">
          <h2 id="mentor-title" className="text-2xl font-bold leading-snug">{t('احصل على توجيهات مباشرة وفردية من فريق ديار', 'Get one-to-one guidance from the Diyar team')}</h2>
          <p className="mt-3 leading-7 text-ink/60">{t('يساعدك فريقنا عبر المحادثة خطوة بخطوة أثناء تجهيز مكانك. ويمكنك البدء بنفسك وطلب المساعدة في أي وقت.', 'Our team can guide you in chat step by step as you set up your place. You can also start alone and ask for help at any time.')}</p>
        </div>
        <div className="flex flex-col-reverse gap-3 border-t border-black/10 p-5 sm:flex-row sm:justify-between">
          <button type="button" onClick={onAlone} className="rounded-2xl bg-black/[.05] px-5 py-3.5 font-semibold transition hover:bg-black/10">{t('ابدأ بنفسك دون مساعدة', 'Start on your own')}</button>
          <button type="button" onClick={onGuide} className="rounded-2xl bg-[#222] px-6 py-3.5 font-semibold text-white transition hover:bg-black">{t('تواصل مع فريق ديار', 'Talk to the Diyar team')}</button>
        </div>
      </motion.div>
    </div>
  )
}

/** Guided flow for adding a listing, from the address to submitting it for review. */
export default function ListingFlow() {
  const { t, n } = useLang()
  const { user } = useAuth()
  const { meta } = useMeta()
  const nav = useNavigate()
  const [draft, setDraft] = useState(() => readListingDraft(user?.id) || emptyDraft)
  const [addressOpen, setAddressOpen] = useState(false)
  const [mentor, setMentor] = useState(false)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const requirements = useFetch('/api/host/requirements')
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  useEffect(() => { if (user) saveListingDraft(user.id, draft) }, [draft, user])

  const city = meta?.cities.find((c) => c.id == draft.address.cityId)
  const district = city?.districts.find((d) => d.id == draft.address.districtId)
  const line = addressLine(draft.address, city && n(city), district && n(district))
  const center = useMemo(() => ({ lat: draft.lat ?? DEFAULT_CENTER.lat, lng: draft.lng ?? DEFAULT_CENTER.lng }), [draft.screen]) // eslint-disable-line react-hooks/exhaustive-deps

  if (user?.role !== 'Host') return <Navigate to="/host-with-us" replace />
  if (!meta) return <PageLoader />

  const index = SCREENS.indexOf(draft.screen)
  const go = (screen) => set({ screen })
  const req = requirements.data
  const minPhotos = Math.max(MIN_PHOTOS, req?.minImages || 0)
  const dayPricesValid = draft.weekdayPrices.every((v) => v === '' || +v > 0)
  const checks = {
    type: !!draft.typeId, basics: draft.area > 0, photos: draft.images.length >= minPhotos, title: !!draft.title.trim(), highlights: draft.highlights.length === HIGHLIGHT_COUNT,
    description: !!draft.description.trim(), price: +draft.basePrice > 0 && dayPricesValid, safety: !!req && !busy && (!req.permitRequired || draft.permits.length > 0),
  }
  const canContinue = checks[draft.screen] ?? true
  const createListing = async () => {
    setBusy(true)
    const policy = effectivePolicy(req.policies, draft.policyId)
    const notes = safetyNotes(draft, t)
    const point = { lat: draft.lat ?? DEFAULT_CENTER.lat, lng: draft.lng ?? DEFAULT_CENTER.lng }
    try {
      let id = draft.createdId
      if (!id) {
        const created = await api.post('/api/host/properties', {
          title: draft.title.trim(), description: [draft.description.trim(), ...notes].join('\n'), cityId: +draft.address.cityId, districtId: +draft.address.districtId, address: line, ...point,
          typeId: +draft.typeId, direction: 'North', area: +draft.area, rooms: draft.rooms, masterRooms: 0, singleBeds: 0, doubleBeds: draft.beds, bathrooms: draft.bathrooms,
          pools: draft.lookupIds.filter((x) => meta.lookups.PoolType?.some((l) => l.id === x)).length, capacity: draft.capacity, pricePerNight: +draft.basePrice,
          discountPercent: draft.launchDiscount.on ? draft.launchDiscount.percent : 0, deposit: null,
          freeCancellation: !!policy?.rules.some((r) => r.cancelledBy === 'Guest' && r.refundPercent >= 100),
          cancellationPolicy: policyText(policy), cancellationPolicyId: policy?.id ?? null,
          checkInTime: DEFAULT_CHECK_IN, checkOutTime: DEFAULT_CHECK_OUT, videoUrl: null, images: draft.images, lookupIds: draft.lookupIds, permitNumber: draft.permitNumber.trim() || null,
          documents: draft.permits.map((f) => ({ kind: 'Permit', fileId: f.id })),
        })
        id = created.id
        set({ createdId: id })
      }
      if (draft.weekdayPrices.some(Boolean)) await api.put(`/api/host/properties/${id}/weekday-prices`, { prices: draft.weekdayPrices.map((v) => (v ? +v : null)) })
      if (draft.lastMinuteDiscount.on && draft.lastMinuteDiscount.percent > 0) await api.post(`/api/host/properties/${id}/discounts`, { name: t('خصم اللحظة الأخيرة', 'Last-minute deal'), percent: draft.lastMinuteDiscount.percent, startTime: '00:00', endTime: null, daysAhead: LAST_MINUTE_DAYS, weekdays: [], isActive: true })
      clearListingDraft(user.id)
      toast(t('تم إرسال إعلانك للمراجعة ✨', 'Your listing was submitted for review ✨'))
      nav('/host/properties', { replace: true })
    } catch (e) { toast(errorText(e, t), 'error'); setBusy(false) }
  }
  const next = () => {
    if (draft.screen === 'safety') { createListing(); return }
    set({ screen: SCREENS[index + 1], ...(draft.screen === 'highlights' && !draft.description.trim() ? { description: highlightSentence(draft.highlights, t) } : {}) })
  }
  const back = () => go(index === 0 ? 'landing' : SCREENS[index - 1])
  const sectionFill = (section) => {
    const [start, end] = [SECTION_STARTS[section], SECTION_STARTS[section + 1]]
    return Math.max(0, Math.min((index - start + 1) / (end - start), 1)) * 100
  }
  const support = '/host/inbox?with=support'
  const privacy = [
    ['entire', House, t('مسكن كامل', 'An entire place'), t('يحصل الضيوف على المكان بأكمله لأنفسهم.', 'Guests have the whole place to themselves.')],
    ['room', DoorOpen, t('غرفة', 'A room'), t('يحصل الضيوف على غرفة خاصة، مع إمكانية الوصول إلى الأماكن المشتركة.', 'Guests have a private room and access to shared spaces.')],
    ['shared', UsersRound, t('غرفة مشتركة', 'A shared room'), t('ينام الضيوف في غرفة مشتركة مع ضيوف آخرين.', 'Guests sleep in a room shared with others.')],
  ]

  if (draft.screen === 'landing') {
    return (
      <div className="flex min-h-dvh flex-col bg-white">
        <header className="flex items-center justify-between px-6 py-5 md:px-10"><Link to="/host/properties" aria-label={t('رجوع لأماكني', 'Back to my properties')}><Logo /></Link></header>
        <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-6 pb-10 md:grid-cols-2 md:gap-16">
          <div className="text-center">
            <h1 className="text-4xl font-bold leading-tight md:text-6xl md:leading-[1.25]">{t('إعداد إعلانك على ديار', 'Set up your listing on Diyar')}</h1>
            <p className="mt-6 text-ink/60">{t('من السهل إنشاء إعلان رائع، لنبدأ بإضافة العنوان أولًا.', 'Creating a great listing is easy. Start by adding the address.')}</p>
            <button type="button" onClick={() => setAddressOpen(true)} className="mx-auto mt-8 flex w-full max-w-md items-center gap-3 rounded-full border border-black/40 px-6 py-4 text-start text-ink/60 transition hover:border-ink">
              <Search className="size-5 shrink-0 text-ink" /><span className="truncate">{line || t('أدخل عنوانك', 'Enter your address')}</span>
            </button>
          </div>
          <div className="relative hidden aspect-square overflow-hidden rounded-[3rem] bg-brand-50 md:block">
            <div className="absolute inset-x-[20%] -bottom-10 top-[16%] rounded-3xl bg-white p-5 shadow-float">
              <Img src={LANDING_PHOTO} className="aspect-square w-full rounded-2xl object-cover" />
              <div className="mt-4 text-xl font-semibold">{t('فيلا كاملة في جدة', 'Entire villa in Jeddah')}</div>
            </div>
          </div>
        </main>
        <AddressModal open={addressOpen} value={draft.address} onClose={() => setAddressOpen(false)}
          onDone={({ address, lat, lng }) => { setAddressOpen(false); set({ address, lat, lng, screen: 'intro1' }); setMentor(true) }} />
      </div>
    )
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-white">
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 py-4 md:px-10">
        <Logo />
        <div className="flex items-center gap-2">
          <Link to={support} className="whitespace-nowrap rounded-full border border-black/15 px-3 py-2 text-xs font-semibold transition hover:border-ink sm:px-4 sm:text-sm">{t('هل لديك أسئلة؟', 'Questions?')}</Link>
          <Link to="/host/properties" className="whitespace-nowrap rounded-full border border-black/15 px-3 py-2 text-xs font-semibold transition hover:border-ink sm:px-4 sm:text-sm">{t('حفظ وخروج', 'Save & exit')}</Link>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        {draft.screen === 'intro1' && <Intro step={1} title={t('أخبرنا عن مسكنك', 'Tell us about your place')} text={t('في هذه الخطوة، سنسألك عن نوع العقار الذي تملكه وما إذا كان الضيوف سيحجزون المسكن بأكمله أم غرفة واحدة منه. بعد ذلك، أخبرنا عن الموقع وعدد الضيوف الذين يمكن استقبالهم.', 'In this step, we will ask what type of property you have and whether guests book all of it or one room. Then tell us the location and how many guests can stay.')} />}

        {draft.screen === 'type' && (
          <div className="mx-auto max-w-3xl px-6 py-6">
            <Heading title={t('أي مما يلي يعتبر الوصف الأقرب لمسكنك؟', 'Which of these best describes your place?')} />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              {meta.types.map((type) => {
                const on = draft.typeId == type.id
                return (
                  <button key={type.id} type="button" aria-pressed={on} onClick={() => set({ typeId: type.id })} className={`rounded-2xl border p-5 text-start transition ${on ? 'border-ink bg-black/[.04] ring-1 ring-ink' : 'border-black/15 hover:border-ink'}`}>
                    <Icon name={type.icon} className="size-8 stroke-[1.5]" /><span className="mt-3 block font-medium">{n(type)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {draft.screen === 'privacy' && (
          <div className="mx-auto max-w-3xl px-6 py-6">
            <Heading title={t('ما نوع المسكن الذي سيكون متاحًا للضيوف؟', 'What type of place will guests have?')} />
            <div className="space-y-4">
              {privacy.map(([key, I, title, text]) => {
                const on = draft.privacy === key
                return (
                  <button key={key} type="button" aria-pressed={on} onClick={() => set({ privacy: key })} className={`flex w-full items-center justify-between gap-5 rounded-2xl border p-6 text-start transition ${on ? 'border-ink bg-black/[.04] ring-1 ring-ink' : 'border-black/15 hover:border-ink'}`}>
                    <span><span className="block text-lg font-semibold">{title}</span><span className="mt-1 block text-sm leading-6 text-ink/60">{text}</span></span>
                    <I className="size-9 shrink-0 stroke-[1.5]" />
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {draft.screen === 'pin' && (
          <div className="mx-auto max-w-3xl px-6 py-6">
            <Heading title={t('هل الدبوس في المكان الصحيح؟', 'Is the pin in the right spot?')} subtitle={t('لا تتم مشاركة عنوانك مع الضيوف إلا بعد إتمامهم الحجز.', 'Your address is only shared with guests after they book.')} />
            <div className="relative h-[28rem] overflow-hidden rounded-3xl">
              <MapContainer center={[center.lat, center.lng]} zoom={PIN_ZOOM} className="h-full w-full" zoomControl={false} scrollWheelZoom>
                <BaseTiles />
                <ZoomControl position="bottomright" />
                <PinTracker onMove={(point) => set(point)} />
              </MapContainer>
              <AddressChip line={line} />
              <HomePin />
              <span className="pointer-events-none absolute left-1/2 top-1/2 z-[500] mt-5 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#222] px-4 py-2 text-sm font-medium text-white">{t('اسحب الخريطة لتغيير موضع الدبوس', 'Drag the map to move the pin')}</span>
            </div>
          </div>
        )}

        {draft.screen === 'visibility' && (
          <div className="mx-auto max-w-3xl px-6 py-6">
            <Heading title={t('اختر كيفية رؤية الضيوف لموقعك على الخريطة', 'Choose how guests see your location')} subtitle={t('نلتزم بعدم مشاركة عنوانك إلا بعد تأكيد الضيوف للحجز. سيرى الضيوف الموقع التقريبي لبيتك إلى أن يتم تأكيد الحجز.', 'Your address is shared only after a booking is confirmed. Until then guests see an approximate location.')} />
            <div className="relative h-[26rem] overflow-hidden rounded-3xl">
              <MapContainer center={[center.lat, center.lng]} zoom={PIN_ZOOM} className="h-full w-full" dragging={false} zoomControl={false} scrollWheelZoom={false} doubleClickZoom={false} touchZoom={false}>
                <BaseTiles />
              </MapContainer>
              <AddressChip line={line} />
              <HomePin />
              <div className="absolute inset-x-4 bottom-8 z-[500] flex items-center justify-between gap-4 rounded-[1.75rem] bg-white p-5 shadow-md">
                <span><span className="block font-semibold">{t('عرض الموقع الدقيق', 'Show exact location')}</span><span className="mt-1 block text-sm leading-6 text-ink/60">{t('امنح ضيوفك إمكانية رؤية موقع بيتك بدقة على الخريطة قبل إتمام الحجز.', 'Let guests see the exact location of your place before they book.')}</span></span>
                <button type="button" role="switch" aria-checked={draft.exactLocation} aria-label={t('عرض الموقع الدقيق', 'Show exact location')} onClick={() => set({ exactLocation: !draft.exactLocation })} className={`relative h-8 w-14 shrink-0 rounded-full transition ${draft.exactLocation ? 'bg-[#222]' : 'bg-black/20'}`}>
                  <span className={`absolute top-1 grid size-6 place-items-center rounded-full bg-white transition-all ${draft.exactLocation ? 'start-7' : 'start-1'}`}>{draft.exactLocation && <Check className="size-3.5" />}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {draft.screen === 'basics' && (
          <div className="mx-auto max-w-3xl px-6 py-8">
            <Heading title={t('أعطنا بعض المعلومات الرئيسية عن مسكنك', 'Share some basics about your place')} subtitle={t('ستضيف المزيد من التفاصيل لاحقًا، مثل أنواع الأسرّة.', 'You will add more details later, like bed types.')} />
            <Stepper label={t('الضيوف الذين يمكنهم المبيت', 'Guests')} value={draft.capacity} min={1} onChange={(capacity) => set({ capacity })} />
            <Stepper label={t('غرف النوم', 'Bedrooms')} value={draft.rooms} min={1} onChange={(rooms) => set({ rooms })} />
            <Stepper label={t('الأسرّة', 'Beds')} value={draft.beds} min={1} onChange={(beds) => set({ beds })} />
            <Stepper label={t('الحمامات', 'Bathrooms')} value={draft.bathrooms} min={1} onChange={(bathrooms) => set({ bathrooms })} />
            <label className="flex items-center justify-between gap-4 py-6"><span className="text-lg">{t('المساحة (م²)', 'Area (m²)')}</span><input inputMode="numeric" dir="ltr" className="w-28 rounded-xl border border-black/25 px-3 py-2.5 text-center outline-none focus:border-ink" value={draft.area || ''} onChange={(e) => set({ area: +e.target.value.replace(/\D/g, '') || 0 })} /></label>
          </div>
        )}

        {draft.screen === 'intro2' && <Intro step={2} furnished title={t('سلّط الضوء على ميزات مسكنك', 'Make your place stand out')} text={t('في هذه المرحلة، ستضيف بعض الميزات التي توفرها في مسكنك، بالإضافة إلى الصور. وبعد ذلك، ستختار اسمًا للإعلان وتكتب الوصف.', 'In this stage you will add the amenities your place offers and photos. Then you will choose a title and write a description.')} />}
        {draft.screen === 'amenities' && <AmenitiesStep lookups={meta.lookups} selected={draft.lookupIds} onChange={(lookupIds) => set({ lookupIds })} />}
        {draft.screen === 'photos' && <ListingPhotos images={draft.images} minPhotos={minPhotos} onChange={(images) => set({ images })} />}
        {draft.screen === 'title' && <TitleStep value={draft.title} onChange={(title) => set({ title })} />}
        {draft.screen === 'highlights' && <HighlightsStep selected={draft.highlights} onChange={(highlights) => set({ highlights })} />}
        {draft.screen === 'description' && <DescriptionStep value={draft.description} onChange={(description) => set({ description })} />}
        {draft.screen === 'intro3' && <Intro step={3} exterior title={t('الإكمال والنشر', 'Finish up and publish')} text={t('ستحدد سعر الليلة، ثم تجيب عن بعض الأسئلة السريعة وترسل إعلانك للمراجعة عندما تكون مستعدًا.', 'You will set your nightly price, answer a few quick questions, then submit your listing for review when you are ready.')} />}
        {draft.screen === 'price' && <ListingPricing draft={draft} set={set} typeName={n(meta.types.find((x) => x.id == draft.typeId))} city={city} center={{ lat: draft.lat ?? DEFAULT_CENTER.lat, lng: draft.lng ?? DEFAULT_CENTER.lng }} />}
        {draft.screen === 'discounts' && <DiscountsStep draft={draft} set={set} />}
        {draft.screen === 'policy' && (
          <div className="mx-auto w-full max-w-2xl">
            <h1 className="text-3xl font-bold">{t('اختر سياسة الإلغاء والاسترجاع', 'Choose your cancellation policy')}</h1>
            <p className="mt-2 text-ink/60">{t('نلاحظ أن 78% من المضيفين المميزين يختارون السياسة المرنة، ويمكنك تغييرها لاحقًا من إعدادات الوحدة.', '78% of top hosts choose the flexible policy. You can change it later from the unit settings.')}</p>
            <div className="mt-8">{req ? <PolicyOptions policies={req.policies} value={draft.policyId} onChange={(id) => set({ policyId: id })} /> : <LoaderCircle className="size-6 animate-spin" />}</div>
          </div>
        )}
        {draft.screen === 'safety' && <SafetyStep draft={draft} set={set} permitRequired={!!req?.permitRequired} />}
      </main>

      <footer className="shrink-0">
        <div className="grid grid-cols-3 gap-1" aria-hidden="true">
          {[0, 1, 2].map((section) => <span key={section} className="h-1.5 overflow-hidden bg-black/10"><span className="block h-full bg-[#222] transition-all" style={{ width: `${sectionFill(section)}%` }} /></span>)}
        </div>
        <div className="flex items-center justify-between px-5 py-4 md:px-10">
          <button type="button" onClick={back} className="px-2 py-2 font-semibold underline">{t('رجوع', 'Back')}</button>
          <button type="button" disabled={!canContinue} onClick={next} className="flex min-w-32 items-center justify-center gap-2 rounded-2xl bg-[#222] px-8 py-3.5 font-semibold text-white transition hover:bg-black disabled:bg-black/10 disabled:text-ink/35">{busy && <LoaderCircle className="size-4 animate-spin" />}{draft.screen === 'safety' ? t('إنشاء إعلان', 'Create listing') : t('التالي', 'Next')}</button>
        </div>
      </footer>
      {mentor && <MentorDialog onAlone={() => setMentor(false)} onGuide={() => nav(support)} />}
    </div>
  )
}
