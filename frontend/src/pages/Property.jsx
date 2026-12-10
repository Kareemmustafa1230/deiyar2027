import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  BadgeCheck, BedDouble, Bath, CalendarDays, ChevronLeft, ChevronRight, Clock, Compass, Grid3x3, Hash, Info, MapPin,
  Maximize2, PlayCircle, Share2, ShieldCheck, Star, Users, Waves, X, MessageCircle,
} from 'lucide-react'
import DateRange, { nightsBetween } from '../components/DateRange'
import { FavButton } from '../components/PropertyCard'
import PropertyCard from '../components/PropertyCard'
import ShareModal from '../components/ShareModal'
import GuestFavorite from '../components/GuestFavorite'
import ReviewsSection from '../components/ReviewsSection'
import { PlaceMap } from '../components/MapView'
import { Counter, Icon, Img, Modal, PageLoader, ratingLabel, Empty } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth, useFetch, useMeta } from '../lib/store'
import { useLang, directions, directionKeys } from '../lib/i18n'

function Lightbox({ images, start, onClose }) {
  const [i, setI] = useState(start)
  const { ar } = useLang()
  useEffect(() => {
    const h = (e) => {
      if (e.key === 'ArrowLeft') setI((x) => (x + (ar ? 1 : -1) + images.length) % images.length)
      if (e.key === 'ArrowRight') setI((x) => (x + (ar ? -1 : 1) + images.length) % images.length)
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [images.length, ar, onClose])
  return (
    <motion.div className="fixed inset-0 z-[2000] flex flex-col bg-black/95" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="flex items-center justify-between p-4 text-white">
        <span className="text-sm">{i + 1} / {images.length}</span>
        <button onClick={onClose} className="rounded-full p-2 hover:bg-white/10"><X /></button>
      </div>
      <div className="relative flex flex-1 items-center justify-center px-4">
        <AnimatePresence mode="wait">
          <motion.div key={i} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="max-h-[78vh] max-w-6xl">
            <Img src={images[i]} className="max-h-[78vh] w-auto rounded-2xl" />
          </motion.div>
        </AnimatePresence>
        <button className="absolute start-4 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" onClick={() => setI((i - 1 + images.length) % images.length)}>{ar ? <ChevronRight /> : <ChevronLeft />}</button>
        <button className="absolute end-4 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" onClick={() => setI((i + 1) % images.length)}>{ar ? <ChevronLeft /> : <ChevronRight />}</button>
      </div>
      <div className="no-scrollbar flex justify-center gap-2 overflow-x-auto p-4">
        {images.map((src, k) => (
          <button key={k} onClick={() => setI(k)} className={`shrink-0 overflow-hidden rounded-xl transition ${k === i ? 'ring-2 ring-white' : 'opacity-50'}`}>
            <Img src={src} className="h-14 w-20" />
          </button>
        ))}
      </div>
    </motion.div>
  )
}

const COMPACT_BAR_AFTER_SCROLL_PX = 420

/** True once the page has scrolled and the full booking card is out of view, so the compact bar can take over. */
function useCardOutOfView(card) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    let frame = 0
    const check = () => {
      frame = 0
      const box = card.current?.getBoundingClientRect()
      if (box) setAway(window.scrollY > COMPACT_BAR_AFTER_SCROLL_PX && (box.bottom < 0 || box.top > window.innerHeight))
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check) }
    check()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [card])
  return away
}

export function BookingCard({ p, onBook, initial, onStayChange, header, compactBar = true }) {
  const { t, money, date, nightsText, num } = useLang()
  const card = useRef(null)
  const compact = useCardOutOfView(card) && compactBar
  const { meta } = useMeta()
  const [range, setRange] = useState({ from: initial?.from || null, to: initial?.to || null })
  const [guests, setGuests] = useState(Math.min(initial?.guests || 1, p.capacity))
  const [open, setOpen] = useState(false)
  useEffect(() => { onStayChange?.({ from: range.from, to: range.to, guests }) }, [onStayChange, range.from, range.to, guests])
  const nights = nightsBetween(range.from, range.to)
  const vat = meta?.vatPercent ?? 15
  // The server prices each night (seasons, host calendar prices, live automatic discounts), so the box shows its quote.
  const [quote, setQuote] = useState(null)
  useEffect(() => {
    if (!range.from || !range.to) return
    let live = true
    api.get(`/api/properties/${p.id}/quote?checkIn=${range.from}&checkOut=${range.to}`).then((r) => live && setQuote(r.quote)).catch(() => live && setQuote(null))
    return () => { live = false }
  }, [p.id, range.from, range.to])
  const q = nights > 0 && quote?.nights === nights ? quote : null
  const subtotal = q?.subtotal ?? p.price * nights
  const service = q?.serviceFee ?? 0
  const tax = q?.vat ?? 0
  const total = q?.total ?? 0

  const reserve = () => (nights > 0 ? onBook({ ...range, guests }) : setOpen(true))

  return (
    <div ref={card} className="card p-6">
      {createPortal(
        <AnimatePresence>
          {compact && (
            <motion.div initial={{ y: -80 }} animate={{ y: 0 }} exit={{ y: -80 }} transition={{ duration: 0.2 }} className="fixed inset-x-0 top-0 z-[1100] border-b border-black/10 bg-white shadow-sm">
              <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 md:px-6">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
                    {nights === 0 && p.discountPercent > 0 && <span className="text-ink/40 line-through">{money(p.pricePerNight)}</span>}
                    <b className="text-base underline">{money(nights > 0 && q ? total : p.price)}</b>
                    <span className="text-ink/55">{nights > 0 ? t(`مقابل ${nightsText(nights)}`, `for ${nightsText(nights)}`) : `/ ${t('ليلة', 'night')}`}</span>
                  </div>
                  {p.rating > 0 && (
                    <a href="#reviews" className="mt-0.5 flex items-center gap-1 text-xs text-ink/60">
                      <Star className="size-3.5 fill-ink text-ink" /><b className="text-ink">{num(p.rating.toFixed(1))}</b> · {t(`${num(p.reviewsCount)} تقييم`, `${p.reviewsCount} reviews`)}
                    </a>
                  )}
                </div>
                <button type="button" className="btn-primary shrink-0 px-6 py-2.5 md:px-10" onClick={reserve}>{nights > 0 ? t('احجز', 'Reserve') : t('اختر تواريخك', 'Check dates')}</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
      {header}
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-bold">{money(p.price)}</span>
        {p.discountPercent > 0 && <span className="text-ink/40 line-through">{money(p.pricePerNight)}</span>}
        <span className="text-ink/50">/ {t('ليلة', 'night')}</span>
        {p.discountPercent > 0 && <span className="ms-auto rounded-full bg-coral/10 px-2 py-0.5 text-xs font-semibold text-coral">-{p.discountPercent}%</span>}
      </div>
      {p.liveDiscount && <div className="mt-3 flex items-center gap-2 rounded-2xl bg-coral/10 px-3 py-2 text-sm font-semibold text-coral">⚡ {p.liveDiscount.discount}: {t(`خصم ${p.liveDiscount.percent}% الآن`, `${p.liveDiscount.percent}% off now`)}</div>}

      <div className="mt-5 overflow-hidden rounded-2xl border border-black/10">
        <button className="grid w-full grid-cols-2 text-start" onClick={() => setOpen(true)}>
          <div className="border-e border-black/10 p-3">
            <div className="text-[11px] font-semibold uppercase text-ink/50">{t('الدخول', 'Check-in')}</div>
            <div className="text-sm">{range.from ? date(range.from) : t('حدد التاريخ', 'Add date')}</div>
          </div>
          <div className="p-3">
            <div className="text-[11px] font-semibold uppercase text-ink/50">{t('الخروج', 'Check-out')}</div>
            <div className="text-sm">{range.to ? date(range.to) : t('حدد التاريخ', 'Add date')}</div>
          </div>
        </button>
        <div className="flex items-center justify-between border-t border-black/10 p-3">
          <div>
            <div className="text-[11px] font-semibold uppercase text-ink/50">{t('الضيوف', 'Guests')}</div>
            <div className="text-xs text-ink/50">{t(`الحد الأقصى ${p.capacity}`, `Max ${p.capacity}`)}</div>
          </div>
          <Counter value={guests} min={1} max={p.capacity} onChange={setGuests} />
        </div>
      </div>
      <div className="mt-2 flex justify-between text-xs text-ink/50">
        <span><Clock className="inline size-3.5" /> {t('الدخول', 'In')} {p.checkInTime}</span>
        <span>{t('الخروج', 'Out')} {p.checkOutTime}</span>
      </div>

      <button className="btn-primary mt-5 w-full py-4 text-base" onClick={reserve}>
        {nights > 0 ? t('احجز وادفع الآن', 'Reserve & pay') : t('اختر تواريخك', 'Check availability')}
      </button>

      <AnimatePresence>
        {nights > 0 && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="overflow-hidden">
            <div className="mt-5 space-y-2.5 text-sm">
              <div className="flex justify-between"><span className="text-ink/70 underline decoration-dotted">{money(q?.nightPrice ?? p.price)} × {nightsText(nights)}{q && Math.abs(q.nightPrice - p.price) > 0.5 && <span className="ms-1 text-[11px] text-brand-700">({t('بالمتوسط', 'avg')})</span>}</span><span>{money(subtotal)}</span></div>
              <div className="flex justify-between"><span className="text-ink/70">{t('رسوم الخدمة', 'Service fee')}</span><span>{money(service)}</span></div>
              <div className="flex justify-between"><span className="text-ink/70">{t(`ضريبة القيمة المضافة ${vat}%`, `VAT ${vat}%`)}</span><span>{money(tax)}</span></div>
              {p.deposit > 0 && <div className="flex justify-between"><span className="text-ink/70">{t('التأمين (مسترد)', 'Refundable deposit')}</span><span>{money(p.deposit)}</span></div>}
              <div className="flex justify-between border-t border-black/10 pt-3 text-base font-bold"><span>{t('المجموع', 'Total')}</span><span>{money(total)}</span></div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-4 flex items-center gap-2 rounded-2xl bg-gradient-to-l from-mint/10 to-brand-50 p-3 text-xs text-ink/70">
        <span className="rounded-md bg-ink px-1.5 py-0.5 font-bold text-white">tabby</span>
        <span className="rounded-md bg-[#ffd9c9] px-1.5 py-0.5 font-bold text-ink">tamara</span>
        {t(`قسّط المبلغ على 4 دفعات، قيمة كل دفعة ${money((total || p.price) / 4)} بدون فوائد`, `Split into 4 interest-free payments of ${money((total || p.price) / 4)}`)}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} wide title={t('متى تريد الوصول؟', 'Select your dates')}>
        <DateRange value={range} onChange={(v) => { setRange(v); if (v.to) setOpen(false) }} booked={p.booked} />
        <div className="mt-4 flex items-center justify-between border-t border-black/5 pt-4">
          <span className="text-sm text-ink/60">{nights > 0 ? nightsText(nights) : t('الأيام المشطوبة محجوزة', 'Crossed-out dates are booked')}</span>
          <button className="btn-ghost btn-sm" onClick={() => setRange({ from: null, to: null })}>{t('مسح', 'Clear')}</button>
        </div>
      </Modal>
    </div>
  )
}

export default function Property() {
  const { id } = useParams()
  const { data: p, loading, error } = useFetch(`/api/properties/${id}`, [id])
  const { data: reviews } = useFetch(`/api/properties/${id}/reviews`, [id])
  const { t, n, num, date } = useLang()
  const { requireAuth, user } = useAuth()
  const nav = useNavigate()
  const [lightbox, setLightbox] = useState(null)
  const [video, setVideo] = useState(false)
  const [sharing, setSharing] = useState(false)
  const stay = useRef({})
  // Dates/guests carried in the link (from search, a shared link, or back from checkout).
  const [params] = useSearchParams()
  const rememberStay = useCallback((value) => { stay.current = value }, [])

  const groups = useMemo(() => {
    const g = {}
    for (const l of p?.lookups || []) (g[l.kind] ||= []).push(l)
    return g
  }, [p])

  if (loading) return <PageLoader />
  if (error || !p) return <div className="mx-auto max-w-3xl p-10"><Empty title={t('هذا المكان غير موجود', 'Property not found')} /></div>

  const book = async (q) => {
    if (!(await requireAuth({ mode: 'login' }))) return
    nav(`/checkout/${p.id}` + qs({ checkIn: q.from, checkOut: q.to, guests: q.guests }))
  }
  const contactHost = () => nav(`/contact-host/${p.id}` + qs({ checkIn: stay.current.from, checkOut: stay.current.to, guests: stay.current.guests }))

  const facts = [
    [Users, t(`${p.capacity} ضيف`, `${p.capacity} guests`)],
    [BedDouble, t(`${p.rooms} غرف نوم`, `${p.rooms} bedrooms`)],
    [BedDouble, t(`${p.singleBeds + p.doubleBeds} أسرّة`, `${p.singleBeds + p.doubleBeds} beds`)],
    [Bath, t(`${p.bathrooms} حمامات`, `${p.bathrooms} baths`)],
    [Maximize2, `${num(p.area)} م²`],
    p.pools > 0 && [Waves, t(`${p.pools} مسبح`, `${p.pools} pools`)],
    [Compass, t(...directions[directionKeys.indexOf(p.direction)] || ['', ''])],
  ].filter(Boolean)

  const kindTitles = {
    Amenity: t('المزايا المتوفرة', 'Amenities'), Kitchen: t('تجهيزات المطبخ', 'Kitchen'), PoolType: t('المسابح', 'Pools'),
    BathType: t('أنواع الحمامات', 'Bathrooms'), Classification: t('التصنيف', 'Style'), Category: t('يناسب', 'Suitable for'), Policy: t('القوانين', 'Policies'),
  }
  const imgs = p.images.length ? p.images : [null]

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-6 md:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-brand-50 px-2.5 py-1 font-medium text-brand-700">{n(p.type)}</span>
            {groups.Category?.slice(0, 2).map((c) => <span key={c.id} className="rounded-full bg-black/5 px-2.5 py-1">{n(c)}</span>)}
            <span className="flex items-center gap-1 text-ink/50"><Hash className="size-3.5" />{p.code}</span>
            {p.tourismLicense && <span className="rounded-full bg-mint/10 px-2.5 py-1 text-xs font-medium text-emerald-700" title={t('ترخيص وزارة السياحة', 'Ministry of Tourism licence')}>{t('مرخّص من وزارة السياحة', 'Tourism licensed')} · <span dir="ltr">{p.tourismLicense}</span></span>}
          </div>
          <h1 className="mt-2 text-2xl font-bold md:text-4xl">{p.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-ink/60">
            {p.rating > 0 && (
              <span className="flex items-center gap-1 font-semibold text-ink"><Star className="size-4 fill-gold text-gold" />{p.rating.toFixed(1)} · {ratingLabel(p.rating, t)}
                <a href="#reviews" className="font-normal text-ink/60 underline">({num(p.reviewsCount)} {t('تقييم', 'reviews')})</a></span>
            )}
            <span className="flex items-center gap-1"><MapPin className="size-4" />{n(p.city)}، {n(p.district)}</span>
            <span className="flex items-center gap-1"><Maximize2 className="size-4" />{num(p.area)} م²</span>
          </div>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={() => setSharing(true)}><Share2 className="size-4" />{t('شارك', 'Share')}</button>
          <FavButton id={p.id} initial={p.isFavorite} className="!size-10 border border-black/10 !shadow-none" />
        </div>
      </div>

      {/* Gallery */}
      <div className="relative mt-6 grid h-[300px] grid-cols-4 grid-rows-2 gap-2 overflow-hidden rounded-3xl md:h-[480px]">
        {imgs.slice(0, 5).map((src, k) => (
          <button key={k} onClick={() => setLightbox(k)} className={`group relative overflow-hidden ${k === 0 ? 'col-span-4 row-span-2 md:col-span-2' : 'hidden md:block'}`}>
            <Img src={src} className="h-full w-full transition duration-700 group-hover:scale-105" />
            <span className="absolute inset-0 bg-black/0 transition group-hover:bg-black/10" />
          </button>
        ))}
        <div className="absolute bottom-4 end-4 flex gap-2">
          {p.videoUrl && <button onClick={() => setVideo(true)} className="btn-ghost btn-sm shadow-md"><PlayCircle className="size-4" />{t('فيديو', 'Video')}</button>}
          <button onClick={() => setLightbox(0)} className="btn-ghost btn-sm shadow-md"><Grid3x3 className="size-4" />{t(`عرض كل الصور (${imgs.length})`, `Show all photos (${imgs.length})`)}</button>
        </div>
      </div>

      <div className="mt-10 grid gap-12 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0">
          <GuestFavorite rating={p.rating} reviewsCount={p.reviewsCount} />
          <div className="flex flex-wrap gap-3">
            {facts.map(([I, l], k) => (
              <span key={k} className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm shadow-sm"><I className="size-5 text-brand-600" />{l}</span>
            ))}
          </div>

          {p.locationGuaranteed && (
            <div className="mt-6 flex items-start gap-4 rounded-3xl border border-mint/30 bg-mint/5 p-5">
              <ShieldCheck className="size-8 shrink-0 text-mint" />
              <div>
                <div className="font-semibold">{t('موثّق من ديار', 'Verified by Diyar')}</div>
                <p className="text-sm text-ink/60">{t('تأكدنا من صحة موقع المكان وصوره.', 'We verified the location and photos of this listing.')}</p>
              </div>
            </div>
          )}

          <section className="mt-8 border-t border-black/5 pt-8">
            <h2 className="text-xl font-semibold">{t('عن المكان', 'About this place')}</h2>
            <p className="mt-3 whitespace-pre-line leading-8 text-ink/75">{p.description}</p>
            <p className="mt-3 flex items-center gap-2 text-sm text-ink/55"><MapPin className="size-4" />{p.address}</p>
          </section>

          {/* Host */}
          <section className="mt-8 flex flex-wrap items-center gap-4 rounded-3xl bg-white p-6 shadow-soft">
            <Img src={p.host.avatarUrl} className="size-16 rounded-2xl" />
            <div className="flex-1">
              <div className="text-sm text-ink/50">{t('المضيف', 'Hosted by')}</div>
              <div className="text-lg font-semibold">{p.host.fullName}</div>
              <div className="mt-0.5 flex flex-wrap gap-3 text-sm text-ink/60">
                {p.host.rating > 0 && <span className="flex items-center gap-1"><Star className="size-4 fill-gold text-gold" />{p.host.rating.toFixed(1)}</span>}
                <span>{t(`${p.host.properties} مكان`, `${p.host.properties} listings`)}</span>
                <span>{t('مضيف من', 'Host since')} {date(p.host.since, { year: 'numeric', month: 'long' })}</span>
              </div>
              {p.host.bio && <p className="mt-2 text-sm text-ink/70">{p.host.bio}</p>}
            </div>
            {user?.id !== p.host.id && <button className="btn-ghost" onClick={contactHost}><MessageCircle className="size-4" />{t('راسل المضيف', 'Message host')}</button>}
          </section>
        </div>

        <div><BookingCard p={p} onBook={book} onStayChange={rememberStay} initial={{ from: params.get('checkIn'), to: params.get('checkOut'), guests: +params.get('guests') || 1 }} /></div>
      </div>

      <div className="min-w-0">
          {/* Specs & features */}
          <section className="mt-10 border-t border-black/5 pt-8">
            <h2 className="text-xl font-semibold">{t('ما يقدمه المكان', 'Specs & features')}</h2>
            <div className="mt-5 space-y-6">
              {Object.entries(kindTitles).filter(([k]) => groups[k]).map(([k, title]) => (
                <div key={k}>
                  <div className="mb-3 text-sm font-semibold text-ink/50">{title}</div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                    {groups[k].map((l) => (
                      <div key={l.id} className="flex items-center gap-3 rounded-2xl border border-black/5 bg-white p-3 text-sm">
                        <Icon name={l.icon} className="size-5 text-brand-600" />{n(l)}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Terms */}
          <section className="mt-10 grid gap-4 border-t border-black/5 pt-8 md:grid-cols-2">
            <div className="rounded-3xl bg-white p-6 shadow-sm">
              <h3 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-5 text-brand-600" />{t('شروط الحجز', 'Booking terms')}</h3>
              <ul className="mt-3 space-y-2 text-sm text-ink/70">
                <li>• {t(`الدخول من ${p.checkInTime} — والخروج حتى ${p.checkOutTime}`, `Check-in from ${p.checkInTime} — check-out by ${p.checkOutTime}`)}</li>
                <li>• {p.deposit > 0 ? t(`تأمين مسترد: ${p.deposit} ر.س`, `Refundable deposit: SAR ${p.deposit}`) : t('بدون تأمين', 'No security deposit')}</li>
                <li>• {t(`أقصى عدد للضيوف: ${p.capacity}`, `Maximum guests: ${p.capacity}`)}</li>
              </ul>
            </div>
            <div className="rounded-3xl bg-white p-6 shadow-sm">
              <h3 className="flex items-center gap-2 font-semibold"><Info className="size-5 text-brand-600" />{t('ما المبلغ المسترد عند الإلغاء؟', 'Cancellation & refunds')}</h3>
              <p className="mt-3 text-sm text-ink/70">
                {p.freeCancellation && <span className="mb-2 flex items-center gap-1 font-semibold text-mint"><BadgeCheck className="size-4" />{t('إلغاء مجاني', 'Free cancellation')}</span>}
                {p.cancellationPolicy || t('المبلغ غير مسترد', 'Non-refundable')}
              </p>
            </div>
          </section>

          {/* Reviews */}
          <ReviewsSection data={reviews} rating={p.rating} />

          {/* Map */}
          <section className="mt-10 border-t border-black/5 pt-8">
            <h2 className="text-xl font-semibold">{t('الموقع', 'Location')}</h2>
            <p className="mt-1 text-sm text-ink/55">
              {p.exact ? p.address : t('يظهر الموقع الدقيق بعد تأكيد الحجز', 'The exact location is shared after your booking is confirmed')}
            </p>
            <div className="mt-4 h-96 overflow-hidden rounded-3xl"><PlaceMap lat={p.lat} lng={p.lng} exact={p.exact} className="h-full w-full" /></div>
          </section>
      </div>

      {p.similar?.length > 0 && (
        <section className="mt-16">
          <h2 className="section-title mb-6">{t('أماكن مشابهة', 'Similar stays')}</h2>
          <div className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {p.similar.map((s, i) => <PropertyCard key={s.id} p={s} index={i} />)}
          </div>
        </section>
      )}

      <AnimatePresence>{lightbox != null && <Lightbox images={imgs} start={lightbox} onClose={() => setLightbox(null)} />}</AnimatePresence>
      <Modal open={video} onClose={() => setVideo(false)} wide>
        {p.videoUrl && <div className="aspect-video overflow-hidden rounded-2xl"><iframe src={p.videoUrl.replace('watch?v=', 'embed/')} className="h-full w-full" allowFullScreen title="video" /></div>}
      </Modal>
      <ShareModal property={p} open={sharing} onClose={() => setSharing(false)} />
    </div>
  )
}
