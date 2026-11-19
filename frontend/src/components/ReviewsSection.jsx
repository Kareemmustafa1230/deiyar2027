import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CircleCheck, HeartHandshake, Sofa, SprayCan, Star, X } from 'lucide-react'
import { Laurel, RatingStars } from './GuestFavorite'
import { Img, Modal, ratingLabel } from './ui'
import { useLang } from '../lib/i18n'
import { isGuestFavorite } from '../lib/ratings'

const INITIAL_REVIEWS = 6
const LONG_COMMENT_CHARS = 150
const CHIP_SCROLL_PX = 280
const SCROLL_EDGE_PX = 4

function Distribution({ rows, total }) {
  const { num } = useLang()
  return (
    <div className="mt-3 space-y-1">
      {rows.map((r) => (
        <div key={r.stars} className="flex items-center gap-2 text-[11px] leading-3 text-ink/60">
          <span className="w-2 text-center">{num(r.stars)}</span>
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-black/10">
            <span className="block h-full rounded-full bg-ink" style={{ width: `${total ? (r.count / total) * 100 : 0}%` }} />
          </span>
        </div>
      ))}
    </div>
  )
}

function TopicChips({ topics, value, onChange }) {
  const { t, n, num, ar } = useLang()
  const box = useRef(null)
  const [edges, setEdges] = useState({ start: false, end: false })
  const measure = useCallback(() => {
    const el = box.current
    if (!el) return
    const moved = Math.abs(el.scrollLeft)
    setEdges({ start: moved > SCROLL_EDGE_PX, end: moved + el.clientWidth < el.scrollWidth - SCROLL_EDGE_PX })
  }, [])
  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure, topics])
  const move = (toEnd) => box.current?.scrollBy({ left: (toEnd === ar ? -1 : 1) * CHIP_SCROLL_PX, behavior: 'smooth' })
  const Back = ar ? ChevronRight : ChevronLeft
  const Forward = ar ? ChevronLeft : ChevronRight
  const arrow = 'absolute top-1/2 z-10 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white shadow-md ring-1 ring-black/5 transition hover:scale-105 md:grid'
  return (
    <div className="relative mt-5">
      {edges.start && <button type="button" className={`${arrow} start-0`} onClick={() => move(false)} aria-label={t('السابق', 'Previous')}><Back className="size-5" /></button>}
      <div ref={box} onScroll={measure} className="flex gap-2.5 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {topics.map((topic) => {
          const on = value === topic.key
          return (
            <button key={topic.key} type="button" aria-pressed={on} onClick={() => onChange(on ? null : topic.key)}
              className={`flex shrink-0 items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold transition ${on ? 'border-ink bg-ink text-white' : 'border-black/10 bg-white text-ink hover:border-ink/50'}`}>
              <span className="text-lg leading-none" aria-hidden="true">{topic.emoji}</span>
              {n(topic)}
              <span className={`font-normal ${on ? 'text-white/70' : 'text-ink/50'}`}>{num(topic.count)}</span>
            </button>
          )
        })}
      </div>
      {edges.end && <button type="button" className={`${arrow} end-0`} onClick={() => move(true)} aria-label={t('التالي', 'Next')}><Forward className="size-5" /></button>}
    </div>
  )
}

function ReviewCard({ review: r }) {
  const { t, date, num, nightsText } = useLang()
  const [open, setOpen] = useState(false)
  const long = r.comment.length > LONG_COMMENT_CHARS
  const years = r.memberYears
  const member = years < 1 ? t('عضو جديد في ديار', 'New to Diyar')
    : years === 1 ? t('سنة على ديار', '1 year on Diyar')
      : years === 2 ? t('سنتين على ديار', '2 years on Diyar')
        : t(`${num(years)} سنوات على ديار`, `${years} years on Diyar`)
  return (
    <article>
      <div className="flex items-center gap-3">
        <Img src={r.avatar} className="size-12 rounded-full" />
        <div className="min-w-0">
          <div className="truncate font-semibold">{r.guest}</div>
          <div className="text-sm text-ink/55">{member}</div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink/60">
        <RatingStars rating={r.overall} />
        <span>· {date(r.createdAt, { month: 'long', year: 'numeric' })}</span>
        {r.nights > 0 && <span>· {t(`إقامة ${nightsText(r.nights)}`, `${nightsText(r.nights)} stay`)}</span>}
      </div>
      <p className={`mt-2 whitespace-pre-line leading-7 text-ink/85 ${long && !open ? 'line-clamp-3' : ''}`}>{r.comment}</p>
      {long && <button type="button" className="mt-1 font-semibold underline" onClick={() => setOpen(!open)}>{open ? t('إظهار أقل', 'Show less') : t('إظهار المزيد', 'Show more')}</button>}
      {r.photos?.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {r.photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><Img src={u} className="size-20 rounded-xl" /></a>)}
        </div>
      )}
      {r.hostReply && <div className="mt-3 rounded-2xl bg-white p-3 text-sm leading-6"><b className="text-ink/60">{t('رد المضيف:', 'Host reply:')}</b> {r.hostReply}</div>}
    </article>
  )
}

/** Rating summary, score breakdown, topic filters and written guest reviews for a property. */
export default function ReviewsSection({ data, rating }) {
  const { t, num } = useLang()
  const [topic, setTopic] = useState(null)
  const [all, setAll] = useState(false)
  const [about, setAbout] = useState(false)
  const written = useMemo(() => (data?.items || []).filter((r) => r.comment?.trim()), [data])
  const filtered = useMemo(() => (topic ? written.filter((r) => r.topics.includes(topic)) : written), [written, topic])
  if (!data) return null

  const { summary: s, topics } = data
  if (!s.count) {
    return (
      <section id="reviews" className="mt-12 scroll-mt-24 border-t border-black/5 pt-10">
        <h2 className="flex items-center gap-2 text-xl font-semibold"><Star className="size-6 text-ink/30" />{t('لا توجد تقييمات حتى الآن', 'No reviews yet')}</h2>
      </section>
    )
  }

  const favorite = isGuestFavorite(rating, s.count)
  const scores = [
    [t('النظافة', 'Cleanliness'), s.cleanliness, SprayCan],
    [t('صحة المعلومات', 'Accuracy'), s.accuracy, CircleCheck],
    [t('المرافق', 'Facilities'), s.facilities, Sofa],
    [t('المضيف', 'Host'), s.host, HeartHandshake],
  ]
  const shown = all ? filtered : filtered.slice(0, INITIAL_REVIEWS)
  const pick = (key) => { setTopic(key); setAll(false) }

  return (
    <section id="reviews" className="mt-12 scroll-mt-24 border-t border-black/5 pt-10">
      <div className="mx-auto max-w-xl text-center">
        <div className="flex items-center justify-center gap-3 text-ink">
          {favorite ? <Laurel filled className="h-20 w-11 md:h-28 md:w-16" /> : <Star className="size-10 fill-gold text-gold md:size-12" />}
          <span className="text-6xl font-bold leading-none md:text-8xl">{num(rating.toFixed(1))}</span>
          {favorite && <Laurel filled flip className="h-20 w-11 md:h-28 md:w-16" />}
        </div>
        <h2 className="mt-4 text-xl font-bold md:text-2xl">{favorite ? t('مفضّل لدى الضيوف', 'Guest favorite') : ratingLabel(rating, t)}</h2>
        <p className="mt-2 leading-7 text-ink/60">
          {favorite
            ? t('هذا المكان مفضّل لدى الضيوف بناءً على تقييماتهم وآرائهم بعد الإقامة.', 'This place is a guest favorite based on ratings and reviews after real stays.')
            : t(`بناءً على ${num(s.count)} تقييم من ضيوف أقاموا في المكان.`, `Based on ${s.count} reviews from guests who stayed here.`)}
        </p>
        <button type="button" className="mt-2 text-sm text-ink/60 underline" onClick={() => setAbout(true)}>{t('كيف تُحسب التقييمات؟', 'How reviews work')}</button>
      </div>

      <div className="mt-10 grid grid-cols-2 gap-y-6 border-y border-black/5 py-6 md:grid-cols-3 lg:grid-cols-5">
        <div className="col-span-2 px-1 md:col-span-1 md:pe-6">
          <div className="text-sm font-semibold">{t('التقييم العام', 'Overall rating')}</div>
          <Distribution rows={s.distribution} total={s.count} />
        </div>
        {scores.map(([label, value, I]) => (
          <div key={label} className="flex flex-col justify-between gap-5 border-black/10 px-4 first:border-s-0 md:border-s lg:px-6">
            <div><div className="text-sm font-semibold">{label}</div><div className="mt-1 font-bold">{num(value.toFixed(1))}</div></div>
            <I className="size-7 stroke-[1.5]" />
          </div>
        ))}
      </div>

      {written.length > 0 && (
        <div className="mt-10">
          <h3 className="text-xl font-bold">{t('آراء الضيوف', 'Guest reviews')}</h3>
          {topics.length > 0 && <TopicChips topics={topics} value={topic} onChange={pick} />}
          {topic && (
            <button type="button" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-ink/70 underline" onClick={() => pick(null)}>
              <X className="size-4" />{t(`عرض كل الآراء (${num(written.length)})`, `Show all reviews (${written.length})`)}
            </button>
          )}
          <div className="mt-8 grid gap-x-14 gap-y-10 md:grid-cols-2">{shown.map((r) => <ReviewCard key={r.id} review={r} />)}</div>
          {filtered.length > INITIAL_REVIEWS && (
            <button type="button" className="btn-ghost mt-8 border border-black/15" onClick={() => setAll(!all)}>
              {all ? t('إظهار أقل', 'Show fewer') : t(`عرض كل الآراء (${num(filtered.length)})`, `Show all ${filtered.length} reviews`)}
            </button>
          )}
        </div>
      )}

      <Modal open={about} onClose={() => setAbout(false)} title={t('كيف تُحسب التقييمات؟', 'How reviews work')}>
        <ul className="list-disc space-y-3 ps-5 leading-7 text-ink/75">
          <li>{t('لا يمكن التقييم إلا للضيف الذي أقام في المكان فعلًا من خلال حجز على ديار.', 'Only guests who stayed through a Diyar booking can leave a review.')}</li>
          <li>{t('التقييم النهائي هو متوسط تقييمات الضيوف من 10.', 'The overall score is the average of guest ratings out of 10.')}</li>
          <li>{t('تظهر شارة "مفضّل لدى الضيوف" للأماكن التي يبلغ تقييمها 9 أو أعلى.', 'The guest favorite badge goes to places rated 9 or higher.')}</li>
          <li>{t('تُحسب التصنيفات من المواضيع التي ذكرها الضيوف في آرائهم.', 'Topics come from what guests mention in their written reviews.')}</li>
        </ul>
      </Modal>
    </section>
  )
}
